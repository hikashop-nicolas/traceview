// Tiny sample files made on the spot, one per family, so "try a sample" needs no third-party trace.
import { strToU8, zipSync } from "fflate";
import { sampleTrace } from "../fixtures/perfetto-trace";
import { pprofBytes } from "../fixtures/profile";

export interface Sample {
  label: string;
  name: string;
  bytes?: Uint8Array;
  text?: string;
}

// A fixed pseudo-random sequence, so every sample looks the same each time.
function rng(seed: number): () => number {
  let x = seed >>> 0;
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x / 2 ** 32;
  };
}

function chromeJson(): string {
  const r = rng(7);
  const events: object[] = [
    { name: "process_name", ph: "M", pid: 1, args: { name: "Renderer" } },
    { name: "thread_name", ph: "M", pid: 1, tid: 1, args: { name: "CrRendererMain" } },
    { name: "thread_name", ph: "M", pid: 1, tid: 2, args: { name: "Compositor" } },
  ];
  let ts = 0;
  for (let f = 0; f < 40; f++) {
    const frame = 8000 + Math.round(r() * 6000);
    events.push({ name: "BeginFrame", ph: "X", pid: 1, tid: 1, ts, dur: frame });
    let at = ts + 200;
    for (const step of ["Animate", "Layout", "Paint"]) {
      const d = Math.round(frame * (0.15 + r() * 0.15));
      events.push({ name: step, ph: "X", pid: 1, tid: 1, ts: at, dur: d });
      if (step === "Layout") events.push({ name: "RecalcStyle", ph: "X", pid: 1, tid: 1, ts: at + 50, dur: Math.round(d / 2) });
      at += d + 100;
    }
    events.push({ name: "Commit", ph: "X", pid: 1, tid: 2, ts: at, dur: 1500, id: f, bind_id: f });
    events.push({ name: "JSHeap", ph: "C", pid: 1, ts, args: { MB: Math.round(40 + r() * 20) } });
    ts += 16667;
  }
  return JSON.stringify({ traceEvents: events, displayTimeUnit: "ms" });
}

function systrace(): string {
  const lines = ["# tracer: nop", "#"];
  let t = 100;
  for (let i = 0; i < 30; i++) {
    const s = (t / 1000).toFixed(6);
    lines.push(`  surfaceflinger-500   (  500) [000] ...1  ${s}: tracing_mark_write: B|500|onMessageReceived`);
    lines.push(`  surfaceflinger-500   (  500) [000] ...1  ${((t + 4) / 1000).toFixed(6)}: tracing_mark_write: E|500`);
    lines.push(`          <idle>-0     (-----) [001] d..2  ${((t + 1) / 1000).toFixed(6)}: sched_switch: prev_comm=swapper/1 prev_pid=0 prev_prio=120 prev_state=R ==> next_comm=RenderThread next_pid=812 next_prio=110`);
    lines.push(`    RenderThread-812   (  800) [001] d..2  ${((t + 7) / 1000).toFixed(6)}: sched_switch: prev_comm=RenderThread prev_pid=812 prev_prio=110 prev_state=S ==> next_comm=swapper/1 next_pid=0 next_prio=120`);
    t += 16;
  }
  return lines.join("\n") + "\n";
}

function ninja(): string {
  const r = rng(3);
  const lines = ["# ninja log v5"];
  const busy = [0, 0, 0, 0];
  for (let i = 0; i < 60; i++) {
    const w = busy.indexOf(Math.min(...busy));
    const start = busy[w]!;
    const end = start + 200 + Math.round(r() * 2500);
    busy[w] = end;
    const name = i % 10 === 9 ? `lib/libpart${i}.a` : `obj/src/file${i}.o`;
    lines.push(`${start}\t${end}\t0\t${name}\t${(i * 2654435761 >>> 0).toString(16)}`);
  }
  return lines.join("\n") + "\n";
}

function strace(): string {
  const out: string[] = [];
  let t = 36000;
  const call = (pid: number, text: string, dur: number) => {
    const s = `10:00:${(t / 1000).toFixed(6).padStart(9, "0")}`;
    out.push(`${pid}  ${s} ${text} <${(dur / 1000).toFixed(6)}>`);
    t += dur + 0.4;
  };
  call(4200, 'execve("/usr/bin/demo", ["demo"], 0x7ffd /* 20 vars */) = 0', 0.6);
  for (let i = 0; i < 12; i++) {
    call(4200, `openat(AT_FDCWD, "/etc/conf${i}", O_RDONLY) = 3`, 0.02);
    call(4200, 'read(3, "data", 4096) = 4', 0.01);
    call(4201, "futex(0x55d0, FUTEX_WAIT_PRIVATE, 0, NULL) = 0", 1.5);
    call(4200, "close(3) = 0", 0.005);
  }
  out.push("4200  10:00:36.200000 +++ exited with 0 +++");
  return out.join("\n") + "\n";
}

function logcat(): string {
  const tags = ["ActivityManager", "WindowManager", "Choreographer", "OpenGLRenderer"];
  const prios = ["I", "D", "W", "E"];
  const out = ["--------- beginning of main"];
  for (let i = 0; i < 40; i++) {
    const ms = String(100 + i * 23).padStart(3, "0").slice(-3);
    const sec = String(10 + Math.floor(i / 4)).padStart(2, "0");
    out.push(`11-27 09:21:${sec}.${ms}  ${1000 + (i % 3)}  ${1000 + (i % 5)} ${prios[i % 4]} ${tags[i % 4]}: message number ${i}`);
  }
  return out.join("\n") + "\n";
}

function collapsed(): string {
  const r = rng(11);
  const leaves = ["parse", "tokenize", "hash", "alloc", "memcpy", "write"];
  const out: string[] = [];
  for (const mid of ["load", "render", "save"]) {
    for (const leaf of leaves) if (r() > 0.3) out.push(`main;run;${mid};${leaf} ${Math.round(5 + r() * 120)}`);
  }
  return out.join("\n") + "\n";
}

function pprof(): Uint8Array {
  const functions = ["main", "serve", "handle", "decode", "encode", "gc", "read"];
  const r = rng(5);
  const samples = [];
  for (let i = 0; i < 80; i++) {
    const depth = 2 + Math.floor(r() * 3);
    const locs = [1];
    for (let d = 1; d < depth; d++) locs.unshift(2 + Math.floor(r() * 6));
    samples.push({ locs, values: [1, Math.round(1e6 + r() * 9e6)] });
  }
  return pprofBytes({ types: [["samples", "count"], ["cpu", "nanoseconds"]], functions, samples });
}

export const SAMPLES: Sample[] = [
  { label: "Perfetto", name: "sample.pftrace", bytes: sampleTrace() },
  { label: "Chrome JSON", name: "sample.json", text: chromeJson() },
  { label: "systrace", name: "sample.systrace", text: systrace() },
  { label: "ninja", name: ".ninja_log", text: ninja() },
  { label: "strace", name: "sample.strace", text: strace() },
  { label: "logcat", name: "sample.logcat", text: logcat() },
  { label: "Archive", name: "bugreport.zip", bytes: zipSync({ "trace.systrace": strToU8(systrace()), "app.logcat": strToU8(logcat()) }) },
  { label: "pprof", name: "cpu.pprof", bytes: pprof() },
  { label: "Collapsed stacks", name: "stacks.folded", text: collapsed() },
];
