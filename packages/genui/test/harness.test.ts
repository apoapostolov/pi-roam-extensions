// The show tool with an agent on a faux model (`testHarness`): a codemode script calls it, the board request is
// raised with the canonical blocks as the tool read them, the prompt section asks for a board when one fits, and the
// person's answer settles the request.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	Request as RequestContract,
	type RequestId,
	type RequestView,
} from "@earendil-works/pi-roam/v1";
import {
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { GenuiRequest, GenuiToolsKind } from "../contract.ts";
import { GENUI_GUIDANCE } from "../guide.ts";
import { GENUI_SHOW } from "../names.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let h: TestHarness;
beforeEach(async () => {
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [ROOT] }, context);
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

const readRequest = async (request: RequestId): Promise<RequestView> => {
	const principal = await owner(t, context);
	return t.host.root(
		async (ctx) => {
			const read = (await ctx.get(RequestContract, { request })).read;
			assert.ok(read !== undefined, "the owner reads the request");
			return read({}, ctx);
		},
		context,
		{ principal },
	);
};

it("raises the board request from the agent's script and asks for a board in its prompt", async () => {
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("codemode", {
					code:
						`return await tools.${GENUI_SHOW}({ title: "Plan", blocks: [` +
						'{ type: "heading", text: "Kyoto" }, ' +
						'{ type: "checklist", title: "Pack", items: [{ id: "passport", text: "Passport" }, "Jacket"] }, ' +
						'{ type: "chart", kind: "bar", x: ["Q1", "Q2"], series: [{ name: "Sales", data: [1, 2] }] }' +
						'], follow_ups: [{ label: "More", run: "Tell me more" }] });',
				}),
			],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("Your board.")]),
	]);
	assert.equal((await h.ask("Plan my trip", context)).status, "done");
	const result = h.results()[0];
	assert.ok(result !== undefined && !result.isError, result?.text);
	const receipt = JSON.parse(result.text.slice(result.text.indexOf("{"))) as { request: RequestId };
	const view = await readRequest(receipt.request);
	assert.equal(view.type, GenuiRequest.name);
	assert.equal(view.description, "Plan");
	assert.equal(view.waiting, "Waiting for your response");
	const input = view.input as {
		title: string;
		blocks: { type: string }[];
		follow_ups: { label: string; run: string }[];
	};
	assert.equal(input.title, "Plan");
	assert.deepEqual(
		input.blocks.map((b) => b.type),
		["heading", "checklist", "chart"],
	);
	assert.deepEqual(input.follow_ups, [{ label: "More", run: "Tell me more" }]);
	const sections = h.sections();
	assert.match(sections.get("genui") ?? "", new RegExp(GENUI_SHOW));
	assert.match(sections.get("genui") ?? "", /apo__genui__tools__show/);
	assert.match(GENUI_GUIDANCE, /interactive|blocks/);

	// The first answer settles the request with the message the board's response composed.
	const principal = await owner(t, context);
	const answer = { text: "Pack:\n- Passport\n- Jacket" };
	await t.host.root(
		async (ctx) => {
			const answerRequest = (await ctx.get(RequestContract, { request: receipt.request })).answer;
			assert.ok(answerRequest !== undefined, "the owner answers the request");
			await answerRequest({ answer }, ctx);
		},
		context,
		{ principal },
	);
	const settled = await readRequest(receipt.request);
	assert.equal(settled.outcome?.kind, "resolved");
	assert.equal(settled.youAnswered, true);
	assert.deepEqual(settled.yourAnswer, answer);
});

it("refuses a wrong board inside the script and returns the usage text for an empty call", async () => {
	h.respond([
		fauxAssistantMessage(
			[fauxToolCall("codemode", { code: `return await tools.${GENUI_SHOW}({ blocks: [{ type: "chart" }] });` })],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("Fixed?")]),
	]);
	assert.equal((await h.ask("Draw", context)).status, "done");
	const failed = h.results()[0];
	assert.ok(failed === undefined || failed.isError || /Not drawn/.test(failed.text), failed?.text);
});

it("leaves out blocks switched off here, refuses a board that uses one, and drops the tool when show is off", async () => {
	// Pi's seeded GenUI thing, the one the session's worker holds unless a nearer place overrides it.
	const things = await thingsStore(t.host, context);
	const seeded = (await things.placesIn(things.pi, context)).find((row) => row.kind === GenuiToolsKind.name);
	assert.ok(seeded !== undefined, "the GenUI thing is seeded in Pi");
	const principal = await owner(t, context);
	// Ideas turned off by hand stays off through a preset that would turn it on; the off preset's own ideas off is
	// not a manual pick.
	const kept = await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(GenuiToolsKind.contract, { workspace: things.pi, thing: seeded.thing });
			await ref.setPreset!({ preset: "full" }, ctx);
			await ref.switchTool!({ tool: "ideas", on: false }, ctx);
			const afterStandard = await ref.setPreset!({ preset: "standard" }, ctx);
			await ref.setPreset!({ preset: "off" }, ctx);
			const afterOff = await ref.setPreset!({ preset: "minimal" }, ctx);
			await ref.switchTool!({ tool: "ideas", on: true }, ctx);
			return { afterStandard, afterOff };
		},
		context,
		{ principal },
	);
	assert.ok(kept.afterStandard.includes("ideas"), "ideas off by hand stays off");
	assert.ok(!kept.afterOff.includes("ideas"), "the off preset does not make ideas off manual");

	// The owner switches charts off and the interactive group off on Pi's GenUI thing.
	const off = await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(GenuiToolsKind.contract, { workspace: things.pi, thing: seeded.thing });
			assert.ok(ref.switchTool !== undefined && ref.switchGroup !== undefined, "the owner may switch GenUI");
			// New things are seeded with the standard preset; start this test from everything on (full).
			await ref.setPreset!({ preset: "full" }, ctx);
			await ref.switchTool({ tool: "chart", on: false }, ctx);
			return ref.switchGroup({ group: "interactive", on: false }, ctx);
		},
		context,
		{ principal },
	);
	assert.deepEqual(off, [
		"chart",
		"checklist",
		"form",
		"actions",
		"suggestions",
		"button",
		"calendar_add",
		"standin_photos",
	]);

	// The catalog read on demand lists only the kinds still on.
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("codemode", {
					code: 'const ns = await describeNamespace("apo__genui__tools"); const text = ns.instructions ?? ""; const line = text.split("Block kinds on here")[1] ?? ""; return { hasChart: line.includes("chart"), hasKpis: line.includes("kpis"), hasChecklist: line.includes("checklist") };',
				}),
			],
			{
				stopReason: "toolUse",
			},
		),
		fauxAssistantMessage([fauxText("Noted.")]),
	]);
	assert.equal((await h.ask("What can you draw?", context)).status, "done");
	const guide = h.results()[0];
	assert.ok(guide !== undefined && !guide.isError, guide?.text);
	assert.match(guide.text, /"hasKpis":true/);
	assert.match(guide.text, /"hasChart":false/);
	assert.match(guide.text, /"hasChecklist":false/);

	// A board using a block switched off is refused before anything is raised, naming what may be drawn.
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("codemode", {
					code: `return await tools.${GENUI_SHOW}({ blocks: [{ type: "chart", kind: "bar", x: ["A"], series: [{ name: "S", data: [1] }] }] });`,
				}),
			],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("No chart then.")]),
	]);
	assert.equal((await h.ask("Draw a chart", context)).status, "done");
	const refused = h.results().at(-1);
	assert.ok(refused !== undefined && /switched off here: chart/.test(refused.text), refused?.text);

	// With show switched off the tool and its prompt section are gone.
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(GenuiToolsKind.contract, { workspace: things.pi, thing: seeded.thing });
			assert.ok(ref.switchTool !== undefined, "the owner may switch GenUI");
			await ref.switchTool({ tool: "show", on: false }, ctx);
		},
		context,
		{ principal },
	);
	h.respond([fauxAssistantMessage([fauxText("Boards are off here.")])]);
	assert.equal((await h.ask("Hello", context)).status, "done");
	assert.equal(h.sections().get("genui"), undefined);
});

it("offers find_photos only while a photo block is switched on, and names it in the prompt and the guide", async () => {
	// Every block on: find_photos is among the codemode tools and the prompt names it.
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code: "return Object.keys(tools);" })], {
			stopReason: "toolUse",
		}),
		fauxAssistantMessage([fauxText("Ready.")]),
	]);
	assert.equal((await h.ask("Hello", context)).status, "done");
	const listed = h.results()[0];
	assert.ok(listed !== undefined && !listed.isError, listed?.text);
	assert.match(listed.text, /apo__genui__tools__find_photos/);
	assert.match(h.sections().get("genui") ?? "", /find_photos/);
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("codemode", {
					code: 'const ns = await describeNamespace("apo__genui__tools"); return { photos: (ns.instructions ?? "").includes("find_photos") };',
				}),
			],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("Noted.")]),
	]);
	assert.equal((await h.ask("Which tools?", context)).status, "done");
	assert.match(h.results().at(-1)?.text ?? "", /"photos":true/);

	// The owner switches both photo blocks off on Pi's GenUI thing: the tool and its mentions go.
	const things = await thingsStore(t.host, context);
	const seeded = (await things.placesIn(things.pi, context)).find((row) => row.kind === GenuiToolsKind.name);
	assert.ok(seeded !== undefined, "the GenUI thing is seeded in Pi");
	const principal = await owner(t, context);
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(GenuiToolsKind.contract, { workspace: things.pi, thing: seeded.thing });
			try {
				assert.ok(ref.switchTool !== undefined, "the owner may switch GenUI");
				await ref.switchTool({ tool: "images", on: false }, ctx);
				await ref.switchTool({ tool: "image", on: false }, ctx);
			} finally {
				ref.release();
			}
		},
		context,
		{ principal },
	);
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code: "return Object.keys(tools);" })], {
			stopReason: "toolUse",
		}),
		fauxAssistantMessage([fauxText("No photos then.")]),
	]);
	assert.equal((await h.ask("Again", context)).status, "done");
	assert.doesNotMatch(h.results().at(-1)?.text ?? "", /find_photos/);
	assert.doesNotMatch(h.sections().get("genui") ?? "", /find_photos/);
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("codemode", {
					code: 'const ns = await describeNamespace("apo__genui__tools"); return { photos: (ns.instructions ?? "").includes("find_photos") };',
				}),
			],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("Noted.")]),
	]);
	assert.equal((await h.ask("Which now?", context)).status, "done");
	assert.match(h.results().at(-1)?.text ?? "", /"photos":false/);
});
