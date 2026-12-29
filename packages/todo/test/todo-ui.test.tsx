// The todo list's look in a page: the panel's heading, rows, statuses, active label, dependency and owner (tombstones
// hidden, empty state), and the pill over the composer: centered above it, hover expands the panel above the pill at
// the composer's width, a click pins it, a press outside or Escape closes it, and it fits a phone's dark viewport.

import assert from "node:assert/strict";
import { it } from "node:test";
import { ids, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import type { ReactNode } from "react";
import type { TodoItem } from "../contract.ts";
import { pillList, TodoPillView } from "../todo-pill.tsx";
import { TodoTasks } from "../todo-tasks.tsx";

const TASK = (id: number, subject: string, extra: Partial<TodoItem> = {}): TodoItem => ({
	id,
	parentId: null,
	subject,
	description: "",
	activeForm: "",
	status: "pending",
	blockedBy: [],
	owner: "",
	important: false,
	tags: [],
	order: id - 1,
	cancelReason: "",
	createdAt: 0 as TodoItem["createdAt"],
	updatedAt: 0 as TodoItem["createdAt"],
	completedAt: null,
	cancelledAt: null,
	...extra,
});

const tasks = [
	TASK(1, "Design"),
	TASK(2, "Write the parser", {
		status: "in_progress",
		activeForm: "writing the parser",
		blockedBy: [1],
		owner: "ann",
	}),
	TASK(3, "Ship it", { status: "completed" }),
	TASK(4, "Dropped", { status: "deleted" }),
] as const;

/** A stand-in composer at the bottom of the viewport: the pill and panel measure its box like the real one. */
function Frame({ children }: { readonly children?: ReactNode }) {
	return (
		<div data-composer="" style={{ position: "fixed", insetInline: 16, insetBlockEnd: 16, blockSize: 140 }}>
			<div
				data-composer-field=""
				style={{ position: "absolute", insetInline: 0, insetBlockEnd: 0, blockSize: 84 }}
			/>
			{children}
		</div>
	);
}

/** A non-focusable control outside the frame: a press on it is outside the pill and the panel. */
function Outside() {
	return (
		<div
			data-outside=""
			style={{ position: "fixed", insetBlockStart: 0, insetInlineStart: 0, inlineSize: 80, blockSize: 80 }}
		>
			outside
		</div>
	);
}

it("lists the tasks with their statuses, ids, active label, dependency and owner, hiding tombstones", async () => {
	const page = await componentPage({ as: "editor" });
	page.render(<TodoTasks tasks={tasks} />);
	await page.loaded();
	assert.equal(document.querySelector("[data-todo-heading]")?.textContent, "Todos (1/3)");
	assert.equal(document.querySelector("[data-todo-heading]")?.tagName, "H2");
	const rows = [...document.querySelectorAll<HTMLElement>("[data-todo-item]")];
	assert.deepEqual(
		rows.map((row) => [row.dataset.todoItem, row.dataset.status]),
		[
			["1", "pending"],
			["2", "in_progress"],
			["3", "completed"],
		],
	);
	// Any blockedBy in the list puts each task's id beside its subject, so "Blocked by #1" names a row.
	assert.deepEqual(
		[...document.querySelectorAll<HTMLElement>("[data-todo-task-id]")].map((id) => id.textContent),
		["#1", "#2", "#3"],
	);
	const writing = document.querySelector<HTMLElement>('[data-todo-item="2"]');
	assert.equal(writing?.textContent?.includes("writing the parser"), true);
	assert.equal(writing?.textContent?.includes("Blocked by #1 · For ann"), true);
	assert.equal(writing?.textContent?.includes("In progress"), true);
	assert.equal(document.querySelector('[data-todo-item="3"] [data-done]')?.textContent, "Ship it");
	assert.equal(document.querySelector('[data-todo-item="3"]')?.textContent?.includes("Completed"), true);

	// No italics: the subject and the active label are upright UI sans, smaller and firmer.
	const subject = document.querySelector<HTMLElement>('[data-todo-item="1"] [data-todo-subject]');
	const active = document.querySelector<HTMLElement>('[data-todo-item="2"] [data-todo-active]');
	const completed = document.querySelector<HTMLElement>('[data-todo-item="3"] [data-todo-subject]');
	assert.ok(subject !== null && active !== null && completed !== null);
	const subjectStyle = getComputedStyle(subject);
	const activeStyle = getComputedStyle(active);
	const completedStyle = getComputedStyle(completed);
	assert.equal(subjectStyle.fontStyle, "normal");
	assert.equal(activeStyle.fontStyle, "normal");
	assert.ok(subjectStyle.fontFamily.includes("Niphra Sans"), `UI sans: ${subjectStyle.fontFamily}`);
	assert.equal(subjectStyle.fontFamily.includes("Niphra Serif"), false, `no serif font: ${subjectStyle.fontFamily}`);
	assert.ok(Number(subjectStyle.fontWeight) >= 500, `subject weight ${subjectStyle.fontWeight}`);
	assert.ok(Number(activeStyle.fontWeight) >= 500, `active weight ${activeStyle.fontWeight}`);
	assert.ok(parseFloat(subjectStyle.fontSize) <= 13, `subject size ${subjectStyle.fontSize}`);
	assert.equal(subjectStyle.whiteSpace, "nowrap");
	assert.equal(subjectStyle.textOverflow, "ellipsis");
	// Completed rows are dim, never struck through.
	assert.equal(completedStyle.textDecorationLine, "none");
	assert.notEqual(completedStyle.color, subjectStyle.color, "completed text is dim beside an open task's");
	assert.equal(document.querySelector("[data-todo-important]"), null, "no important button without a handler");
});

it("marks a task important with its glyph button and leaves completed rows without one", async () => {
	const page = await componentPage({ as: "editor" });
	const picked: number[] = [];
	page.render(
		<TodoTasks
			tasks={[
				TASK(1, "Done", { status: "completed", important: true }),
				TASK(2, "Prioritize me"),
				TASK(3, "Already important", { important: true }),
			]}
			onImportant={(task) => picked.push(task.id)}
		/>,
	);
	await page.loaded();
	const buttons = [...document.querySelectorAll<HTMLElement>("[data-todo-important]")];
	assert.deepEqual(
		buttons.map((button) => button.closest("[data-todo-item]")?.getAttribute("data-todo-item")),
		["2", "3"],
	);
	assert.equal(buttons[0]?.getAttribute("aria-pressed"), "false");
	assert.equal(buttons[1]?.getAttribute("aria-pressed"), "true");
	assert.equal(buttons[0]?.getAttribute("aria-label"), "Mark “Prioritize me” as important");
	assert.equal(buttons[1]?.getAttribute("aria-label"), "Remove the important mark from “Already important”");
	assert.equal(buttons[0]?.getAttribute("title"), "Mark “Prioritize me” as important");
	assert.equal(buttons[1]?.getAttribute("title"), "Remove the important mark from “Already important”");
	assert.notEqual(
		getComputedStyle(buttons[0]!).color,
		getComputedStyle(buttons[1]!).color,
		"the important mark's glyph is coloured, the quiet one is not",
	);
	// The steer buttons share one column, standing before the state; the states share one column too.
	const boxes = buttons.map((button) => button.getBoundingClientRect());
	assert.ok(Math.abs(boxes[0]!.left - boxes[1]!.left) <= 1, "the steer buttons align in their column");
	const stateLeft = (id: number) =>
		document.querySelector(`[data-todo-item="${id}"] [data-todo-status]`)?.getBoundingClientRect().left;
	for (const id of [2, 3]) {
		const row = document.querySelector(`[data-todo-item="${id}"]`);
		const button = row?.querySelector("[data-todo-important]")?.getBoundingClientRect();
		const state = row?.querySelector("[data-todo-status]")?.getBoundingClientRect();
		assert.ok(button !== undefined && state !== undefined, `row ${id} has its steer button and state`);
		assert.ok(button.right <= state.left, "the steer button stands before the state");
	}
	assert.ok(
		Math.abs((stateLeft(1) ?? 0) - (stateLeft(2) ?? 0)) <= 1,
		"the states line up whether or not a row draws a steer button",
	);
	await page.user.click(buttons[0] ?? document.body);
	await page.user.click(buttons[1] ?? document.body);
	assert.deepEqual(picked, [2, 3]);
});

it("draws steer and status icon columns on by default and hides both when row actions are off", async () => {
	const page = await componentPage({ as: "editor" });
	const shown = [TASK(1, "Open"), TASK(2, "Done", { status: "completed" })];
	page.render(<TodoTasks tasks={shown} onImportant={() => {}} onStatus={() => {}} rowActions={false} />);
	await page.loaded();
	assert.equal(document.querySelector("[data-todo-important]"), null, "no steer icon column when off");
	assert.equal(document.querySelector("[data-todo-status-action]"), null, "no status icon column when off");
	assert.deepEqual(
		[...document.querySelectorAll("[data-todo-item]")].map((row) => row.getAttribute("data-todo-icons")),
		["0", "0"],
	);
	assert.equal(document.querySelector('[data-todo-item="1"] [data-todo-status]')?.textContent, "Pending");
	page.render(<TodoTasks tasks={shown} onImportant={() => {}} onStatus={() => {}} />);
	await page.loaded();
	assert.notEqual(document.querySelector("[data-todo-important]"), null, "steer icons on by default");
	assert.equal(document.querySelectorAll("[data-todo-item] [data-todo-status-action]").length, 3);
	page.render(
		<>
			<Frame>
				<TodoPillView tasks={shown} onImportant={() => {}} onStatus={() => {}} rowActions={false} />
			</Frame>
			<Outside />
		</>,
	);
	await waitFor(() => assert.ok(document.querySelector("button[data-todo-pill]") !== null));
	const pill = document.querySelector<HTMLElement>("button[data-todo-pill]");
	assert.ok(pill !== null);
	await page.user.hover(pill);
	await waitFor(() => assert.equal(document.querySelector("[data-todo-panel]")?.hasAttribute("data-open"), true));
	assert.equal(document.querySelector("[data-todo-important]"), null, "the pill passes row actions off to its panel");
	assert.equal(document.querySelector("[data-todo-status-action]"), null);
});

it("puts sublines after a short subject and under a long one, never wrapping the row", async () => {
	const page = await componentPage({ as: "editor" });
	const shown = [
		TASK(1, "Short task", { status: "in_progress", activeForm: "doing it" }),
		TASK(2, "A much longer task subject that surely passes half of the narrow line it sits in", {
			status: "in_progress",
			activeForm: "doing the long one",
			owner: "ann",
		}),
	];
	page.render(
		<div style={{ inlineSize: "420px" }}>
			<TodoTasks tasks={shown} />
		</div>,
	);
	await page.loaded();
	const short = document.querySelector('[data-todo-item="1"]');
	const long = document.querySelector('[data-todo-item="2"]');
	assert.ok(short !== null && long !== null);
	await waitFor(() => assert.equal(long.hasAttribute("data-todo-stack"), true));
	assert.equal(short.hasAttribute("data-todo-stack"), false);
	const shortSubject = short.querySelector("[data-todo-subject]")?.getBoundingClientRect();
	const shortSub = short.querySelector("[data-todo-sublines]")?.getBoundingClientRect();
	assert.ok(shortSubject !== undefined && shortSub !== undefined);
	assert.ok(Math.abs(shortSubject.top - shortSub.top) < 6, "a short subject keeps its sublines after it");
	const longSubject = long.querySelector("[data-todo-subject]")?.getBoundingClientRect();
	const longSub = long.querySelector("[data-todo-sublines]")?.getBoundingClientRect();
	assert.ok(longSubject !== undefined && longSub !== undefined);
	assert.ok(longSub.top >= longSubject.bottom - 1, "a long subject puts its sublines under it");
});

it("fits sublines by the icons a row shows and keeps the icon columns tight", async () => {
	const page = await componentPage({ as: "editor" });
	const subject = "Review the current pill and panel";
	const shown = [
		TASK(1, subject, { owner: "ann" }),
		TASK(2, subject, { status: "completed", owner: "ann" }),
		TASK(3, "Pending with three icons", { owner: "ann" }),
	];
	page.render(
		<div style={{ inlineSize: "420px" }}>
			<TodoTasks tasks={shown} onImportant={() => {}} onStatus={() => {}} onCleanup={() => {}} />
		</div>,
	);
	await page.loaded();
	const row = (id: number) => document.querySelector<HTMLElement>(`[data-todo-item="${id}"]`);
	const line = (id: number) => row(id)?.querySelector<HTMLElement>("[data-todo-line]");
	const sublines = (id: number) => row(id)?.querySelector<HTMLElement>("[data-todo-sublines]");
	const subjectOf = (id: number) => row(id)?.querySelector<HTMLElement>("[data-todo-subject]");
	await waitFor(() => {
		assert.equal(row(1)?.hasAttribute("data-todo-stack"), true);
		assert.equal(row(2)?.hasAttribute("data-todo-stack"), false);
		assert.equal(row(3)?.hasAttribute("data-todo-stack"), false);
	});
	assert.equal(row(1)?.dataset.todoIcons, "3");
	assert.equal(row(2)?.dataset.todoIcons, "1");
	assert.equal(row(3)?.dataset.todoIcons, "3");
	assert.ok(subjectOf(2) !== undefined && line(2) !== undefined);
	assert.ok(line(2)!.clientWidth - line(1)!.clientWidth > 40, "fewer icons give the text a longer line");
	assert.equal(row(3)?.hasAttribute("data-todo-stack"), false);
	assert.ok(subjectOf(3)!.scrollWidth > line(3)!.clientWidth / 2, "the subject passes half the line");
	assert.ok(
		Math.abs(subjectOf(3)!.getBoundingClientRect().top - sublines(3)!.getBoundingClientRect().top) < 6,
		"but its subline stays beside it because the two fit",
	);
	assert.ok(
		Math.abs(subjectOf(2)!.getBoundingClientRect().top - sublines(2)!.getBoundingClientRect().top) < 6,
		"one icon leaves room for the same text on one line",
	);
	assert.ok(
		sublines(1)!.getBoundingClientRect().top >= subjectOf(1)!.getBoundingClientRect().bottom - 1,
		"three icons leave too little room, so the subline moves under",
	);
	const steer = row(1)?.querySelector<HTMLElement>("[data-todo-important]");
	const actions = [...(row(1)?.querySelectorAll<HTMLElement>("[data-todo-status-action]") ?? [])];
	assert.equal(actions.length, 2);
	assert.ok(steer !== null && steer !== undefined && actions[0] !== undefined && actions[1] !== undefined);
	assert.ok(
		actions[0].getBoundingClientRect().left - steer.getBoundingClientRect().right <= 1,
		"steer and go sit together",
	);
	assert.ok(
		actions[1].getBoundingClientRect().left - actions[0].getBoundingClientRect().right <= 1,
		"status actions sit together without a gap",
	);
	assert.equal(row(2)?.querySelectorAll<HTMLElement>("[data-todo-status-action]").length, 1);
	assert.equal(row(2)?.querySelector("[data-todo-important]"), null, "closed rows reserve no steer column");
});

it("draws smaller freeform pills before the subject only when Project Management is on", async () => {
	const page = await componentPage({ as: "editor" });
	const tagged = [
		TASK(1, "Ship the epic", {
			tags: [
				{ name: "epic", weight: 5 },
				{ name: "feature", weight: 2 },
			],
		}),
	];
	page.render(<TodoTasks tasks={tagged} projectManagement />);
	await page.loaded();
	const line = document.querySelector<HTMLElement>('[data-todo-item="1"] [data-todo-line]');
	assert.ok(line !== null);
	const children = [...line.children];
	assert.equal(children[0]?.hasAttribute("data-todo-tags"), true, "pills lead the row before the subject");
	assert.equal(children[1]?.hasAttribute("data-todo-subject"), true);
	const pills = [...line.querySelectorAll<HTMLElement>("[data-todo-tag]")];
	assert.deepEqual(
		pills.map((pill) => pill.textContent),
		["epic", "feature"],
	);
	assert.deepEqual(
		pills.map((pill) => pill.getAttribute("data-todo-tag-weight")),
		["5", "2"],
	);
	assert.equal(pills[0]?.getAttribute("title"), "epic · ×5");
	assert.equal(line.textContent?.includes("5×"), false, "the weight is a property of the tag, not a separate pill");
	page.render(<TodoTasks tasks={tagged} />);
	await page.loaded();
	assert.equal(document.querySelector("[data-todo-tags]"), null, "Project Management off hides the tags");
});

it("collapses leading pills to +N and truncates a long pill inside its border without spilling", async () => {
	const page = await componentPage({ as: "editor" });
	const shown = [
		TASK(1, "Polish progress bar, AI tags and hover panel", {
			tags: [
				{ name: "feature", weight: 2 },
				{ name: "epic", weight: 5 },
				{ name: "approval", weight: 1 },
				{ name: "test", weight: 1 },
			],
		}),
		TASK(2, "Read migration notes", { tags: [{ name: "approval-required-by-release", weight: 3 }] }),
	];
	page.render(
		<div style={{ inlineSize: "280px" }}>
			<TodoTasks tasks={shown} projectManagement />
		</div>,
	);
	await page.loaded();
	const tags = () => document.querySelector<HTMLElement>('[data-todo-item="1"] [data-todo-tags]');
	const more = () => document.querySelector<HTMLElement>('[data-todo-item="1"] [data-todo-tag-more]');
	await waitFor(() => {
		assert.ok(more() !== null && more()?.hidden === false, "trailing pills collapse into +N");
		assert.match(more()?.textContent ?? "", /^\+\d+$/);
		assert.ok(tags()!.scrollWidth <= tags()!.clientWidth + 1, "the pill group never spills past the row");
	});
	const pill = document.querySelector<HTMLElement>('[data-todo-item="2"] [data-todo-tag]');
	assert.ok(pill !== null);
	assert.ok(pill.scrollWidth > pill.clientWidth, "a long pill truncates inside its own border");
	const longTags = document.querySelector<HTMLElement>('[data-todo-item="2"] [data-todo-tags]');
	assert.ok(longTags !== null && longTags.scrollWidth <= longTags.clientWidth + 1);
});

it("draws the weighted progress bar in the pill when Project Management is on and unweighted when off", async () => {
	const page = await componentPage({ as: "editor" });
	const weighted = [
		TASK(1, "Done feature", { status: "completed", tags: [{ name: "feature", weight: 2 }] }),
		TASK(2, "Epic", { tags: [{ name: "epic", weight: 5 }] }),
		TASK(3, "Small", { tags: [{ name: "test", weight: 1 }] }),
		TASK(4, "Dropped", { status: "cancelled", tags: [{ name: "epic", weight: 13 }] }),
	];
	const draw = (projectManagement: boolean) =>
		page.render(
			<>
				<Frame>
					<TodoPillView tasks={weighted} projectManagement={projectManagement} />
				</Frame>
				<Outside />
			</>,
		);
	draw(true);
	await waitFor(() => assert.ok(document.querySelector("[data-todo-progress]") !== null));
	let bar = document.querySelector<HTMLElement>("[data-todo-progress]");
	assert.equal(bar?.getAttribute("data-todo-progress-percent"), "25");
	assert.equal(bar?.getAttribute("data-todo-progress-done"), "2");
	assert.equal(bar?.getAttribute("data-todo-progress-total"), "8");
	assert.equal(bar?.getAttribute("aria-valuenow"), "25");
	assert.equal((bar?.firstElementChild as HTMLElement | null)?.style.inlineSize, "25%");
	const pillEl = document.querySelector<HTMLElement>("button[data-todo-pill]");
	const countEl = document.querySelector<HTMLElement>("[data-todo-count]");
	assert.ok(pillEl !== null && countEl !== null && bar !== null);
	const barBox = bar.getBoundingClientRect();
	const border = parseFloat(getComputedStyle(pillEl).getPropertyValue("--chip-edge-width")) || 1;
	const below = pillEl.getBoundingClientRect().bottom - barBox.bottom;
	const above = barBox.top - countEl.getBoundingClientRect().bottom;
	assert.ok(
		below - border >= 2.5 && below - border <= 3.5,
		"clear air inside the bottom edge below the progress bar, got " + (below - border),
	);
	assert.ok(above >= 1 && above <= 2.5, "at least 1px of air above the progress bar, got " + above);
	draw(false);
	await waitFor(() =>
		assert.equal(document.querySelector("[data-todo-progress]")?.getAttribute("data-todo-progress-percent"), "33"),
	);
	bar = document.querySelector<HTMLElement>("[data-todo-progress]");
	assert.equal(bar?.getAttribute("data-todo-progress-done"), "1");
	assert.equal(bar?.getAttribute("data-todo-progress-total"), "3");
});

it("leaves task ids out when nothing waits on anything", async () => {
	const page = await componentPage({ as: "editor" });
	page.render(<TodoTasks tasks={[TASK(1, "Design"), TASK(2, "Ship it", { status: "completed" })]} />);
	await page.loaded();
	assert.equal(document.querySelector("[data-todo-task-id]"), null);
	assert.equal(document.querySelector('[data-todo-item="2"]')?.textContent?.includes("#2"), false);
});

it("shows the heading and the empty message when there is nothing to list", async () => {
	const page = await componentPage({ as: "editor" });
	page.render(<TodoTasks tasks={[TASK(1, "Dropped", { status: "deleted" })]} />);
	await page.loaded();
	assert.equal(document.querySelector("[data-todo-heading]")?.textContent, "Todos (0/0)");
	assert.equal(document.querySelector("[data-todo-empty]")?.textContent, "No todos yet. Ask the agent to add some.");
	assert.equal(document.querySelector("[data-todo-item]"), null);
});

it("hides the pill when its composer is hidden or inert and restores it when the session shows again", async () => {
	const page = await componentPage({ as: "editor" });
	page.render(
		<>
			<Frame>
				<TodoPillView tasks={tasks} />
			</Frame>
			<Outside />
		</>,
	);
	await waitFor(() => assert.ok(document.querySelector("[data-todo-layer]")?.hasAttribute("data-todo-placed")));
	const composer = document.querySelector<HTMLElement>("[data-composer]");
	assert.ok(composer !== null);
	composer.style.display = "none";
	await waitFor(() =>
		assert.equal(document.querySelector("[data-todo-layer]")?.hasAttribute("data-todo-placed"), false),
	);
	composer.style.display = "";
	await waitFor(() => assert.ok(document.querySelector("[data-todo-layer]")?.hasAttribute("data-todo-placed")));
	composer.style.visibility = "hidden";
	window.dispatchEvent(new Event("resize"));
	await waitFor(() =>
		assert.equal(document.querySelector("[data-todo-layer]")?.hasAttribute("data-todo-placed"), false),
	);
	composer.style.visibility = "";
	window.dispatchEvent(new Event("resize"));
	await waitFor(() => assert.ok(document.querySelector("[data-todo-layer]")?.hasAttribute("data-todo-placed")));
	const under = composer.parentElement;
	assert.ok(under !== null);
	under.inert = true;
	await waitFor(() =>
		assert.equal(document.querySelector("[data-todo-layer]")?.hasAttribute("data-todo-placed"), false),
	);
	under.inert = false;
	await waitFor(() => assert.ok(document.querySelector("[data-todo-layer]")?.hasAttribute("data-todo-placed")));
});

it("hangs the pill centered over the composer and expands the panel above it at the composer's width", async () => {
	const page = await componentPage({ as: "editor" });
	page.render(
		<>
			<Frame>
				<TodoPillView tasks={tasks} />
			</Frame>
			<Outside />
		</>,
	);
	await waitFor(() => assert.ok(document.querySelector("button[data-todo-pill]") !== null));
	const pill = document.querySelector<HTMLButtonElement>("button[data-todo-pill]");
	assert.ok(pill !== null);
	const panel = (): HTMLElement | null => document.querySelector<HTMLElement>("[data-todo-panel]");
	// Collapsed: the panel is there, hidden, and the pill says so.
	assert.ok(panel() !== null);
	assert.equal(panel()?.hasAttribute("data-open"), false);
	assert.equal(pill.getAttribute("aria-expanded"), "false");
	assert.equal(pill.textContent, "1/3writing the parser");
	assert.match(pill.getAttribute("aria-label") ?? "", /Todos: 1 of 3 done, now writing the parser/);
	assert.equal(panel()?.getAttribute("aria-labelledby"), document.querySelector("[data-todo-heading]")?.id);

	// The pill is centered over the composer, a small gap above its top, upright and firm.
	const composer = document.querySelector<HTMLElement>("[data-composer]");
	assert.ok(composer !== null);
	const c = composer.getBoundingClientRect();
	const p = pill.getBoundingClientRect();
	assert.ok(Math.abs(p.left + p.width / 2 - (c.left + c.width / 2)) <= 1, "the pill is centered over the composer");
	assert.ok(Math.abs(c.top - p.bottom - 6) <= 1, "the pill sits 6 px above the composer");
	const now = document.querySelector<HTMLElement>("[data-todo-now]");
	assert.ok(now !== null);
	const nowStyle = getComputedStyle(now);
	assert.equal(nowStyle.fontStyle, "normal", "the active label is upright");
	assert.ok(Number(nowStyle.fontWeight) >= 500, `the active label's weight ${nowStyle.fontWeight}`);

	// Hovering the pill expands it into the panel above the pill, as wide as the composer, with the tasks.
	await page.user.hover(pill);
	await waitFor(() => assert.equal(panel()?.hasAttribute("data-open"), true));
	assert.equal(pill.getAttribute("aria-expanded"), "true");
	const panelEl = panel();
	assert.ok(panelEl !== null);
	const style = getComputedStyle(panelEl);
	const panelWidth = parseFloat(style.width);
	const panelLeft = parseFloat(style.left);
	const panelBottomY = window.innerHeight - parseFloat(style.bottom);
	assert.ok(Math.abs(panelWidth - c.width) <= 1, `the panel is the composer's width (${panelWidth} vs ${c.width})`);
	assert.ok(Math.abs(panelLeft - c.left) <= 1, "the panel starts where the composer starts");
	assert.ok(Math.abs(panelBottomY - (p.top - 6)) <= 1, "the panel sits above the pill");
	assert.equal(panelEl.textContent?.includes("Write the parser"), true);
	assert.equal(panelEl.textContent?.includes("Ship it"), true);

	// Moving onto the panel keeps it open; moving off closes it.
	await page.user.hover(panelEl);
	await waitFor(() => assert.equal(panelEl.hasAttribute("data-open"), true));
	await page.user.hover(document.querySelector("[data-outside]") ?? document.body);
	await waitFor(() => assert.equal(panelEl.hasAttribute("data-open"), false));

	// A click pins it open; Escape closes it.
	await page.user.click(pill);
	await waitFor(() => assert.equal(panelEl.hasAttribute("data-open"), true));
	await page.user.keyboard("{Escape}");
	await waitFor(() => assert.equal(panelEl.hasAttribute("data-open"), false));

	// A press outside a pinned panel closes it too.
	await page.user.click(pill);
	await waitFor(() => assert.equal(panelEl.hasAttribute("data-open"), true));
	await page.user.click(document.querySelector("[data-outside]") ?? document.body);
	await waitFor(() => assert.equal(panelEl.hasAttribute("data-open"), false));
});

it("opens on keyboard focus and keeps the focus on the pill when Escape closes it", async () => {
	const page = await componentPage({ as: "editor" });
	page.render(
		<>
			<Frame>
				<TodoPillView tasks={tasks} />
			</Frame>
			<Outside />
		</>,
	);
	await waitFor(() => assert.ok(document.querySelector("button[data-todo-pill]") !== null));
	const pill = document.querySelector<HTMLButtonElement>("button[data-todo-pill]");
	const panel = document.querySelector<HTMLElement>("[data-todo-panel]");
	assert.ok(pill !== null && panel !== null);
	await page.user.tab();
	await waitFor(() => assert.equal(document.activeElement, pill));
	await waitFor(() => assert.equal(panel.hasAttribute("data-open"), true));
	await page.user.keyboard("{Escape}");
	await waitFor(() => assert.equal(panel.hasAttribute("data-open"), false));
	assert.equal(document.activeElement, pill, "Escape closes the panel but leaves the focus on the pill");
});

it("fits the panel above the composer on a phone in the dark scheme and closes it on a press outside", async () => {
	const page = await componentPage({ as: "editor", viewport: PHONE, colorScheme: "dark" });
	page.render(
		<>
			<Frame>
				<TodoPillView tasks={tasks} />
			</Frame>
			<Outside />
		</>,
	);
	await waitFor(() => assert.ok(document.querySelector("button[data-todo-pill]") !== null));
	const pill = document.querySelector<HTMLButtonElement>("button[data-todo-pill]");
	const panel = document.querySelector<HTMLElement>("[data-todo-panel]");
	const composer = document.querySelector<HTMLElement>("[data-composer]");
	assert.ok(pill !== null && panel !== null && composer !== null);
	assert.equal(window.matchMedia("(prefers-color-scheme: dark)").matches, true);
	await page.user.click(pill);
	await waitFor(() => assert.equal(panel.hasAttribute("data-open"), true));
	await new Promise((done) => setTimeout(done, 250));
	const box = panel.getBoundingClientRect();
	const anchor = pill.getBoundingClientRect();
	const c = composer.getBoundingClientRect();
	assert.ok(Number.isFinite(box.left) && Number.isFinite(box.top));
	assert.ok(
		box.left >= 0 && box.right <= window.innerWidth,
		`panel inside the viewport's width: ${box.left}..${box.right}`,
	);
	assert.ok(
		box.top >= 0 && box.bottom <= window.innerHeight,
		`panel inside the viewport's height: ${box.top}..${box.bottom}`,
	);
	assert.ok(box.width > anchor.width, "the expanded panel is wider than the pill");
	assert.ok(Math.abs(box.width - c.width) <= 1, `the panel is the composer's width (${box.width} vs ${c.width})`);
	assert.ok(box.bottom <= anchor.top, "the panel opens above the pill");
	await page.user.click(document.querySelector("[data-outside]") ?? document.body);
	await waitFor(() => assert.equal(panel.hasAttribute("data-open"), false));
});

it("draws cancelled rows with their reason and the compact status, cancel and reopen actions", async () => {
	const page = await componentPage({ as: "editor" });
	const calls: [number, string][] = [];
	const shown = [
		TASK(1, "Pending"),
		TASK(2, "Working", { status: "in_progress" }),
		TASK(3, "Done", { status: "completed" }),
		TASK(4, "Dropped out", { status: "cancelled", cancelReason: "person dropped it" }),
	];
	page.render(<TodoTasks tasks={shown} onStatus={(task, status) => calls.push([task.id, status])} />);
	await page.loaded();
	const cancelled = document.querySelector<HTMLElement>('[data-todo-item="4"]');
	assert.ok(cancelled !== null);
	assert.equal(cancelled.textContent?.includes("Cancelled"), true);
	assert.equal(cancelled.textContent?.includes("Reason: person dropped it"), true);
	assert.equal(cancelled.querySelector("[data-todo-subject]")?.hasAttribute("data-done"), true);
	assert.equal(
		cancelled.querySelector('span[aria-hidden="true"][data-status="cancelled"]')?.getAttribute("data-status"),
		"cancelled",
	);
	const action = (id: number, name: string) =>
		document.querySelector<HTMLButtonElement>(`[data-todo-item="${id}"] [data-todo-status-action="${name}"]`);
	assert.ok(action(1, "start") !== null && action(1, "cancel") !== null);
	assert.equal(action(1, "complete"), null);
	assert.ok(action(2, "complete") !== null && action(2, "cancel") !== null);
	assert.ok(action(3, "reopen") !== null);
	assert.ok(action(4, "reopen") !== null);
	assert.equal(action(1, "start")?.getAttribute("aria-label"), "Start “Pending”");
	assert.equal(action(3, "reopen")?.getAttribute("aria-label"), "Reopen “Done”");
	assert.equal(action(1, "start")?.getAttribute("title"), "Start “Pending”");
	assert.equal(action(1, "cancel")?.getAttribute("title"), "Cancel “Pending”");
	assert.equal(action(2, "complete")?.getAttribute("title"), "Complete “Working”");
	assert.equal(action(3, "reopen")?.getAttribute("title"), "Reopen “Done”");
	await page.user.click(action(1, "start") ?? document.body);
	await page.user.click(action(1, "cancel") ?? document.body);
	await page.user.click(action(2, "complete") ?? document.body);
	await page.user.click(action(2, "cancel") ?? document.body);
	await page.user.click(action(3, "reopen") ?? document.body);
	await page.user.click(action(4, "reopen") ?? document.body);
	assert.deepEqual(calls, [
		[1, "in_progress"],
		[1, "cancelled"],
		[2, "completed"],
		[2, "cancelled"],
		[3, "pending"],
		[4, "pending"],
	]);
});

it("draws no manual reorder handle and keeps every row undraggable", async () => {
	const page = await componentPage({ as: "editor" });
	page.render(
		<div style={{ inlineSize: "420px" }}>
			<TodoTasks
				tasks={[TASK(1, "One"), TASK(2, "Two"), TASK(3, "Three")]}
				onImportant={() => {}}
				onStatus={() => {}}
				onCleanup={() => {}}
			/>
		</div>,
	);
	await page.loaded();
	assert.equal(document.querySelector("[data-todo-reorder]"), null);
	const reorderButtons = [...document.querySelectorAll<HTMLButtonElement>("button")].filter((button) =>
		button.getAttribute("aria-label")?.startsWith("Reorder"),
	);
	assert.equal(reorderButtons.length, 0);
	const rows = [...document.querySelectorAll<HTMLElement>("[data-todo-item]")];
	assert.equal(rows.length, 3);
	assert.equal(
		rows.every((row) => row.draggable === false),
		true,
	);
});

it("shows the completed cleanup action in the heading when there is something to clear", async () => {
	const page = await componentPage({ as: "editor" });
	let cleaned = 0;
	page.render(
		<TodoTasks
			tasks={[
				TASK(1, "Open"),
				TASK(2, "Done one", { status: "completed" }),
				TASK(3, "Done two", { status: "completed" }),
			]}
			onCleanup={() => {
				cleaned += 1;
			}}
		/>,
	);
	await page.loaded();
	const button = document.querySelector<HTMLButtonElement>("[data-todo-cleanup]");
	assert.ok(button !== null);
	assert.equal(button.textContent, "Clear 2 completed");
	assert.equal(document.querySelector("[data-todo-heading]")?.textContent, "Todos (2/3)");
	await page.user.click(button);
	assert.equal(cleaned, 1);
});

it("picks the session's list for the main conversation's composer and a conversation's own list for a thread's", () => {
	const main = ids.conversation("1");
	const thread = ids.conversation("2");
	assert.deepEqual(
		pillList(main, main),
		{ kind: "main" },
		"the main conversation's composer shows the session's list",
	);
	assert.deepEqual(
		pillList(thread, main),
		{ kind: "thread", conversation: thread },
		"a subagent composer shows its own conversation's list",
	);
	assert.equal(
		pillList(thread, undefined),
		undefined,
		"a thread's composer shows no list until the session's main conversation is known, never the main one's",
	);
	assert.deepEqual(
		pillList(undefined, main),
		{ kind: "main" },
		"a composer naming no conversation keeps showing the session's list",
	);
	assert.deepEqual(pillList(undefined, undefined), { kind: "main" });
});

it("renders nested tasks in tree pre-order with indentation and per-parent subtask progress bars", async () => {
	const page = await componentPage({ as: "editor" });
	const nested = [
		TASK(1, "Root A", { status: "in_progress", activeForm: "coordinating", owner: "ann", order: 0 }),
		TASK(2, "Parent open", { parentId: 1, order: 0 }),
		TASK(3, "Done child", { parentId: 2, order: 0, status: "completed" }),
		TASK(4, "Parent done", { parentId: 1, order: 1, status: "completed" }),
		TASK(5, "Open child", { parentId: 4, order: 0 }),
		TASK(6, "Leaf", { parentId: 1, order: 2 }),
		TASK(7, "Parent weighted", { parentId: 1, order: 3 }),
		TASK(8, "Weighted done", {
			parentId: 7,
			order: 0,
			status: "completed",
			tags: [{ name: "feature", weight: 3 }],
		}),
		TASK(9, "Weighted open", { parentId: 7, order: 1, tags: [{ name: "epic", weight: 5 }] }),
	];
	page.render(
		<div style={{ inlineSize: "520px" }}>
			<TodoTasks tasks={nested} onImportant={() => {}} onStatus={() => {}} />
		</div>,
	);
	await page.loaded();
	await waitFor(() => assert.ok(document.querySelector('[data-todo-item="1"] [data-todo-parent-progress]')));
	const rows = [...document.querySelectorAll<HTMLElement>("[data-todo-item]")];
	assert.deepEqual(
		rows.map((row) => [row.dataset.todoItem, row.dataset.todoDepth]),
		[
			["1", "0"],
			["2", "1"],
			["3", "2"],
			["4", "1"],
			["5", "2"],
			["6", "1"],
			["7", "1"],
			["8", "2"],
			["9", "2"],
		],
	);
	const progress = (id: number) =>
		document.querySelector<HTMLElement>(`[data-todo-item="${id}"] [data-todo-parent-progress]`);
	assert.equal(progress(6), null, "a leaf has no bar");
	assert.equal(progress(3), null, "a leaf child has no bar");
	assert.equal(progress(2)?.dataset.todoParentProgressDone, "1");
	assert.equal(progress(2)?.dataset.todoParentProgressTotal, "1");
	assert.equal(progress(2)?.dataset.todoParentProgressPercent, "100");
	assert.equal(progress(4)?.dataset.todoParentProgressDone, "0");
	assert.equal(progress(4)?.dataset.todoParentProgressTotal, "1");
	assert.equal(progress(4)?.dataset.todoParentProgressPercent, "0");
	assert.equal(progress(7)?.dataset.todoParentProgressDone, "1");
	assert.equal(progress(7)?.dataset.todoParentProgressTotal, "2");
	assert.equal(progress(7)?.dataset.todoParentProgressPercent, "50");
	assert.equal(progress(1)?.dataset.todoParentProgressDone, "3");
	assert.equal(progress(1)?.dataset.todoParentProgressTotal, "8");
	assert.equal(progress(1)?.dataset.todoParentProgressPercent, "38");
	assert.equal(progress(1)?.getAttribute("aria-label"), "Subtasks: 3 of 8 done, 38%");
	assert.equal(progress(1)?.getAttribute("aria-valuemax"), "8");
	assert.equal(progress(1)?.getAttribute("aria-valuenow"), "3");
	assert.equal(progress(1)?.querySelector("i")?.style.inlineSize, "38%");
	assert.equal(progress(1)?.querySelector("[aria-hidden]")?.textContent, "3/8");
	// The subline stays inline with the parent name like a normal row, and the bar sits below both.
	const rootSubject = document.querySelector<HTMLElement>('[data-todo-item="1"] [data-todo-subject]');
	const rootProgress = progress(1);
	const rootSubline = document.querySelector<HTMLElement>('[data-todo-item="1"] [data-todo-sublines]');
	assert.ok(rootSubject !== null && rootProgress !== null && rootSubline !== null);
	assert.ok(
		Math.abs(rootSubject.getBoundingClientRect().top - rootSubline.getBoundingClientRect().top) < 6,
		"the parent subline stays inline with its name",
	);
	assert.ok(rootProgress.getBoundingClientRect().top >= rootSubject.getBoundingClientRect().bottom - 1);
	assert.ok(rootProgress.getBoundingClientRect().top >= rootSubline.getBoundingClientRect().bottom - 1);
	// Every other column aligns vertically with the name line, not the full height including the bar.
	const rootRow = document.querySelector<HTMLElement>('[data-todo-item="1"]');
	assert.ok(rootRow !== null);
	const centerY = (selector: string) => {
		const el = rootRow.querySelector<HTMLElement>(selector);
		assert.ok(el !== null, selector);
		const box = el.getBoundingClientRect();
		return (box.top + box.bottom) / 2;
	};
	const lineCenter = centerY("[data-todo-line]");
	for (const selector of [
		'[data-status][aria-hidden="true"]',
		"[data-todo-important]",
		"[data-todo-status-action]",
		"[data-todo-status]",
	]) {
		assert.ok(
			Math.abs(centerY(selector) - lineCenter) <= 1,
			`${selector} is vertically aligned with the parent name line`,
		);
	}

	// Same-depth parent bars share one length even when one row has one action icon and another has three.
	const barBox = (id: number) => progress(id)!.getBoundingClientRect();
	const trackBox = (id: number) =>
		progress(id)!.querySelector<HTMLElement>("span > span")?.getBoundingClientRect() ?? null;
	for (const id of [4, 7]) {
		assert.ok(Math.abs(barBox(2).left - barBox(id).left) <= 1, `same left edge for depth-1 parent ${id}`);
		assert.ok(Math.abs(barBox(2).width - barBox(id).width) <= 1, `same width for depth-1 parent ${id}`);
		const t2 = trackBox(2);
		const ti = trackBox(id);
		assert.ok(t2 !== null && ti !== null);
		assert.ok(Math.abs(t2.width - ti.width) <= 1, `same track length for depth-1 parent ${id}`);
	}
	assert.ok(barBox(1).width > barBox(2).width + 5, "the root bar has the root's wider lane");

	// Story-point mode weights each descendant by its highest tag weight, and the count has no pts suffix.
	page.render(
		<div style={{ inlineSize: "520px" }}>
			<TodoTasks tasks={nested} projectManagement onImportant={() => {}} onStatus={() => {}} />
		</div>,
	);
	await waitFor(() =>
		assert.equal(
			document.querySelector<HTMLElement>('[data-todo-item="7"] [data-todo-parent-progress]')?.dataset
				.todoParentProgressDone,
			"3",
		),
	);
	const weightedRoot = progress(1);
	const weightedSeven = progress(7);
	assert.ok(weightedRoot !== null && weightedSeven !== null);
	assert.equal(weightedRoot.dataset.todoParentProgressDone, "5");
	assert.equal(weightedRoot.dataset.todoParentProgressTotal, "14");
	assert.equal(weightedRoot.dataset.todoParentProgressPercent, "36");
	assert.equal(weightedRoot.getAttribute("aria-label"), "Subtask story points: 5 of 14 done, 36%");
	assert.equal(weightedRoot.querySelector("[aria-hidden]")?.textContent, "5/14");
	assert.equal(weightedSeven.dataset.todoParentProgressDone, "3");
	assert.equal(weightedSeven.dataset.todoParentProgressTotal, "8");
	assert.equal(weightedSeven.dataset.todoParentProgressPercent, "38");
	assert.equal(weightedSeven.querySelector("[aria-hidden]")?.textContent, "3/8");
	assert.equal(weightedSeven.textContent?.includes("pts"), false, "no pts suffix in story-point mode");
});

it("places each tree guide level further right and connects same-level guides across row gaps", async () => {
	const page = await componentPage({ as: "editor" });
	const rows = [
		TASK(1, "Root"),
		TASK(2, "Level 1", { parentId: 1, order: 0 }),
		TASK(3, "Level 2", { parentId: 2, order: 0 }),
		TASK(4, "Level 3", { parentId: 3, order: 0 }),
		TASK(5, "Level 4", { parentId: 4, order: 0 }),
		TASK(6, "Level 3 sister", { parentId: 3, order: 1 }),
		TASK(7, "Level 2 sister", { parentId: 2, order: 1 }),
		TASK(8, "Level 1 sister", { parentId: 1, order: 1 }),
	];
	page.render(
		<div style={{ inlineSize: "420px" }}>
			<TodoTasks tasks={rows} />
		</div>,
	);
	await page.loaded();
	const guide = (id: number, level: number) =>
		document.querySelector<HTMLElement>(`[data-todo-item="${id}"] [data-todo-guide="${level}"]`);
	assert.equal(guide(1, 1), null, "root rows have no guide");
	assert.equal(document.querySelectorAll('[data-todo-item="2"] [data-todo-guide]').length, 1);
	assert.equal(document.querySelectorAll('[data-todo-item="3"] [data-todo-guide]').length, 2);
	assert.equal(document.querySelectorAll('[data-todo-item="4"] [data-todo-guide]').length, 3);
	assert.equal(document.querySelectorAll('[data-todo-item="5"] [data-todo-guide]').length, 4);
	const left = (id: number, level: number) => guide(id, level)!.getBoundingClientRect().left;
	assert.ok(left(4, 2) - left(4, 1) >= 8, "the level 2 guide sits further right than level 1");
	assert.ok(left(4, 3) - left(4, 2) >= 8, "the level 3 guide sits further right than level 2");
	assert.ok(left(5, 4) - left(5, 3) >= 8, "the level 4 guide sits further right than level 3");
	for (const [a, b, level] of [
		[4, 6, 3],
		[3, 7, 2],
		[2, 8, 1],
	] as const) {
		assert.ok(
			Math.abs(left(a, level) - left(b, level)) <= 1,
			`level ${level} guides on different rows align to one depth`,
		);
	}
	const connected = (a: number, b: number, level: number) => {
		const first = guide(a, level)!.getBoundingClientRect();
		const second = guide(b, level)!.getBoundingClientRect();
		assert.ok(first.bottom >= second.top - 0.5, `level ${level} line continues from row ${a} to row ${b}`);
		assert.ok(second.bottom >= first.top - 0.5, `level ${level} line overlaps between rows ${a} and ${b}`);
	};
	for (const [a, b] of [
		[2, 3],
		[3, 4],
		[4, 5],
		[5, 6],
		[6, 7],
		[7, 8],
	] as const) {
		connected(a, b, 1);
	}
	for (const [a, b, level] of [
		[3, 4, 2],
		[4, 5, 2],
		[5, 6, 2],
		[6, 7, 2],
		[4, 5, 3],
		[5, 6, 3],
	] as const) {
		connected(a, b, level);
	}
	// The deeper sister line does not bleed into the shallower row that follows.
	const lastThree = guide(6, 3)!.getBoundingClientRect();
	const nextRow = document.querySelector<HTMLElement>('[data-todo-item="7"]')!.getBoundingClientRect();
	assert.ok(lastThree.bottom <= nextRow.top + 2, "level 3 guide stops before the level 2 sister row");
});
