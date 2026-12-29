// A thread that works in a worktree of its own has it named dimly at the right of its row, while it works and once it
// rests; a thread in the session's own folder, and one that waits, show none. The orchestrator makes the worktrees with
// `make_worktree` and hands each to its thread as its `location`.
import assert from "node:assert/strict";
import { cp, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type KindName, PI_WORKSPACE, Workspace } from "@earendil-works/pi-roam/v1";
import {
	callAnswer,
	DESKTOP,
	type OpenedPage,
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
} from "@earendil-works/pi-roam/v1/testing";
import { knownConflicts } from "./card-conflicts.ts";
import { pluginCopy } from "./plugin-copy.ts";

/** The repository the worktrees are of: a name of its own, so the test removes from the home only what it made. */
const REPO = `pi-projects-worktree-${Date.now().toString(36)}${Math.floor(Math.random() * 1e6)}`;
const MODELS = "benv.test-worktree-models";

let base: string;
let copy: Awaited<ReturnType<typeof pluginCopy>>;
let page: OpenedPage;

beforeEach(async () => {
	base = await realpath(await mkdtemp(join(tmpdir(), "pi-projects-worktree-")));
	copy = await pluginCopy();
	page = await openPage(
		{
			plugins: [copy.dir, await modelsByTask(join(base, "models"))],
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
		await copy?.remove();
		await rm(base, { recursive: true, force: true });
		const projects = join(homedir(), ".pi-projects");
		for (const name of await readdir(projects).catch(() => [] as string[]))
			if (name === REPO || name.startsWith(`${REPO}-`))
				await rm(join(projects, name), { recursive: true, force: true });
	}
});

/**
 * Pi Roam's scripted models with a script for each conversation, by the first word of its first message when that ends
 * with a colon, else `main` (as `thread-lines.e2e.test.ts` does).
 */
async function modelsByTask(dir: string): Promise<string> {
	await cp(TEST_MODEL_PROVIDER, dir, { recursive: true });
	const change = async (name: string, from: string, to: string) => {
		const code = await readFile(join(dir, name), "utf8");
		assert.ok(code.includes(from), `${name} of the scripted models is another now`);
		await writeFile(
			join(dir, name),
			code.replace(from, () => to),
		);
	};
	await change("plugin.json", '"pi.test-model-provider"', `"${MODELS}", "version": "0.0.1"`);
	await change("contract.ts", 'plugin("pi.test-model-provider")', `plugin("${MODELS}")`);
	await change(
		"worker.ts",
		"faux.setResponses([",
		`const asked = JSON.stringify(context.messages.find(({ role }) => role === "user")?.content ?? "");
			const scripts = JSON.parse(script[0]!) as Record<string, string[]>;
			script.splice(0, script.length, ...(scripts[Object.keys(scripts).find((key) => asked.includes(key + ":")) ?? "main"] ?? []));
			if (script[Math.min(answered, script.length - 1)] === "fail") throw new Error("Out of credit");
			faux.setResponses([`,
	);
	return dir;
}

/** A conversation's code: `until(sign)` holds it until the test gives the sign. */
const code = (body: string) =>
	callAnswer("codemode", {
		code: `const note = (args) => tools.apo__project_orchestrator__project__note(args);
const until = (sign) => tools.bash({ command: "while [ ! -e ${base}/" + sign + " ]; do sleep 0.05; done" });
${body}`,
	});

/** Gives the sign `signs`, letting the threads waiting on them go on. */
const go = (...signs: string[]) => Promise.all(signs.map((sign) => writeFile(join(base, sign), "")));

const NAMES = {
	clips: "Cut trailers",
	export: "Export comments",
	waiting: "Wait for review",
	check: "Check the repository",
	audit: "Audit the export",
};

/**
 * What each thread does: `clips` is given a worktree, `export` works in the session's folder, `waiting` holds, `check`
 * reports back so the orchestrator gets another turn, and `audit` is then started where `export` works.
 */
const scripts = (): Record<string, readonly string[]> => ({
	main: [
		code(`const bash = async (command) => (await tools.bash({ command })).output.trim();
const repo = await bash("mkdir -p ${REPO} && cd ${REPO} && git init -q -b main && echo one > a.txt && git add . && git -c user.name=T -c user.email=t@t commit -qm one && pwd");
const before = await bash("pwd");
const cut = await tools.apo__project_orchestrator__project__make_worktree({ repo, branch: "cut-trailers" });
const after = await bash("pwd");
if (after !== before) throw new Error("make_worktree moved the orchestrator");
// An idempotent retry after provisioning adopts the exact existing worktree.
const cutAgain = await tools.apo__project_orchestrator__project__make_worktree({ repo, branch: "cut-trailers" });
if (cutAgain.folder !== cut.folder || cutAgain.adopted !== true) throw new Error("retry did not adopt the worktree");
const hold = await tools.apo__project_orchestrator__project__make_worktree({ repo, branch: "wait-for-review" });
await tools.pi__subagents__tools__spawn({ name: "Cut trailers", task: "clips: Make the trailer.", location: { folder: cut.folder } });
await tools.pi__subagents__tools__spawn({ name: "Export comments", task: "export: Export the review comments." });
await tools.pi__subagents__tools__spawn({ name: "Wait for review", task: "waiting: Wait for the review.", location: { folder: hold.folder } });
await tools.pi__subagents__tools__spawn({ name: "Check the repository", task: "check: Look at the repository." });`),
		"Three threads started, and one checking the repository.",
		// Woken by the check's report: another thread into the folder the export works in.
		code('await tools.pi__subagents__tools__spawn({ name: "Audit the export", task: "audit: Check the export." });'),
		"One more thread to audit the export.",
	],
	clips: [
		code(`await note({ line: "Cutting the trailer", steps: ["Cut it", "Share it"], done: 0 });
await until("clips-end");`),
		"The trailer is cut.",
	],
	export: [
		code(`await note({ line: "Reading how comments are kept" });
await until("all-end");`),
		"The export is done.",
	],
	waiting: [code(`await note({ line: "Holding for the review", status: "waiting" });`), "Holding for the review."],
	check: [code(`await note({ line: "Looking at the repository" });`), "The repository is ready."],
	audit: [
		code(`await note({ line: "Auditing the export" });
await until("all-end");`),
		"The export checks out.",
	],
});

/** Pi's own workspace, with the scripted models in it. */
const withModels = (script = scripts()) =>
	page.server.host.root(
		async (ctx) => {
			const place = await ctx.get(Workspace, { workspace: PI_WORKSPACE });
			const input = { script: [JSON.stringify(script)] };
			await place.makeThing!({ kind: `${MODELS}.faux` as KindName, name: "Faux", input }, ctx);
			return place.info.value.workspace;
		},
		context,
		{ principal: page.as },
	);

/** Makes a project and asks its orchestrator for `ask`. */
const begin = async (pi: string, name: string, ask: string) => {
	const { browser } = page;
	await page.open(`/w/${pi}?app=pi.coding.app`);
	await browser.settled("[data-projects-new]");
	await browser.click("[data-projects-new]");
	await browser.settled('input[aria-label="Project name"]');
	await browser.type('input[aria-label="Project name"]', name);
	await browser.click('[data-sheet-frame] button[type="submit"]');
	await browser.settled("[data-projects-panel]");
	await browser.type('[data-coding-session] [contenteditable="true"]', ask);
	await browser.enter();
};

it("names a working or idle thread's worktree dimly at its row's end, and no other thread's", async () => {
	const { server, browser } = page;
	const pi = await withModels();
	await begin(pi, "Trailer", "Make the trailer, export the comments, and hold one for review.");

	// Five threads: three at work, one on hold, one resting. Only the one in a worktree of its own has its worktree
	// named.
	await browser.wait("document.querySelectorAll('[data-projects-thread]').length === 5");
	await browser.wait(
		'document.querySelector(\'[data-projects-group="working"] [data-projects-worktree="cut-trailers"]\') !== null',
	);
	await browser.wait("document.querySelector('[data-projects-group=\"waiting\"] [data-projects-thread]') !== null");
	assert.equal(await browser.evaluate("document.querySelectorAll('[data-projects-worktree]').length"), 1);
	const worktree = await browser.evaluate<string>("document.querySelector('[data-projects-worktree]').title");
	assert.ok(
		worktree.startsWith(join(homedir(), ".pi-projects", `${REPO}-`)),
		`the worktree is keyed by its canonical repository, not its basename: ${worktree}`,
	);
	assert.ok(worktree.endsWith("/cut-trailers"));
	const look = await browser.evaluate<{
		group: string;
		named: string;
		worktree: string;
		text: string;
		title: string;
		afterName: boolean;
		beforeTime: boolean;
		dim: boolean;
		inside: boolean;
	}>(`(() => {
		const label = document.querySelector('[data-projects-worktree]');
		const row = label.closest('[data-projects-thread]');
		const name = [...row.children].find((child) => child.textContent === 'Cut trailers');
		const time = row.querySelector('[data-projects-when]');
		const color = (element) => getComputedStyle(element).color;
		const box = row.getBoundingClientRect();
		const text = label.getBoundingClientRect();
		return {
			group: label.closest('[data-projects-group]').dataset.projectsGroup,
			named: name === undefined ? '' : name.textContent,
			worktree: label.dataset.projectsWorktree,
			text: label.textContent,
			title: label.title,
			afterName: name !== undefined && !!(name.compareDocumentPosition(label) & Node.DOCUMENT_POSITION_FOLLOWING),
			beforeTime: !!(label.compareDocumentPosition(time) & Node.DOCUMENT_POSITION_FOLLOWING),
			dim: name !== undefined && color(label) !== color(name) && color(label) === color(time),
			inside: text.right <= box.right + 1 && box.right <= row.parentElement.getBoundingClientRect().right + 1,
		};
	})()`);
	assert.deepEqual(look, {
		group: "working",
		named: NAMES.clips,
		worktree: "cut-trailers",
		text: "cut-trailers",
		title: worktree,
		afterName: true,
		beforeTime: true,
		dim: true,
		inside: true,
	});

	// The thread started where the export already works was told, in its task, to make its own worktree first.
	await browser.evaluate(
		"[...document.querySelectorAll('[data-projects-thread]')].find((row) => row.textContent.includes('Audit the export')).click()",
	);
	await browser.wait(
		"document.querySelector('[data-projects-thread-view]')?.textContent.includes('Note from the project')",
	);
	const asked = await browser.text("[data-projects-thread-view]");
	assert.match(asked, /Note from the project: .*"Export comments".* also works? in .+ right now\./);
	assert.match(asked, /first call apo__project_orchestrator__project__make_worktree with the repository/);
	await browser.click('[data-projects-thread-view] [aria-label="Back to threads"]');
	await browser.settled("[data-projects-worktree]");

	// Resting, it still names its worktree: it is still where its work is.
	await go("clips-end");
	await browser.wait(
		'document.querySelector(\'[data-projects-group="idle"] [data-projects-worktree="cut-trailers"]\') !== null',
	);
	assert.equal(await browser.evaluate("document.querySelectorAll('[data-projects-worktree]').length"), 1);
	await go("all-end");
	await browser.wait("document.querySelector('[data-projects-working]') === null");
	assert.deepEqual(browser.errors, []);
	assert.deepEqual(server.errors, []);
});
