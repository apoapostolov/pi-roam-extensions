// The routines components in a real Chromium page: the list by group with its status glyph, count, schedule, next
// run and the line of runs from the configured hours under each row, the opened routine's prompt, script, memory and
// delete, the pause/resume and run actions on the row, the column titles of the wide page, the empty words, a post's
// name and markdown, and the suggestion request form's Start and No thanks.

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
const NEXT = Date.now() + 3_600_000;
const HOUR = 3_600_000;

/** A run that ended `hoursAgo` hours before now. */
const run = (ending: Run["ending"], text: string, hoursAgo = 1, extra: Partial<Run> = {}): Run => ({
	at: (Date.now() - hoursAgo * HOUR) as Run["at"],
	ending,
	text,
	...extra,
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
/** The items of the runs line under a routine's row, in the order they are drawn. */
const runsOf = (name: string) =>
	[...(row(name)?.querySelectorAll("[data-routines-run], [data-routines-runs]") ?? [])].flatMap((one) =>
		one.hasAttribute("data-routines-run") ? [[...one.children].map((cell) => cell.textContent ?? "")] : [],
	);

it("lists routines by group, draws the runs of the last hours under each row, and opens one for its prompt, script and memory", async () => {
	const page = await componentPage({ as: "owner" });
	const { made, calls: handlers } = calls();
	const list = [
		routine({ id: "a", name: "Broken", recent: [run("failed", "HTTP 500", 1)] }),
		routine({ id: "s", name: "Offered", state: "suggested", paused: true, why: "You ask every day" }),
		routine({
			id: "b",
			name: "Digest",
			prompt: "Sum up my day",
			script: "return { post: 'x' }",
			memory: '{"seen":1}',
			recent: [
				run("post", "Run 3", 1, { conversation: "12", entry: 34 }),
				run("post", "Run 2", 30, { conversation: "12", entry: 30 }),
				run("post", "Run 0", 60),
			],
		}),
		routine({ id: "e", name: "Quiet", recent: [run("quiet", "", 2)] }),
		routine({ id: "c", name: "Later", paused: true, recent: [] }),
		routine({ id: "d", name: "Finished", nextAt: 0 as Routine["nextAt"], recent: [run("quiet", "", 1)] }),
	];
	page.render(
		<RoutineList calls={handlers} empty="No routines yet." routines={list} runsHours={48} session={SESSION} />,
	);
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
	// The last run is no longer a cell on the row: the runs live in the line under it.
	assert.equal(document.querySelector("[data-routines-last]"), null, "no last-run cell on the row");
	assert.ok(textOf('[data-routines-row="Broken"] [data-routines-runs]').includes("Failed"));
	assert.ok(textOf('[data-routines-row="Broken"] [data-routines-runs]').includes("HTTP 500"));
	assert.equal(textOf('[data-routines-row="Offered"] [data-routines-below]'), "You ask every day");
	// Digest's line lists the runs of the last 48 hours, newest first, and not the 60-hour-old one.
	assert.deepEqual(
		[...(row("Digest")?.querySelectorAll("[data-routines-run]") ?? [])].map((item) => [
			item.children[0]?.textContent,
			item.children[2]?.textContent,
		]),
		[
			["Posted", "Run 3"],
			["Posted", "Run 2"],
		],
	);
	assert.equal(runsOf("Digest").length, 2, "only the two runs inside the 48 hours");
	// A post run is a link that opens its message in the chat (the coding app's `~c/<conversation>/~entry/<n>`);
	// failed and quiet runs are plain words.
	const postLink = row("Digest")?.querySelector<HTMLAnchorElement>("a[data-routines-run]");
	const href = postLink?.getAttribute("href") ?? "";
	assert.ok(
		href.includes("12") && href.includes("~entry") && href.includes("34"),
		`the post links to its message: ${href}`,
	);
	assert.ok(href.includes(SESSION), "the link goes to the routine's chat");
	assert.equal(postLink?.getAttribute("title"), "Open the post in the chat");
	assert.equal(row("Digest")?.querySelectorAll("a[data-routines-run]").length, 2);
	assert.equal(row("Broken")?.querySelector("a[data-routines-run]"), null, "a failed run is not a link");
	assert.equal(row("Quiet")?.querySelector("a[data-routines-run]"), null, "a quiet run is not a link");
	assert.ok(!(row("Digest")?.textContent ?? "").includes("Run 0"), "the 60-hour-old run is outside the window");
	assert.ok(
		textOf('[data-routines-row="Quiet"] [data-routines-runs]').startsWith("Nothing new"),
		"a quiet run is named",
	);
	assert.equal(textOf('[data-routines-row="Later"] [data-routines-runs]'), "No runs in the last 48 h");
	assert.equal(textOf('[data-routines-row="Later"] [data-routines-next]'), "Paused");
	assert.equal(textOf('[data-routines-row="Finished"] [data-routines-next]'), "Done");
	assert.ok(textOf('[data-routines-row="Digest"] [data-routines-next]').startsWith("Next "));
	assert.equal(row("Digest")?.querySelector("[data-routines-panel]"), null, "a closed routine shows no panel");
	const digest = row("Digest") ?? document.body;
	const inDigest = inside(digest);
	await page.user.click(inDigest.getByRole("button", { name: "Details of Digest" }));
	assert.equal(inDigest.getByRole("button", { name: "Details of Digest" }).getAttribute("aria-expanded"), "true");
	const panel = digest.querySelector<HTMLElement>("[data-routines-panel]");
	assert.ok(panel !== null, "a press opens the routine");
	const text = panel.textContent ?? "";
	for (const words of [
		"Tells the agent when the script finds something",
		"Sum up my day",
		"Script",
		"Remembers",
		'{"seen":1}',
	])
		assert.ok(text.includes(words), `the open routine says "${words}"`);
	assert.ok(!text.includes("Recent runs"), "the runs are on the line under the row, not in the panel");
	assert.equal(panel.querySelector("pre")?.textContent, "return { post: 'x' }");
	await page.user.click(inDigest.getByRole("button", { name: "Pause" }));
	await page.user.click(inDigest.getByRole("button", { name: "Run now" }));
	assert.deepEqual(made, [
		{ verb: "pause", name: "Digest", session: SESSION },
		{ verb: "run", name: "Digest", session: SESSION },
	]);
	assert.ok(inside(panel).getByRole("button", { name: "Delete" }), "a delete button is offered in the open routine");
});

it("lists the runs of the window the settings give: a wider window shows older runs", async () => {
	const page = await componentPage({ as: "owner" });
	const { calls: handlers } = calls();
	const list = [
		routine({
			name: "Digest",
			recent: [run("post", "Newest", 1), run("post", "Older", 50), run("post", "Oldest", 100)],
		}),
	];
	page.render(
		<RoutineList calls={handlers} empty="No routines yet." routines={list} runsHours={48} session={SESSION} />,
	);
	await page.loaded();
	assert.equal(runsOf("Digest").length, 1);
	page.render(
		<RoutineList calls={handlers} empty="No routines yet." routines={list} runsHours={72} session={SESSION} />,
	);
	await page.loaded();
	assert.equal(runsOf("Digest").length, 2);
	page.render(
		<RoutineList calls={handlers} empty="No routines yet." routines={list} runsHours={120} session={SESSION} />,
	);
	await page.loaded();
	assert.equal(runsOf("Digest").length, 3);
});

it("shows column titles for the wide page (Routine, Schedule, Next), says so when empty, and resumes a paused one", async () => {
	const page = await componentPage({ as: "owner" });
	const { made, calls: handlers } = calls();
	page.render(
		<RoutineList calls={handlers} empty="No routines yet." headers routines={[]} runsHours={48} session={SESSION} />,
	);
	await page.loaded();
	assert.equal(document.querySelector("[data-routines-empty] p")?.textContent, "No routines yet.");
	page.render(
		<RoutineList
			calls={handlers}
			empty="No routines yet."
			headers
			routines={[routine({ name: "Later", paused: true, recent: [] })]}
			runsHours={48}
			session={SESSION}
		/>,
	);
	await page.loaded();
	assert.equal(document.querySelector("[data-routines-list]")?.getAttribute("data-routines-list"), "table");
	const head = document.querySelector<HTMLElement>("[data-routines-list] > div");
	assert.ok(head !== null && head.getAttribute("aria-hidden") === "true", "the column titles are decorative");
	assert.deepEqual(
		[...(head?.children ?? [])].map((cell) => cell.textContent),
		["Routine", "Schedule", "Next"],
	);
	const later = row("Later") ?? document.body;
	assert.equal(later.querySelector("[data-routines-runs]")?.textContent, "No runs in the last 48 h");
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
				routine({ id: "a", name: "Active one", recent: [run("post", "Run 3", 1)] }),
				routine({ id: "b", name: "Paused one", paused: true, recent: [] }),
			]}
			runsHours={48}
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
	assert.equal(
		getComputedStyle(document.querySelector("[data-routines-group] h3") as HTMLElement).display,
		"none",
		"the wide table draws no group heading rows",
	);
	assert.ok((textOf('[data-routines-row="Active one"] [data-routines-runs]') ?? "").includes("Posted"));
	assert.equal(textOf('[data-routines-row="Paused one"] [data-routines-next]'), "Paused");
});

it("keeps the compact row to its title and times, with the runs in the line below the row", async () => {
	const page = await componentPage({ as: "owner" });
	await page.setViewport(PHONE);
	const { calls: handlers } = calls();
	page.render(
		<RoutineList
			calls={handlers}
			empty="No routines yet."
			headers
			routines={[routine({ name: "Digest", script: "return {}", recent: [run("post", "Run 3", 1)] })]}
			runsHours={48}
			session={SESSION}
		/>,
	);
	await page.loaded();
	const digest = row("Digest") ?? document.body;
	const head = document.querySelector<HTMLElement>("[data-routines-list] > div");
	assert.equal(head === null ? "none" : getComputedStyle(head).display, "none", "no column titles on a narrow list");
	assert.equal(document.querySelector("[data-routines-last]"), null, "the row has no last-run cell");
	assert.ok(
		textOf('[data-routines-row="Digest"] [data-routines-runs]').includes("Run 3"),
		"the runs are on the line below the row",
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
	assert.ok((panel.textContent ?? "").includes("Script"), "the panel carries the script");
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
