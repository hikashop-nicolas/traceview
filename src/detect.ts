// Content sniffers a host can route files with: cheap, synchronous, no viewer code.
import { looksLikePerfetto, PERFETTO_SCAN } from "./perfetto-detect.js";
import { ctraceStart, isFxt } from "./trace-detect.js";
import { textKind, type TraceKind } from "./trace-kind.js";
import { gunzipHead, sniffProfileBytes } from "./sniff-profile.js";
import { textProfileKind, type ProfileKind } from "./profile-detect.js";

export type ViewKind = "trace" | "profile";

export type Detected = { view: "trace"; kind: TraceKind } | { view: "profile"; kind: ProfileKind };

/** What a text file is: a trace (timeline) or a CPU profile (flame graph), or null. */
export function detectText(text: string): Detected | null {
  const head = text.slice(0, 8192);
  const prof = textProfileKind(head);
  if (prof === "speedscope" || prof === "cpuprofile" || prof === "gecko") return { view: "profile", kind: prof };
  const trace = textKind(head);
  if (trace) return { view: "trace", kind: trace };
  if (prof === "perfscript" || prof === "collapsed") return { view: "profile", kind: prof };
  return null;
}

/**
 * What a file is from its bytes: binary traces and profiles by their content, text ones by
 * their text. Archives are left out: `isTraceArchive` tells a bundle of traces apart.
 */
export function detect(bytes: Uint8Array, _name = ""): Detected | null {
  if (isFxt(bytes)) return { view: "trace", kind: "fuchsia" };
  if (ctraceStart(bytes) >= 0) return { view: "trace", kind: "ctrace" };
  if (looksLikePerfetto(bytes.subarray(0, PERFETTO_SCAN), bytes.length <= PERFETTO_SCAN)) return { view: "trace", kind: "perfetto" };
  const prof = sniffProfileBytes(bytes);
  if (prof) return { view: "profile", kind: prof };
  // A gzipped text file (perf.txt.gz, a .log.gz) is told by its first unpacked bytes.
  const head = bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipHead(bytes, 8192) : bytes.subarray(0, 8192);
  if (!head || head.includes(0)) return null;
  return detectText(new TextDecoder().decode(head));
}
