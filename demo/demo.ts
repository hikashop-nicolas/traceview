import { open, type Theme, type TraceViewHandle, type ZoomState } from "../src/index";
import { SAMPLES, type Sample } from "./samples";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const viewer = $<HTMLDivElement>("viewer");
const status = $<HTMLSpanElement>("status");
const zoom = $<HTMLInputElement>("zoom");
const zoomText = $<HTMLSpanElement>("zoomText");
const themeSel = $<HTMLSelectElement>("theme");
const langSel = $<HTMLSelectElement>("lang");
const STEPS = 1000;

const LANGS: [string, string][] = [["", "Browser"], ["en", "English"], ["fr", "Français"], ["de", "Deutsch"], ["es", "Español"], ["pt", "Português"], ["it", "Italiano"], ["pl", "Polski"], ["ru", "Русский"], ["tr", "Türkçe"], ["zh", "中文"], ["ja", "日本語"], ["ko", "한국어"]];
for (const [code, name] of LANGS) langSel.append(new Option(name, code));

let handle: TraceViewHandle | null = null;
let current: ZoomState = { level: 1, max: 1, enabled: false };

// The slider is exponential: each step multiplies the zoom by the same factor.
function showZoom(z: ZoomState): void {
  current = z;
  zoom.disabled = !z.enabled;
  zoom.value = String(z.max > 1 ? Math.round((Math.log(Math.max(1, z.level)) / Math.log(z.max)) * STEPS) : 0);
  zoomText.textContent = z.enabled ? `×${new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: z.level < 10 ? 1 : 0 }).format(z.level)}` : "";
}
zoom.addEventListener("input", () => handle?.setZoom(Math.pow(current.max, Number(zoom.value) / STEPS)));

function show(input: { bytes?: Uint8Array; text?: string; name: string }): void {
  handle?.destroy();
  viewer.textContent = "";
  status.textContent = `${input.name}: reading…`;
  const began = performance.now();
  handle = open(viewer, input, {
    locale: langSel.value || undefined,
    theme: themeSel.value as Theme,
    onZoom: showZoom,
    onLoad: ({ inWorker, ms }) => (status.textContent = `${input.name}: read in ${Math.round(ms)} ms ${inWorker ? "in a worker" : "on the main thread"}`),
    onError: (e) => (status.textContent = `${input.name}: ${e.message}`),
  });
  void handle.ready.then(() => {
    if (!status.textContent?.includes(" read in ")) status.textContent = `${input.name}: ${Math.round(performance.now() - began)} ms`;
  });
}

async function showFile(file: File): Promise<void> {
  show({ bytes: new Uint8Array(await file.arrayBuffer()), name: file.name });
}

const samples = $<HTMLSpanElement>("samples");
for (const s of SAMPLES) {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = s.label;
  b.addEventListener("click", () => show(s as Sample));
  samples.append(b);
}

$<HTMLInputElement>("file").addEventListener("change", (e) => {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (f) void showFile(f);
});
document.addEventListener("dragover", (e) => {
  e.preventDefault();
  document.body.classList.add("dragging");
});
document.addEventListener("dragleave", () => document.body.classList.remove("dragging"));
document.addEventListener("drop", (e) => {
  e.preventDefault();
  document.body.classList.remove("dragging");
  const f = e.dataTransfer?.files[0];
  if (f) void showFile(f);
});

themeSel.addEventListener("change", () => {
  const t = themeSel.value as Theme;
  if (t === "auto") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
  handle?.setTheme(t);
});
langSel.addEventListener("change", () => void handle?.setLocale(langSel.value || navigator.language));

// ?url=local/name opens a file copied to demo/local/ (not committed), ?sample=N a sample.
const params = new URLSearchParams(location.search);
const url = params.get("url");
if (url) {
  void fetch(url)
    .then((r) => r.arrayBuffer())
    .then((b) => show({ bytes: new Uint8Array(b), name: url.split("/").pop() ?? url }));
} else if (params.get("sample")) {
  const s = SAMPLES[Number(params.get("sample"))];
  if (s) show(s);
}
