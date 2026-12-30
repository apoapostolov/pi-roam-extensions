// The Hemmingway settings thing and the rewrite tool end to end: the seeded thing starts with rewriting off and no
// key, the owner saves a key into Pi's vault (only its last four characters kept to show) and turns rewriting on, and
// the agent's rewrite tool reaches the service through the server with the key, from a stand-in fetch (no network).
// Switched off or without a key, the tool answers why it did not run.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until, withTicks } from "@earendil-works/pi-roam/v1";
import {
	owner,
	person,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { HemmingwaySettingsKind } from "../contract.ts";
import { HEMMINGWAY_MODELS_URL, HEMMINGWAY_URL } from "../hemmingway.ts";
import { REWRITE_TOOL } from "../tools.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

const realFetch = globalThis.fetch;

/** What the stand-in answers to the Hemmingway endpoint: the rewritten text with its usage. */
const ANSWER = {
	model: "hemmingway-1",
	choices: [{ message: { content: "The loader is quick." } }],
	usage: { prompt_tokens: 30, completion_tokens: 8, prompt_tokens_details: { cached_tokens: 10 } },
};

const MODELS = {
	object: "list",
	data: [{ id: "hemmingway-1.5" }, { id: "hemmingway-1" }, { id: "hemmingway-27b" }, { id: "Hemmingway-Script" }],
};

type Seen = {
	url: string;
	authorization: string | null;
	body: {
		model?: string;
		enable_thinking?: boolean;
		reasoning_effort?: string;
		messages?: { content: string }[];
	};
};

/** Stands in for the network: answers the Hemmingway endpoints (models and chat), and records what was asked of it. */
function hemmingwayStandIn(seen: Seen[], status = 200, answer: unknown = ANSWER): void {
	globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = String(input);
		if (url !== HEMMINGWAY_URL && url !== HEMMINGWAY_MODELS_URL) return realFetch(input, init);
		const seenOne: Seen = {
			url,
			authorization: new Headers(init?.headers).get("authorization"),
			body: {},
		};
		if (url === HEMMINGWAY_MODELS_URL) {
			seen.push(seenOne);
			return new Response(JSON.stringify(MODELS), { status: 200 });
		}
		seenOne.body = JSON.parse(String(init?.body)) as Seen["body"];
		seen.push(seenOne);
		return new Response(JSON.stringify(answer), { status });
	}) as typeof fetch;
}

let t: TestServer;
let h: TestHarness;

beforeEach(async () => {
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [ROOT] }, context);
});
afterEach(async () => {
	globalThis.fetch = realFetch;
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

/** The seeded Hemmingway settings thing. */
async function seeded() {
	const things = await thingsStore(t.host, context);
	const found = (await things.placesIn(things.pi, context)).find((row) => row.kind === HemmingwaySettingsKind.name);
	assert.ok(found !== undefined, "the Hemmingway settings thing is seeded in Pi");
	return { pi: things.pi, thing: found.thing };
}

/** The value a codemode call printed, parsed as JSON where it is one. */
function printed(text: string): unknown {
	const at = text.indexOf("Output:\n");
	const out = (at >= 0 ? text.slice(at + "Output:\n".length) : text).trim();
	try {
		return JSON.parse(out);
	} catch {
		return out;
	}
}

/** Runs a codemode script on the session's worker and answers what it printed. */
async function script(value: string): Promise<unknown> {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code: `return await (async () => { ${value} })();` })], {
			stopReason: "toolUse",
		}),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	assert.equal((await h.ask("Go on.", context)).status, "done");
	const result = h.results().at(-1);
	assert.ok(result !== undefined && !result.isError, result?.text);
	return printed(result.text);
}

it("seeds the Hemmingway thing with rewriting off and no key", async () => {
	const { pi, thing } = await seeded();
	const own = await owner(t, context);
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(HemmingwaySettingsKind.contract, { workspace: pi, thing });
			try {
				assert.equal(ref.enabled?.value, false);
				assert.equal(ref.keySet?.value, false);
				assert.equal(ref.keyHint?.value, "");
			} finally {
				ref.release();
			}
			return null;
		},
		context,
		{ principal: own },
	);
});

it("lets the owner save a key (only its hint kept to show), turn rewriting on, and remove the key", async () => {
	const { pi, thing } = await seeded();
	const own = await owner(t, context);
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(HemmingwaySettingsKind.contract, { workspace: pi, thing });
			try {
				const edit = withTicks(ref, "edit");
				assert.ok(edit !== undefined, "the owner may edit in Pi");
				assert.equal(await edit.setKey({ key: "  sk-test-abcdef-1234  " }, ctx), true);
				await until(ref.keySet!, (on) => on === true, within("the key saved", ctx));
				assert.equal(ref.keyHint!.value, "1234", "only the last four characters are kept to show");
				assert.equal(await edit.setEnabled({ on: true }, ctx), true);
				await until(ref.enabled!, (on) => on === true, within("rewriting on", ctx));
				await edit.removeKey({}, ctx);
				await until(ref.keySet!, (on) => on === false, within("the key removed", ctx));
				assert.equal(ref.keyHint!.value, "");
				assert.equal(ref.enabled!.value, false, "removing the key turns rewriting off");
			} finally {
				ref.release();
			}
			return null;
		},
		context,
		{ principal: own },
	);
});

it("gives a viewer of Pi no setters on the Hemmingway thing", async () => {
	const { pi, thing } = await seeded();
	const vic = await person(t, { name: "Vic", in: [pi], role: "viewer" }, context);
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(HemmingwaySettingsKind.contract, { workspace: pi, thing });
			try {
				assert.equal(ref.keySet?.value, false, "a viewer reads whether a key is set");
				const plain = ref as unknown as { setKey?: unknown; setEnabled?: unknown; removeKey?: unknown };
				assert.equal(plain.setKey, undefined);
				assert.equal(plain.setEnabled, undefined);
				assert.equal(plain.removeKey, undefined);
			} finally {
				ref.release();
			}
			return null;
		},
		context,
		{ principal: vic },
	);
});

it("rewrites through the server with the saved key once the owner turned it on, and says why not otherwise", async () => {
	const { pi, thing } = await seeded();
	const own = await owner(t, context);

	const before = (await script(`return await tools.${REWRITE_TOOL}({ text: "The loader is fast." });`)) as {
		ok: boolean;
		error?: string;
	};
	assert.equal(before.ok, false);
	assert.match(before.error ?? "", /turned off|off/i, "with rewriting off the tool spends nothing");

	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(HemmingwaySettingsKind.contract, { workspace: pi, thing });
			try {
				const edit = withTicks(ref, "edit");
				assert.ok(edit !== undefined);
				await edit.setEnabled({ on: true }, ctx);
			} finally {
				ref.release();
			}
			return null;
		},
		context,
		{ principal: own },
	);
	const noKey = (await script(`return await tools.${REWRITE_TOOL}({ text: "The loader is fast." });`)) as {
		ok: boolean;
		error?: string;
	};
	assert.equal(noKey.ok, false);
	assert.match(noKey.error ?? "", /key/i, "with no key the tool says where to add it");

	const seen: Seen[] = [];
	hemmingwayStandIn(seen);
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(HemmingwaySettingsKind.contract, { workspace: pi, thing });
			try {
				const edit = withTicks(ref, "edit");
				assert.ok(edit !== undefined);
				await edit.setKey({ key: "sk-test-abcdef-1234" }, ctx);
				await edit.setEnabled({ on: true }, ctx);
			} finally {
				ref.release();
			}
			return null;
		},
		context,
		{ principal: own },
	);
	seen.length = 0;

	const answer = (await script(`return await tools.${REWRITE_TOOL}({ text: "The loader is fast." });`)) as {
		ok: boolean;
		text: string;
		model: string;
		promptTokens: number;
		cachedTokens: number;
		completionTokens: number;
		costUsd: number;
		error?: string;
	};
	assert.equal(answer.ok, true, answer.error);
	assert.equal(answer.text, "The loader is quick.");
	assert.equal(answer.model, "hemmingway-1");
	assert.equal(answer.promptTokens, 30);
	assert.equal(answer.cachedTokens, 10);
	assert.equal(answer.completionTokens, 8);
	assert.ok(Math.abs(answer.costUsd - (20 * 0.72 + 10 * 0.072 + 8 * 2.7) / 1e6) < 1e-12);
	assert.equal(seen.length, 1, "one request for one rewrite");
	assert.equal(
		seen[0]?.authorization,
		"Bearer sk-test-abcdef-1234",
		"the key went out from the server, not the worker",
	);
	assert.equal(seen[0]?.body.model, "hemmingway-1");
	assert.equal(seen[0]?.body.enable_thinking, false);
	assert.equal(seen[0]?.body.messages?.[1]?.content, "The loader is fast.");

	// The service refusing answers why, not a throw.
	hemmingwayStandIn([], 401, { error: { message: "invalid api key" } });
	const refused = (await script(`return await tools.${REWRITE_TOOL}({ text: "The loader is fast." });`)) as {
		ok: boolean;
		error?: string;
	};
	assert.equal(refused.ok, false);
	assert.match(refused.error ?? "", /HTTP 401: invalid api key/);
});

it("lists the key's models when the key is saved, sends the chosen model and thinking level, and shows what was spent", async () => {
	const { pi, thing } = await seeded();
	const own = await owner(t, context);
	const seen: Seen[] = [];
	hemmingwayStandIn(seen);
	const listed = await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(HemmingwaySettingsKind.contract, { workspace: pi, thing });
			try {
				const edit = withTicks(ref, "edit");
				assert.ok(edit !== undefined);
				await edit.setKey({ key: "sk-test-abcdef-1234" }, ctx);
				await edit.setEnabled({ on: true }, ctx);
				await until(ref.models!, (list) => list.length > 0, within("the models listed", ctx));
				return {
					list: [...(ref.models?.value ?? [])],
					model: ref.model?.value,
					thinking: ref.thinking?.value,
					spend: ref.spend24h?.value,
					count: ref.rewrites24h?.value,
				};
			} finally {
				ref.release();
			}
		},
		context,
		{ principal: own },
	);
	assert.deepEqual(listed.list, ["hemmingway-1.5", "hemmingway-1", "hemmingway-27b", "Hemmingway-Script"]);
	assert.equal(listed.model, "hemmingway-1", "the preservation pass's model until another is chosen");
	assert.equal(listed.thinking, "off");
	assert.equal(listed.spend, 0);
	assert.equal(listed.count, 0);
	assert.equal(
		seen.find((one) => one.url === HEMMINGWAY_MODELS_URL)?.authorization,
		"Bearer sk-test-abcdef-1234",
		"saving the key lists its models with the key",
	);
	seen.length = 0;

	const first = (await script(`return await tools.${REWRITE_TOOL}({ text: "The loader is fast." });`)) as {
		ok: boolean;
		error?: string;
		costUsd: number;
	};
	assert.equal(first.ok, true, first.error);
	const cost = (20 * 0.72 + 10 * 0.072 + 8 * 2.7) / 1e6;
	assert.ok(Math.abs(first.costUsd - cost) < 1e-12);
	assert.equal(seen[0]?.body.model, "hemmingway-1");
	assert.equal(seen[0]?.body.enable_thinking, false);

	const after = await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(HemmingwaySettingsKind.contract, { workspace: pi, thing });
			try {
				const edit = withTicks(ref, "edit");
				assert.ok(edit !== undefined);
				await edit.setModel({ model: "hemmingway-1.5" }, ctx);
				await edit.setThinking({ thinking: "xhigh" }, ctx);
				await until(ref.model!, (value) => value === "hemmingway-1.5", within("the model chosen", ctx));
				await until(ref.thinking!, (value) => value === "xhigh", within("the thinking chosen", ctx));
				return {
					spend24h: ref.spend24h?.value ?? 0,
					spend30d: ref.spend30d?.value ?? 0,
					rewrites24h: ref.rewrites24h?.value ?? 0,
				};
			} finally {
				ref.release();
			}
		},
		context,
		{ principal: own },
	);
	assert.ok(Math.abs(after.spend24h - cost) < 1e-9, "the rewrite's cost is in the last 24 hours");
	assert.ok(Math.abs(after.spend30d - cost) < 1e-9);
	assert.equal(after.rewrites24h, 1);

	seen.length = 0;
	const second = (await script(`return await tools.${REWRITE_TOOL}({ text: "The loader is fast." });`)) as {
		ok: boolean;
		error?: string;
	};
	assert.equal(second.ok, true, second.error);
	assert.equal(seen[0]?.body.model, "hemmingway-1.5", "the chosen model reaches the request");
	assert.equal(seen[0]?.body.reasoning_effort, "xhigh", "the chosen thinking level reaches the request");
	assert.equal(seen[0]?.body.enable_thinking, undefined);
});
