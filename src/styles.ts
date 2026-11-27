// Theme variables shared by both views. A host themes them with --tv-* custom properties on
// any ancestor; without them the light or dark defaults apply (data-tv-theme, else the OS).

const STYLE_ID = "traceview-base-style";

const VARS = ["canvas", "chrome", "bg", "surface", "border", "text", "muted", "accent", "warn", "error", "shadow"] as const;

const LIGHT: Record<(typeof VARS)[number], string> = {
  canvas: "#ffffff", chrome: "#fbfbfd", bg: "#ffffff", surface: "#f1f2f4", border: "#e4e6eb", text: "#1c1e21",
  muted: "#6b7280", accent: "#4f46e5", warn: "#b45309", error: "#dc2626", shadow: "0 1px 2px rgba(0,0,0,.06)",
};
const DARK: typeof LIGHT = {
  canvas: "#282c34", chrome: "#161b22", bg: "#0d1117", surface: "#21262d", border: "#2d333b", text: "#e6edf3",
  muted: "#8b949e", accent: "#6e7bff", warn: "#e3a008", error: "#f87171", shadow: "0 1px 2px rgba(0,0,0,.4)",
};

const decl = (p: typeof LIGHT): string => VARS.map((v) => `--tvc-${v}:var(--tv-${v}, ${p[v]});`).join(" ");

export function ensureBaseStyles(): void {
  if (typeof document === "undefined" || document.getElementById(STYLE_ID)) return;
  const s = document.createElement("style");
  s.id = STYLE_ID;
  s.textContent = `
    .tv-root { ${decl(LIGHT)} height:100%; position:relative; background:var(--tvc-canvas); color:var(--tvc-text); }
    @media (prefers-color-scheme: dark) { .tv-root:not([data-tv-theme="light"]) { ${decl(DARK)} } }
    .tv-root[data-tv-theme="dark"] { ${decl(DARK)} }
    .tv-root *, .tv-root *::before, .tv-root *::after { box-sizing:border-box; }
  `;
  document.head.appendChild(s);
}

export type Theme = "auto" | "light" | "dark";

/** Whether the view under `el` draws dark: its data-tv-theme, else the OS preference. */
export function isDark(el: Element | null): boolean {
  const theme = el?.closest("[data-tv-theme]")?.getAttribute("data-tv-theme");
  if (theme === "dark") return true;
  if (theme === "light") return false;
  return typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches;
}
