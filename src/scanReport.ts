export interface ScanFailure {
	appId: number;
	game: string;
	reason: string;
}
export interface ModuleScanReport {
	module: string;
	total: number;
	passed: number;
	noMatch: number;
	failures: ScanFailure[];
}
export type ScanMode = "full" | "quick" | "retry" | "achievements" | "resume";
export interface ScanReport {
	mode?: ScanMode;
	startedAt: string;
	finishedAt?: string;
	interrupted?: string;
	modules: ModuleScanReport[];
}
// Never add raw URLs, credentials, response bodies or stacks to the persisted report.
export function scanFailureReason(error: unknown): string {
	const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
	const stack = error instanceof Error ? error.stack ?? "" : "";
	const provider = stack.match(/\b([A-Za-z0-9]+(?:Metadata|Compatdata|Achievements)Provider)\./)?.[1];
	const prefix = provider ? provider + ": " : "";
	if (/\b(?:401|403)\b/.test(message)) return prefix + "Authorization refused";
	if (/\b429\b|rate.?limit/i.test(message)) return prefix + "Rate limited";
	if (/\b404\b/.test(message)) return prefix + "Not found (HTTP 404)";
	if (/\b5[0-9]{2}\b/.test(message)) return prefix + "Remote server error";
	if (/timeout|timed out|maximum retries|abort/i.test(message)) return prefix + "Request timed out or retries exhausted";
	if (/undefined|null|not a function/i.test(message)) return prefix + "Missing or invalid data";
	if (/fetch|network|connection/i.test(message)) return prefix + "Network request failed";
	if (/ENOENT|FileNotFound/i.test(message)) return prefix + "Required file missing";
	if (error instanceof SyntaxError) return prefix + "Invalid response format";
	if (error instanceof TypeError) return prefix + "Unexpected data type";
	return prefix + "Unexpected error; check MetaDeck logs";
}

// Only current-library state; no accumulating scan history or raw shortcut arguments.
export interface MetadataScanState {
    fingerprints: Record<number, string>;
    unmatchedCheckedAt: Record<number, number>;
    pending: Record<number, ScanFailure>;
}
export const NO_MATCH_COOLDOWN_MS = 24 * 60 * 60 * 1000;
export function metadataFingerprint(title: string): string {
    let hash = 2166136261;
    for (let i = 0; i < title.length; i++) hash = Math.imul(hash ^ title.charCodeAt(i), 16777619);
    return (hash >>> 0).toString(16);
}
export function metadataScanState(saved: MetadataScanState | undefined, report?: ScanReport): MetadataScanState {
    if (saved) return saved;
    const pending: Record<number, ScanFailure> = {};
    for (const m of report?.modules ?? []) if (m.module === "metadata")
        for (const f of m.failures) pending[f.appId] = f;
    return {fingerprints: {}, unmatchedCheckedAt: {}, pending};
}
export function selectMetadataApps(mode: ScanMode, apps: number[], state: MetadataScanState,
    fingerprint: (id: number) => string, cached: (id: number) => boolean,
    hasData: (id: number) => boolean, now: number): number[] {
    const ids = [...new Set(apps)];
    const live = new Set(ids);
    for (const map of [state.fingerprints, state.unmatchedCheckedAt, state.pending])
        for (const key of Object.keys(map)) if (!live.has(Number(key))) delete map[Number(key)];
    return ids.filter(id => {
        const previous = state.fingerprints[id], next = fingerprint(id);
        if (mode === "full") return true;
        if (mode === "retry") return !!state.pending[id];
        if (state.pending[id]) return false;
        if (previous !== undefined && previous !== next) return true;
        if (!cached(id)) return true;
        state.fingerprints[id] = next;
        if (!hasData(id) || state.unmatchedCheckedAt[id] !== undefined) return now - (state.unmatchedCheckedAt[id] ?? 0) >= NO_MATCH_COOLDOWN_MS;
        return false;
    });
}

export interface MetadataCheckpoint {
    startedAt: string;
    mode: "full" | "quick" | "retry";
    selected: number[];
    completed: {appId: number; matched: boolean; failure?: ScanFailure}[];
}
export interface CheckpointEntry {
    appId: number; matched: boolean; failure?: ScanFailure;
    fingerprint: string; checkedAt: number; hasCache: boolean;
    data?: unknown; provider?: string;
}
export function checkpointRemaining(checkpoint: MetadataCheckpoint, eligible: number[]): number[] {
    const finished = new Set(checkpoint.completed.map(x => x.appId));
    const live = new Set(eligible);
    return checkpoint.selected.filter(id => live.has(id) && !finished.has(id));
}
export function checkpointReport(checkpoint: MetadataCheckpoint, eligible: number[]): ModuleScanReport {
    const live = new Set(eligible);
    const done = checkpoint.completed.filter(x => live.has(x.appId));
    return {module:"metadata",total:checkpoint.selected.filter(id=>live.has(id)).length,
        passed:done.filter(x=>!x.failure&&x.matched).length,
        noMatch:done.filter(x=>!x.failure&&!x.matched).length,
        failures:done.flatMap(x=>x.failure?[x.failure]:[])};
}
export function networkFailure(failure?: ScanFailure): boolean {
    return !!failure && /Network request failed|Request timed out or retries exhausted/.test(failure.reason);
}
