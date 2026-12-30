// The whole plugin in the real app, in a browser, with real workers and a scripted model: a person makes a project in
// the sidebar and gives the orchestrator a task; its thread shows in the panel as needing them; they open it, resolve
// it, and take the project off the sidebar's list.
// `PROJECTS_SHOTS=<folder>` keeps a screenshot of each step.
import assert from "node:assert/strict";
import { chmod, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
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
	PHONE,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { type Place, ProjectKind } from "../contract.ts";
import { knownConflicts } from "./card-conflicts.ts";
import { pluginCopy } from "./plugin-copy.ts";

let copy: Awaited<ReturnType<typeof pluginCopy>>;
let page: OpenedPage;

/** A `gh` that opens pull request 7 and says how each stands: from 20 on merged, else open with a failed check. */
const GH = `#!/bin/sh
if [ "$2" = create ]; then echo "https://github.com/acme/films/pull/7"; exit; fi
case "$3" in
*/pull/2?) echo '{"state":"MERGED","isDraft":false,"title":"Older work","statusCheckRollup":[]}' ;;
*) echo '{"state":"OPEN","isDraft":false,"title":"Export comments","headRefOid":"abc1234def","statusCheckRollup":[{"conclusion":"FAILURE"}]}' ;;
esac
`;

beforeEach(async () => {
	const bin = await mkdtemp(join(tmpdir(), "pi-projects-gh-"));
	await writeFile(join(bin, "gh"), GH);
	await chmod(join(bin, "gh"), 0o755);
	process.env.PROJECT_ORCHESTRATOR_WATCH_MS = "1500";
	process.env.PATH = `${bin}${delimiter}${process.env.PATH}`;
	copy = await pluginCopy();
	page = await openPage(
		{
			plugins: [copy.dir, TEST_MODEL_PROVIDER],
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
	}
});

const shot = async (name: string) => {
	const folder = process.env.PROJECTS_SHOTS;
	if (folder !== undefined) await page.browser.screenshot(`${folder}/${name}.png`);
};

it("runs a project from its first message to a resolved thread", async () => {
	const { server, browser } = page;
	const pi = await server.host.root(
		async (ctx) => (await ctx.get(Workspace, { workspace: PI_WORKSPACE })).info.value.workspace,
		context,
	);
	// Each conversation takes the script from its start: the orchestrator spawns; the thread's own spawn is refused
	// (only the main agent may), and both then write a note and ask.
	await testModelProvider(
		server,
		{
			workspace: pi,
			by: page.as,
			script: [
				callAnswer("codemode", {
					code: 'const task = "Send comments to the agent."; let name = "It waited"; try { await tools.pi__subagents__tools__spawn({ name, task, once: true }); } catch (error) { if (String(error).includes("never waits")) name = "Export comments"; } return await tools.pi__subagents__tools__spawn({ name, task });',
				}),
				callAnswer("codemode", {
					code: 'const here = (await tools.bash({ command: "mkdir -p films outside && echo one > notes.md && echo two > films/cut.txt && pwd" })).output.trim(); await tools.apo__project_orchestrator__project__add_files({ paths: [here + "/films/cut.txt"] }); await tools.apo__project_orchestrator__project__remember({ line: "Films are 1080p" }); await tools.bash({ command: "git init -q repo && cd repo && git -c user.name=T -c user.email=t@t commit -qm one --allow-empty" }); const tree = await tools.apo__project_orchestrator__project__make_worktree({ repo: here + "/repo", branch: "t" + Date.now() + Math.floor(Math.random() * 1e6) }); const now = (await tools.bash({ command: "pwd" })).output.trim(); if (now === here) await tools.apo__project_orchestrator__project__remember({ line: "The orchestrator stayed" }); await tools.apo__project_orchestrator__project__remove_worktree({ folder: tree.folder }); await tools.pi__markdown_documents__document__make({ name: "Film studio", markdown: "# Films" }); const png = "iVBORw0KGgoAAAANSUhEUgAAAKAAAABkCAIAAACO1KzYAAABD0lEQVR42u3cMQ0AIAxFwapjwRpeWNCEjnro0KG5hP0n79aG+HeX3zqv/Oz27IbQgIUGLDRgwIDtArYL2C5gwEIDFhqw0IDtArYL2C5gwEIDFhqw0IABtwKLNXsXMGChAQsNGDBgu4DtArYLGLDQgIUGLDRgu4DtArYLGLDQgIUGLDRgwL3AYrmqFBqw0IABA7YL2C5gu4ABCw1YaMBCA7YL2C5gu4ABCw1YaMBCAwYM2K5/suy6qrQLGLDQgIUGLDRgu4DtArYLGLDQgIUGLDRgu4DtArYLGLDQgIUGLLR/siC5qrQL2C5gu4ABCw1YaMBCA7YL2C5gu4ABCw1YaMBCAwYM2C5gu4ABCz16NwETKTm39+H1IwAAAABJRU5ErkJggg=="; await tools.bash({ command: "echo " + png + " | base64 -d > frame.png; gh pr create --fill" }); await tools.apo__project_orchestrator__project__add_files({ paths: [here + "/frame.png"] }); for (const n of [21, 22, 23]) await tools.apo__project_orchestrator__project__note({ line: "The export works", status: "ready", pull_request: "https://github.com/acme/films/pull/" + n });  return await tools.pi__things__workspace__ask({ question: "Should resolved comments be sent too?", choices: ["Yes", "No"] });',
				}),
				"The export works. I need one decision.",
				"I started a thread for the export.",
				"Thanks.",
			],
		},
		context,
	);
	await page.open(`/w/${pi}?app=pi.coding.app`);
	await browser.settled("[data-projects-new]");
	const head = await browser.evaluate<{
		glyph: boolean;
		label: string;
		inActions: boolean;
		fontSize: string;
		fontWeight: string;
		lineHeight: string;
		colour: string;
		height: number;
		fresh: { fontSize: string; fontWeight: string; lineHeight: string; colour: string; height: number } | null;
	}>(`(() => {
		const head = document.querySelector('[data-projects-head]');
		const button = head.querySelector('button');
		const style = getComputedStyle(button);
		const fresh = document.querySelector('[data-coding-new]');
		const freshStyle = fresh === null ? null : getComputedStyle(fresh);
		return {
			glyph: button.querySelector('svg') !== null,
			label: button.textContent.trim(),
			inActions: document.querySelector('[data-coding-rail-actions] [data-projects-head]') !== null,
			fontSize: style.fontSize,
			fontWeight: style.fontWeight,
			lineHeight: style.lineHeight,
			colour: style.color,
			height: Math.round(button.getBoundingClientRect().height),
			fresh: fresh === null ? null : {
				fontSize: freshStyle.fontSize,
				fontWeight: freshStyle.fontWeight,
				lineHeight: freshStyle.lineHeight,
				colour: freshStyle.color,
				height: Math.round(fresh.getBoundingClientRect().height),
			},
		};
	})()`);
	assert.equal(head.glyph, true, "the header shows a glyph beside its name");
	assert.equal(
		head.label,
		"Projects",
		"the sidebar header says just Projects, though the plugin is Project Orchestrator",
	);
	assert.equal(head.inActions, true, "the header is one of the rail's header actions, beside + New");
	assert.deepEqual(
		{
			fontSize: head.fontSize,
			fontWeight: head.fontWeight,
			lineHeight: head.lineHeight,
			colour: head.colour,
			height: head.height,
		},
		head.fresh,
		"the header has + New's type, colour and height",
	);
	await shot("1-sidebar");
	await browser.click("[data-projects-new]");
	await browser.settled('input[aria-label="Project name"]');
	await browser.type('input[aria-label="Project name"]', "Hunk comments");
	await shot("2-new-project");
	await browser.click('[data-sheet-frame] button[type="submit"]');
	await browser.settled("[data-projects-panel]");
	await browser.settled("[data-projects-row]");
	// The Project Orchestrator header folds its list closed and open again.
	await browser.click("[data-projects-toggle]");
	await browser.wait("document.querySelector('[data-projects-section]') === null");
	assert.equal(
		await browser.evaluate("document.querySelector('[data-projects-toggle]').getAttribute('aria-expanded')"),
		"false",
	);
	await browser.click("[data-projects-toggle]");
	await browser.settled("[data-projects-row]");
	assert.equal(
		await browser.evaluate(
			"[...document.querySelectorAll('[data-projects-row]')].every((row) => row.querySelector('[data-projects-project-glyph]') === null && row.querySelector('[data-coding-row-name]') !== null)",
		),
		true,
		"no project row shows a default glyph; Session Highlight draws glyphs",
	);
	await shot("3-empty-project");
	assert.match(
		await browser.evaluate("[...document.querySelectorAll('[role=\"tab\"]')].map((e) => e.textContent).join()"),
		/Project/,
	);
	// Ways to begin, gone once something was asked; the empty panel says what will show there.
	await browser.settled("[data-projects-no-threads]");
	await browser.settled("[data-projects-starters] button");
	assert.equal(
		await browser.evaluate(
			"document.querySelector('[data-projects-starters]').closest('[data-transcript]') !== null",
		),
		true,
		"in the conversation, not under the composer",
	);
	await shot("3a-ways-to-begin");
	await browser.click("[data-projects-starters] button:nth-of-type(3)");
	await browser.wait(
		"document.querySelector('[data-coding-session] [contenteditable=\"true\"]').textContent.includes('Help me plan')",
	);
	await shot("3b-starter");
	await browser.type('[data-coding-session] [contenteditable="true"]', "Let people comment on a line.");
	await browser.enter();
	await browser.settled('[data-projects-group="needs"] [data-projects-thread]');
	// No todo plugin in this Pi: the thread's row has no todo chip.
	assert.equal(await browser.evaluate("document.querySelector('[data-projects-todo]')"), null);
	assert.equal(await browser.evaluate("document.querySelector('[data-projects-starters]')"), null);
	// Not `settled`: the dot takes no pointer, the row under it does.
	await browser.wait(`document.querySelector('[data-projects-row] [aria-label="Needs you"]')?.checkVisibility()`);
	assert.match(await browser.text('[data-projects-group="needs"]'), /Should resolved comments be sent too\?/);
	assert.match(await browser.text("[data-projects-thread]"), /Export comments/, "a waiting spawn was refused");
	// What it made: the pull request gh opened, those it named, its picture; and a dot, as nobody opened it yet.
	await browser.wait("document.querySelector('[data-projects-pull=\"open\"]')?.textContent.includes('#7')");
	await browser.wait("document.querySelector('[data-projects-pull=\"merged\"]')?.textContent.includes('3 merged')");
	await browser.wait("document.querySelector('[data-projects-outputs] [data-projects-thumbnail=\"drawn\"]') !== null");
	await browser.wait("document.querySelector('[data-projects-new-activity]') !== null");
	await browser.wait("document.querySelector('[data-projects-artifact]')?.textContent.includes('Film studio')");
	await browser.evaluate("new Promise((done) => setTimeout(done, 1200))");
	await shot("4-needs-you");
	await browser.click("[data-projects-thread]");
	await browser.settled("[data-projects-thread-view] [contenteditable='true']");
	await shot("5-thread");
	// The thread's evidence disclosure is quiet until opened; expanding shows provenance, authorization, dispatch and
	// explicit unknowns (no prompt text), and leaves the Review/Resolve controls and transcript alone.
	assert.equal(await browser.evaluate("document.querySelector('[data-projects-receipt-panel]') === null"), true);
	await browser.click("[data-projects-receipt-toggle]");
	await browser.settled("[data-projects-receipt-panel]");
	assert.match(await browser.text('[data-projects-receipt-section="provenance"]'), /Requested by/);
	assert.match(await browser.text('[data-projects-receipt-section="authorization"]'), /Authorization/);
	assert.match(await browser.text('[data-projects-receipt-section="dispatch"]'), /What the thread was given/);
	assert.match(await browser.text("[data-projects-receipt-commit]"), /Unknown/);
	assert.equal(
		await browser.evaluate(
			"document.querySelector('[data-projects-receipt-panel]').textContent.includes('Send comments to the agent.')",
		),
		false,
		"no task or prompt text reaches the receipt",
	);
	await browser.click("[data-projects-receipt-toggle]");
	await browser.wait("document.querySelector('[data-projects-receipt-panel]') === null");
	// The failed check of the pull request it opened reaches the thread by itself, once.
	const heard =
		"document.querySelector('[data-projects-thread-view]').textContent.split('Checks failed on your pull request').length - 1";
	await browser.wait(`${heard} > 0`);
	await browser.evaluate("new Promise((done) => setTimeout(done, 4000))");
	assert.equal(await browser.evaluate(heard), 1);
	await shot("5b-woken");
	await browser.click('[data-projects-thread-view] [aria-label="Back to threads"]');
	await browser.settled("[data-projects-thread]");
	await browser.wait("document.querySelector('[data-projects-new-activity]') === null");
	// The project shows once: the tree below leaves out what the section lists.
	await browser.wait("document.querySelector('[data-coding-places] [data-coding-item]') !== null");
	await browser.wait("!document.querySelector('[data-coding-places] [data-coding-item]').checkVisibility()");
	// Context: the instructions (modal, then card), there again after a reload; Files: the project's folder and what an
	// agent added and made.
	const toContext = async () => {
		await browser.click('[data-projects-tab="context"]');
		await browser.settled("[data-projects-instructions]");
	};
	const toFiles = async () => {
		await browser.click('[data-projects-tab="files"]');
		await browser.settled("[data-projects-files]");
	};
	const openLegacy = async () => {
		await browser.click("[data-projects-legacy-toggle]");
		await browser.wait("document.querySelector('[data-projects-text=\"memory\"]') !== null");
		await browser.evaluate(
			"document.querySelector('[data-projects-text=\"memory\"]').scrollIntoView({ block: 'center' })",
		);
	};
	const listed = (name: string, list = "files") =>
		`[...document.querySelectorAll('[data-projects-${list}] [data-projects-item]')].some((e) => e.textContent.includes(${JSON.stringify(name)}))`;
	await toContext();
	// Project instructions open a modal with structured fields and save to a readable card.
	await browser.click("[data-projects-add-instructions]");
	await browser.settled("[data-projects-instructions-form]");
	await browser.type('[data-projects-instruction-input="mainGoal"]', "Ship inline comments");
	await browser.type('[data-projects-instruction-input="constraints"]', "Keep lines short");
	await browser.click("[data-projects-instructions-save]");
	await browser.wait("document.querySelector('[data-projects-instructions-form]') === null");
	await browser.wait(
		"document.querySelector('[data-projects-instructions-card]')?.textContent.includes('Ship inline comments')",
	);
	// What an agent remembered, and a person's addition to it: the legacy memory is a collapsed disclosure.
	const memory = "document.querySelector('[data-projects-text=\"memory\"]')";
	await openLegacy();
	await browser.wait(`${memory}.value.includes('- Films are 1080p')`);
	await browser.wait(`${memory}.value.includes('- The orchestrator stayed')`);
	await browser.type("[data-projects-text='memory']", " and 24 fps");
	await browser.wait("document.querySelector('[data-projects-save=\"memory\"]')?.textContent === 'Saved'");
	// The Files tab holds the project's folder, what an agent added and made, uploads and pins.
	await toFiles();
	for (const name of ["films", "notes.md", "cut.txt", "Film studio"]) await browser.wait(listed(name));
	// A picture uploaded through the + menu's input gets a thumbnail.
	await browser.evaluate(`(async () => {
		const canvas = Object.assign(document.createElement("canvas"), { width: 300, height: 200 });
		const pen = canvas.getContext("2d");
		pen.fillStyle = "#4a90b8"; pen.fillRect(0, 0, 300, 200);
		pen.fillStyle = "#e8b04a"; pen.fillRect(100, 50, 100, 100);
		const blob = await new Promise((done) => canvas.toBlob(done));
		const data = new DataTransfer();
		data.items.add(new File([blob], "comparison.png", { type: "image/png" }));
		const input = document.querySelector("[data-projects-upload]");
		input.files = data.files;
		input.dispatchEvent(new Event("change", { bubbles: true }));
	})()`);
	await browser.wait(listed("comparison.png"));
	await browser.wait("document.querySelector('[data-projects-thumbnail=\"drawn\"]') !== null");
	// A tall one shows its top.
	await browser.evaluate(`(async () => {
		const canvas = Object.assign(document.createElement("canvas"), { width: 100, height: 400 });
		const pen = canvas.getContext("2d");
		pen.fillStyle = "#000"; pen.fillRect(0, 0, 100, 400);
		pen.fillStyle = "#f00"; pen.fillRect(0, 0, 100, 50);
		const data = new DataTransfer();
		data.items.add(new File([await new Promise((done) => canvas.toBlob(done))], "tall.png", { type: "image/png" }));
		const input = document.querySelector("[data-projects-upload]");
		input.files = data.files;
		input.dispatchEvent(new Event("change", { bubbles: true }));
	})()`);
	await browser.wait(
		"[...document.querySelectorAll('[data-projects-item]')].find((e) => e.textContent.includes('tall.png'))?.querySelector('[data-projects-thumbnail=\"drawn\"] canvas')?.getContext('2d').getImageData(36, 4, 1, 1).data[0] > 200",
	);
	// Pinned by its button, and by a drag onto the zone.
	await browser.evaluate(
		"[...document.querySelectorAll('[data-projects-pin=\"all\"]')].find((e) => e.getAttribute('aria-label') === 'Pin notes.md').click()",
	);
	await browser.wait(listed("notes.md", "pinned"));
	// With something pinned, the place to drop on shows only while something is dragged.
	assert.equal(await browser.evaluate("document.querySelector('[data-projects-drop]')"), null);
	await browser.evaluate(`(() => {
		window.dragged = new DataTransfer();
		const row = [...document.querySelectorAll("[data-projects-files] [data-projects-item]")].find((e) => e.textContent.includes("Film studio"));
		row.dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer: window.dragged }));
		row.dispatchEvent(new DragEvent("dragenter", { bubbles: true, dataTransfer: window.dragged }));
	})()`);
	await browser.settled("[data-projects-drop]");
	await browser.evaluate(
		"document.querySelector('[data-projects-drop]').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: window.dragged }))",
	);
	await browser.wait(listed("Film studio", "pinned"));
	await shot("6-files");
	// A long text is cut until asked for whole.
	await toContext();
	await openLegacy();
	await browser.type("[data-projects-text='memory']", "\nA line of memory".repeat(40));
	await browser.click('[data-projects-whole="memory"]');
	await browser.wait("document.querySelector('[data-projects-whole=\"memory\"]').textContent === 'Show less'");
	await browser.evaluate("new Promise((done) => setTimeout(done, 1500))");
	await browser.reload();
	await browser.settled("[data-projects-instructions-card]");
	await browser.wait(
		"document.querySelector('[data-projects-instructions-card]').textContent.includes('Ship inline comments')",
	);
	assert.match(await browser.text("[data-projects-instructions-card]"), /Keep lines short/);
	await openLegacy();
	await browser.wait(`${memory}.value.includes('24 fps')`);
	await toFiles();
	await browser.wait(listed("comparison.png"));
	await browser.wait(listed("notes.md", "pinned"));
	// Taken off the project again; what is in the folder has no such button.
	await browser.evaluate(
		"document.querySelector('[data-projects-files] [aria-label$=\"comparison.png from the project\"]').click()",
	);
	await browser.wait(`!${listed("comparison.png")}`);
	assert.equal(
		await browser.evaluate("document.querySelector('[aria-label=\"Remove notes.md from the project\"]')"),
		null,
	);
	// No custom-view tabs: the panel shows its six tabs and the gear, with no + menu or view options.
	assert.equal(
		await browser.evaluate(
			"[...document.querySelectorAll('[data-projects-tabs] [data-projects-tab]')].map((e) => e.dataset.projectsTab).join(',')",
		),
		"threads,context,skills,files,pulse,machines",
	);
	assert.equal(
		await browser.evaluate(
			"['[data-projects-add-tab]','[data-projects-add-view]','[data-projects-view-options]','[data-projects-tab=\"view\"]','[data-projects-view]'].every((s) => document.querySelector(s) === null)",
		),
		true,
		"no custom-view tab UI",
	);
	const clickPane = async (title: string) => {
		await browser.evaluate(
			`(() => { const tab = [...document.querySelectorAll('[data-pane-tab]')].find((e) => e.querySelector('[data-pane-title]')?.textContent.includes(${JSON.stringify(title)})); tab.querySelector('button').click(); })()`,
		);
	};
	// An artifact from Files opens as a normal Pi document tab, never an internal panel view.
	await browser.evaluate(
		"(() => { const row = [...document.querySelectorAll('[data-projects-files] [data-projects-item]')].find((e) => e.textContent.includes('Film studio')); row.querySelector('button').click(); })()",
	);
	await browser.wait("document.querySelector('[data-markdown-documents-view]')?.textContent.includes('Films')");
	await browser.wait(
		"[...document.querySelectorAll('[data-pane-title]')].some((e) => e.textContent.includes('Film studio'))",
	);
	assert.equal(
		await browser.evaluate("document.querySelector('[data-projects-view]') === null"),
		true,
		"the artifact did not open a custom-view panel tab",
	);
	await shot("6c-artifact-document");
	await clickPane("Project");
	await browser.settled("[data-projects-files]");
	// The artifact card above the thread list opens the same normal Pi document tab.
	await browser.click('[data-projects-tab="threads"]');
	await browser.settled("[data-projects-thread]");
	await browser.wait("document.querySelector('[data-projects-artifact]')?.textContent.includes('Film studio')");
	await browser.click("[data-projects-artifact]");
	await browser.wait("document.querySelector('[data-markdown-documents-view]')?.textContent.includes('Films')");
	await browser.wait(
		"[...document.querySelectorAll('[data-pane-title]')].some((e) => e.textContent.includes('Film studio'))",
	);
	await clickPane("Project");
	await browser.settled("[data-projects-panel]");
	// On a phone the tabs scroll, the chosen one in sight, and the gear still there.
	await browser.size(PHONE);
	const toPanel = async () => {
		await browser.evaluate(
			"[...document.querySelectorAll('[role=\"tab\"]')].find((e) => e.textContent.includes('Project')).click()",
		);
		await browser.settled("[data-projects-gear]");
	};
	await toPanel();
	await browser.click('[data-projects-tab="machines"]');
	await browser.wait(
		"document.querySelector('[data-projects-tab=\"machines\"]').getAttribute('aria-pressed') === 'true'",
	);
	assert.equal(
		await browser.evaluate(
			"(() => { const tabs = document.querySelector('[data-projects-tabs]'); const chosen = tabs.querySelector('[aria-pressed=\"true\"]'); const box = tabs.getBoundingClientRect(); const at = chosen.getBoundingClientRect(); return at.left >= box.left - 1 && at.right <= box.right + 1; })()",
		),
		true,
		"the chosen tab is in sight",
	);
	assert.equal(
		await browser.evaluate(
			"(() => { const gear = document.querySelector('[data-projects-gear]')?.getBoundingClientRect(); return gear !== undefined && gear.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth; })()",
		),
		true,
	);
	await shot("6d-tabs-phone");
	await browser.size(DESKTOP);
	// After the viewport change the tab strip's resize observer scrolls the chosen tab back into sight; bring Threads
	// into sight and let that scroll settle before clicking, so the click lands on the tab it measured.
	await browser.evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))");
	await browser.evaluate(
		'document.querySelector(\'[data-projects-tab="threads"]\').scrollIntoView({ block: "nearest", inline: "nearest" })',
	);
	await browser.evaluate("new Promise((done) => setTimeout(done, 250))");
	await browser.click('[data-projects-tab="threads"]');
	await browser.settled("[data-projects-thread]");
	await browser.click('[data-projects-tab="threads"]');
	await browser.settled("[data-projects-thread]");
	// Resolved from the thread itself: it leaves the open groups and the question stops marking the project.
	await browser.click("[data-projects-thread]");
	await browser.settled("[data-projects-resolve]");
	await browser.click("[data-projects-resolve]");
	await browser.wait("document.querySelector('[data-projects-resolve]')?.textContent === 'Reopen'");
	await browser.click('[data-projects-thread-view] [aria-label="Back to threads"]');
	await browser.settled('[data-projects-group="resolved"]');
	await shot("7-resolved");
	// Off the list, the session is an ordinary one in the tree again.
	await browser.click("[data-projects-row] [data-coding-more]");
	await browser.settled('[role="menu"]');
	await browser.evaluate(
		"[...document.querySelectorAll('[role=\"menuitem\"]')].find((e) => e.textContent.includes('Remove from Projects')).setAttribute('data-test-remove', '')",
	);
	await browser.click("[data-test-remove]");
	await browser.wait("document.querySelector('[data-projects-row]') === null");
	await browser.wait("document.querySelector('[data-coding-places] [data-coding-item]').checkVisibility()");
	assert.deepEqual(browser.errors, []);
	assert.deepEqual(server.errors, []);
});

it("refuses a thread on a machine the person didn't tick", async () => {
	const { server, browser } = page;
	const pi = await server.host.root(
		async (ctx) => (await ctx.get(Workspace, { workspace: PI_WORKSPACE })).info.value.workspace,
		context,
	);
	await testModelProvider(
		server,
		{
			workspace: pi,
			by: page.as,
			script: [
				callAnswer("codemode", {
					code: 'try { await tools.pi__subagents__tools__spawn({ name: "Here", task: "Go." }); } catch (error) { await tools.apo__project_orchestrator__project__remember({ line: String(error).slice(0, 300) }); } return 1;',
				}),
				"Done.",
			],
		},
		context,
	);
	await page.open(`/w/${pi}?app=pi.coding.app`);
	await browser.settled("[data-projects-new]");
	await browser.click("[data-projects-new]");
	await browser.settled('input[aria-label="Project name"]');
	await browser.type('input[aria-label="Project name"]', "Spread");
	await browser.click('[data-sheet-frame] button[type="submit"]');
	await browser.settled("[data-projects-panel]");
	const session = (await browser.evaluate("location.pathname.split('/')[3]")) as WorkspaceId;
	await server.host.root(
		async (ctx) => {
			const things = await ctx.get(ThingsList, { workspace: session, kind: ProjectKind.name, from: "" });
			const { rows } = await until(things.list, (list) => list.rows.length > 0, ctx);
			const project = await ctx.get(ProjectKind.contract, {
				workspace: session,
				thing: idOf(ProjectKind, rows[0]!)!,
			});
			const machine = "another-machine" as Place["machine"];
			await project.setPlace!({ machine, place: { machine, name: "hornet", folder: "/home/ben" } }, ctx);
		},
		context,
		{ principal: page.as },
	);
	await browser.type('[data-coding-session] [contenteditable="true"]', "Go.");
	await browser.enter();
	await browser.click('[data-projects-tab="context"]');
	await browser.click("[data-projects-legacy-toggle]");
	await browser.wait("document.querySelector('[data-projects-text=\"memory\"]')?.value.includes('chose where')");
	await browser.click('[data-projects-tab="machines"]');
	await browser.settled('[data-projects-place="hornet"]');
	// That machine isn't this Pi's: it can still be unticked.
	await browser.wait(
		"document.querySelector('[data-projects-place=\"hornet\"]').textContent.includes('Removed from Pi')",
	);
	// This device joins it, with its folder in reach; then the gone one goes, and the last can't.
	const here = '[data-projects-place="This device"]';
	await browser.click(`${here} label`);
	await shot("8-machines");
	await browser.click('[data-projects-place="hornet"] label');
	await browser.wait("document.querySelector('[data-projects-place=\"hornet\"]') === null");
	await browser.wait(`document.querySelector('${here} [role="checkbox"]').getAttribute('aria-disabled') === 'true'`);
	// The tab has an address of its own, and the machines are in it alone: the gear keeps the other settings.
	await browser.reload();
	await browser.settled(`[data-projects-machines] ${here}`);
	await browser.click("[data-projects-gear]");
	await browser.settled("[data-projects-settings] [data-projects-reacts]");
	assert.equal(await browser.evaluate("document.querySelector('[data-projects-place]')"), null);
	// Concurrency: two honest quotas (The open-thread inventory and executing slots) and the admission counts line.
	const concurrency = await browser.evaluate<{
		text: string;
		open: string;
		executing: string;
		openLabel: string | null;
		executingLabel: string | null;
		executingCount: string;
		waitingCount: string;
		failedCount: string;
	}>(`(() => {
		const limit = document.querySelector('[data-projects-limit]');
		return {
			text: limit.textContent,
			open: document.querySelector('[data-projects-open-threads]').value,
			executing: document.querySelector('[data-projects-executing-threads]').value,
			openLabel: document.querySelector('[data-projects-open-threads]').getAttribute('aria-label'),
			executingLabel: document.querySelector('[data-projects-executing-threads]').getAttribute('aria-label'),
			executingCount: document.querySelector('[data-projects-admission-executing]').textContent,
			waitingCount: document.querySelector('[data-projects-admission-waiting]').textContent,
			failedCount: document.querySelector('[data-projects-admission-failed]').textContent,
		};
	})()`);
	assert.match(concurrency.text, /Open threads/);
	assert.match(concurrency.text, /Executing threads/);
	assert.equal(concurrency.open, "0");
	assert.equal(concurrency.executing, "0");
	assert.equal(concurrency.openLabel, "Open threads");
	assert.equal(concurrency.executingLabel, "Executing threads");
	assert.equal(concurrency.executingCount, "Executing · 0");
	assert.equal(concurrency.waitingCount, "Queued · 0");
	assert.equal(concurrency.failedCount, "Failed · 0");
	// An editor sets the executing limit: the stored value comes back to the input.
	await browser.evaluate(`(() => {
		const el = document.querySelector('[data-projects-executing-threads]');
		Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, "2");
		el.dispatchEvent(new Event("input", { bubbles: true }));
	})()`);
	await browser.wait("document.querySelector('[data-projects-executing-threads]').value === '2'");
	await shot("9-settings");
	assert.deepEqual(browser.errors, []);
});
