// The markdown handoff file end to end: off by default, then on through the seeded general settings thing, the todo
// tools write TODO.md in the session's working folder and board edits (the panel's path) keep it in step.

import assert from "node:assert/strict";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, withTicks } from "@earendil-works/pi-roam/v1";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	builtInPlugin,
	ids,
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { TODO_MARKDOWN_FILE, TodoBoard, TodoSettingsKind, TodoThreadBoard } from "../contract.ts";
import { TODO_CREATE, TODO_UPDATE } from "../names.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let h: TestHarness;
let dir: string;

beforeEach(async () => {
	dir = await mkdtemp(join(tmpdir(), "todo-markdown-"));
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	const store = await thingsStore(t.host, context);
	const place = (await store.placesIn(store.pi, context)).find((row) => row.kind === "pi.environments.this-device");
	assert.ok(place?.thing !== undefined);
	h = await testHarness(
		t,
		{
			plugins: [ROOT, builtInPlugin("environments")],
			location: { machine: place.thing as never, folder: dir as never },
		},
		context,
	);
});

afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		try {
			await t?.close(context);
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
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

/** Turns Markdown on or off through the seeded settings thing, as its owner. */
async function setMarkdown(enabled: boolean): Promise<void> {
	const own = await owner(t, context);
	await t.host.root(
		async (ctx) => {
			const pi = await (await ctx.get(Things, {})).pi({}, ctx);
			const one = await ctx.get(OneThing, { kind: TodoSettingsKind.name });
			const ref = await ctx.get(TodoSettingsKind.contract, { workspace: pi, thing: one.thing.value });
			const edit = withTicks(ref, "edit");
			assert.ok(edit !== undefined, "the owner edits the general settings");
			assert.equal(await edit.setMarkdown({ enabled }, ctx), enabled);
		},
		context,
		{ principal: own },
	);
}

const markdown = () => readFile(join(dir, TODO_MARKDOWN_FILE), "utf8");

it("creates and keeps TODO.md in step with tool and panel changes only when Markdown is on", async () => {
	answer(`return await tools.${TODO_CREATE}({ subject: "First task" });`);
	assert.equal((await h.ask("Add the first task.", context)).status, "done");
	await assert.rejects(access(join(dir, TODO_MARKDOWN_FILE)), /ENOENT/, "off by default writes no file");

	await setMarkdown(true);
	answer(`
		await tools.${TODO_CREATE}({ subject: "Second task", owner: "ann" });
		await tools.${TODO_UPDATE}({ id: 1, status: "in_progress", activeForm: "working on it" });
		return await tools.${TODO_UPDATE}({ id: 2, status: "completed" });
	`);
	assert.equal((await h.ask("Track the work in markdown.", context)).status, "done");
	assert.ok(h.results().at(-1)?.isError !== true, h.results().at(-1)?.text);
	assert.equal(
		await markdown(),
		[
			"# Todos (1/2)",
			"",
			"- [ ] First task",
			"  - In progress: working on it",
			"- [x] Second task",
			"  - For ann",
			"",
		].join("\n"),
	);

	// The panel's paths go through TodoBoard: cancelling via bulk and cleaning completed tasks update the same file.
	const me = await owner(t, context);
	const client = await t.client(me, context);
	await client.root(async (ctx) => {
		const board = await ctx.get(TodoBoard, { session: h.session });
		await board.update!({ id: 1, status: "completed" }, ctx);
		await board.update!({ id: 2, status: "pending" }, ctx);
		await board.bulk!({ ids: [2], status: "cancelled", cancelReason: "handoff" }, ctx);
		await board.cleanup!({}, ctx);
	}, context);
	assert.equal(
		await markdown(),
		["# Todos (0/1)", "", "- [ ] Second task", "  - For ann", "  - Cancelled: handoff", ""].join("\n"),
	);

	// A conversation's own list never writes the session's TODO.md: the handoff stays the session's main list's.
	await client.root(async (ctx) => {
		const board = await ctx.get(TodoThreadBoard, { session: h.session, conversation: ids.conversation("2") });
		await board.create!({ subject: "A thread's task", owner: "ann" }, ctx);
		await board.update!({ id: 1, status: "completed" }, ctx);
	}, context);
	assert.equal(
		await markdown(),
		["# Todos (0/1)", "", "- [ ] Second task", "  - For ann", "  - Cancelled: handoff", ""].join("\n"),
	);

	await setMarkdown(false);
	await client.root(async (ctx) => {
		const board = await ctx.get(TodoBoard, { session: h.session });
		await board.update!({ id: 2, status: "pending" }, ctx);
	}, context);
	assert.equal(
		await markdown(),
		["# Todos (0/1)", "", "- [ ] Second task", "  - For ann", "  - Cancelled: handoff", ""].join("\n"),
	);
});
