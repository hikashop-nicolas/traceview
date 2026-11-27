// The parse itself, the same in the worker and on the main thread.
import { loadArchiveBlob, loadBytes, loadText, type LoadedTrace } from "./trace-load.js";
import { gunzipSync } from "fflate";
import { isArchive } from "./archive.js";
import { bytesKind, textKind } from "./trace-kind.js";
import { sniffProfileBytes } from "./sniff-profile.js";
import { textProfileKind, type ProfileKind } from "./profile-detect.js";
import type { Profile } from "./profile-model.js";
import { readPprof, readSimpleperf } from "./profile-read-proto.js";
import { readCollapsed, readPerfScript } from "./profile-read-text.js";
import { readChromeTraceProfiles, readCpuProfile, readGecko, readSpeedscope } from "./profile-read-json.js";

export interface ParseInput {
  bytes?: Uint8Array;
  text?: string;
  blob?: Blob;
  name?: string;
}

export interface ParseRequest {
  view: "trace" | "profile";
  input: ParseInput;
  labels?: { ninjaWorker?: string };
}

export interface ProfileResult {
  kind: ProfileKind | null;
  profile: Profile | null;
  size: number;
}

export type ParseResult = { view: "trace"; trace: LoadedTrace } | { view: "profile"; profile: ProfileResult };

async function headOf(input: ParseInput): Promise<Uint8Array | null> {
  if (input.bytes) return input.bytes;
  if (input.blob) return new Uint8Array(await input.blob.slice(0, 512).arrayBuffer());
  return null;
}

async function bytesOf(input: ParseInput): Promise<Uint8Array> {
  if (input.bytes) return input.bytes;
  if (input.blob) return new Uint8Array(await input.blob.arrayBuffer());
  return new TextEncoder().encode(input.text ?? "");
}

const gzipped = (b: Uint8Array): boolean => b[0] === 0x1f && b[1] === 0x8b;

/** A gzipped file's content (a .log.gz, say), or the bytes as they are. */
function gunzipped(b: Uint8Array): Uint8Array {
  if (!gzipped(b)) return b;
  try {
    return gunzipSync(b);
  } catch {
    return b;
  }
}

/** The text of bytes that hold text, or null for binary data. */
function textOf(b: Uint8Array): string | null {
  return b.subarray(0, 8192).includes(0) ? null : new TextDecoder().decode(b);
}

export function readProfile(kind: ProfileKind, input: { bytes?: Uint8Array; text?: string }): Profile {
  if (kind === "pprof") return readPprof(input.bytes!);
  if (kind === "simpleperf") return readSimpleperf(input.bytes!);
  const text = input.text ?? new TextDecoder().decode(input.bytes);
  if (kind === "collapsed") return readCollapsed(text);
  if (kind === "perfscript") return readPerfScript(text);
  if (kind === "gecko") return readGecko(text);
  if (kind === "cpuprofile") return readCpuProfile(text);
  if (kind === "speedscope") return readSpeedscope(text);
  return readChromeTraceProfiles(text);
}

export async function run(req: ParseRequest, onProgress: (percent: number) => void, cancelled?: () => boolean): Promise<ParseResult> {
  const { input } = req;
  if (req.view === "trace") {
    const opts = { onProgress, labels: req.labels, ...(cancelled ? { cancelled } : {}) };
    const head = input.text === undefined ? await headOf(input) : null;
    if (head && isArchive(head, input.name)) {
      // An archive of traces, streamed entry by entry from its Blob.
      const blob = input.blob ?? new Blob([input.bytes as BlobPart]);
      return { view: "trace", trace: await loadArchiveBlob(blob, input.name ?? "", opts) };
    }
    if (input.text !== undefined) return { view: "trace", trace: await loadText(input.text, opts) };
    const bytes = gunzipped(await bytesOf(input));
    // Text formats handed over as bytes are read as text.
    const text = bytesKind(bytes, true) ? null : textOf(bytes);
    if (text !== null && textKind(text)) return { view: "trace", trace: await loadText(text, opts) };
    return { view: "trace", trace: await loadBytes(bytes, opts) };
  }
  let kind: ProfileKind | null;
  let src: { bytes?: Uint8Array; text?: string };
  if (input.text !== undefined) {
    kind = textProfileKind(input.text);
    src = { text: input.text };
  } else {
    let bytes = await bytesOf(input);
    let bin = sniffProfileBytes(bytes);
    if (!bin && gzipped(bytes)) {
      bytes = gunzipped(bytes);
      bin = sniffProfileBytes(bytes);
    }
    const text = bin ? null : textOf(bytes);
    const tk = text !== null ? textProfileKind(text) : null;
    kind = bin ?? tk ?? "pprof";
    src = tk && text !== null ? { text } : { bytes };
  }
  const size = input.text !== undefined ? input.text.length : (input.bytes?.length ?? input.blob?.size ?? 0);
  return { view: "profile", profile: { kind, profile: kind ? readProfile(kind, src) : null, size } };
}
