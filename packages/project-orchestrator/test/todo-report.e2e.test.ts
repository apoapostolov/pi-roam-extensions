// The plugin in the real app with the todo plugin's boards stood in for (`test/todo-fixture`) and a scripted model: a
// thread's row counts that thread's own todo list (three of seven, while the session's own board holds five of nine),
// quiet and without a border, and a thread's report of a problem
// reaches the orchestrator as a message and flags the thread's row. A full page for each: the app's own frames,
// session panel and conversation, as a person uses them.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	idOf,
	PI_WORKSPACE,
	ThingsList,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	callAnswer,
	DESKTOP,
	type OpenedPage,
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { ProjectKind } from "../contract.ts";
import { knownConflicts } from "./card-conflicts.ts";
import { pluginCopy } from "./plugin-copy.ts";
import { todoFixture } from "./todo-fixture.ts";

let copy: Awaited<ReturnType<typeof pluginCopy>>;
let todo: Awaited<ReturnType<typeof todoFixture>>;
let page: OpenedPage;

beforeEach(async () => {
	copy = await pluginCopy();
	todo = await todoFixture();
	page = await openPage(
		{
			plugins: [copy.dir, TEST_MODEL_PROVIDER, todo.dir],
			as: owner,
			viewport: DESKTOP,
			colorScheme: "dark",
			ownServer: "each case builds its own copy",
		},
		context,
	);
	await knownConflicts(page.browser);
});
afterEach(async () => {
	try {
		await page?.close(context);
	} finally {
		await todo?.remove();
		await copy?.remove();
	}
});

/** Pi's workspace, where the scripted model's provider thing lives. */
const piWorkspace = (): Promise<WorkspaceId> =>
	page.server.host.root(
		async (ctx) => (await ctx.get(Workspace, { workspace: PI_WORKSPACE })).info.value.workspace,
		context,
	);

/** Makes a project named `name` in the sidebar as a person does; its session's workspace. */
async function newProject(name: string): Promise<WorkspaceId> {
	await page.open(`/w/${await piWorkspace()}?app=pi.coding.app`);
	await page.browser.settled("[data-projects-new]");
	await page.browser.click("[data-projects-new]");
	await page.browser.settled('input[aria-label="Project name"]');
	await page.browser.type('input[aria-label="Project name"]', name);
	await page.browser.click('[data-sheet-frame] button[type="submit"]');
	await page.browser.settled("[data-projects-panel]");
	return (await page.browser.evaluate("location.pathname.split('/')[3]")) as WorkspaceId;
}

/** Asks the orchestrator to go: a message in the conversation's composer. */
async function go(): Promise<void> {
	await page.browser.settled('[data-coding-session] [contenteditable="true"]');
	await page.browser.type('[data-coding-session] [contenteditable="true"]', "Go.");
	await page.browser.enter();
}

it("shows each thread's own tasks done of all in its row, quiet and without a border", async () => {
	await testModelProvider(
		page.server,
		{
			workspace: await piWorkspace(),
			by: page.as,
			script: [
				callAnswer("codemode", {
					code: 'return await tools.pi__subagents__tools__spawn({ name: "Cut the trailer", task: "Start." });',
				}),
				callAnswer("codemode", {
					code: 'return await tools.pi__subagents__tools__spawn({ name: "Trim the title", task: "Start." });',
				}),
				"Started.",
				"Okay.",
			],
		},
		context,
	);
	await newProject("Films");
	await go();
	await page.browser.settled("[data-projects-thread]");
	await page.browser.settled("[data-projects-todo]");
	await page.browser.wait("document.querySelectorAll('[data-projects-todo]').length >= 2");
	assert.equal((await page.browser.text("[data-projects-todo]")).trim(), "3/7");
	// The chip: no edge of its own, the count, and under it a hairline track with its fill three sevenths along.
	const chip = await page.browser.evaluate<{
		track: string;
		fill: string;
		border: string;
		boxShadow: string;
		background: string;
		glyph: string | null;
		glyphDim: boolean | null;
	}>(`(() => {
		const chip = document.querySelector("[data-projects-todo]");
		const edge = getComputedStyle(chip);
		const track = chip.querySelector("[data-projects-todo-track]");
		const fill = track.firstElementChild;
		const glyph = chip.querySelector("svg");
		return {
			track: getComputedStyle(track).blockSize,
			fill: fill.style.width,
			border: [edge.borderTopWidth, edge.borderRightWidth, edge.borderBottomWidth, edge.borderLeftWidth].join(" "),
			boxShadow: edge.boxShadow,
			background: edge.backgroundColor,
			glyph: glyph === null ? null : getComputedStyle(glyph).color,
			glyphDim: glyph === null ? null : getComputedStyle(glyph).color === edge.color,
		};
	})()`);
	assert.ok(chip.glyph !== null && chip.glyph !== "rgb(0, 0, 0)");
	assert.deepEqual(chip, {
		track: "2px",
		fill: "43%",
		border: "0px 0px 0px 0px",
		boxShadow: "none",
		background: "rgba(0, 0, 0, 0)",
		glyph: chip.glyph,
		glyphDim: true,
	});
	// Every row puts its chip in the same column, a step left of its unread dot or time.
	const columns = await page.browser.evaluate<
		{ left: number; right: number; whenLeft: number; gap: number; nameGap: number }[]
	>(`(() => {
		const rows = [...document.querySelectorAll('[data-projects-thread]')].filter((row) => row.querySelector('[data-projects-todo]'));
		return rows.map((row) => {
			const name = row.children[0].getBoundingClientRect();
			const chip = row.querySelector('[data-projects-todo]').getBoundingClientRect();
			const when = row.querySelector('[data-projects-when]').getBoundingClientRect();
			return { left: Math.round(chip.left), right: Math.round(chip.right), whenLeft: Math.round(when.left), gap: Math.round(when.left - chip.right), nameGap: Math.round(chip.left - name.right) };
		});
	})()`);
	assert.ok(columns.length >= 2);
	assert.equal(new Set(columns.map((one) => one.left)).size, 1);
	assert.equal(new Set(columns.map((one) => one.right)).size, 1);
	for (const one of columns) {
		assert.ok(one.gap > 0 && one.gap <= 16, JSON.stringify(one));
		// No empty worktree column between the name and the widget.
		assert.ok(one.nameGap >= 0 && one.nameGap <= 28, JSON.stringify(one));
	}
	// A thread's name fills its column and is cut with an ellipsis, never wrapped onto a second line.
	const name = await page.browser.evaluate<{ whiteSpace: string; overflow: string; textOverflow: string }>(
		`(() => {
			const style = getComputedStyle(document.querySelector('[data-projects-thread] > span'));
			return { whiteSpace: style.whiteSpace, overflow: style.overflow, textOverflow: style.textOverflow };
		})()`,
	);
	assert.deepEqual(name, { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" });
	assert.deepEqual(page.browser.errors, []);
});

it("carries a thread's report of a problem to the orchestrator and flags its row", async () => {
	// The same call from the orchestrator is refused, so whichever conversation asks first, the thread's report lands
	// once and the refusal changes nothing.
	const report =
		'try { await tools.apo__project_orchestrator__project__report({ kind: "problem", summary: "No sandbox token" }); return "reported"; } catch (error) { return String(error); }';
	await testModelProvider(
		page.server,
		{
			workspace: await piWorkspace(),
			by: page.as,
			script: [
				callAnswer("codemode", {
					code: 'return await tools.pi__subagents__tools__spawn({ name: "Upload the cuts", task: "Upload them." });',
				}),
				callAnswer("codemode", { code: report }),
				callAnswer("codemode", { code: report }),
				"On it.",
				"Okay.",
			],
		},
		context,
	);
	const session = await newProject("Films");
	await go();
	// The thread's row says what it reported, in words: a warning, never colour alone.
	await page.browser.settled('[data-projects-report="problem"]');
	assert.match(await page.browser.text('[data-projects-report="problem"]'), /Problem: No sandbox token/);
	// The orchestrator hears it as the thread's message, in its own conversation.
	await page.browser.wait('document.body.textContent.includes("Thread report (problem): No sandbox token")');
	// And the project keeps its kind and its line, by the thread's conversation.
	await page.server.host.root(
		async (ctx) => {
			const things = await ctx.get(ThingsList, { workspace: session, kind: ProjectKind.name, from: "" });
			const { rows } = await until(things.list, (list) => list.rows.length > 0, ctx);
			const project = await ctx.get(ProjectKind.contract, {
				workspace: session,
				thing: idOf(ProjectKind, rows[0]!)!,
			});
			const reports = await until(project.reports!, (all) => Object.keys(all).length > 0, ctx);
			assert.deepEqual(
				Object.values(reports).map(({ kind, summary }) => [kind, summary]),
				[["problem", "No sandbox token"]],
			);
		},
		context,
		{ principal: page.as },
	);
	assert.deepEqual(page.browser.errors, []);
});
