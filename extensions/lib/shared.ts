/**
 * Shared helpers for the JembatanAI (FreeAI) extension.
 * Not an extension entry point (no default export) — only imported.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import type { ThemeColor } from "@earendil-works/pi-coding-agent";

// ── Paths / defaults ────────────────────────────────────────────

export const CONFIG_PATH = join(homedir(), ".pi", "agent", "jembatanai.json");
export const DEFAULT_ENDPOINT = "https://freeai.jembatanai.com/v1";

/** Request timeouts (ms). Esc/UI AbortSignal still wins when present. */
export const TIMEOUT = {
	list: 30_000,
	test: 15_000,
} as const;

/** Warn when lastSync is older than this. */
export const STALE_SYNC_MS = 24 * 60 * 60 * 1000;

// ── Types ───────────────────────────────────────────────────────

export interface ModelCapabilities {
	vision?: boolean;
	reasoning?: boolean;
	contextWindow?: number;
	maxOutput?: number;
	[key: string]: unknown;
}

/** A row from GET /v1/models (OpenAI-compatible `data` array). */
export interface RemoteModel {
	id: string;
	object?: string;
	owned_by?: string;
	created?: number;
	name?: string;
	capabilities?: ModelCapabilities | string[];
	[key: string]: unknown;
}

/** A pi model definition, as stored in jembatanai.json and passed to registerProvider. */
export interface PiModelDef {
	id: string;
	name: string;
	reasoning: boolean;
	input: Array<"text" | "image">;
	cost: { input: number; output: number; cacheRead: number; cacheWrite: number };
	contextWindow: number;
	maxTokens: number;
}

export interface Config {
	endpoint: string;
	apiKey?: string;
	lastSync?: string;
	chatModels?: PiModelDef[];
}

// ── Config I/O ──────────────────────────────────────────────────

export function loadJsonFile(): Record<string, unknown> {
	if (!existsSync(CONFIG_PATH)) return {};
	try {
		return JSON.parse(readFileSync(CONFIG_PATH, "utf-8")) as Record<string, unknown>;
	} catch {
		return {};
	}
}

/** Deep-merge top-level keys and write back to CONFIG_PATH. */
export function saveJsonMerge(patch: Record<string, unknown>): Record<string, unknown> {
	const dir = dirname(CONFIG_PATH);
	if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
	const cur = loadJsonFile();
	const next: Record<string, unknown> = { ...cur, ...patch };
	writeFileSync(CONFIG_PATH, JSON.stringify(next, null, 2));
	return next;
}

export function normalizeEndpoint(endpoint?: string): string {
	return (endpoint || process.env.JEMBATANAI_URL || DEFAULT_ENDPOINT).replace(/\/$/, "");
}

/** Strip a trailing `/v1` if the user typed a full base URL. */
export function normalizeBase(endpoint?: string): string {
	const e = normalizeEndpoint(endpoint);
	return e.endsWith("/v1") ? e : `${e}/v1`;
}

export function resolveApiKey(apiKey?: string): string {
	return (apiKey || process.env.JEMBATANAI_KEY || process.env.JEMBATANAI_API_KEY || "").trim();
}

export function maskedKey(key?: string): string {
	if (!key) return "(not set)";
	if (key.length <= 8) return "••••";
	return key.slice(0, 4) + "…" + key.slice(-4);
}

export function isSyncStale(lastSync?: string, maxAgeMs = STALE_SYNC_MS): boolean {
	if (!lastSync) return true;
	const t = Date.parse(lastSync);
	if (Number.isNaN(t)) return true;
	return Date.now() - t > maxAgeMs;
}

// ── Footer status ───────────────────────────────────────────────

export const FOOTER_STATUS_ID = "jembatanai";

export function footerSnapshot(raw: Record<string, unknown> = loadJsonFile()): {
	enabled: boolean;
	chatCount: number;
	lastSync?: string;
} {
	const chatModels = raw.chatModels;
	return {
		enabled: raw.showFooter !== false,
		chatCount: Array.isArray(chatModels) ? chatModels.length : 0,
		lastSync: typeof raw.lastSync === "string" ? raw.lastSync : undefined,
	};
}

type StatusUi = {
	setStatus: (id: string, text: string | undefined) => void;
	theme: { fg: (color: ThemeColor, text: string) => string };
};

/** Paint or clear the single JembatanAI footer chip. */
export function paintFooterStatus(ui: StatusUi): void {
	const snap = footerSnapshot();
	if (!snap.enabled) {
		ui.setStatus(FOOTER_STATUS_ID, undefined);
		return;
	}
	const stale = isSyncStale(snap.lastSync);
	let text: string;
	let tone: "dim" | "warning";
	if (snap.chatCount === 0) {
		text = "jembatanai(sync)";
		tone = "dim";
	} else {
		text = `jembatanai(${snap.chatCount} Model${snap.chatCount === 1 ? "" : "s"}${stale ? " · stale" : ""})`;
		tone = stale ? "warning" : "dim";
	}
	ui.setStatus(FOOTER_STATUS_ID, ui.theme.fg(tone, text));
}

// ── Abort / timeout ─────────────────────────────────────────────

/** Combine optional parent signal with a timeout. */
export function withTimeout(timeoutMs: number, parent?: AbortSignal): AbortSignal {
	const ctrl = new AbortController();
	const timer = setTimeout(() => ctrl.abort(new Error(`timeout after ${timeoutMs}ms`)), timeoutMs);
	const onParent = () => {
		clearTimeout(timer);
		ctrl.abort(parent?.reason ?? new Error("aborted"));
	};
	if (parent) {
		if (parent.aborted) onParent();
		else parent.addEventListener("abort", onParent, { once: true });
	}
	ctrl.signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
	return ctrl.signal;
}

function errMsg(err: unknown): string {
	if (!err) return "unknown error";
	if (err instanceof Error) {
		if (err.name === "AbortError" || /timeout/i.test(err.message)) {
			return err.message.includes("timeout") ? err.message : "aborted";
		}
		return err.message || String(err);
	}
	return String(err);
}

// ── HTTP ────────────────────────────────────────────────────────

export function authHeaders(apiKey: string, json = false): Record<string, string> {
	const h: Record<string, string> = { Accept: json ? "application/json" : "*/*" };
	if (json) h["Content-Type"] = "application/json";
	if (apiKey) h.Authorization = `Bearer ${apiKey}`;
	return h;
}

export async function httpGetJson<T>(
	url: string,
	apiKey: string,
	opts: { signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<{ ok: true; data: T; status: number } | { ok: false; status: number; error: string }> {
	const signal = withTimeout(opts.timeoutMs ?? TIMEOUT.list, opts.signal);
	try {
		const res = await fetch(url, {
			method: "GET",
			headers: authHeaders(apiKey, true),
			signal,
		});
		if (!res.ok) {
			const body = (await res.text()).slice(0, 240);
			return { ok: false, status: res.status, error: body || res.statusText };
		}
		return { ok: true, status: res.status, data: (await res.json()) as T };
	} catch (err) {
		return { ok: false, status: 0, error: errMsg(err) };
	}
}

/** Probe the gateway: GET /v1/models with the given key. */
export async function testConnection(
	endpoint: string,
	apiKey: string,
	opts: { signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<{ ok: boolean; status: number; error?: string; ms?: number; count?: number }> {
	const t0 = Date.now();
	const res = await httpGetJson<{ data?: RemoteModel[] }>(
		`${normalizeBase(endpoint)}/models`,
		apiKey,
		{ signal: opts.signal, timeoutMs: opts.timeoutMs ?? TIMEOUT.test },
	);
	const ms = Date.now() - t0;
	if (!res.ok) {
		return { ok: false, status: res.status, error: res.error, ms };
	}
	return {
		ok: true,
		status: res.status,
		ms,
		count: Array.isArray(res.data?.data) ? res.data.data.length : 0,
	};
}

// ── Model mapping ───────────────────────────────────────────────

export const ZERO_COST = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } as const;

export function asCaps(raw: RemoteModel["capabilities"]): ModelCapabilities | undefined {
	if (!raw) return undefined;
	if (Array.isArray(raw)) {
		const out: ModelCapabilities = {};
		for (const tag of raw) {
			const t = String(tag).toLowerCase();
			if (t === "vision") out.vision = true;
			if (t === "reasoning" || t === "thinking") out.reasoning = true;
		}
		return out;
	}
	return raw;
}

export function inferNameFromId(id: string): string {
	const slash = id.indexOf("/");
	const leaf = slash >= 0 ? id.slice(slash + 1) : id;
	return leaf
		.replace(/[-_]/g, " ")
		.replace(/\b\w/g, (c) => c.toUpperCase());
}

export function looksReasoning(id: string, caps?: ModelCapabilities): boolean {
	if (caps?.reasoning === true) return true;
	const s = id.toLowerCase();
	return /thinking|reasoner|reason|-r1\b|o1\b|o3\b|o4\b|o5\b|pro\b/.test(s);
}

export function looksVision(id: string, caps?: ModelCapabilities): boolean {
	if (caps?.vision === true) return true;
	const s = id.toLowerCase();
	return /claude|gpt-5|gpt-4o|gpt-oss|minimax|omni|gemini|llava|vision/i.test(s);
}

// ── Static metadata for known JembatanAI models ─────────────────
//
// The gateway's /v1/models rows are thin OpenAI-style entries ({ id, owned_by,
// created }) with no capabilities. These curated entries give the model picker
// real display names, reasoning/vision flags, and sane context limits. Live
// rows win where the server does provide richer data.
//
// All JembatanAI models expose a 1M context window / 131072 max output, so the
// table uses those bounds uniformly.

export interface StaticModel {
	name: string;
	reasoning: boolean;
	input: Array<"text" | "image">;
	cost: { input: number; output: number; cacheRead: number; cacheWrite: number };
	contextWindow: number;
	maxTokens: number;
}

export const KNOWN: Record<string, StaticModel> = {
	// DeepSeek
	"deepseek/deepseek-v4-pro-0813": {
		name: "DeepSeek V4 Pro",
		reasoning: true,
		input: ["text"],
		cost: { input: 0.5, output: 2.0, cacheRead: 0, cacheWrite: 2.0 },
		contextWindow: 1000000,
		maxTokens: 131072,
	},
	"deepseek/deepseek-v4-flash-0731": {
		name: "DeepSeek V4 Flash",
		reasoning: true,
		input: ["text"],
		cost: { input: 0.1, output: 0.4, cacheRead: 0, cacheWrite: 0.4 },
		contextWindow: 1000000,
		maxTokens: 131072,
	},

	// OpenAI
	"openai/gpt-5.6-luna": {
		name: "GPT-5.6 Luna",
		reasoning: true,
		input: ["text", "image"],
		cost: ZERO_COST,
		contextWindow: 1000000,
		maxTokens: 131072,
	},

	// Anthropic
	"anthropic/claude-sonnet-5": {
		name: "Claude Sonnet 5",
		reasoning: true,
		input: ["text", "image"],
		cost: { input: 3.0, output: 15.0, cacheRead: 0.3, cacheWrite: 3.75 },
		contextWindow: 1000000,
		maxTokens: 131072,
	},

	// Z.AI GLM
	"z-ai/glm-5.2": {
		name: "Z.AI GLM-5.2",
		reasoning: true,
		input: ["text"],
		cost: ZERO_COST,
		contextWindow: 1000000,
		maxTokens: 131072,
	},
};

/**
 * Merge live server metadata with curated static data and id heuristics.
 * Live name/caps win; the static table fills in the rest.
 */
export function toPiModel(row: RemoteModel): PiModelDef {
	const caps = asCaps(row.capabilities);
	const id = row.id;
	const known = KNOWN[id];
	const name = row.name?.trim() || known?.name || inferNameFromId(id);
	const reasoning =
		caps?.reasoning != null ? caps.reasoning === true : known?.reasoning ?? looksReasoning(id, caps);
	const vision =
		caps?.vision != null
			? caps.vision === true
			: known?.input?.includes("image") ?? looksVision(id, caps);
	const contextWindow =
		(typeof caps?.contextWindow === "number" && caps.contextWindow > 0
			? caps.contextWindow
			: known?.contextWindow) || 128000;
	const maxTokens =
		(typeof caps?.maxOutput === "number" && caps.maxOutput > 0
			? caps.maxOutput
			: known?.maxTokens) || Math.min(64000, Math.floor(contextWindow / 4)) || 8192;

	return {
		id,
		name,
		reasoning,
		input: vision ? ["text", "image"] : ["text"],
		cost: known?.cost ? { ...known.cost } : { ...ZERO_COST },
		contextWindow,
		maxTokens,
	};
}

// ── Sync ────────────────────────────────────────────────────────

export interface SyncResult {
	ok: boolean;
	error?: string;
	counts: { chat: number };
	chatModels: PiModelDef[];
	timings: { list: number; total: number };
}

/** Fetch GET /v1/models and map every row into pi model definitions. */
export async function fetchAllAndBuild(
	config: Config,
	opts: { signal?: AbortSignal; onProgress?: (msg: string) => void } = {},
): Promise<SyncResult> {
	const endpoint = normalizeBase(config.endpoint);
	const apiKey = resolveApiKey(config.apiKey);
	const tSync = Date.now();

	opts.onProgress?.("Fetching /v1/models…");
	const res = await httpGetJson<{ data?: RemoteModel[] }>(`${endpoint}/models`, apiKey, {
		signal: opts.signal,
		timeoutMs: TIMEOUT.list,
	});
	const listMs = Date.now() - tSync;

	if (!res.ok) {
		const hint =
			res.status === 401
				? " — invalid API key (set one via /jembatanai → Connection, or JEMBATANAI_KEY)"
				: res.status === 404
					? " — endpoint has no /v1/models (check the base URL)"
					: "";
		return {
			ok: false,
			error: `GET /v1/models → HTTP ${res.status}${hint}: ${res.error}`,
			counts: { chat: 0 },
			chatModels: [],
			timings: { list: listMs, total: listMs },
		};
	}

	const rows = Array.isArray(res.data?.data) ? res.data.data : [];
	const chatModels = rows.map((row) => toPiModel(row));

	return {
		ok: true,
		counts: { chat: chatModels.length },
		chatModels,
		timings: { list: listMs, total: Date.now() - tSync },
	};
}
