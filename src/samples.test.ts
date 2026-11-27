// Runs the readers over real files in the TRACEVIEW_SAMPLES folders (never committed; CI skips
// it). TRACEVIEW_SAMPLES_OUT saves the summaries as JSON, to compare two versions of the readers.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { gunzipSync } from "fflate";
import { isArchive } from "./archive.js";
import { loadArchiveBlob, loadBytes, loadText, type LoadedTrace } from "./trace-load.js";
import { bytesKind, textKind } from "./trace-kind.js";
import { sniffProfileBytes } from "./sniff-profile.js";
import { textProfileKind, type ProfileKind } from "./profile-detect.js";
import { readProfile } from "./parse-run.js";
import type { Profile } from "./profile-model.js";

const dirs = (process.env.TRACEVIEW_SAMPLES ?? "").split(path.delimiter).filter(Boolean);

const r = (n: number | null | undefined) => (n == null ? n : Math.round(n));

function traceSum(t: LoadedTrace) {
  const m = t.model, s = t.summary;
  let durSum = 0, tracks = 0;
  for (const g of m.groups) for (const tr of g.tracks) {
    tracks++;
    if (tr.kind === "slices") for (const lv of tr.levels) for (let i = 0; i < lv.dur.length; i++) durSum += lv.dur[i];
    if (tr.kind === "cpu") for (let i = 0; i < tr.dur.length; i++) durSum += tr.dur[i];
  }
  return {
    kind: t.kind, packets: s.packets, slices: m.sliceCount, sched: m.schedCount, groups: m.groups.length, tracks,
    names: m.names.length, flows: m.flows.length, start: r(m.start), end: r(m.end), firstTs: r(s.firstTs), lastTs: r(s.lastTs),
    logs: s.logTotal, ftrace: s.ftraceTotal, procs: s.processes.size, threads: s.threads.size, stoppedAt: s.stoppedAt,
    durSum: r(durSum), stats: t.stats ? t.stats.facts.length : null, files: t.files?.map((f) => `${f.name}:${f.kind}`),
  };
}

function profSum(p: Profile) {
  let sum = 0;
  const v = p.values[p.defaultValue];
  if (v) for (let i = 0; i < v.length; i++) sum += v[i];
  return { samples: p.sampleStack.length, frames: p.frames.length, stacks: p.stackParent.length, threads: p.threads.length,
    values: p.valueTypes.map((x) => `${x.type}/${x.unit}`).join(","), sum: Math.round(sum), markers: p.markers.length,
    notes: p.notes.join("|"), duration: r(p.duration) };
}

async function summarize(name: string, raw: Uint8Array): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  let bytes = raw;
  // A gzip that is not a profile or a tarball is unpacked first, as Omnitext does with .gz.
  if (raw[0] === 0x1f && raw[1] === 0x8b && !sniffProfileBytes(raw) && !/\.(tar\.gz|tgz)$/.test(name)) {
    try { bytes = gunzipSync(raw); out.gunzipped = true; } catch { /* keep */ }
  }
  try {
    if (isArchive(bytes, name)) out.trace = traceSum(await loadArchiveBlob(new Blob([bytes as BlobPart]), name));
    else if (bytesKind(bytes, true)) out.trace = traceSum(await loadBytes(bytes));
    else {
      const text = new TextDecoder().decode(bytes);
      if (!text.slice(0, 8192).includes("\u0000") && textKind(text)) out.trace = traceSum(await loadText(text));
    }
  } catch (e) { out.traceError = String((e as Error).message); }
  try {
    const pk = sniffProfileBytes(bytes);
    if (pk) out.profile = { kind: pk, ...profSum(readProfile(pk, { bytes })) };
    else {
      const text = new TextDecoder().decode(bytes);
      const tk = text.slice(0, 8192).includes("\u0000") ? null : textProfileKind(text);
      if (tk) out.profile = { kind: tk, ...profSum(readProfile(tk as ProfileKind, { text })) };
    }
  } catch (e) { out.profileError = String((e as Error).message); }
  return out;
}

describe.skipIf(!dirs.length)("real sample files", () => {
  it("reads every file", async () => {
    const out: Record<string, unknown> = {};
    for (const dir of dirs) {
      for (const f of fs.readdirSync(dir).sort()) {
        const p = path.join(dir, f);
        if (!fs.statSync(p).isFile()) continue;
        const sum = await summarize(f, new Uint8Array(fs.readFileSync(p)));
        out[p] = sum;
        console.log(f, JSON.stringify(sum));
      }
    }
    expect(Object.keys(out).length).toBeGreaterThan(0);
    if (process.env.TRACEVIEW_SAMPLES_OUT) fs.writeFileSync(process.env.TRACEVIEW_SAMPLES_OUT, JSON.stringify(out, null, 1));
  }, 900_000);
});
