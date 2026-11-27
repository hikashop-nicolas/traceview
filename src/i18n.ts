// The viewers' own strings, in twelve languages. English is bundled as the fallback; the other
// locales load on demand. One locale is active per page (and per worker).

import en from "./locales/en.js";

export type Dict = { [k: string]: string | Dict };
type Params = Record<string, string | number> & { count?: number };

const REGISTRY: Record<string, () => Promise<{ default: Dict }>> = {
  en: () => Promise.resolve({ default: en }),
  fr: () => import("./locales/fr.js"),
  de: () => import("./locales/de.js"),
  es: () => import("./locales/es.js"),
  pt: () => import("./locales/pt.js"),
  ru: () => import("./locales/ru.js"),
  zh: () => import("./locales/zh.js"),
  ja: () => import("./locales/ja.js"),
  it: () => import("./locales/it.js"),
  pl: () => import("./locales/pl.js"),
  ko: () => import("./locales/ko.js"),
  tr: () => import("./locales/tr.js"),
};

/** The languages the viewers are translated into. */
export const LOCALES = Object.keys(REGISTRY);

let active: Dict = en;
let activeCode = "en";
let overrides: Dict | null = null;

/** The active locale code ("en", "fr"...). */
export const getLocale = (): string => activeCode;

/** The supported locale for a BCP 47 tag ("pt-BR" gives "pt"), else English. */
export function pickLocale(tag?: string): string {
  const tags = tag ? [tag] : (typeof navigator !== "undefined" && navigator.languages) || ["en"];
  for (const t of tags) {
    const base = t.toLowerCase().split("-")[0]!;
    if (REGISTRY[base]) return base;
  }
  return "en";
}

/** Switch the strings to a locale (a tag such as "fr" or "pt-BR"; the browser's when omitted). */
export async function setLocale(tag?: string): Promise<string> {
  const code = pickLocale(tag);
  try {
    active = (await REGISTRY[code]!()).default;
    activeCode = code;
  } catch {
    active = en;
    activeCode = "en";
  }
  return activeCode;
}

/** Strings that win over the locale's, as { trace: { tabTimeline: "..." } }. */
export function setStrings(dict: Dict | null): void {
  overrides = dict;
}

function lookup(dict: Dict | null, key: string): string | Dict | undefined {
  return key.split(".").reduce<string | Dict | undefined | null>((node, part) => (node && typeof node === "object" ? node[part] : undefined), dict) ?? undefined;
}

const interpolate = (s: string, params?: Params): string =>
  params ? s.replace(/\{(\w+)\}/g, (_, k: string) => (k in params ? String(params[k]) : `{${k}}`)) : s;

/** Translate a dot key; `{name}` placeholders come from params, `count` picks a plural form. */
export function t(key: string, params?: Params): string {
  const node = lookup(overrides, key) ?? lookup(active, key) ?? lookup(en, key);
  if (node === undefined) return key;
  if (typeof node === "object") {
    if (params?.count != null) {
      const chosen = node[new Intl.PluralRules(activeCode).select(params.count)] ?? node.other;
      if (typeof chosen === "string") return interpolate(chosen, params);
    }
    const other = node.other;
    return typeof other === "string" ? interpolate(other, params) : key;
  }
  return interpolate(node, params);
}
