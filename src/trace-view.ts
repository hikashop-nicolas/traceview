import { getLocale, t } from "./i18n.js";
import type { LogEntry, TraceSummary } from "./perfetto-parse.js";
import { LOG_CAP } from "./limits.js";
import type { SliceRef, SliceTrack, TraceModel } from "./trace-model.js";
import { Timeline, type TimelineSelection } from "./trace-timeline.js";
import type { ArchiveFile, LoadedTrace, TraceKind } from "./trace-load.js";
import type { StatKind, TraceStats } from "./trace-stats.js";
import type { ZoomState } from "./zoom.js";

// Read-only trace viewer for Perfetto protobuf, Chrome JSON, systrace and ftrace text, Fuchsia
// FXT, ninja logs, strace, logcat and archives of them: all fill the same model, so the
// timeline, search and filters work the same for each.

const STYLE_ID = "traceview-trace-style";
const ROW_CAP = 1000;
const MATCH_CAP = 100_000;
const PRIO = ["", "", "V", "D", "I", "W", "E", "F"];
const STATE_KEYS = ["stateRunning", "stateRunnable", "stateSleeping", "stateUninterruptible", "stateStopped", "stateDead", "stateIdle", "stateUnknown"];

type Kind = TraceKind;

const FORMAT_KEYS: Record<Kind, string> = {
  perfetto: "formatPerfetto", json: "formatJson", systrace: "formatSystrace", ctrace: "formatCtrace", ninja: "formatNinja",
  strace: "formatStrace", logcat: "formatLogcat", fuchsia: "formatFuchsia", archive: "formatArchive",
};

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const s = document.createElement("style");
  s.id = STYLE_ID;
  s.textContent = `
    .tv-pf { height:100%; display:flex; flex-direction:column; overflow:hidden; background:var(--tvc-canvas);
      color:var(--tvc-text); font:13px system-ui, sans-serif; }
    .tv-pf-head { flex:0 0 auto; padding:6px 16px; border-bottom:1px solid var(--tvc-border); background:var(--tvc-chrome);
      color:var(--tvc-muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .tv-pf-notes { flex:0 0 auto; padding:0 16px; }
    .tv-pf-notes p { margin:6px 0; color:var(--tvc-warn); }
    .tv-pf-notes p.info { color:var(--tvc-muted); overflow-wrap:anywhere; }
    .tv-pf-tabs { flex:0 0 auto; display:flex; gap:2px; padding:0 12px; border-bottom:1px solid var(--tvc-border);
      overflow-x:auto; background:var(--tvc-canvas); }
    .tv-pf-tab { font:inherit; padding:8px 12px; border:0; border-bottom:2px solid transparent; background:none;
      color:var(--tvc-muted); cursor:pointer; white-space:nowrap; }
    .tv-pf-tab[aria-selected="true"] { color:var(--tvc-text); border-bottom-color:var(--tvc-accent); }
    .tv-pf-tab:focus-visible, .tv-pf-btn:focus-visible, .tv-tl-canvas:focus-visible { outline:2px solid var(--tvc-accent); outline-offset:-2px; }
    .tv-pf-panel { flex:1 1 auto; min-height:0; overflow:auto; padding:8px 16px 16px; }
    .tv-pf-panel.is-timeline { display:flex; flex-direction:column; overflow:hidden; padding:0; }
    .tv-pf-panel[hidden] { display:none; }
    .tv-pf-tools { display:flex; flex-wrap:wrap; gap:6px 8px; align-items:center; margin:4px 0 8px; }
    .is-timeline > .tv-pf-tools { margin:0; padding:6px 12px; border-bottom:1px solid var(--tvc-border); }
    .tv-pf-tools input, .tv-pf-tools select { font:inherit; padding:4px 8px; border:1px solid var(--tvc-border);
      border-radius:6px; background:var(--tvc-bg); color:var(--tvc-text); min-width:0; }
    .tv-pf-tools input[type=search] { flex:1 1 180px; }
    .tv-pf-tools input.narrow { flex:0 1 110px; }
    .tv-pf-tools input.rows { flex:0 1 240px; }
    .tv-pf-btn { font:inherit; padding:4px 10px; border:1px solid var(--tvc-border); border-radius:6px;
      background:var(--tvc-surface); color:var(--tvc-text); cursor:pointer; }
    .tv-pf-btn:hover { border-color:var(--tvc-accent); }
    .tv-pf-btn:disabled { opacity:.5; cursor:default; }
    .tv-pf-count { color:var(--tvc-muted); font-variant-numeric:tabular-nums; }
    .tv-pf-help { color:var(--tvc-muted); font-size:12px; flex:1 1 100%; }
    @media (max-width: 600px) { .tv-pf-help { display:none; } .tv-pf td.bar, .tv-pf th.bar { display:none; } .tv-pf td.wrap { min-width:160px; } .tv-pf-panel { padding:8px 10px 16px; } }
    .tv-pf table { border-collapse:collapse; font:12px/1.4 ui-monospace, monospace; }
    .tv-pf th, .tv-pf td { border-bottom:1px solid var(--tvc-border); padding:3px 10px 3px 0; text-align:left;
      vertical-align:top; }
    .tv-pf th { font:600 12px system-ui, sans-serif; }
    .tv-pf td.num, .tv-pf th.num { text-align:right; font-variant-numeric:tabular-nums; white-space:nowrap; }
    .tv-pf td.wrap { white-space:pre-wrap; overflow-wrap:anywhere; min-width:240px; }
    .tv-pf td.bar { width:30%; min-width:80px; }
    .tv-pf td.bar span { display:block; height:8px; border-radius:4px; background:var(--tvc-accent); opacity:.55; }
    .tv-pf tr.p-W td { color:var(--tvc-warn); }
    .tv-pf tr.p-E td, .tv-pf tr.p-F td { color:var(--tvc-error); }
    .tv-pf-msg { margin:auto; color:var(--tvc-muted); padding:24px; text-align:center; white-space:pre-wrap; }
    .tv-pf-empty { color:var(--tvc-muted); padding:12px 0; }
    .tv-pf-hint { color:var(--tvc-muted); margin:4px 0 8px; }
    .tv-pf h3 { font-size:13px; margin:16px 0 6px; }
    .tv-pf-facts { display:grid; grid-template-columns:auto 1fr; gap:2px 12px; margin:8px 0; }
    .tv-pf-facts dt { color:var(--tvc-muted); }
    .tv-pf-facts dd { margin:0; overflow-wrap:anywhere; font-variant-numeric:tabular-nums; }
    .tv-pf-details { flex:0 0 auto; max-height:30%; overflow:auto; padding:6px 12px; border-top:1px solid var(--tvc-border);
      background:var(--tvc-chrome); font-size:12px; }
    .tv-pf-details .tv-pf-facts { margin:0; }
    .tv-pf-flows { display:flex; flex-wrap:wrap; gap:4px 6px; margin:4px 0 0; }
    .tv-pf-flows button { font:inherit; padding:2px 8px; border:1px solid var(--tvc-border); border-radius:6px; background:var(--tvc-surface);
      color:var(--tvc-text); cursor:pointer; max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .tv-pf-flows button:hover { border-color:var(--tvc-accent); }
    .tv-pf-flows button:focus-visible { outline:2px solid var(--tvc-accent); outline-offset:1px; }
    .tv-pf-details pre { margin:0; white-space:pre-wrap; overflow-wrap:anywhere; font:11px/1.4 ui-monospace, monospace; }
    .tv-tl { position:relative; flex:1 1 auto; min-height:0; display:flex; }
    .tv-tl-scroll { flex:1 1 auto; overflow-y:auto; overflow-x:hidden; position:relative; }
    .tv-tl-spacer { position:relative; }
    .tv-tl-canvas { position:sticky; top:0; display:block; }
    .tv-tl-tip { position:absolute; z-index:3; pointer-events:none; max-width:360px; padding:4px 8px; border-radius:6px;
      background:var(--tvc-text); color:var(--tvc-canvas); font:12px/1.4 system-ui, sans-serif; white-space:pre-wrap;
      overflow-wrap:anywhere; box-shadow:var(--tvc-shadow); }
  `;
  document.head.appendChild(s);
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

const button = (text: string, onClick: () => void, title?: string): HTMLButtonElement => {
  const b = el("button", "tv-pf-btn", text);
  b.type = "button";
  if (title) {
    b.title = title;
    b.setAttribute("aria-label", title);
  }
  b.addEventListener("click", onClick);
  return b;
};

const searchBox = (placeholder: string): HTMLInputElement => {
  const i = el("input");
  i.type = "search";
  i.placeholder = placeholder;
  i.setAttribute("aria-label", placeholder);
  return i;
};

const num = (n: number): string => n.toLocaleString(getLocale());

function unit(value: number, u: string, digits = 1): string {
  try {
    return new Intl.NumberFormat(getLocale(), { style: "unit", unit: u, maximumFractionDigits: digits }).format(value);
  } catch {
    return `${value.toFixed(digits)} ${u}`;
  }
}

function duration(ns: number): string {
  const sec = ns / 1e9;
  if (sec < 1) return unit(ns / 1e6, "millisecond", 2);
  if (sec < 120) return unit(sec, "second", 3);
  return unit(sec / 60, "minute", 1);
}

const size = (n: number): string =>
  n < 1048576 ? unit(n / 1024, "kilobyte", 1) : unit(n / 1048576, "megabyte", 1);

/** Display name for a counted bucket: the overflow bucket and placeholders are translated. */
function label(name: string): string {
  if (name === "…") return t("trace.other");
  if (name === "(empty)") return t("trace.emptyPacket");
  if (name === "") return t("trace.unnamed");
  return name;
}

type Tab = "timeline" | "overview" | "processes" | "ftrace" | "logs" | "slices";

interface Match {
  track: SliceTrack;
  level: number;
  index: number;
  ts: number;
}

export class TraceView {
  private timeline: Timeline | null = null;
  private show: ((tab: Tab) => void) | null = null;
  private logQuery = "";
  private zoomOn = false;
  private stats: TraceStats | null = null;
  private files: ArchiveFile[] | undefined;

  constructor(private readonly onZoom: (z: ZoomState) => void) {
    ensureStyles();
  }

  /** Draws a loaded trace into `root`. */
  render(root: HTMLElement, r: LoadedTrace): void {
    this.stats = r.stats;
    this.files = r.files;
    if (!r.summary.packets && !r.model.sliceCount && !r.model.schedCount && !r.model.groups.length && !r.summary.logTotal) {
      root.appendChild(el("div", "tv-pf-msg", t("trace.notTrace")));
      return;
    }
    this.layout(root, r.kind, r.summary, r.model);
  }

  private layout(root: HTMLElement, kind: Kind, s: TraceSummary, model: TraceModel): void {
    for (const g of model.groups) {
      if (g.key === "global") g.label = t("trace.groupGlobal");
      else if (g.key === "threads") g.label = t("trace.groupThreads");
    }
    const fmt = t(`trace.${FORMAT_KEYS[kind]}`);
    const head = [fmt];
    // Untimed input (strace without -t, logcat -v brief) has no duration to show.
    const timed = !this.stats?.facts.some((f) => f.key === "straceNoTime");
    if (timed && s.firstTs !== null && s.lastTs !== null && s.lastTs > s.firstTs) head.push(duration(s.lastTs - s.firstTs));
    head.push(size(s.bytes));
    root.append(el("div", "tv-pf-head", head.join(" · ")));
    const notes = this.notes(s);
    if (notes) root.append(notes);
    const tabs = el("div", "tv-pf-tabs");
    tabs.setAttribute("role", "tablist");
    const panel = el("div", "tv-pf-panel");
    panel.setAttribute("role", "tabpanel");
    const list = [
      ["timeline", t("trace.tabTimeline")],
      ["overview", t("trace.tabOverview")],
      ["processes", `${t("trace.tabProcesses")} (${num(s.processes.size)})`],
      ["ftrace", `${t("trace.tabFtrace")} (${num(s.ftraceTotal)})`],
      ["logs", `${t("trace.tabLogs")} (${num(s.logTotal)})`],
      ["slices", t("trace.tabSlices")],
    ].filter(([id]) => {
      // Formats that never hold kernel events or log lines leave those tabs out.
      if (id === "ftrace") return s.ftraceTotal > 0 || ["perfetto", "systrace", "ctrace", "archive"].includes(kind);
      if (id === "logs") return s.logTotal > 0 || ["perfetto", "archive"].includes(kind);
      return true;
    }) as [Tab, string][];
    const buttons: HTMLButtonElement[] = [];
    // The timeline is built once and kept across tab switches.
    const tlPanel = el("div", "tv-pf-panel is-timeline");
    tlPanel.setAttribute("role", "tabpanel");
    let tlBuilt = false;
    const show = (tab: Tab) => {
      buttons.forEach((b) => {
        const on = b.dataset.tab === tab;
        b.setAttribute("aria-selected", String(on));
        b.tabIndex = on ? 0 : -1;
      });
      tlPanel.hidden = tab !== "timeline";
      panel.hidden = tab === "timeline";
      this.enableZoom(tab === "timeline" && !!this.timeline);
      if (tab === "timeline") {
        if (!tlBuilt) {
          tlBuilt = true;
          this.timelineTab(tlPanel, model, s);
        }
        this.timeline?.redraw();
        return;
      }
      panel.textContent = "";
      panel.scrollTop = 0;
      if (tab === "overview") this.overview(panel, kind, s, model);
      else if (tab === "processes") this.processes(panel, s);
      else if (tab === "ftrace") this.ftrace(panel, s);
      else if (tab === "logs") this.logs(panel, s);
      else this.slices(panel, model);
    };
    this.show = show;
    for (const [id, text] of list) {
      const b = el("button", "tv-pf-tab", text);
      b.type = "button";
      b.dataset.tab = id;
      b.setAttribute("role", "tab");
      b.addEventListener("click", () => show(id));
      buttons.push(b);
      tabs.append(b);
    }
    // Arrow keys move between tabs, as a tablist does.
    tabs.addEventListener("keydown", (e) => {
      const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
      if (i < 0 || (e.key !== "ArrowRight" && e.key !== "ArrowLeft")) return;
      const next = buttons[(i + (e.key === "ArrowRight" ? 1 : buttons.length - 1)) % buttons.length]!;
      next.focus();
      next.click();
      e.preventDefault();
    });
    root.append(tabs, tlPanel, panel);
    show(model.groups.length ? "timeline" : s.logTotal ? "logs" : "overview");
  }

  // --- timeline -----------------------------------------------------------------------------

  private timelineTab(panel: HTMLElement, model: TraceModel, s: TraceSummary): void {
    if (!model.groups.length) {
      panel.append(el("p", "tv-pf-msg", t("trace.emptyTimeline")));
      return;
    }
    const tools = el("div", "tv-pf-tools");
    const search = searchBox(t("trace.search"));
    const prev = button("‹", () => go(-1), t("trace.prevMatch"));
    const next = button("›", () => go(1), t("trace.nextMatch"));
    const count = el("span", "tv-pf-count");
    count.setAttribute("aria-live", "polite");
    const inLogs = button("", () => {
      this.logQuery = search.value.trim();
      this.show?.("logs");
    });
    inLogs.hidden = true;
    const rows = searchBox(t("trace.filterRows"));
    rows.classList.add("rows");
    const expand = button(t("trace.expandAll"), () => this.timeline?.setAllCollapsed(false));
    const collapse = button(t("trace.collapseAll"), () => this.timeline?.setAllCollapsed(true));
    const help = el("div", "tv-pf-help", t("trace.timelineHelp"));
    tools.append(search, prev, next, count, inLogs, rows, expand, collapse, help);
    const host = el("div");
    host.style.cssText = "flex:1 1 auto;min-height:0;display:flex;position:relative";
    const details = el("div", "tv-pf-details", t("trace.selectHint"));
    details.setAttribute("aria-live", "polite");
    panel.append(tools, host, details);
    const tl = new Timeline(
      host,
      model,
      {
        aria: t("trace.timelineAria"),
        max: (value) => t("trace.counterMax", { value }),
        states: STATE_KEYS.map((k) => t(`trace.${k}`)),
        onCpu: (n) => t("trace.onCpu", { n }),
      },
      getLocale(),
      (sel) => this.details(details, model, sel),
    );
    this.timeline = tl;
    tl.onView = () => this.showZoom();
    this.enableZoom(true);
    this.showZoom();

    let matches: Match[] = [];
    let current = -1;
    let ran = "";
    const run = () => {
      const q = search.value.trim().toLowerCase();
      ran = q;
      matches = [];
      current = -1;
      if (!q) {
        tl.setHighlight(null);
        count.textContent = "";
        inLogs.hidden = true;
        return;
      }
      const names = new Set<number>();
      model.names.forEach((n, i) => {
        if (n.toLowerCase().includes(q)) names.add(i);
      });
      outer: for (const g of model.groups) {
        for (const tr of g.tracks) {
          if (tr.kind !== "slices") continue;
          for (let d = 0; d < tr.levels.length; d++) {
            const lv = tr.levels[d]!;
            for (let i = 0; i < lv.name.length; i++) {
              if (!names.has(lv.name[i]!)) continue;
              matches.push({ track: tr, level: d, index: i, ts: lv.ts[i]! });
              if (matches.length >= MATCH_CAP) break outer;
            }
          }
        }
      }
      matches.sort((a, b) => a.ts - b.ts);
      tl.setHighlight(names);
      count.textContent = matches.length ? t("trace.matchOf", { n: 0, total: num(matches.length) }) : t("trace.noMatch");
      const logs = s.logs.reduce((n, l) => n + (l.msg.toLowerCase().includes(q) || l.tag.toLowerCase().includes(q) ? 1 : 0), 0);
      inLogs.hidden = !logs;
      inLogs.textContent = t("trace.logMatches", { n: num(logs) });
    };
    const go = (dir: number) => {
      if (search.value.trim().toLowerCase() !== ran) run();
      if (!matches.length) return;
      current = (current + dir + matches.length) % matches.length;
      const m = matches[current]!;
      tl.reveal({ track: m.track, level: m.level, index: m.index });
      count.textContent = t("trace.matchOf", { n: num(current + 1), total: num(matches.length) });
    };
    let timer = 0;
    search.addEventListener("input", () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(run, 300);
    });
    search.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      window.clearTimeout(timer);
      go(e.shiftKey ? -1 : 1);
    });
    let rowTimer = 0;
    rows.addEventListener("input", () => {
      window.clearTimeout(rowTimer);
      rowTimer = window.setTimeout(() => tl.setFilter(rows.value), 200);
    });
  }

  private details(box: HTMLElement, model: TraceModel, sel: TimelineSelection | null): void {
    box.textContent = "";
    if (!sel) {
      box.textContent = t("trace.selectHint");
      return;
    }
    const dl = el("dl", "tv-pf-facts");
    const fact = (k: string, v: string | undefined) => {
      if (v) dl.append(el("dt", "", k), el("dd", "", v));
    };
    const tl = this.timeline!;
    const proc = (pid: number | undefined) => {
      if (pid === undefined) return undefined;
      const name = model.processes.get(pid)?.name;
      return name ? `${name} ${pid}` : String(pid);
    };
    let arg = -1;
    if (sel.track.kind === "slices" && sel.level < 0) {
      const tr = sel.track;
      const st = tr.states!;
      fact(t("trace.detailState"), tl.selName(sel));
      fact(t("trace.detailStart"), tl.formatTime(st.ts[sel.index]! - model.start));
      fact(t("trace.detailDuration"), tl.formatDuration(st.dur[sel.index]!));
      fact(t("trace.detailThread"), tr.tid !== undefined ? tl.threadName(tr.tid) : tr.label);
      fact(t("trace.detailProcess"), proc(tr.pid));
    } else if (sel.track.kind === "cpu") {
      const tr = sel.track;
      const tid = tr.tid[sel.index]!;
      fact(t("trace.detailThread"), tl.threadName(tid));
      fact(t("trace.detailProcess"), proc(model.threads.get(tid)?.pid));
      fact(t("trace.detailCpu"), String(tr.cpu));
      fact(t("trace.detailStart"), tl.formatTime(tr.ts[sel.index]! - model.start));
      fact(t("trace.detailDuration"), tl.formatDuration(tr.dur[sel.index]!));
    } else {
      const tr = sel.track;
      const lv = tr.levels[sel.level]!;
      fact(t("trace.detailName"), label(model.names[lv.name[sel.index]!] ?? ""));
      fact(t("trace.detailStart"), tl.formatTime(lv.ts[sel.index]! - model.start));
      fact(t("trace.detailDuration"), tl.formatDuration(lv.dur[sel.index]!));
      fact(t("trace.detailThread"), tr.tid !== undefined ? tl.threadName(tr.tid) : tr.label);
      fact(t("trace.detailProcess"), proc(tr.pid));
      arg = lv.arg[sel.index]!;
    }
    box.append(dl);
    const flows = tl.flows();
    if (flows.length) {
      // Each end of a flow is a button that goes to the slice at the other end.
      box.append(el("h3", "", t("trace.detailFlows", { n: num(flows.length) })));
      const list = el("div", "tv-pf-flows");
      const name = (r: SliceRef) => label(model.names[r.track.levels[r.level]!.name[r.index]!] ?? "");
      const where = (r: SliceRef) => (r.track.tid !== undefined ? tl.threadName(r.track.tid) : r.track.label);
      for (const f of flows.slice(0, 40)) {
        const incoming = f.to.track === sel.track && f.to.level === sel.level && f.to.index === sel.index;
        const other = incoming ? f.from : f.to;
        const text = t(incoming ? "trace.flowFrom" : "trace.flowTo", { name: name(other), thread: where(other) });
        list.append(button(text, () => tl.reveal(other), text));
      }
      box.append(list);
      if (flows.length > 40) box.append(el("p", "tv-pf-hint", t("trace.shownOf", { shown: num(40), total: num(flows.length) })));
    }
    if (arg >= 0 && model.args[arg]) {
      box.append(el("h3", "", t("trace.detailArgs")), el("pre", "", model.args[arg]));
    }
  }

  // --- zoom ---------------------------------------------------------------------------------

  private enableZoom(on: boolean): void {
    this.zoomOn = on;
    this.showZoom();
  }

  /** The host's controls follow the view, whatever moved it (wheel, pinch, keys, a match). */
  private showZoom(): void {
    this.onZoom(this.getZoom());
  }

  getZoom(): ZoomState {
    const tl = this.timeline;
    return { level: tl ? tl.zoomLevel() : 1, max: tl ? tl.maxZoom() : 1, enabled: this.zoomOn && !!tl };
  }

  setZoom(level: number): void {
    this.timeline?.setZoomLevel(level);
  }

  // --- other tabs ---------------------------------------------------------------------------

  private notes(s: TraceSummary): HTMLElement | null {
    const lines: string[] = [];
    if (s.stoppedAt !== null) lines.push(t("trace.stopped", { at: num(s.stoppedAt) }));
    if (s.lostBundles) lines.push(t("trace.lost", { n: num(s.lostBundles) }));
    if (s.zstdPackets) lines.push(t("trace.zstd", { n: num(s.zstdPackets) }));
    if (s.badCompressed) lines.push(t("trace.badCompressed", { n: num(s.badCompressed) }));
    // Which files of an archive were read: information, not a warning.
    const info: string[] = [];
    if (this.files) {
      const read = this.files.filter((f) => f.kind).map((f) => f.name);
      const left = this.files.filter((f) => !f.kind).map((f) => f.name);
      if (read.length) info.push(t("trace.archiveRead", { list: read.join(", ") }));
      if (left.length) info.push(t("trace.archiveSkipped", { list: left.join(", ") }));
    }
    if (!lines.length && !info.length) return null;
    const box = el("div", "tv-pf-notes");
    for (const l of lines) box.append(el("p", "", l));
    for (const l of info) box.append(el("p", "info", l));
    return box;
  }

  /** A two-column count table with a bar, biggest first. */
  private counts(parent: HTMLElement, title: string, rows: [string, number][], cap = 500): void {
    rows.sort((a, b) => b[1] - a[1]);
    const table = el("table");
    const head = el("tr");
    head.append(el("th", "", title), el("th", "num", t("trace.count")), el("th"));
    table.append(head);
    const max = rows[0]?.[1] ?? 1;
    for (const [name, n] of rows.slice(0, cap)) {
      const tr = el("tr");
      const bar = el("td", "bar");
      const span = el("span");
      span.style.width = `${Math.max(1, (n / max) * 100)}%`;
      bar.append(span);
      tr.append(el("td", "", label(name)), el("td", "num", num(n)), bar);
      table.append(tr);
    }
    parent.append(table);
    if (rows.length > cap) parent.append(el("p", "tv-pf-hint", t("trace.shownOf", { shown: num(cap), total: num(rows.length) })));
  }

  private overview(panel: HTMLElement, kind: Kind, s: TraceSummary, model: TraceModel): void {
    const dl = el("dl", "tv-pf-facts");
    const fact = (k: string, v: string | undefined) => {
      if (v) dl.append(el("dt", "", k), el("dd", "", v));
    };
    fact(t("trace.formatLabel"), t(`trace.${FORMAT_KEYS[kind]}`));
    if (!this.stats?.facts.some((f) => f.key === "straceNoTime") && s.firstTs !== null && s.lastTs !== null && s.lastTs > s.firstTs) fact(t("trace.duration"), duration(s.lastTs - s.firstTs));
    if (s.wallStartMs !== null) {
      fact(t("trace.start"), new Date(s.wallStartMs).toLocaleString(getLocale(), { dateStyle: "medium", timeStyle: "medium" }));
    }
    if (s.packets) fact(t("trace.packets"), num(s.packets));
    if (model.sliceCount || kind !== "logcat") fact(t("trace.slices"), num(model.sliceCount));
    if (model.schedCount) fact(t("trace.schedSlices"), num(model.schedCount));
    fact(t("trace.size"), size(s.bytes));
    const sys = s.system;
    if (sys) {
      fact(t("trace.device"), [sys.manufacturer, sys.soc].filter(Boolean).join(" · ") || undefined);
      fact(t("trace.build"), sys.fingerprint);
      fact(t("trace.sdk"), sys.sdk ? String(sys.sdk) : undefined);
      fact(t("trace.kernel"), sys.kernel);
      fact(t("trace.cpus"), sys.cpus ? String(sys.cpus) : undefined);
    }
    const hints: string[] = [];
    for (const f of this.stats?.facts ?? []) {
      if (f.value === "") hints.push(t(`trace.${f.key}`));
      else fact(t(`trace.${f.key}`), this.statValue(f.value, f.kind));
    }
    panel.append(dl);
    for (const h of hints) panel.append(el("p", "tv-pf-hint", h));
    if (this.files) {
      panel.append(el("h3", "", t("trace.archiveFiles")));
      const table = el("table");
      const head = el("tr");
      head.append(el("th", "", t("trace.archiveFile")), el("th", "", t("trace.archiveReadAs")));
      table.append(head);
      for (const f of this.files) {
        const tr = el("tr");
        tr.append(el("td", "wrap", f.name), el("td", "", f.kind ? t(`trace.${FORMAT_KEYS[f.kind]}`) : t("trace.archiveNotTrace")));
        table.append(tr);
      }
      panel.append(table);
    }
    for (const tb of this.stats?.tables ?? []) {
      if (!tb.rows.length) continue;
      panel.append(el("h3", "", t(`trace.${tb.title}`)));
      this.statTable(panel, tb.cols, tb.rows, tb.bar);
    }
    if (s.packetTypes.size) {
      panel.append(el("h3", "", t("trace.dataTypes")));
      this.counts(panel, t("trace.dataType"), [...s.packetTypes]);
    }
  }

  private statValue(v: string | number, kind: StatKind = "text"): string {
    if (typeof v === "string") return v;
    if (kind === "dur") return duration(v);
    if (kind === "pct") return unit(v, "percent", 1);
    return num(v);
  }

  /** A table of format figures; `bar` names the column drawn as a bar. */
  private statTable(parent: HTMLElement, cols: { key: string; kind: StatKind }[], rows: (string | number)[][], bar?: number): void {
    const table = el("table");
    const head = el("tr");
    for (const c of cols) head.append(el("th", c.kind === "text" ? "" : "num", t(`trace.${c.key}`)));
    if (bar !== undefined) head.append(el("th", "bar"));
    table.append(head);
    const max = bar !== undefined ? Math.max(1, ...rows.map((r) => Number(r[bar]) || 0)) : 1;
    for (const r of rows) {
      const tr = el("tr");
      cols.forEach((c, i) => tr.append(el("td", c.kind === "text" ? (i === 0 ? "wrap" : "") : "num", c.kind === "text" ? label(String(r[i] ?? "")) : this.statValue(r[i] ?? 0, c.kind))));
      if (bar !== undefined) {
        const td = el("td", "bar");
        const span = el("span");
        span.style.width = `${Math.max(1, ((Number(r[bar]) || 0) / max) * 100)}%`;
        td.append(span);
        tr.append(td);
      }
      table.append(tr);
    }
    parent.append(table);
  }

  private processes(panel: HTMLElement, s: TraceSummary): void {
    if (!s.processes.size && !s.threads.size) {
      panel.append(el("p", "tv-pf-empty", t("trace.noProcesses")));
      return;
    }
    const threadsOf = new Map<number, string[]>();
    for (const th of s.threads.values()) {
      if (th.pid === undefined) continue;
      let l = threadsOf.get(th.pid);
      if (!l) threadsOf.set(th.pid, (l = []));
      l.push(th.name ? `${th.tid} ${th.name}` : String(th.tid));
    }
    // Threads whose process was never described still deserve a row.
    for (const pid of threadsOf.keys()) if (!s.processes.has(pid)) s.processes.set(pid, { pid });
    const all = [...s.processes.values()].sort((a, b) => a.pid - b.pid);
    const tools = el("div", "tv-pf-tools");
    const input = searchBox(t("trace.filterProcesses"));
    const count = el("span", "tv-pf-count");
    tools.append(input, count);
    const host = el("div");
    panel.append(tools, host);
    const draw = () => {
      const q = input.value.trim().toLowerCase();
      const rows = q
        ? all.filter((p) => String(p.pid) === q || `${p.name ?? ""} ${p.cmdline ?? ""}`.toLowerCase().includes(q))
        : all;
      count.textContent = rows.length > ROW_CAP ? t("trace.shownOf", { shown: num(ROW_CAP), total: num(rows.length) }) : num(rows.length);
      const table = el("table");
      const head = el("tr");
      head.append(
        el("th", "num", t("trace.pid")),
        el("th", "", t("trace.name")),
        el("th", "num", t("trace.ppid")),
        el("th", "num", t("trace.threads")),
        el("th", "num", t("trace.rss")),
        el("th", "", t("trace.cmdline")),
      );
      table.append(head);
      for (const p of rows.slice(0, ROW_CAP)) {
        const tr = el("tr");
        const threads = threadsOf.get(p.pid) ?? [];
        const tdThreads = el("td", "num", threads.length ? num(threads.length) : "");
        if (threads.length) tdThreads.title = threads.slice(0, 40).join("\n") + (threads.length > 40 ? "\n…" : "");
        tr.append(
          el("td", "num", String(p.pid)),
          el("td", "", p.name ?? ""),
          el("td", "num", p.ppid !== undefined ? String(p.ppid) : ""),
          tdThreads,
          el("td", "num", p.rssKb !== undefined ? size(p.rssKb * 1024) : ""),
          el("td", "wrap", p.cmdline ?? ""),
        );
        table.append(tr);
      }
      host.replaceChildren(table);
    };
    input.addEventListener("input", draw);
    draw();
  }

  private ftrace(panel: HTMLElement, s: TraceSummary): void {
    if (!s.ftraceTotal) {
      panel.append(el("p", "tv-pf-empty", t("trace.noFtrace")));
      return;
    }
    if (s.cpus.size) panel.append(el("p", "tv-pf-hint", t("trace.cpusSeen", { n: num(s.cpus.size) })));
    this.counts(panel, t("trace.event"), [...s.ftrace]);
  }

  private slices(panel: HTMLElement, model: TraceModel): void {
    if (!model.sliceCount) {
      panel.append(el("p", "tv-pf-empty", t("trace.noSlices")));
      return;
    }
    panel.append(el("p", "tv-pf-hint", t("trace.slicesHint")));
    const rows: [string, number][] = [];
    model.nameCount.forEach((n, i) => {
      if (n) rows.push([model.names[i]!, n]);
    });
    this.counts(panel, t("trace.name"), rows);
  }

  private logs(panel: HTMLElement, s: TraceSummary): void {
    if (!s.logTotal) {
      panel.append(el("p", "tv-pf-empty", t("trace.noLogs")));
      return;
    }
    if (s.logTotal > LOG_CAP) panel.append(el("p", "tv-pf-hint", t("trace.logCapped", { n: num(LOG_CAP), total: num(s.logTotal) })));
    const origin = s.firstTs ?? 0;
    const tools = el("div", "tv-pf-tools");
    const input = searchBox(t("trace.filterLogs"));
    input.value = this.logQuery;
    const tag = searchBox(t("trace.filterTag"));
    tag.classList.add("narrow");
    const pid = searchBox(t("trace.filterPid"));
    pid.classList.add("narrow");
    pid.inputMode = "numeric";
    const level = el("select");
    level.setAttribute("aria-label", t("trace.minLevel"));
    const levels: [number, string][] = [
      [0, t("trace.levelAll")],
      [3, "D+"],
      [4, "I+"],
      [5, "W+"],
      [6, "E+"],
    ];
    for (const [v, text] of levels) {
      const o = el("option", "", text);
      o.value = String(v);
      level.append(o);
    }
    const count = el("span", "tv-pf-count");
    tools.append(input, tag, pid, level, count);
    const host = el("div");
    panel.append(tools, host);
    const relFmt = new Intl.NumberFormat(getLocale(), { minimumFractionDigits: 3, maximumFractionDigits: 3 });
    const row = (l: LogEntry): HTMLTableRowElement => {
      const p = PRIO[l.prio] ?? "";
      const tr = el("tr", p ? `p-${p}` : undefined);
      tr.append(
        el("td", "num", l.ts ? relFmt.format((l.ts - origin) / 1e9) : ""),
        el("td", "num", String(l.pid)),
        el("td", "num", String(l.tid)),
        el("td", "", p),
        el("td", "", l.tag),
        el("td", "wrap", l.msg),
      );
      return tr;
    };
    let pending = 0;
    const draw = () => {
      const q = input.value.trim().toLowerCase();
      const tq = tag.value.trim().toLowerCase();
      const pq = pid.value.trim() ? Number(pid.value.trim()) : -1;
      const min = Number(level.value);
      const out: LogEntry[] = [];
      let total = 0;
      for (const l of s.logs) {
        if (min && l.prio < min) continue;
        if (pq >= 0 && l.pid !== pq && l.tid !== pq) continue;
        if (tq && !l.tag.toLowerCase().includes(tq)) continue;
        if (q && !l.tag.toLowerCase().includes(q) && !l.msg.toLowerCase().includes(q)) continue;
        total++;
        if (out.length < ROW_CAP) out.push(l);
      }
      count.textContent = total > ROW_CAP ? t("trace.shownOf", { shown: num(ROW_CAP), total: num(total) }) : num(total);
      const table = el("table");
      const head = el("tr");
      head.append(
        el("th", "num", t("trace.time")),
        el("th", "num", t("trace.pid")),
        el("th", "num", t("trace.tid")),
        el("th", "", t("trace.level")),
        el("th", "", t("trace.tag")),
        el("th", "", t("trace.message")),
      );
      table.append(head, ...out.map(row));
      host.replaceChildren(table);
    };
    for (const i of [input, tag, pid]) {
      i.addEventListener("input", () => {
        window.clearTimeout(pending);
        pending = window.setTimeout(draw, 120);
      });
    }
    level.addEventListener("change", draw);
    draw();
  }

  focus(): void {
    this.timeline?.focus();
  }

  destroy(): void {
    this.timeline?.dispose();
    this.timeline = null;
  }
}
