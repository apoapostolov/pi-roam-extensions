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
import {
	TODO_BULK,
	TODO_CLEANUP,
	TODO_CLEAR,
	TODO_CREATE,
	TODO_DELETE,
	TODO_GET,
	TODO_LIST,
	TODO_NEXT,
	TODO_REORDER,
	TODO_UPDATE,
} from "../names.ts";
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
		moved: {
			task: {
				id: number;
				subject: string;
				description: string;
				activeForm: string;
				status: string;
				blockedBy: number[];
				owner: string;
				important: boolean;
				order: number;
				cancelReason: string;
				createdAt: number;
				updatedAt: number;
				completedAt: number | null;
				cancelledAt: number | null;
			};
			changed: boolean;
		};
		got: { task: { id: number; status: string } & Record<string, unknown>; blocks: number[] };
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
	const movedTask = { ...value.moved.task };
	assert.ok(movedTask.createdAt > 0 && movedTask.updatedAt >= movedTask.createdAt);
	assert.deepEqual(
		{ ...movedTask, createdAt: 0, updatedAt: 0 },
		{
			id: 1,
			subject: "Write the parser",
			description: "",
			activeForm: "writing the parser",
			status: "in_progress",
			blockedBy: [],
			owner: "",
			important: false,
			tags: [],
			order: 0,
			cancelReason: "",
			createdAt: 0,
			updatedAt: 0,
			completedAt: null,
			cancelledAt: null,
		},
	);
	assert.equal(value.moved.changed, true);
	assert.deepEqual(value.got.blocks, [3]);
	assert.equal(value.got.task.id, 1);
	assert.equal(value.got.task.status, "in_progress");
	assert.equal(value.got.task.subject, "Write the parser");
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
	for (const name of [TODO_REORDER, TODO_NEXT, TODO_BULK, TODO_CLEANUP]) {
		assert.ok(section.includes(name), section);
	}
	assert.ok(section.includes("insertAfterId"), section);
	assert.ok(section.includes("cancelled"), section);
});

it("inserts between tasks, reorders, cancels in bulk, reads next and cleans up through the tools", async () => {
	answer(`
		const a = await tools.${TODO_CREATE}({ subject: "A" });
		const b = await tools.${TODO_CREATE}({ subject: "B" });
		const inserted = await tools.${TODO_CREATE}({ tasks: [{ subject: "B1" }, { subject: "B2" }], insertAfterId: 2 });
		const reordered = await tools.${TODO_REORDER}({ ids: [1, 3, 4, 2] });
		const bulk = await tools.${TODO_BULK}({ ids: [2, 3], status: "cancelled", cancelReason: "dropped" });
		const done = await tools.${TODO_UPDATE}({ id: 1, status: "completed" });
		const next = await tools.${TODO_NEXT}({});
		const cleaned = await tools.${TODO_CLEANUP}({});
		const listed = await tools.${TODO_LIST}({});
		return { a, b, inserted, reordered, bulk, done, next, cleaned, listed };
	`);
	assert.equal((await h.ask("Change the plan.", context)).status, "done");
	const result = h.results().at(-1);
	assert.ok(result !== undefined && !result.isError, result?.text);
	const value = jsonValue(result.text) as {
		inserted: { tasks: { id: number; order: number }[] };
		reordered: { tasks: { id: number; order: number }[]; changed: boolean };
		bulk: { tasks: { id: number; status: string; cancelReason: string; cancelledAt: number | null }[] };
		done: { task: { status: string; completedAt: number | null } };
		next: { task: { id: number; status: string } | null };
		cleaned: { cleared: number };
		listed: { tasks: { id: number; status: string }[] };
	};
	assert.deepEqual(
		value.inserted.tasks.map((task) => [task.id, task.order]),
		[
			[3, 2],
			[4, 3],
		],
	);
	assert.deepEqual(
		value.reordered.tasks.map((task) => [task.id, task.order]),
		[
			[1, 0],
			[3, 1],
			[4, 2],
			[2, 3],
		],
	);
	assert.equal(value.reordered.changed, true);
	assert.deepEqual(
		value.bulk.tasks.map((task) => [task.id, task.status, task.cancelReason]),
		[
			[2, "cancelled", "dropped"],
			[3, "cancelled", "dropped"],
		],
	);
	assert.ok(value.bulk.tasks.every((task) => typeof task.cancelledAt === "number"));
	assert.equal(value.done.task.status, "completed");
	assert.equal(typeof value.done.task.completedAt, "number");
	assert.equal(value.next.task?.id, 4);
	assert.equal(value.next.task?.status, "pending");
	assert.deepEqual(value.cleaned, { cleared: 1 });
	assert.deepEqual(
		value.listed.tasks.map((task) => [task.id, task.status]),
		[
			[3, "cancelled"],
			[4, "pending"],
			[2, "cancelled"],
		],
	);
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
