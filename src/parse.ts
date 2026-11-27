// Runs a parse in a module worker when the page can start one, else on the main thread.
import type { ParseRequest, ParseResult } from "./parse-run.js";

export interface ParseHandle {
  result: Promise<ParseResult>;
  cancel(): void;
  /** Whether the parse runs in a worker (false once it fell back to the main thread). */
  readonly inWorker: boolean;
}

type Msg = { type: "ready" } | { type: "progress"; percent: number } | { type: "done"; result: ParseResult } | { type: "error"; message: string };

function onMainThread(req: ParseRequest, onProgress: (p: number) => void, cancelled: () => boolean): Promise<ParseResult> {
  // Let a message paint before a large file is read.
  return new Promise((r) => setTimeout(r, 30))
    .then(() => import("./parse-run.js"))
    .then((m) => m.run(req, onProgress, cancelled));
}

export function parse(req: ParseRequest, onProgress: (p: number) => void, useWorker = true): ParseHandle {
  let cancelled = false;
  let worker: Worker | null = null;
  const handle = { inWorker: false, cancel: () => {}, result: null as unknown as Promise<ParseResult> };
  const fallback = () => {
    handle.inWorker = false;
    return onMainThread(req, onProgress, () => cancelled);
  };
  handle.cancel = () => {
    cancelled = true;
    worker?.terminate();
  };
  if (!useWorker || typeof Worker === "undefined") {
    handle.result = fallback();
    return handle;
  }
  handle.result = new Promise<ParseResult>((resolve, reject) => {
    let ready = false;
    try {
      worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
    } catch {
      fallback().then(resolve, reject);
      return;
    }
    handle.inWorker = true;
    const done = () => {
      worker?.terminate();
      worker = null;
    };
    worker.onmessage = (e: MessageEvent<Msg>) => {
      const m = e.data;
      if (m.type === "ready") {
        ready = true;
        worker!.postMessage(req);
      } else if (m.type === "progress") onProgress(m.percent);
      else if (m.type === "done") {
        done();
        resolve(m.result);
      } else {
        done();
        reject(new Error(m.message));
      }
    };
    worker.onerror = (e) => {
      // A worker that never started (blocked, unsupported) leaves the parse to this thread.
      e.preventDefault();
      done();
      if (!ready && !cancelled) fallback().then(resolve, reject);
      else reject(new Error(e.message || "worker failed"));
    };
  });
  return handle;
}
