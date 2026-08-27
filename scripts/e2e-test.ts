/**
 * End-to-end tests for pi-jembatanai.
 *
 *   bun run scripts/e2e-test.ts            # unit + live (needs JEMBATANAI_KEY)
 *   bun run scripts/e2e-test.ts --unit     # unit only
 *
 * Live tests hit GET /v1/models on JEMBATANAI_URL (default https://freeai.jembatanai.com/v1)
 * with JEMBATANAI_KEY / JEMBATANAI_API_KEY and abort when the gateway is unreachable
 * or no key is set.
 */

import {
	authHeaders,
	normalizeBase,
	normalizeEndpoint,
	resolveApiKey,
	isSyncStale,
	withTimeout,
	testConnection,
	fetchAllAndBuild,
	toPiModel,
	KNOWN,
	inferNameFromId,
	looksReasoning,
} from "../extensions/lib/shared.ts";

const ONLY_UNIT = process.argv.includes("--unit");
const EP = (process.env.JEMBATANAI_URL || "https://freeai.jembatanai.com/v1").replace(/\/$/, "");
const KEY = resolveApiKey();

let passed = 0;
let failed = 0;
const failures: string[] = [];

function ok(name: string, detail?: string) {
	passed++;
	console.log(`  ✓ ${name}${detail ? `  (${detail})` : ""}`);
}

function fail(name: string, err: string) {
	failed++;
	failures.push(`${name}: ${err}`);
	console.log(`  ✗ ${name}`);
	console.log(`      ${err}`);
}

async function assert(name: string, fn: () => Promise<void> | void) {
	try {
		await fn();
		ok(name);
	} catch (e: any) {
		fail(name, e?.message || String(e));
	}
}

function expect(cond: unknown, msg: string): asserts cond {
	if (!cond) throw new Error(msg);
}

console.log(`\npi-jembatanai E2E  endpoint=${EP}  unitOnly=${ONLY_UNIT}\n`);

// ── 1. Shared helpers (unit) ────────────────────────────────────

console.log("1. shared helpers");
await assert("authHeaders sets Bearer + JSON", () => {
	const h = authHeaders("sk-secret", true);
	expect(h.Authorization === "Bearer sk-secret", `got ${h.Authorization}`);
	expect(h["Content-Type"] === "application/json", "missing content-type");
});

await assert("authHeaders omits Bearer when no key", () => {
	const h = authHeaders("", true);
	expect(!("Authorization" in h), "should have no Authorization header");
});

await assert("withTimeout aborts", async () => {
	const signal = withTimeout(50);
	const t0 = Date.now();
	await new Promise<void>((resolve, reject) => {
		const iv = setInterval(() => {
			if (signal.aborted) {
				clearInterval(iv);
				resolve();
			}
			if (Date.now() - t0 > 2000) {
				clearInterval(iv);
				reject(new Error("did not abort"));
			}
		}, 10);
	});
	expect(signal.aborted, "signal not aborted");
});

await assert("isSyncStale", () => {
	expect(isSyncStale(undefined) === true, "undefined should be stale");
	expect(isSyncStale(new Date().toISOString()) === false, "now should not be stale");
	expect(isSyncStale(new Date(Date.now() - 48 * 3600_000).toISOString()) === true, "48h should be stale");
});

await assert("normalizeBase tolerates trailing /v1 and slashes", () => {
	expect(normalizeBase("https://freeai.jembatanai.com/v1") === "https://freeai.jembatanai.com/v1", "keeps /v1");
	expect(normalizeBase("https://freeai.jembatanai.com") === "https://freeai.jembatanai.com/v1", "appends /v1");
	expect(normalizeBase("https://freeai.jembatanai.com/v1/") === "https://freeai.jembatanai.com/v1", "strips trailing slash");
});

await assert("normalizeEndpoint", () => {
	expect(normalizeEndpoint("https://x.com/v1/") === "https://x.com/v1", "strips trailing slash");
	expect(normalizeEndpoint("https://x.com/") === "https://x.com", "strips trailing slash on bare host");
});

// ── 2. Model mapping (unit) ─────────────────────────────────────

console.log("\n2. model mapping");
await assert("KNOWN enrichment for curated ids", () => {
	const m = toPiModel({ id: "deepseek/deepseek-v4-flash-0731" });
	expect(m.name === "DeepSeek V4 Flash", `name=${m.name}`);
	expect(m.reasoning === true, `reasoning=${m.reasoning}`);
	expect(m.input.join(",") === "text", `input=${m.input.join(",")}`);
	expect(m.contextWindow > 0, "missing contextWindow");
	expect(m.maxTokens > 0, "missing maxTokens");
});

await assert("curated vision model", () => {
	const m = toPiModel({ id: "anthropic/claude-sonnet-5" });
	expect(m.input.includes("image"), "claude should be multimodal");
	expect(m.cost.input === 3.0, `cost.input=${m.cost.input}`);
});

await assert("all KNOWN models expose 1M context", () => {
	for (const [id, k] of Object.entries(KNOWN)) {
		expect(k.contextWindow === 1000000, `${id}: contextWindow=${k.contextWindow}`);
		expect(k.maxTokens === 131072, `${id}: maxTokens=${k.maxTokens}`);
		const m = toPiModel({ id });
		expect(m.contextWindow === 1000000, `${id}: mapped contextWindow=${m.contextWindow}`);
		expect(m.maxTokens === 131072, `${id}: mapped maxTokens=${m.maxTokens}`);
	}
});

await assert("live name beats curated name", () => {
	const m = toPiModel({ id: "z-ai/glm-5.2", name: "Server-Side Name" });
	expect(m.name === "Server-Side Name", `name=${m.name}`);
});

await assert("live caps beat curated flags", () => {
	const m = toPiModel({
		id: "anthropic/claude-sonnet-5",
		capabilities: { reasoning: false, vision: false, contextWindow: 100000, maxOutput: 4096 },
	});
	expect(m.reasoning === false, "live reasoning=false should win");
	expect(m.input.join(",") === "text", "live vision=false should win");
	expect(m.contextWindow === 100000, `contextWindow=${m.contextWindow}`);
	expect(m.maxTokens === 4096, `maxTokens=${m.maxTokens}`);
});

await assert("unknown id falls back to heuristics", () => {
	const m = toPiModel({ id: "someprovider/o3-mini-x" });
	expect(m.reasoning === true, "o3 should be reasoning");
	const v = toPiModel({ id: "provider/gemini-flash-2" });
	expect(v.input.includes("image"), "gemini should be vision");
});

await assert("inferNameFromId", () => {
	expect(inferNameFromId("deepseek/deepseek-v4-flash-0731") === "Deepseek V4 Flash 0731", inferNameFromId("deepseek/deepseek-v4-flash-0731"));
	expect(inferNameFromId("z-ai/glm-5.2") === "Glm 5.2", inferNameFromId("z-ai/glm-5.2"));
});

await assert("looksReasoning", () => {
	expect(looksReasoning("deepseek-reasoner") === true, "reasoner");
	expect(looksReasoning("gpt-5.4", {}) === false, "plain gpt not reasoning by id");
	expect(looksReasoning("x", { reasoning: true }) === true, "cap flag");
});

// ── 3. Live connectivity (skipped with --unit) ──────────────────

if (!ONLY_UNIT) {
	console.log("\n3. connectivity");
	if (!KEY) {
		console.log("  · JEMBATANAI_KEY not set — skipping live tests.\n");
	} else {
		const t = await testConnection(EP, KEY);
		await assert("testConnection against live gateway", () => {
			expect(t.ok, `HTTP ${t.status}: ${t.error}`);
			expect((t.count ?? 0) > 0, `no models (count=${t.count})`);
		});
		console.log(`     models=${t.count} · ${t.ms}ms`);

		if (!t.ok) {
			console.log("  · gateway unreachable or bad key — aborting live tests.\n");
			process.exit(1);
		}

		console.log("\n4. sync");
		const sync = await fetchAllAndBuild({ endpoint: EP, apiKey: KEY });
		await assert("sync ok and returns chat models", () => {
			expect(sync.ok, sync.error || "sync failed");
			expect(sync.chatModels.length > 0, "no chat models");
		});

		await assert("no duplicate model ids", () => {
			const ids = sync.chatModels.map((m) => m.id);
			expect(new Set(ids).size === ids.length, `dupes: ${ids.length - new Set(ids).size}`);
		});

		await assert("every model is a valid pi definition", () => {
			for (const m of sync.chatModels) {
				expect(m.id && typeof m.id === "string", "missing id");
				expect(m.name?.length > 0, `missing name for ${m.id}`);
				expect(m.input.length > 0, `missing input for ${m.id}`);
				expect(m.contextWindow > 0, `missing contextWindow for ${m.id}`);
				expect(m.maxTokens > 0, `missing maxTokens for ${m.id}`);
				expect(m.cost && typeof m.cost.input === "number", `missing cost for ${m.id}`);
			}
		});

		await assert("curated table covers a meaningful share of live ids", () => {
			const covered = sync.chatModels.filter((m) => KNOWN[m.id]).length;
			const share = covered / sync.chatModels.length;
			console.log(`     curated coverage: ${covered}/${sync.chatModels.length} (${(share * 100).toFixed(0)}%)`);
			expect(share > 0.3, `only ${(share * 100).toFixed(0)}% covered by KNOWN`);
		});

		await assert("live rows match their curated entry when present", () => {
			for (const m of sync.chatModels) {
				const known = KNOWN[m.id];
				if (!known) continue;
				expect(m.name === known.name, `${m.id}: name ${m.name} != ${known.name}`);
				expect(m.contextWindow === known.contextWindow, `${m.id}: ctx ${m.contextWindow} != ${known.contextWindow}`);
			}
		});

		ok("sync timing", `${sync.chatModels.length} chat · list ${sync.timings.list}ms · total ${sync.timings.total}ms`);
	}
} else {
	console.log("\n3. live connectivity skipped (--unit)");
}

console.log(`\n${failed ? "FAILED" : "PASSED"} — ${passed} passed, ${failed} failed\n`);
if (failed) {
	for (const f of failures) console.log(`  ✗ ${f}`);
	process.exit(1);
}
