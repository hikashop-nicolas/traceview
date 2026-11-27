import { describe, expect, it } from "vitest";
import { LOCALES, setLocale, t, type Dict } from "./i18n.js";
import en from "./locales/en.js";

const keys = (d: Dict, at = ""): string[] =>
  Object.entries(d).flatMap(([k, v]) => (typeof v === "string" || "other" in v ? [`${at}${k}`] : keys(v, `${at}${k}.`)));

describe("strings", () => {
  it("has every English key in every locale", async () => {
    const want = keys(en).sort();
    for (const code of LOCALES) {
      const d = (await import(`./locales/${code}.ts`)).default as Dict;
      expect(keys(d).sort(), code).toEqual(want);
    }
  });

  it("switches locale, interpolates and picks plural forms", async () => {
    expect(await setLocale("fr-CA")).toBe("fr");
    expect(t("trace.tabTimeline")).not.toBe("Timeline");
    await setLocale("en");
    expect(t("profile.samples", { count: 1, n: "1" })).toBe("1 sample");
    expect(t("trace.failed", { error: "boom" })).toContain("boom");
    expect(await setLocale("xx")).toBe("en");
  });
});
