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
export interface ScanReport {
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
