// Parses a trace or a profile off the main thread; parse.ts talks to it.
import { run, type ParseRequest } from "./parse-run.js";

const scope = self as unknown as { postMessage(m: unknown): void; onmessage: ((e: MessageEvent<ParseRequest>) => void) | null };

scope.onmessage = (e) => {
  const req = e.data;
  run(req, (percent) => scope.postMessage({ type: "progress", percent }))
    .then((result) => scope.postMessage({ type: "done", result }))
    .catch((err: unknown) => scope.postMessage({ type: "error", message: (err as Error)?.message ?? String(err) }));
};
scope.postMessage({ type: "ready" });
