// The routines components in a real Chromium page: the list by group with each routine's last outcome, schedule and
// times, its prompt, script, memory and runs once opened, and its pause, run and delete actions calling the page's
// methods; the empty words; a post's name and markdown; and the suggestion request form's Start and No thanks.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { Context, Static } from "@earendil-works/pi-roam/v1";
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

it("lists routines by group and opens one to show its prompt, script, memory, runs and actions", async () => {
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
		routine({ id: "c", name: "Later", paused: true, recent: [] }),
		routine({ id: "d", name: "Finished", nextAt: 0 as Routine["nextAt"], recent: [run("quiet", "")] }),
	];
	page.render(<RoutineList calls={handlers} empty="No routines yet." routines={list} session={SESSION} />);
	await page.loaded();
	assert.deepEqual(
		[...document.querySelectorAll<HTMLElement>("[data-routines-group]")].map((section) => [
			section.dataset.routinesGroup,
			section.querySelector("h3")?.textContent,
		]),
		[
			["attention", "Needs a fix"],
			["suggested", "Suggested, waiting in your Inbox"],
			["active", "Active"],
			["paused", "Paused"],
			["done", "Done"],
		],
	);
	const rows = [...document.querySelectorAll<HTMLDetailsElement>("details")];
	assert.deepEqual(
		rows.map((row) => row.querySelector("summary span")?.textContent),
		["Broken", "Offered", "Digest", "Later", "Finished"],
	);
	const digest = rows[2]!;
	const summary = digest.querySelector("summary")?.textContent ?? "";
	assert.ok(summary.includes("Run 3"), summary);
	assert.ok(summary.includes("every 30m"), summary);
	assert.ok(summary.includes("Last "), summary);
	assert.ok(summary.includes("Next "), summary);
	const offered = rows[1]!.querySelector("summary")?.textContent ?? "";
	assert.ok(offered.includes("You ask every day"), offered);
	assert.ok(!offered.includes("Next "), "a suggestion has no next run");
	await page.user.click(digest.querySelector("summary") ?? digest);
	assert.ok(digest.open, "a press opens the routine");
	const text = digest.textContent ?? "";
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
	assert.equal(digest.querySelector("pre")?.textContent, "return { post: 'x' }");
	const inDigest = inside(digest);
	await page.user.click(inDigest.getByRole("button", { name: "Pause" }));
	await page.user.click(inDigest.getByRole("button", { name: "Run now" }));
	assert.deepEqual(made, [
		{ verb: "pause", name: "Digest", session: SESSION },
		{ verb: "run", name: "Digest", session: SESSION },
	]);
	assert.ok(inDigest.getByRole("button", { name: "Delete" }), "a delete button is offered");
});

it("says so when there are no routines and resumes a paused one instead of pausing it", async () => {
	const page = await componentPage({ as: "owner" });
	const { made, calls: handlers } = calls();
	page.render(<RoutineList calls={handlers} empty="No routines yet." routines={[]} session={SESSION} />);
	await page.loaded();
	assert.equal(document.querySelector("[data-routines-empty]")?.textContent, "No routines yet.");
	page.render(
		<RoutineList
			calls={handlers}
			empty="No routines yet."
			routines={[routine({ name: "Later", paused: true })]}
			session={SESSION}
		/>,
	);
	await page.loaded();
	const row = document.querySelector<HTMLDetailsElement>("details");
	await page.user.click(row?.querySelector("summary") ?? document.body);
	await page.user.click(await page.screen.findByRole("button", { name: "Resume" }));
	assert.deepEqual(made, [{ verb: "resume", name: "Later", session: SESSION }]);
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
