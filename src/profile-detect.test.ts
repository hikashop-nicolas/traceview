import { describe, expect, it } from "vitest";
import { gzipSync } from "fflate";
import { looksLikeCollapsed, looksLikeCpuProfile, looksLikeGeckoProfile, looksLikePerfScript, looksLikeSpeedscope, textProfileKind } from "./profile-detect.js";
import { looksLikePprof, looksLikeSimpleperf, sniffProfileBytes } from "./sniff-profile.js";
import { looksLikeChromeTrace } from "./trace-detect.js";
import { detect, detectText } from "./detect.js";
import { pprofBytes, simpleperfBytes, spMeta } from "../fixtures/profile";
import { sampleTrace } from "../fixtures/perfetto-trace";

const PERF = "app 100/101 [002] 5000.000100: 250000 cpu-clock:u: \n\t    7f00 leaf+0x10 (/usr/lib/libfoo.so)\n\t    7f10 main (/usr/bin/app)\n\n";

const view = (text: string): string | undefined => {
  const d = detectText(text);
  return d ? `${d.view}:${d.kind}` : undefined;
};

describe("text profile detection", () => {
  it("recognises collapsed stacks, strictly", () => {
    expect(looksLikeCollapsed("main;foo;bar 100\nmain;foo;baz 50\nmain;qux 75\n")).toBe(true);
    expect(looksLikeCollapsed("# comment\nmain;compute 1000\n\nmain;process;work 500\n")).toBe(true);
    // A sample cut mid-line still counts.
    expect(looksLikeCollapsed("a;b 1\na;c 2\na;d 3")).toBe(true);
    // Not collapsed stacks: prose, CSV, one line, numbers without stacks, a stray line in a short file.
    expect(looksLikeCollapsed("Hello world 2\nThis is text 3\n")).toBe(false);
    expect(looksLikeCollapsed("name;age;city\nBob;42;Paris\n")).toBe(false);
    expect(looksLikeCollapsed("a;b 1\n")).toBe(false);
    expect(looksLikeCollapsed("item 1\nitem 2\nother;x 3\n")).toBe(false);
    expect(looksLikeCollapsed("a;b 1\nsomething else\n")).toBe(false);
    expect(looksLikeCollapsed("a;b\t1\na;c\t2\n")).toBe(false);
  });

  it("recognises perf script output, with and without callchains", () => {
    expect(looksLikePerfScript(PERF)).toBe(true);
    expect(looksLikePerfScript("# ========\n# captured on: x\n#\njava  3244 cpu-clock: \n\t    7f1e SpinPause (/lib/libjvm.so)\n\t    7f1f start (/lib/x.so)\n\njava  3245 cpu-clock: \n\t    7f1e SpinPause (/lib/libjvm.so)\n\n")).toBe(true);
    const flat = "a 1 [000] 1.000: 1 cycles:  ffff81 f (/bin/a)\n".repeat(3);
    expect(looksLikePerfScript(flat)).toBe(true);
    expect(looksLikePerfScript("2024-01-01 12:00:00.123: INFO: started\n2024-01-01 12:00:01.000: INFO: done\n")).toBe(false);
    expect(looksLikePerfScript("Some text 12 here: and more\nplain line\n")).toBe(false);
    expect(looksLikePerfScript("# tracer: nop\n  <idle>-0 [000] d..2 1.000: sched_switch: prev_comm=a\n")).toBe(false);
  });

  it("recognises JSON profiles and leaves other JSON alone", () => {
    expect(looksLikeGeckoProfile('{"meta":{"interval":1,"startTime":1,"product":"Firefox","version":24},"threads":[]}')).toBe(true);
    expect(looksLikeGeckoProfile('{"libs":[],"meta":{"abi":"aarch64","interval":1,"startTime":5}}')).toBe(true);
    expect(looksLikeGeckoProfile('{"label":"a","duration":1,"profile":{"libs":[],"meta":{}}}')).toBe(true);
    expect(looksLikeCpuProfile('{"nodes":[{"id":1,"callFrame":{"functionName":"(root)"}}],"samples":[]}')).toBe(true);
    expect(looksLikeCpuProfile('{"head":{"functionName":"(root)","children":[]}}')).toBe(true);
    expect(looksLikeSpeedscope('{"$schema":"https://www.speedscope.app/file-format-schema.json","profiles":[]}')).toBe(true);
    expect(looksLikeSpeedscope('{"shared":{"frames":[]},"profiles":[{"type":"sampled"}]}')).toBe(true);
    for (const other of ['{"meta":{"title":"x"},"data":[1,2]}', '{"nodes":[{"id":1,"label":"x"}],"edges":[]}', '{"profiles":[{"name":"x"}]}', "[1,2,3]"]) {
      expect(textProfileKind(other)).not.toMatch(/gecko|cpuprofile|speedscope/);
    }
  });

  it("tells a host which view a text file needs", () => {
    expect(view("main;foo 1\nmain;bar 2\n")).toBe("profile:collapsed");
    expect(view("Hello 2\nWorld 3\n")).toBeUndefined();
    expect(view(PERF)).toBe("profile:perfscript");
    expect(view('{"meta":{"interval":1,"startTime":1,"product":"Firefox"},"threads":[]}')).toBe("profile:gecko");
    expect(view('{"nodes":[{"id":1,"callFrame":{"functionName":"(root)"}}]}')).toBe("profile:cpuprofile");
    expect(view('{"$schema":"https://www.speedscope.app/file-format-schema.json"}')).toBe("profile:speedscope");
    // Chrome traces stay traces, other JSON is neither.
    const trace = '{"traceEvents":[{"name":"ProfileChunk","ph":"P","ts":1,"pid":1,"tid":1,"args":{"data":{"cpuProfile":{"nodes":[{"id":1,"callFrame":{"functionName":"(root)"}}]}}}}]}';
    expect(looksLikeChromeTrace(trace)).toBe(true);
    expect(view(trace)).toBe("trace:json");
    expect(view('{"meta":{"interval":1},"threads":[]}')).toBeUndefined();
    expect(view('{"name":"x","version":"1.0.0"}')).toBeUndefined();
    expect(view("# ninja log v5\n")).toBe("trace:ninja");
  });
});

describe("binary profile detection", () => {
  const pprof = pprofBytes({ types: [["cpu", "nanoseconds"]], functions: ["main"], samples: [{ locs: [1], values: [5] }] });

  it("recognises pprof, gzipped or not, and simpleperf", () => {
    expect(looksLikePprof(pprof)).toBe(true);
    expect(sniffProfileBytes(pprof)).toBe("pprof");
    expect(sniffProfileBytes(gzipSync(pprof))).toBe("pprof");
    const sp = simpleperfBytes([spMeta(["cpu-clock"])]);
    expect(looksLikeSimpleperf(sp)).toBe(true);
    expect(sniffProfileBytes(gzipSync(sp))).toBe("simpleperf");
    expect(detect(pprof)?.kind).toBe("pprof");
    expect(detect(gzipSync(pprof))?.kind).toBe("pprof");
    expect(detect(sp)).toEqual({ view: "profile", kind: "simpleperf" });
  });

  it("leaves other binary data alone", () => {
    // A Perfetto trace is protobuf too, and stays a trace.
    expect(looksLikePprof(sampleTrace())).toBe(false);
    expect(detect(sampleTrace())).toEqual({ view: "trace", kind: "perfetto" });
    expect(sniffProfileBytes(gzipSync(new TextEncoder().encode("just some text, gzipped")))).toBeNull();
    expect(sniffProfileBytes(Uint8Array.from({ length: 512 }, (_, i) => (i * 37) % 256))).toBeNull();
    expect(looksLikePprof(Uint8Array.from([0x0a, 0x02, 0x08, 0x01, 0x12, 0xff, 0xff, 0xff, 0x0f]))).toBe(false);
    expect(looksLikeSimpleperf(new TextEncoder().encode("SIMPLEPERF is a tool"))).toBe(false);
  });
});
