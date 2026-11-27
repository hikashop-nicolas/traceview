// The view behind open(): reads the file (in a worker when it can) and draws the trace timeline
// or the profile flame graph, and keeps the host's zoom controls, locale and theme in step.
import { setLocale, t } from "./i18n.js";
import { ensureBaseStyles, type Theme } from "./styles.js";
import { parse, type ParseHandle } from "./parse.js";
import type { ParseInput, ParseResult } from "./parse-run.js";
import { TraceView } from "./trace-view.js";
import { ProfileView } from "./profile-view.js";
import type { ZoomState } from "./zoom.js";
import { UNREADABLE } from "./limits.js";

export interface ViewerOptions {
  view: "trace" | "profile";
  locale?: string;
  theme?: Theme;
  worker?: boolean;
  onZoom?: (z: ZoomState) => void;
  onProgress?: (percent: number) => void;
  onLoad?: (info: { inWorker: boolean; ms: number }) => void;
  onError?: (error: Error) => void;
}

export class Viewer {
  readonly el: HTMLElement;
  private view: TraceView | ProfileView | null = null;
  private result: ParseResult | null = null;
  private job: ParseHandle | null = null;
  private dead = false;
  private zoom: ZoomState = { level: 1, max: 1, enabled: false };

  constructor(container: HTMLElement, private readonly input: ParseInput, private readonly opts: ViewerOptions) {
    ensureBaseStyles();
    this.el = document.createElement("div");
    this.el.className = "tv-root";
    if (opts.theme && opts.theme !== "auto") this.el.dataset.tvTheme = opts.theme;
    container.appendChild(this.el);
  }

  private fresh(): HTMLElement {
    const kind = this.opts.view === "trace" ? "tv-pf" : "tv-prof";
    this.view?.destroy();
    const onZoom = (z: ZoomState) => {
      this.zoom = z;
      this.opts.onZoom?.(z);
    };
    this.view = this.opts.view === "trace" ? new TraceView(onZoom) : new ProfileView(onZoom);
    const root = document.createElement("div");
    root.className = kind;
    this.el.replaceChildren(root);
    return root;
  }

  async start(): Promise<void> {
    await setLocale(this.opts.locale);
    if (this.dead) return;
    const root = this.fresh();
    const trace = this.opts.view === "trace";
    const msg = document.createElement("div");
    msg.className = trace ? "tv-pf-msg" : "tv-prof-msg";
    msg.textContent = !trace ? t("profile.reading") : this.input.text !== undefined ? t("trace.building") : t("trace.reading", { percent: 0 });
    root.append(msg);
    const began = performance.now();
    const onProgress = (percent: number) => {
      if (trace) msg.textContent = t("trace.reading", { percent });
      this.opts.onProgress?.(percent);
    };
    this.job = parse({ view: this.opts.view, input: this.input, labels: { ninjaWorker: t("trace.ninjaWorker") } }, onProgress, this.opts.worker !== false);
    try {
      const r = await this.job.result;
      if (this.dead) return;
      this.result = r;
      this.opts.onLoad?.({ inWorker: this.job.inWorker, ms: performance.now() - began });
      this.draw();
    } catch (e) {
      if (this.dead) return;
      const err = e instanceof Error ? e : new Error(String(e));
      const text = err.message === UNREADABLE ? t("trace.archiveUnreadable") : err.message;
      msg.textContent = t(trace ? "trace.failed" : "profile.failed", { error: text });
      this.opts.onError?.(err);
    }
  }

  private draw(): void {
    const r = this.result;
    if (!r) return;
    const root = this.fresh();
    if (r.view === "trace") (this.view as TraceView).render(root, r.trace);
    else (this.view as ProfileView).render(root, r.profile);
  }

  getZoom(): ZoomState {
    return this.view ? this.view.getZoom() : this.zoom;
  }

  setZoom(level: number): void {
    this.view?.setZoom(level);
  }

  async setLocale(locale: string): Promise<void> {
    this.opts.locale = locale;
    await setLocale(locale);
    if (!this.dead) this.draw();
  }

  setTheme(theme: Theme): void {
    this.opts.theme = theme;
    if (theme === "auto") delete this.el.dataset.tvTheme;
    else this.el.dataset.tvTheme = theme;
    this.draw();
  }

  focus(): void {
    this.view?.focus();
  }

  destroy(): void {
    this.dead = true;
    this.job?.cancel();
    this.view?.destroy();
    this.view = null;
    this.el.remove();
  }
}
