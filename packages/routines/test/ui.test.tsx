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
const panelOf = (name: string) => row(name)?.querySelector<HTMLElement>("[data-routines-panel]") ?? null;
/** The runs the opened routine shows, in the order they are drawn. */
const runsOf = (name: string) => [...(panelOf(name)?.querySelectorAll("[data-routines-card]") ?? [])];

it("lists routines by group, draws the runs of the last hours under each row, and opens one for its prompt, script and memory", async () => {
	const page = await componentPage({ as: "owner" });
	const { made, calls: handlers } = calls();
	const list = [
		routine({ id: "a", name: "Broken", recent: [run("failed", "HTTP 500", 1)] }),
		routine({ id: "s", name: "Offered", state: "suggested", paused: true, why: "**You ask** every day" }),
		routine({
			id: "b",
			name: "Digest",
			prompt: "**Sum up** my day",
			script: "return { post: 'x' }",
			memory: '{"seen":1}',
			recent: [
				run("post", "**Run 3**", 1, { conversation: "12", entry: 34 }),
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
	// Rows are one line: no runs line or secondary subline sits under a routine until it is opened.
	assert.equal(document.querySelector("[data-routines-last]"), null, "no last-run cell on the row");
	assert.equal(document.querySelector("[data-routines-below]"), null, "no secondary subline under the rows");
	assert.equal(document.querySelector("[data-routines-runs]"), null, "no runs line under the closed rows");
	assert.equal(textOf('[data-routines-row="Later"] [data-routines-next]'), "Paused");
	assert.equal(textOf('[data-routines-row="Finished"] [data-routines-next]'), "Done");
	assert.ok(textOf('[data-routines-row="Digest"] [data-routines-next]').startsWith("Next "));
	assert.equal(row("Digest")?.querySelector("[data-routines-panel]"), null, "a closed routine shows no panel");

	// The suggested routine opens to why it was suggested, rendered as Markdown; it has no runs and no Delete.
	const offered = row("Offered") ?? document.body;
	await page.user.click(inside(offered).getByRole("button", { name: "Details of Offered" }));
	const offeredPanel = panelOf("Offered");
	assert.ok(offeredPanel !== null);
	assert.equal(offeredPanel.querySelector("[data-routines-why] strong")?.textContent, "You ask");
	assert.ok(!(offeredPanel.textContent ?? "").includes("**"), "the why renders as Markdown, not markers");
	assert.equal(offeredPanel.querySelector("[data-routines-runs]")?.textContent, "No runs in the last 48 h");
	assert.equal(inside(offeredPanel).queryByRole("button", { name: "Delete" }), null);

	// Digest opens to its newest runs inside the 48 hours, newest first; a post run links to its message.
	const digest = row("Digest") ?? document.body;
	const inDigest = inside(digest);
	await page.user.click(inDigest.getByRole("button", { name: "Details of Digest" }));
	assert.equal(inDigest.getByRole("button", { name: "Details of Digest" }).getAttribute("aria-expanded"), "true");
	const panel = panelOf("Digest");
	assert.ok(panel !== null, "a press opens the routine");
	assert.equal(runsOf("Digest").length, 2, "only the two runs inside the 48 hours");
	assert.ok(!(panel.textContent ?? "").includes("Run 0"), "the 60-hour-old run is outside the window");
	// Each run is a card: its status word and dot, then the date of the run; the text preview is gone for now.
	assert.deepEqual(
		runsOf("Digest").map((item) => item.querySelector("[class*=status]")?.textContent),
		["Posted", "Posted"],
	);
	assert.deepEqual(
		runsOf("Digest").map((item) => item.querySelector("time")?.getAttribute("datetime") !== null),
		[true, true],
	);
	assert.ok(!(panel.textContent ?? "").includes("Run 3"), "the run's text is no longer previewed in the card");
	assert.ok(!(panel.textContent ?? "").includes("Run 2"), "the run's text is no longer previewed in the card");
	assert.equal(runsOf("Digest")[0]?.getAttribute("data-ending"), "post");
	assert.equal(runsOf("Digest")[1]?.getAttribute("data-ending"), "post");
	// A post run is a whole-card link that opens its message in the chat (`~c/<conversation>/~entry/<n>`).
	const postLink = panel.querySelector<HTMLAnchorElement>("a[data-routines-card]");
	const href = postLink?.getAttribute("href") ?? "";
	assert.ok(
		href.includes("12") && href.includes("~entry") && href.includes("34"),
		`the post links to its message: ${href}`,
	);
	assert.ok(href.includes(SESSION), "the link goes to the routine's chat");
	assert.equal(postLink?.getAttribute("title"), "Open the post in the chat");
	assert.equal(panel.querySelectorAll("a[data-routines-card]").length, 2);
	assert.equal(panel.querySelectorAll("[data-routines-card]").length, 2);

	// The section headers are readable headings (14px, the secondary UI size), not tiny labels.
	const headers = [...panel.querySelectorAll("h4")];
	assert.deepEqual(
		headers.map((heading) => heading.textContent),
		["Recent runs", "Tells the agent when the script finds something", "Script", "Remembers"],
	);
	for (const heading of headers)
		assert.ok(
			parseFloat(getComputedStyle(heading).fontSize) >= 14,
			`"${heading.textContent}" is at least 14px: ${getComputedStyle(heading).fontSize}`,
		);

	const text = panel.textContent ?? "";
	for (const words of [
		"Recent runs",
		"Tells the agent when the script finds something",
		"Sum up my day",
		"Script",
		"Remembers",
		'{"seen":1}',
	])
		assert.ok(text.includes(words), `the open routine says "${words}"`);
	assert.equal(panel.querySelector("[data-routines-prompt] strong")?.textContent, "Sum up");
	assert.ok(!text.includes("**"), "no raw Markdown markers in the opened routine");
	assert.equal(panel.querySelector("pre")?.textContent, "return { post: 'x' }");
	await page.user.click(inDigest.getByRole("button", { name: "Pause" }));
	await page.user.click(inDigest.getByRole("button", { name: "Run now" }));
	assert.deepEqual(made, [
		{ verb: "pause", name: "Digest", session: SESSION },
		{ verb: "run", name: "Digest", session: SESSION },
	]);
	assert.ok(inside(panel).getByRole("button", { name: "Delete" }), "a delete button is offered in the open routine");

	// Failed and quiet runs are plain words in the opened routine, never links; a routine with no runs has no runs list.
	for (const [name, word] of [
		["Broken", "Failed"],
		["Quiet", "Nothing new"],
	] as const) {
		const one = row(name) ?? document.body;
		await page.user.click(inside(one).getByRole("button", { name: `Details of ${name}` }));
		const runPanel = panelOf(name);
		assert.ok(runPanel !== null);
		assert.equal(runsOf(name).length, 1);
		assert.ok((runPanel.textContent ?? "").includes(word), `${name} names its run`);
		assert.equal(runPanel.querySelector("a[data-routines-card]"), null, `${name} runs are not links`);
	}
	assert.equal(runsOf("Broken")[0]?.getAttribute("data-ending"), "failed");
	assert.equal(runsOf("Quiet")[0]?.getAttribute("data-ending"), "quiet");
	const later = row("Later") ?? document.body;
	await page.user.click(inside(later).getByRole("button", { name: "Details of Later" }));
	assert.equal(
		panelOf("Later")?.querySelector("[data-routines-runs]")?.textContent,
		"No runs in the last 48 h",
		"an empty window says so under Recent runs",
	);
});

it("lists the runs of the window the settings give: a wider window shows older runs in the opened routine", async () => {
	const page = await componentPage({ as: "owner" });
	const { calls: handlers } = calls();
	const list = [
		routine({
			name: "Digest",
			recent: [run("post", "Newest", 1), run("post", "Older", 50), run("post", "Oldest", 100)],
		}),
	];
	const draw = async (hours: number) => {
		page.render(
			<RoutineList calls={handlers} empty="No routines yet." routines={list} runsHours={hours} session={SESSION} />,
		);
		await page.loaded();
		if (panelOf("Digest") === null) {
			const digest = row("Digest") ?? document.body;
			await page.user.click(inside(digest).getByRole("button", { name: "Details of Digest" }));
		}
	};
	await draw(48);
	assert.equal(runsOf("Digest").length, 1);
	await draw(72);
	assert.equal(runsOf("Digest").length, 2);
	await draw(120);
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
	assert.equal(later.querySelector("[data-routines-below]"), null, "no secondary subline under the row");
	assert.equal(later.querySelector("[data-routines-runs]"), null, "no runs line under the closed row");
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
	const firstRow = document.querySelector("[data-routines-row]");
	assert.ok(head !== null && firstRow !== null, "the titles and the first row are drawn");
	assert.equal(
		Math.round(firstRow.getBoundingClientRect().top - head.getBoundingClientRect().bottom),
		0,
		"the first row starts at the hairline under the titles, with no gap before its fill",
	);
	assert.equal(
		getComputedStyle(document.querySelector("[data-routines-group] h3") as HTMLElement).display,
		"none",
		"the wide table draws no group heading rows",
	);
	const active = row("Active one") ?? document.body;
	await page.user.click(inside(active).getByRole("button", { name: "Details of Active one" }));
	assert.ok((panelOf("Active one")?.textContent ?? "").includes("Posted"));
	assert.equal(textOf('[data-routines-row="Paused one"] [data-routines-next]'), "Paused");
});

it("keeps the compact row to its title and times; opening it shows the runs and script in the panel", async () => {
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
	assert.equal(digest.querySelector("[data-routines-below]"), null, "no secondary subline under the row");
	assert.equal(digest.querySelector("[data-routines-runs]"), null, "no runs line under the closed row");
	assert.notEqual(
		getComputedStyle(document.querySelector("[data-routines-group] h3") as HTMLElement).display,
		"none",
		"the compact list keeps its group heading",
	);
	assert.equal(digest.querySelector("[data-routines-panel]"), null);
	await page.user.click(inside(digest).getByRole("button", { name: "Details of Digest" }));
	const panel = digest.querySelector<HTMLElement>("[data-routines-panel]");
	assert.ok(panel !== null, "opening the row shows the panel below it");
	assert.equal(panel.querySelectorAll("[data-routines-card]").length, 1);
	assert.ok((panel.textContent ?? "").includes("Posted"), "the opened routine carries its runs as cards");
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
			prompt: "**Tell me** the news",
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
	assert.equal(document.querySelector("strong")?.textContent, "Tell me", "the suggestion's prompt renders Markdown");
	assert.ok(!text.includes("**"), "no raw Markdown markers in the suggestion");
	assert.equal(document.querySelector("pre")?.textContent, "return { post: 'x' }");
	await page.user.click(await page.screen.findByRole("button", { name: "Start it" }));
	await page.user.click(await page.screen.findByRole("button", { name: "No thanks" }));
	assert.equal(answered, 1, "Start it answers the request");
	assert.equal(declined, 1, "No thanks declines it");
});
