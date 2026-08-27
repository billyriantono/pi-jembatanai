/**
 * pi-jembatanai — Connect pi to the JembatanAI FreeAI gateway
 *
 * /jembatanai       — TUI: endpoint, API key, sync models, diagnose, browse
 * /jembatanai-refresh — headless re-sync of the model list
 *
 * Chat models are registered as provider "jembatanai" via pi.registerProvider()
 * using metadata from GET /v1/models (OpenAI-compatible `data` array), enriched
 * with curated static entries (see lib/shared.ts KNOWN) and id heuristics.
 *
 * The user supplies their own API key — either through the TUI (stored in
 * ~/.pi/agent/jembatanai.json) or via the JEMBATANAI_KEY environment variable.
 * No key is ever hardcoded or shipped in this package.
 *
 * Config: ~/.pi/agent/jembatanai.json
 * Env:    JEMBATANAI_URL (default https://freeai.jembatanai.com/v1), JEMBATANAI_KEY / JEMBATANAI_API_KEY
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
	CONFIG_PATH,
	DEFAULT_ENDPOINT,
	TIMEOUT,
	loadJsonFile,
	maskedKey,
	normalizeBase,
	normalizeEndpoint,
	paintFooterStatus,
	resolveApiKey,
	saveJsonMerge,
	testConnection,
	withTimeout,
	fetchAllAndBuild,
	isSyncStale,
	type Config,
	type PiModelDef,
} from "./lib/shared.ts";

// ── Constants ───────────────────────────────────────────────────

const PROVIDER_ID = "jembatanai";
const PROVIDER_NAME = "JembatanAI";

// ── Config ──────────────────────────────────────────────────────

function defaultConfig(): Config {
	return {
		endpoint: normalizeEndpoint(),
		apiKey: resolveApiKey() || undefined,
	};
}

function loadConfig(): Config {
	const raw = loadJsonFile() as Partial<Config>;
	const base = defaultConfig();
	return {
		endpoint: normalizeEndpoint(raw.endpoint || base.endpoint),
		apiKey: raw.apiKey ?? base.apiKey,
		lastSync: raw.lastSync,
		chatModels: raw.chatModels,
	};
}

function saveConfig(config: Config): void {
	saveJsonMerge({
		endpoint: normalizeEndpoint(config.endpoint),
		apiKey: config.apiKey,
		lastSync: config.lastSync,
		chatModels: config.chatModels,
	});
}

// ── Provider registration ───────────────────────────────────────

function registerWithPi(pi: ExtensionAPI, config: Config, chatModels: PiModelDef[]): void {
	const apiKey = resolveApiKey(config.apiKey);

	if (!chatModels.length || !apiKey) {
		try {
			pi.unregisterProvider(PROVIDER_ID);
		} catch {
			/* not registered */
		}
		return;
	}

	pi.registerProvider(PROVIDER_ID, {
		name: PROVIDER_NAME,
		baseUrl: normalizeBase(config.endpoint),
		api: "openai-completions",
		apiKey,
		authHeader: true,
		models: chatModels.map((m) => ({
			id: m.id,
			name: m.name,
			reasoning: m.reasoning,
			input: m.input,
			cost: m.cost,
			contextWindow: m.contextWindow,
			maxTokens: m.maxTokens,
		})),
	});
}

function applySyncToConfig(config: Config, sync: Awaited<ReturnType<typeof fetchAllAndBuild>>): Config {
	const next: Config = {
		...config,
		lastSync: new Date().toISOString(),
		chatModels: sync.chatModels,
	};
	saveConfig(next);
	return next;
}

// ── TUI ─────────────────────────────────────────────────────────

function statusLines(config: Config): string[] {
	const chat = config.chatModels?.length ?? 0;
	const stale = isSyncStale(config.lastSync);
	const footerOn = loadJsonFile().showFooter !== false;
	const lines = [
		`Endpoint:  ${config.endpoint}`,
		`API key:   ${maskedKey(config.apiKey)}${config.apiKey ? "" : "  (set via Connection or JEMBATANAI_KEY)"}`,
		`Last sync: ${config.lastSync ? new Date(config.lastSync).toLocaleString() : "never"}${stale ? "  ⚠ stale (>24h)" : ""}`,
		`Chat registered: ${chat}`,
		`Footer:    ${footerOn ? "on" : "off"}`,
	];
	lines.push(`Config:    ${CONFIG_PATH}`);
	return lines;
}

async function browseModels(ui: ExtensionContext["ui"], config: Config): Promise<void> {
	const models = config.chatModels || [];
	if (!models.length) {
		ui.notify("No models yet — run Sync first", "warning");
		return;
	}

	const pageSize = 30;
	let page = 0;
	while (true) {
		const totalPages = Math.max(1, Math.ceil(models.length / pageSize));
		const slice = models.slice(page * pageSize, page * pageSize + pageSize);
		const items = slice.map((m) => {
			const bits: string[] = [m.id];
			if (m.name && m.name !== m.id) bits.push(m.name);
			if (m.reasoning) bits.push("🧠");
			if (m.input.includes("image")) bits.push("👁");
			if (m.contextWindow) bits.push(`${Math.round(m.contextWindow / 1000)}k`);
			return bits.join(" · ");
		});
		if (page > 0) items.push("← Prev page");
		if (page + 1 < totalPages) items.push("→ Next page");
		items.push("← Back");

		const pick = await ui.select(
			`jembatanai · ${models.length} models · page ${page + 1}/${totalPages}`,
			items,
		);
		if (!pick || pick === "← Back") return;
		if (pick === "← Prev page") {
			page = Math.max(0, page - 1);
			continue;
		}
		if (pick === "→ Next page") {
			page = Math.min(totalPages - 1, page + 1);
			continue;
		}

		const id = pick.split(" · ")[0];
		const m = models.find((x) => x.id === id);
		if (!m) continue;

		const detail = [
			`id: ${m.id}`,
			`name: ${m.name}`,
			`reasoning: ${m.reasoning}`,
			`input: ${m.input.join(", ")}`,
			`contextWindow: ${m.contextWindow}`,
			`maxTokens: ${m.maxTokens}`,
			`cost (in/out/cacheR/cacheW): ${m.cost.input}/${m.cost.output}/${m.cost.cacheRead}/${m.cost.cacheWrite}`,
		].join("\n");

		await ui.confirm(m.id, detail + "\n\n(OK to close)");
	}
}

function formatDiagnose(d: {
	endpoint: string;
	status: number;
	ok: boolean;
	ms?: number;
	count?: number;
	error?: string;
	lastSync?: string;
	stale: boolean;
}): string {
	return [
		`Endpoint  ${d.endpoint}`,
		`Models    ${d.ok ? `OK · ${d.count ?? 0} models · ${d.ms}ms` : `FAIL · HTTP ${d.status}${d.ms != null ? ` · ${d.ms}ms` : ""}`}`,
		d.error ? `  ${d.error}` : "",
		`Last sync ${d.lastSync || "never"}${d.stale ? "  ⚠ stale (>24h)" : ""}`,
		"",
		"Key:      /jembatanai → Connection",
	]
		.filter(Boolean)
		.join("\n");
}

async function runSync(pi: ExtensionAPI, ui: ExtensionContext["ui"], config: Config): Promise<Config> {
	ui.notify("Syncing models…", "info");
	const sync = await fetchAllAndBuild(config, {
		onProgress: (msg) => ui.notify(msg, "info"),
	});
	if (!sync.ok) {
		ui.notify(sync.error || "Sync failed", "error");
		return config;
	}

	config = applySyncToConfig(config, sync);
	registerWithPi(pi, config, sync.chatModels);

	const summary = [
		`Registered ${sync.chatModels.length} chat models (provider ${PROVIDER_ID})`,
		`List: ${sync.timings.list}ms · total: ${sync.timings.total}ms`,
		"",
		"Next: /model → provider jembatanai",
	]
		.filter(Boolean)
		.join("\n");

	await ui.confirm("Sync complete", summary);
	paintFooterStatus(ui);
	return config;
}

async function runConnectionUI(pi: ExtensionAPI, ui: ExtensionContext["ui"], config: Config): Promise<Config> {
	while (true) {
		const envKey = resolveApiKey() && !config.apiKey;
		const sub = await ui.select("Connection", [
			`Endpoint: ${config.endpoint}`,
			`API key: ${config.apiKey ? maskedKey(config.apiKey) : envKey ? "env JEMBATANAI_KEY" : "not set"}`,
			"Test connection",
			"Clear API key",
			"Back",
		]);
		if (!sub || sub === "Back") return config;

		if (sub.startsWith("Endpoint")) {
			const next = await ui.input("Base URL", config.endpoint || DEFAULT_ENDPOINT);
			if (next?.trim()) {
				config = { ...config, endpoint: normalizeEndpoint(next.trim()) };
				saveConfig(config);
				if (config.chatModels?.length) registerWithPi(pi, config, config.chatModels);
				ui.notify("Endpoint saved", "info");
			}
			continue;
		}

		if (sub.startsWith("API key")) {
			const next = await ui.input("API key (freeai.jembatanai.com → your key)", config.apiKey || "");
			if (next !== undefined) {
				config = { ...config, apiKey: next.trim() || undefined };
				saveConfig(config);
				if (config.chatModels?.length) registerWithPi(pi, config, config.chatModels);
				ui.notify(config.apiKey ? "API key saved" : "API key cleared", "info");
			}
			continue;
		}

		if (sub === "Clear API key") {
			const ok = await ui.confirm("Clear API key?", "Env JEMBATANAI_KEY still works if set.");
			if (ok) {
				config = { ...config, apiKey: undefined };
				saveConfig(config);
				if (config.chatModels?.length) registerWithPi(pi, config, config.chatModels);
				ui.notify("API key cleared", "info");
			}
			continue;
		}

		if (sub === "Test connection") {
			ui.notify("Testing…", "info");
			const t = await testConnection(config.endpoint, resolveApiKey(config.apiKey));
			if (!t.ok) {
				ui.notify(
					`Failed · HTTP ${t.status}${t.error ? ` · ${t.error.slice(0, 120)}` : ""}`,
					t.status === 401 ? "warning" : "error",
				);
				continue;
			}
			ui.notify(`OK · ${t.count ?? 0} models · ${t.ms}ms`, "info");
		}
	}
}

async function runJembatanAIUI(pi: ExtensionAPI, ctx: ExtensionContext): Promise<void> {
	const ui = ctx.ui;
	let config = loadConfig();

	while (true) {
		const chatN = config.chatModels?.length ?? 0;
		const synced = config.lastSync ? new Date(config.lastSync).toLocaleString() : "never";
		const stale = isSyncStale(config.lastSync);
		const footerOn = loadJsonFile().showFooter !== false;
		const header = [
			`Endpoint  ${config.endpoint}`,
			`Key       ${maskedKey(config.apiKey)}`,
			`Chat      ${chatN} registered · last sync ${synced}${stale ? " ⚠" : ""}`,
			`Footer    ${footerOn ? "on" : "off"}`,
		].join("\n");

		const menu = [
			"Sync models",
			"Connection",
			"Diagnose",
			"Browse models",
			footerOn ? "Footer: on  (hide from status bar)" : "Footer: off  (show in status bar)",
			"Status",
			"Unregister chat models",
			"Close",
		];

		const choice = await ui.select(`JembatanAI\n${header}`, menu);
		if (!choice || choice === "Close") {
			paintFooterStatus(ui);
			break;
		}

		if (choice.startsWith("Footer:")) {
			saveJsonMerge({ showFooter: !footerOn });
			paintFooterStatus(ui);
			ui.notify(!footerOn ? "Footer on" : "Footer off", "info");
			continue;
		}

		if (choice === "Status") {
			await ui.confirm("Status", statusLines(config).join("\n"));
			continue;
		}

		if (choice === "Diagnose") {
			ui.notify("Running diagnostics…", "info");
			const t = await testConnection(config.endpoint, resolveApiKey(config.apiKey));
			await ui.confirm(
				"Diagnose",
				formatDiagnose({
					endpoint: normalizeBase(config.endpoint),
					status: t.status,
					ok: t.ok,
					ms: t.ms,
					count: t.count,
					error: t.error,
					lastSync: config.lastSync,
					stale: isSyncStale(config.lastSync),
				}),
			);
			continue;
		}

		if (choice === "Connection") {
			config = await runConnectionUI(pi, ui, config);
			continue;
		}

		if (choice === "Sync models") {
			config = await runSync(pi, ui, config);
			continue;
		}

		if (choice === "Browse models") {
			await browseModels(ui, config);
			continue;
		}

		if (choice === "Unregister chat models") {
			const ok = await ui.confirm(
				"Unregister chat models?",
				`Remove ${config.chatModels?.length || 0} models from provider "${PROVIDER_ID}".`,
			);
			if (!ok) continue;
			try {
				pi.unregisterProvider(PROVIDER_ID);
			} catch {
				/* ignore */
			}
			config = { ...config, chatModels: [] };
			saveConfig(config);
			ui.notify("Chat models unregistered", "info");
		}
	}
}

// ── Extension entry ─────────────────────────────────────────────

export default async function (pi: ExtensionAPI) {
	const config = loadConfig();
	const apiKey = resolveApiKey(config.apiKey);

	// Register cached models at startup so /model works immediately.
	// No key yet → fetch once so first use works without opening the TUI.
	if (config.chatModels?.length && apiKey) {
		try {
			registerWithPi(pi, config, config.chatModels);
		} catch (err: any) {
			console.error("[pi-jembatanai] failed to register cached models:", err?.message || err);
		}
	} else if (apiKey) {
		try {
			const sync = await fetchAllAndBuild(config, {
				signal: withTimeout(8_000),
			});
			if (sync.ok && sync.chatModels.length) {
				const next = applySyncToConfig(config, sync);
				registerWithPi(pi, next, sync.chatModels);
			}
		} catch (err: any) {
			console.error("[pi-jembatanai] startup sync failed:", err?.message || err);
		}
	}

	pi.registerCommand("jembatanai", {
		description: "JembatanAI — connect, sync models, register the jembatanai provider in pi",
		handler: async (_args, ctx) => {
			if (!ctx.hasUI && ctx.mode !== "tui") {
				ctx.ui.notify("/jembatanai needs interactive mode", "error");
				return;
			}
			await runJembatanAIUI(pi, ctx);
		},
	});

	pi.registerCommand("jembatanai-refresh", {
		description: "Refresh JembatanAI model list from the API",
		handler: async (_args, ctx) => {
			const current = loadConfig();
			const key = resolveApiKey(current.apiKey);
			if (!key) {
				ctx.ui.notify("JembatanAI: no API key set — use /jembatanai → Connection or JEMBATANAI_KEY", "warning");
				return;
			}
			ctx.ui.notify("Refreshing JembatanAI models…", "info");
			const sync = await fetchAllAndBuild(current);
			if (!sync.ok) {
				ctx.ui.notify(`JembatanAI: refresh failed — ${sync.error || "unknown"}`, "error");
				return;
			}
			const next = applySyncToConfig(current, sync);
			registerWithPi(pi, next, sync.chatModels);
			ctx.ui.notify(`JembatanAI: refreshed ${sync.chatModels.length} models`, "info");
		},
	});

	const refreshFooter = (ctx: { hasUI?: boolean; ui: ExtensionContext["ui"] }) => {
		if (!ctx.hasUI) return;
		paintFooterStatus(ctx.ui);
	};

	pi.on("session_start", async (_event, ctx) => {
		refreshFooter(ctx);

		// Background refresh so the picker tracks the gateway over time.
		const current = loadConfig();
		if (!resolveApiKey(current.apiKey)) return;
		const sync = await fetchAllAndBuild(current, { signal: withTimeout(TIMEOUT.test) });
		if (!sync.ok) return;
		const next = applySyncToConfig(current, sync);
		registerWithPi(pi, next, sync.chatModels);
		if (ctx.hasUI) {
			const prev = current.chatModels || [];
			const added = sync.chatModels.filter((m) => !prev.some((p) => p.id === m.id));
			const removed = prev.filter((p) => !sync.chatModels.some((m) => m.id === p.id));
			const parts: string[] = [`${sync.chatModels.length} models`];
			if (added.length) parts.push(`+${added.length} new`);
			if (removed.length) parts.push(`-${removed.length} removed`);
			ctx.ui.notify(`JembatanAI refreshed: ${parts.join(", ")}`, "info");
		}
	});
}
