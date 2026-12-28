// The routines components in a real Chromium page: the list by group with each routine's status glyph, count, last
// outcome, schedule and next run, the opened routine's prompt, script, memory, runs and delete, the pause/resume and
// run actions on the row, the column titles of the wide page, the empty words, a post's name and markdown, and the
// suggestion request form's Start and No thanks.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { Context, Static } from "@earendil-works/pi-roam/v1";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import type { RequestFormProps } from "@earendil-works/pi-roam/v1/web";
import { within as inside } from "@testing-library/dom";
import type { Routine, Run, Suggestion } from "../contract.ts";
import { RoutineList } from "../pane/pane.tsx";
import { Post } from "../pane/post.tsx";
import { SuggestionForm } from "../pane/suggestion-form.tsx";

const SESSION = "s1" as Routine["session"];
const NEXT = Date.UTC(2026, 11, 29, 9, 0);
const LAST = Date.UTC(2026, 11, 28, 9, 0);

const run = (ending: Run["ending"], text: string): Run => ({
	at: LAST as Run["at"],
	ending,
	text,
});

const routine = (over: Partial<Routine> = {}): Routine => ({
	id: "r1",
	session: SESSION,
	name: "News",
	schedule: "every 30m",
	zone: "UTC",
	script: "",
	memory: "{}",
	tool: "codemode",
	conversation: 0,
	prompt: "",
	inChat: false,
	state: "on",
	why: "",
	paused: false,
	nextAt: NEXT as Routine["nextAt"],
	runs: 1,
	quiet: 0,
	recent: [],
	...over,
});

function calls() {
	const made: { verb: string; name: string; session: string }[] = [];
	const record =
		(verb: string) =>
		async (args: { name: string; session: string }, _ctx: Context): Promise<null> => {
			made.push({ verb, name: args.name, session: args.session });
			return null;
		};
	return {
		made,
		calls: { pause: record("pause"), resume: record("resume"), run: record("run"), remove: record("remove") },
	};
}

const row = (name: string) => document.querySelector<HTMLElement>(`[data-routines-row="${name}"]`);
const textOf = (selector: string) => document.querySelector(selector)?.textContent ?? "";

it("lists routines by group with their state, last run and next run, and opens one for its prompt, script, memory and runs", async () => {
	const page = await componentPage({ as: "owner" });
	const { made, calls: handlers } = calls();
	const list = [
		routine({ id: "a", name: "Broken", recent: [run("failed", "HTTP 500")] }),
		routine({ id: "s", name: "Offered", state: "suggested", paused: true, why: "You ask every day" }),
		routine({
			id: "b",
			name: "Digest",
			prompt: "Sum up my day",
			script: "return { post: 'x' }",
			memory: '{"seen":1}',
			recent: [run("post", "Run 3")],
		}),
		routine({ id: "e", name: "Quiet", quiet: 4, recent: [run("quiet", "")] }),
		routine({ id: "c", name: "Later", paused: true, recent: [] }),
		routine({ id: "d", name: "Finished", nextAt: 0 as Routine["nextAt"], recent: [run("quiet", "")] }),
	];
	page.render(<RoutineList calls={handlers} empty="No routines yet." routines={list} session={SESSION} />);
	await page.loaded();
	assert.deepEqual(
		[...document.querySelectorAll<HTMLElement>("[data-routines-group]")].map((section) => [
			section.dataset.routinesGroup,
			section.querySelector("h3 span")?.textContent,
			section.querySelector("[data-routines-count]")?.textContent,
		]),
		[
			["attention", "Needs a fix", "1"],
			["suggested", "Suggested, waiting in your Inbox", "1"],
			["active", "Active", "2"],
			["paused", "Paused", "1"],
			["done", "Done", "1"],
		],
	);
	assert.deepEqual(
		[...document.querySelectorAll<HTMLElement>("[data-routines-row]")].map((one) => ({
			name: one.dataset.routinesRow,
			group: one.dataset.group,
		})),
		[
			{ name: "Broken", group: "attention" },
			{ name: "Offered", group: "suggested" },
			{ name: "Digest", group: "active" },
			{ name: "Quiet", group: "active" },
			{ name: "Later", group: "paused" },
			{ name: "Finished", group: "done" },
		],
	);
	// A failed run names its word and its error; the next run reads "Next ...".
	const broken = row("Broken") ?? document.body;
	assert.deepEqual(
		[...(broken.querySelector("[data-routines-last]")?.children ?? [])].map((cell) => cell.textContent),
		["Failed", "HTTP 500"],
	);
	assert.ok(
		(broken.querySelector("[data-routines-next]")?.textContent ?? "").startsWith("Next "),
		"an active routine names its next run",
	);
	const offered = row("Offered");
	assert.equal(textOf('[data-routines-row="Offered"] [data-routines-last]'), "You ask every day");
	assert.equal(textOf('[data-routines-row="Offered"] [data-routines-next]'), "Waiting in your Inbox");
	assert.equal(offered?.querySelector("[data-routines-actions]")?.children.length, 0, "a suggestion has no actions");
	assert.equal(textOf('[data-routines-row="Quiet"] [data-routines-last]'), "Nothing new in the last 4 runs");
	assert.equal(textOf('[data-routines-row="Later"] [data-routines-next]'), "Paused");
	assert.equal(textOf('[data-routines-row="Finished"] [data-routines-next]'), "Done");
	const digest = row("Digest") ?? document.body;
	assert.deepEqual(
		[...(digest.querySelector("[data-routines-last]")?.children ?? [])].map((cell) => cell.textContent),
		["Posted", "Run 3"],
	);
	assert.ok((digest.textContent ?? "").includes("every 30m"));
	assert.equal(digest.querySelector("[data-routines-panel]"), null, "a closed routine shows no panel");
	const inDigest = inside(digest);
	await page.user.click(inDigest.getByRole("button", { name: "Details of Digest" }));
	assert.equal(inDigest.getByRole("button", { name: "Details of Digest" }).getAttribute("aria-expanded"), "true");
	const panel = digest.querySelector<HTMLElement>("[data-routines-panel]");
	assert.ok(panel !== null, "a press opens the routine");
	const text = panel.textContent ?? "";
	for (const words of [
		"Tells the agent when the script finds something",
		"Sum up my day",
		"Recent runs",
		"Run 3",
		"Script",
		"Remembers",
		'{"seen":1}',
	])
		assert.ok(text.includes(words), `the open routine says "${words}"`);
	assert.equal(panel.querySelector("pre")?.textContent, "return { post: 'x' }");
	await page.user.click(inDigest.getByRole("button", { name: "Pause" }));
	await page.user.click(inDigest.getByRole("button", { name: "Run now" }));
	assert.deepEqual(made, [
		{ verb: "pause", name: "Digest", session: SESSION },
		{ verb: "run", name: "Digest", session: SESSION },
	]);
	assert.ok(inside(panel).getByRole("button", { name: "Delete" }), "a delete button is offered in the open routine");
});

it("shows column titles for the wide page, says so when empty, and resumes a paused one instead of pausing it", async () => {
	const page = await componentPage({ as: "owner" });
	const { made, calls: handlers } = calls();
	page.render(<RoutineList calls={handlers} empty="No routines yet." headers routines={[]} session={SESSION} />);
	await page.loaded();
	assert.equal(document.querySelector("[data-routines-empty] p")?.textContent, "No routines yet.");
	page.render(
		<RoutineList
			calls={handlers}
			empty="No routines yet."
			headers
			routines={[routine({ name: "Later", paused: true, recent: [] })]}
			session={SESSION}
		/>,
	);
	await page.loaded();
	assert.equal(document.querySelector("[data-routines-list]")?.getAttribute("data-routines-list"), "table");
	const head = document.querySelector<HTMLElement>("[data-routines-list] > div");
	assert.ok(head !== null && head.getAttribute("aria-hidden") === "true", "the column titles are decorative");
	assert.deepEqual(
		[...(head?.children ?? [])].map((cell) => cell.textContent),
		["Routine", "Schedule", "Last run", "Next"],
	);
	const later = row("Later") ?? document.body;
	assert.equal(later.querySelector("[data-routines-last]")?.textContent, "Never ran");
	await page.user.click(inside(later).getByRole("button", { name: "Resume" }));
	assert.deepEqual(made, [{ verb: "resume", name: "Later", session: SESSION }]);
});

it("pins the column titles above the wide table, hides the group heading rows there, and keeps the state in the rows", async () => {
	const page = await componentPage({ as: "owner" });
	await page.setViewport(DESKTOP);
	const { calls: handlers } = calls();
	page.render(
		<RoutineList
			calls={handlers}
			empty="No routines yet."
			headers
			routines={[
				routine({ id: "a", name: "Active one", recent: [run("post", "Run 3")] }),
				routine({ id: "b", name: "Paused one", paused: true, recent: [] }),
			]}
			session={SESSION}
		/>,
	);
	await page.loaded();
	const head = document.querySelector<HTMLElement>("[data-routines-list] > div");
	assert.equal(
		head === null ? "" : getComputedStyle(head).position,
		"sticky",
		"the column titles pin while scrolling",
	);
	assert.equal(head === null ? "" : getComputedStyle(head).borderBlockEndStyle, "solid", "a hairline sits under them");
	assert.deepEqual(
		[...(head?.children ?? [])].map((cell) => cell.textContent),
		["Routine", "Schedule", "Last run", "Next"],
	);
	assert.equal(
		getComputedStyle(document.querySelector("[data-routines-group] h3") as HTMLElement).display,
		"none",
		"the wide table draws no group heading rows",
	);
	const active = row("Active one") ?? document.body;
	assert.equal(getComputedStyle(active.querySelector("[data-routines-last]") as HTMLElement).display, "flex");
	assert.ok((active.textContent ?? "").includes("Posted"));
	assert.equal(row("Paused one")?.querySelector("[data-routines-next]")?.textContent, "Paused");
});

it("keeps the compact row to its title and times: no last-run subline, runs listed under the opened row", async () => {
	const page = await componentPage({ as: "owner" });
	await page.setViewport(PHONE);
	const { calls: handlers } = calls();
	page.render(
		<RoutineList
			calls={handlers}
			empty="No routines yet."
			headers
			routines={[routine({ name: "Digest", recent: [run("post", "Run 3")] })]}
			session={SESSION}
		/>,
	);
	await page.loaded();
	const digest = row("Digest") ?? document.body;
	const head = document.querySelector<HTMLElement>("[data-routines-list] > div");
	assert.equal(head === null ? "none" : getComputedStyle(head).display, "none", "no column titles on a narrow list");
	assert.equal(
		getComputedStyle(digest.querySelector("[data-routines-last]") as HTMLElement).display,
		"none",
		"the last run is not a subline of the compact row",
	);
	assert.notEqual(
		getComputedStyle(document.querySelector("[data-routines-group] h3") as HTMLElement).display,
		"none",
		"the compact list keeps its group heading",
	);
	assert.equal(digest.querySelector("[data-routines-panel]"), null);
	await page.user.click(inside(digest).getByRole("button", { name: "Details of Digest" }));
	const panel = digest.querySelector<HTMLElement>("[data-routines-panel]");
	assert.ok(panel !== null, "opening the row shows the panel below it");
	const runs = panel.textContent ?? "";
	assert.ok(runs.includes("Recent runs") && runs.includes("Posted") && runs.includes("Run 3"), runs);
});

it("draws a post with its name and its markdown", async () => {
	const page = await componentPage({ as: "owner" });
	page.render(<Post name="News" text={"**Found one**\n\n- first"} />);
	await page.loaded();
	const text = document.body.textContent ?? "";
	assert.ok(text.includes("News"), "the routine's name is shown");
	assert.ok(text.includes("Found one"), "the markdown is rendered");
	assert.equal(document.querySelector("strong")?.textContent, "Found one");
	assert.equal(document.querySelector("li")?.textContent, "first");
});

it("draws a suggestion with its schedule, prompt, script and answer actions", async () => {
	const page = await componentPage({ as: "owner" });
	let answered = 0;
	let declined = 0;
	const props = {
		request: "r1",
		workspace: "w1",
		place: "Root",
		openSheet: () => undefined,
		input: {
			name: "News",
			schedule: "every 30m",
			why: "You ask every day",
			prompt: "Tell me the news",
			script: "return { post: 'x' }",
		},
		why: "You ask every day",
		asker: "Agent",
		mine: undefined,
		progress: { answered: 0, declined: 0, of: 1 },
		compact: false,
		status: "open",
		canAnswer: true,
		pending: false,
		failed: false,
		refreshing: false,
		draft: undefined,
		setDraft: () => undefined,
		answer: async () => {
			answered += 1;
		},
		decline: async () => {
			declined += 1;
		},
	} as unknown as RequestFormProps<Static<typeof Suggestion.input>, Static<typeof Suggestion.answer>>;
	page.render(<SuggestionForm {...props} />);
	await page.loaded();
	const text = document.body.textContent ?? "";
	for (const words of ["every 30m", "Tells the agent when the script finds something", "Tell me the news", "Script"])
		assert.ok(text.includes(words), `the suggestion says "${words}"`);
	assert.equal(document.querySelector("pre")?.textContent, "return { post: 'x' }");
	await page.user.click(await page.screen.findByRole("button", { name: "Start it" }));
	await page.user.click(await page.screen.findByRole("button", { name: "No thanks" }));
	assert.equal(answered, 1, "Start it answers the request");
	assert.equal(declined, 1, "No thanks declines it");
});
