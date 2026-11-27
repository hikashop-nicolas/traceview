// The readers on their own, for hosts that want the models without the views: each takes bytes
// or text and returns plain data (structured-cloneable, so it can cross a worker boundary).

export { loadText, loadBytes, loadArchive, loadArchiveBlob, type LoadedTrace, type LoadOpts, type ArchiveFile } from "./trace-load.js";
export { parseTrace, parseTraceSync, emptySummary, LOG_CAP, type ParsedTrace, type TraceSummary, type LogEntry, type ProcessInfo, type ThreadInfo, type SystemInfo } from "./perfetto-parse.js";
export { readChromeTrace } from "./trace-chrome.js";
export { readSystrace, systraceBlocks } from "./trace-systrace.js";
export { ModelBuilder, type TraceModel, type TrackGroup, type Track, type SliceTrack, type CpuTrack, type CounterTrack, type SliceRef, type Flow } from "./trace-model.js";
export type { TraceStats, StatFact, StatTable, StatKind } from "./trace-stats.js";
export { readProfile, type ProfileResult } from "./parse-run.js";
export { readPprof, readSimpleperf } from "./profile-read-proto.js";
export { readCollapsed, readPerfScript } from "./profile-read-text.js";
export { readGecko, readCpuProfile, readSpeedscope, readChromeTraceProfiles } from "./profile-read-json.js";
export { callTree, frameTotals, stackWeights, profileSpan, type Profile, type Frame, type ProfileThread, type ValueType, type Marker, type CallTree } from "./profile-model.js";
export { openArchiveStream, type ArchiveHandle, type StreamEntry } from "./archive.js";
