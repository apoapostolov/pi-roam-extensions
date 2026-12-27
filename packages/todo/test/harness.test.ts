// The todo tools with an agent on a faux model (`testHarness`): a script adds a task and a batch, updates a status,
// reads one with what it blocks and lists the rest; an illegal transition comes back as an error; the list survives a
// worker restart; the prompt section asks for a todo list.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { TODO_CLEAR, TODO_CREATE, TODO_DELETE, TODO_GET, TODO_LIST, TODO_UPDATE } from "../names.ts";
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

function answer(value: unknown): void {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code: `return await (async () => { ${value} })();` })], {
			stopReason: "toolUse",
		}),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
}

it("creates, updates, reads and lists tasks through the session's board, and asks for a list in the prompt", async () => {
	answer(`
		const one = await tools.${TODO_CREATE}({ subject: "Write the parser", activeForm: "writing the parser" });
		const batch = await tools.${TODO_CREATE}({ tasks: [{ subject: "Design" }, { subject: "Tests", blockedBy: [1] }] });
		const moved = await tools.${TODO_UPDATE}({ id: 1, status: "in_progress" });
		const got = await tools.${TODO_GET}({ id: 1 });
		const listed = await tools.${TODO_LIST}({});
		return { one, batch, moved, got, listed };
	`);
	assert.equal((await h.ask("Track the parser work.", context)).status, "done");
	const result = h.results().at(-1);
	assert.ok(result !== undefined && !result.isError, result?.text);
	const value = jsonValue(result.text) as {
		one: { tasks: { id: number; subject: string; status: string; activeForm: string }[] };
		batch: { tasks: { id: number; blockedBy: number[] }[] };
		moved: { task: { status: string }; changed: boolean };
		got: { task: { id: number; status: string }; blocks: number[] };
		listed: { tasks: { id: number; status: string }[] };
	};
	assert.deepEqual(
		value.one.tasks.map((task) => [task.id, task.subject, task.activeForm, task.status]),
		[[1, "Write the parser", "writing the parser", "pending"]],
	);
	assert.deepEqual(
		value.batch.tasks.map((task) => [task.id, task.blockedBy]),
		[
			[2, []],
			[3, [1]],
		],
	);
	assert.deepEqual(value.moved, {
		task: {
			id: 1,
			subject: "Write the parser",
			description: "",
			activeForm: "writing the parser",
			status: "in_progress",
			blockedBy: [],
			owner: "",
			important: false,
		},
		changed: true,
	});
	assert.deepEqual(value.got, {
		task: {
			id: 1,
			subject: "Write the parser",
			description: "",
			activeForm: "writing the parser",
			status: "in_progress",
			blockedBy: [],
			owner: "",
			important: false,
		},
		blocks: [3],
	});
	assert.deepEqual(
		value.listed.tasks.map((task) => [task.id, task.status]),
		[
			[1, "in_progress"],
			[2, "pending"],
			[3, "pending"],
		],
	);
	const section = h.sections().get("todo") ?? "";
	assert.ok(section.includes(TODO_CREATE), section);
	assert.ok(section.includes(TODO_UPDATE), section);
	assert.ok(section.includes(TODO_LIST), section);
	assert.ok(section.includes(TODO_GET), section);
	assert.ok(section.includes("three or more steps"), section);
	assert.ok(section.includes("single lookup or one mechanical edit needs no task list"), section);
	assert.ok(section.includes("blockedBy"), section);
	assert.ok(section.includes("do not leave a stale list behind"), section);
	assert.ok(section.includes("marked `important` is a priority"), section);
});

it("refuses an illegal transition as an error result, hides a deleted task and clears the list", async () => {
	answer(`
		await tools.${TODO_CREATE}({ subject: "A" });
		await tools.${TODO_CREATE}({ subject: "B" });
		await tools.${TODO_DELETE}({ id: 2 });
		await tools.${TODO_UPDATE}({ id: 1, status: "completed" });
		return await tools.${TODO_UPDATE}({ id: 1, status: "in_progress" });
	`);
	await h.ask("Finish A.", context);
	const result = h.results().at(-1);
	assert.equal(result?.isError, true, result?.text);
	assert.match(result?.text ?? "", /illegal transition completed → in_progress/);

	answer(`
		const hidden = await tools.${TODO_LIST}({});
		const all = await tools.${TODO_LIST}({ includeDeleted: true });
		const got = await tools.${TODO_GET}({ id: 1 });
		const cleared = await tools.${TODO_CLEAR}({});
		const after = await tools.${TODO_LIST}({});
		return { hidden, all, got, cleared, after };
	`);
	await h.ask("Show the list and clear it.", context);
	const value = jsonValue(h.results().at(-1)!.text) as {
		hidden: { tasks: { id: number }[] };
		all: { tasks: { id: number; status: string }[] };
		got: { blocks: number[] };
		cleared: { cleared: number };
		after: { tasks: unknown[] };
	};
	assert.deepEqual(
		value.hidden.tasks.map((task) => task.id),
		[1],
	);
	assert.deepEqual(
		value.all.tasks.map((task) => [task.id, task.status]),
		[
			[1, "completed"],
			[2, "deleted"],
		],
	);
	assert.deepEqual(value.got.blocks, []);
	assert.deepEqual(value.cleared, { cleared: 1 });
	assert.deepEqual(value.after.tasks, []);
});

it("keeps the list across a worker restart", async () => {
	answer(`
		return await tools.${TODO_CREATE}({ subject: "Survives" });
	`);
	await h.ask("Add one.", context);
	await h.restart(context);
	answer(`
		return await tools.${TODO_LIST}({});
	`);
	await h.ask("List it.", context);
	const value = jsonValue(h.results().at(-1)!.text) as { tasks: { subject: string }[] };
	assert.deepEqual(
		value.tasks.map((task) => task.subject),
		["Survives"],
	);
});
