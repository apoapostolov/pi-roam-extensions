// Project Management gates tags and story points: off by default, tag calls are refused while off, and turning it
// on lets the tools create and update freeform tags with weights that the panel uses for weighted progress.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, withTicks } from "@earendil-works/pi-roam/v1";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { TodoSettingsKind } from "../contract.ts";
import { TODO_CREATE, TODO_LIST, TODO_UPDATE } from "../names.ts";
import { jsonValue } from "./json-value.ts";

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

function answer(code: string): void {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code: `return await (async () => { ${code} })();` })], {
			stopReason: "toolUse",
		}),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
}

async function setProjectManagement(enabled: boolean): Promise<void> {
	const own = await owner(t, context);
	await t.host.root(
		async (ctx) => {
			const pi = await (await ctx.get(Things, {})).pi({}, ctx);
			const one = await ctx.get(OneThing, { kind: TodoSettingsKind.name });
			const ref = await ctx.get(TodoSettingsKind.contract, { workspace: pi, thing: one.thing.value });
			const edit = withTicks(ref, "edit");
			assert.ok(edit !== undefined);
			assert.equal(await edit.setProjectManagement({ enabled }, ctx), enabled);
		},
		context,
		{ principal: own },
	);
}

it("refuses tags while Project Management is off, then accepts, updates and clears them when on", async () => {
	answer(`return await tools.${TODO_CREATE}({ subject: "Tagged too soon", tags: [{ name: "epic", weight: 5 }] });`);
	await h.ask("Try tagging an epic.", context);
	const refused = h.results().at(-1);
	assert.equal(refused?.isError, true, "tags are refused while Project Management is off");
	assert.match(refused?.text ?? "", /Project Management/);

	await setProjectManagement(true);
	answer(`
		const made = await tools.${TODO_CREATE}({
			subject: "Ship the epic",
			tags: [{ name: "epic", weight: 5 }, { name: "feature", weight: 2 }],
		});
		const updated = await tools.${TODO_UPDATE}({
			id: made.tasks[0].id,
			tags: [{ name: "epic", weight: 8 }, { name: "approval", weight: 1 }],
		});
		const listed = await tools.${TODO_LIST}({});
		return { made, updated, listed };
	`);
	assert.equal((await h.ask("Tag the work.", context)).status, "done");
	const result = h.results().at(-1);
	assert.ok(result !== undefined && !result.isError, result?.text);
	const value = jsonValue(result.text) as {
		made: { tasks: { tags: { name: string; weight: number }[] }[] };
		updated: { task: { tags: { name: string; weight: number }[] } };
		listed: { tasks: { tags: { name: string; weight: number }[] }[] };
	};
	assert.deepEqual(value.made.tasks[0]?.tags, [
		{ name: "epic", weight: 5 },
		{ name: "feature", weight: 2 },
	]);
	assert.deepEqual(value.updated.task.tags, [
		{ name: "epic", weight: 8 },
		{ name: "approval", weight: 1 },
	]);
	assert.deepEqual(value.listed.tasks[0]?.tags, [
		{ name: "epic", weight: 8 },
		{ name: "approval", weight: 1 },
	]);
	const section = h.sections().get("todo") ?? "";
	assert.ok(section.includes("Project Management"), section);
	assert.ok(section.includes("epic 5"), section);

	await setProjectManagement(false);
	answer(`return await tools.${TODO_UPDATE}({ id: 1, tags: [] });`);
	await h.ask("Try clearing tags while off.", context);
	const clearedRefused = h.results().at(-1);
	assert.equal(clearedRefused?.isError, true, "tags remain gated when switching Project Management off");
});
