# traceview

A standalone, framework-agnostic, **client-side** viewer for performance traces and CPU
profiles. Feed it a file and it draws a zoomable timeline (traces) or a flame graph (profiles).
Everything runs on the user's machine, nothing is uploaded.

**[Try the demo](https://hikashop-nicolas.github.io/traceview/)**: drop a file or pick a sample.

![Trace timeline](docs/trace.webp)
![Profile flame graph](docs/profile-light.webp)

Used in production by **[Omnitext](https://hikashop-nicolas.github.io/omnitext/)**, a free
browser editor for practically any file, to open traces and profiles.

## What it reads

Traces, on one timeline with thread state strips, CPU rows, counters, flow arrows, search,
row filters and a details pane, plus Overview, Processes, Kernel events, Logcat and Slices tabs:

- **Perfetto** protobuf traces (`.pftrace`, `.perfetto-trace`), zstd and deflate packets included
- **Chrome / Catapult JSON** traces (`traceEvents`, or a bare array of events)
- **systrace** and **ftrace** text, systrace HTML pages, trace-cmd report output
- **compressed systrace** (`atrace -z`, `.ctrace`)
- **Fuchsia FXT**
- **ninja** build logs (`.ninja_log`), packed onto workers
- **strace** output (`-f`, `-tt`, `-ttt`, `-T`)
- **logcat** (`threadtime`, `time` and `brief`)
- **zip, tar and .tar.gz archives** of any of these, merged on one timeline (logcat lined up
  with the trace's clock)

CPU profiles, as a flame graph (or icicle, inverted), a call tree, a function table with callers,
a time strip to select a range, and markers:

- **pprof** (Go and the many tools writing it), gzipped or not
- **simpleperf** report-sample protobuf (Android)
- **perf script** and simpleperf text output
- **collapsed / folded stacks** (Brendan Gregg's `a;b;c 12`)
- **Firefox Profiler** (Gecko) JSON, from Firefox or samply
- **V8 / Chrome `.cpuprofile`**, and the CPU profile inside a Chrome trace
- **speedscope** JSON

Large files are parsed in a Web Worker (a module worker, bundled by Vite), so the page stays
responsive; without workers it falls back to the main thread.

## Usage

```ts
import { open } from "traceview";

const view = open(
  document.getElementById("viewer")!, // give it a height
  { bytes: myUint8Array, name: "trace.pftrace" }, // or { text }, or { blob }
);

await view.ready;
view.destroy();
```

`open(container, input, options)` returns a handle at once and reads the file in the background.
The input is `bytes`, `text` (for text formats the host already decoded) or a `Blob`, plus the
file `name` (it tells a `.tar.gz` from a bare `.gz`).

Options:

| Option | |
|---|---|
| `view` | `"trace"` or `"profile"`; detected from the content when left out |
| `locale` | UI language as a BCP 47 tag (`"fr"`, `"pt-BR"`); the browser's when left out |
| `theme` | `"light"`, `"dark"` or `"auto"` (the default, which follows the OS) |
| `worker` | parse in a Web Worker when possible (default `true`) |
| `onZoom(z)` | called whenever the zoom changes, to drive the host's own slider |
| `onProgress(percent)` | reading progress (traces) |
| `onLoad({ inWorker, ms })`, `onError(error)` | the file is drawn, or could not be read |

The handle: `ready`, `getZoom()` (`{ level, max, enabled }`), `setZoom(level)` (1 shows
everything, `max` is the deepest), `fit()`, `onZoom(cb)` (returns an unsubscribe function),
`setLocale(tag)`, `setTheme(theme)`, `focus()` and `destroy()`. The views have no zoom slider of
their own: wheel, pinch, keys and clicks zoom them, and a host binds its own control to the zoom
API. A slider that feels right is exponential:
`setZoom(Math.pow(z.max, sliderValue / steps))`.

The interface ships English, French, German, Spanish, Portuguese, Russian, Chinese, Japanese,
Italian, Polish, Korean, Turkish, Dutch, Swedish, Norwegian Bokmål, Danish, Ukrainian, Czech, Slovak, Bulgarian, Serbian, Croatian, Hungarian, Romanian, Greek, Finnish, Vietnamese, Indonesian, Hebrew, Arabic, Persian and Traditional Chinese.

### Theming

Set any of these CSS custom properties on an ancestor of the container: `--tv-canvas`,
`--tv-chrome`, `--tv-bg`, `--tv-surface`, `--tv-border`, `--tv-text`, `--tv-muted`,
`--tv-accent`, `--tv-warn`, `--tv-error`, `--tv-shadow`. Without them the light or dark defaults
apply. Pass `theme` (or call `setTheme`) so the canvas colours follow the host's light or dark mode.

### Routing files

The detectors are cheap and synchronous, and live in the main entry without the viewers:

- `detect(bytes, name?)` and `detectText(text)` return `{ view, kind }` or `null`
- `isTraceArchive(blob, name)` tells a zip or tar of traces from any other archive
- the single checks: `looksLikePerfetto`, `looksLikeChromeTrace`, `looksLikeSystrace`, `isFxt`,
  `ctraceStart`, `looksLikeNinjaLog`, `looksLikeStrace`, `logcatFormat`, `looksLikePprof`,
  `looksLikeSimpleperf`, `looksLikePerfScript`, `looksLikeCollapsed`, `looksLikeGeckoProfile`,
  `looksLikeCpuProfile`, `looksLikeSpeedscope`, `sniffProfileBytes`, `textProfileKind`, `textKind`,
  `bytesKind`

### Readers on their own

`traceview/readers` exports the readers without the views. Each takes bytes or text and returns
plain, structured-cloneable data: `loadBytes`, `loadText`, `loadArchiveBlob` (a `LoadedTrace`
with the timeline model and a summary), `parseTrace`, `readChromeTrace`, `readSystrace`,
`readPprof`, `readSimpleperf`, `readPerfScript`, `readCollapsed`, `readGecko`, `readCpuProfile`,
`readSpeedscope`, `readChromeTraceProfiles` (a `Profile`), and `callTree`, `stackWeights`,
`frameTotals` to aggregate one.

## Development

```
npm install
npm test
npm run typecheck
npm run dev      # demo page with generated samples
```

The samples in the demo and the test fixtures are generated: no third-party trace is committed.
To check the readers against real files, put them in folders and run
`TRACEVIEW_SAMPLES=/one/folder:/another npm run samples`; add `TRACEVIEW_SAMPLES_OUT=out.json` to
save the summaries and compare two versions. The demo also opens files copied to `demo/local/`
with `?url=local/name.pftrace`. Neither folder is committed.

## License

MIT
