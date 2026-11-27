// traceview: client-side viewer for performance traces (timeline) and CPU profiles (flame graph).
// This entry stays small: the readers and views load on demand when a file is opened.

import type { ZoomState } from "./zoom.js";
import type { Theme } from "./styles.js";
import type { Viewer } from "./viewer.js";

import { detect, detectText } from "./detect.js";

export { detect, detectText, type Detected, type ViewKind } from "./detect.js";
export { textKind, bytesKind, entryKind, type TraceKind } from "./trace-kind.js";
export { looksLikePerfetto } from "./perfetto-detect.js";
export { ctraceStart, isFxt, logcatFormat, looksLikeChromeTrace, looksLikeNinjaLog, looksLikeStrace, looksLikeSystrace } from "./trace-detect.js";
export { looksLikePprof, looksLikeSimpleperf, sniffProfileBytes } from "./sniff-profile.js";
export { looksLikeCollapsed, looksLikeCpuProfile, looksLikeGeckoProfile, looksLikePerfScript, looksLikeSpeedscope, textProfileKind, type ProfileKind } from "./profile-detect.js";
export type { ZoomState, Theme };

/** A file to view: its bytes, its text (for text formats the host already decoded) or a Blob. */
export interface ViewInput {
  bytes?: Uint8Array;
  text?: string;
  blob?: Blob;
  /** The file name: tells a .tar.gz from a bare .gz. */
  name?: string;
}

export interface ViewOptions {
  /** "trace" (timeline) or "profile" (flame graph); detected from the content when left out. */
  view?: "trace" | "profile";
  /** UI language, a BCP 47 tag ("fr", "pt-BR"); the browser's when left out. */
  locale?: string;
  /** "light" or "dark" to follow the host, "auto" (default) for the OS setting. */
  theme?: Theme;
  /** Parse in a Web Worker when the page can start one (default true). */
  worker?: boolean;
  /** Called whenever the zoom changes (wheel, pinch, keys, a tab switch), to drive a slider. */
  onZoom?: (z: ZoomState) => void;
  /** Reading progress, 0 to 100 (traces). */
  onProgress?: (percent: number) => void;
  /** The file is read and drawn; `inWorker` says where it was parsed. */
  onLoad?: (info: { inWorker: boolean; ms: number }) => void;
  onError?: (error: Error) => void;
}

export interface TraceViewHandle {
  /** Resolves once the file is read and drawn (or failed: the view then shows why). */
  readonly ready: Promise<void>;
  getZoom(): ZoomState;
  /** Zoom to a level between 1 (everything) and getZoom().max. */
  setZoom(level: number): void;
  /** Back to the whole trace or profile. */
  fit(): void;
  /** Subscribe to zoom changes; returns the unsubscribe function. */
  onZoom(cb: (z: ZoomState) => void): () => void;
  setLocale(locale: string): Promise<void>;
  setTheme(theme: Theme): void;
  focus(): void;
  destroy(): void;
}

function pickView(input: ViewInput): "trace" | "profile" {
  if (input.text !== undefined) return detectText(input.text)?.view ?? "trace";
  if (input.bytes) return detect(input.bytes, input.name)?.view ?? "trace";
  return "trace";
}

/** Opens a trace or a profile in `container` (which should have a height). */
export function open(container: HTMLElement, input: ViewInput, options: ViewOptions = {}): TraceViewHandle {
  const listeners = new Set<(z: ZoomState) => void>();
  if (options.onZoom) listeners.add(options.onZoom);
  let viewer: Viewer | null = null;
  let dead = false;
  const ready = (async () => {
    const { Viewer } = await import("./viewer.js");
    if (dead) return;
    viewer = new Viewer(container, input, {
      ...options,
      view: options.view ?? pickView(input),
      onZoom: (z) => listeners.forEach((l) => l(z)),
    });
    await viewer.start();
  })();
  return {
    ready,
    getZoom: () => viewer?.getZoom() ?? { level: 1, max: 1, enabled: false },
    setZoom: (level) => viewer?.setZoom(level),
    fit: () => viewer?.setZoom(1),
    onZoom(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    setLocale: async (locale) => {
      options.locale = locale;
      await ready;
      await viewer?.setLocale(locale);
    },
    setTheme: (theme) => {
      options.theme = theme;
      viewer?.setTheme(theme);
    },
    focus: () => viewer?.focus(),
    destroy() {
      dead = true;
      viewer?.destroy();
      viewer = null;
      listeners.clear();
    },
  };
}

/** Whether a zip, tar or .tar.gz holds traces (it then opens as one timeline). */
export async function isTraceArchive(blob: Blob, name = ""): Promise<boolean> {
  return (await import("./archive-detect.js")).isTraceArchive(blob, name);
}
