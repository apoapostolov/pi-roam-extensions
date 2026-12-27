// The todo list's look in a page: the panel's heading, rows, statuses, active label, dependency and owner (tombstones
// hidden, empty state), and the pill's hover: the pill expands into the panel, a click pins it, a press outside or
// Escape closes it, and the panel fits a phone's dark viewport.

import assert from "node:assert/strict";
import { it } from "node:test";
import { PHONE } from "@earendil-works/pi-roam/v1/testing";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import type { TodoItem } from "../contract.ts";
import { TodoPillView } from "../todo-pill.tsx";
import { TodoTasks } from "../todo-tasks.tsx";

const TASK = (id: number, subject: string, extra: Partial<TodoItem> = {}): TodoItem => ({
	id,
	subject,
	description: "",
	activeForm: "",
	status: "pending",
	blockedBy: [],
	owner: "",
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

it("expands the pill into the task panel on hover, pins it on click and closes it when the pointer leaves", async () => {
	const page = await componentPage({ as: "editor" });
	page.render(
		<div>
			<TodoPillView tasks={tasks} />
			<button
				type="button"
				data-outside=""
				style={{ position: "fixed", insetInlineEnd: 0, insetBlockEnd: 0, inlineSize: 80, blockSize: 80 }}
			>
				outside
			</button>
		</div>,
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

	// Hovering the pill expands it into the panel with the tasks, and moving onto the panel keeps it open.
	await page.user.hover(pill);
	await waitFor(() => assert.equal(panel()?.hasAttribute("data-open"), true));
	assert.equal(pill.getAttribute("aria-expanded"), "true");
	assert.equal(panel()?.textContent?.includes("Write the parser"), true);
	assert.equal(panel()?.textContent?.includes("Ship it"), true);
	await page.user.hover(panel() ?? document.body);
	await waitFor(() => assert.equal(panel()?.hasAttribute("data-open"), true));

	// Moving the pointer off closes it.
	await page.user.hover(document.querySelector("[data-outside]") ?? document.body);
	await waitFor(() => assert.equal(panel()?.hasAttribute("data-open"), false));

	// A click pins it open; Escape closes it.
	await page.user.click(pill);
	await waitFor(() => assert.equal(panel()?.hasAttribute("data-open"), true));
	await page.user.keyboard("{Escape}");
	await waitFor(() => assert.equal(panel()?.hasAttribute("data-open"), false));

	// A press outside a pinned panel closes it too.
	await page.user.click(pill);
	await waitFor(() => assert.equal(panel()?.hasAttribute("data-open"), true));
	await page.user.click(document.querySelector("[data-outside]") ?? document.body);
	await waitFor(() => assert.equal(panel()?.hasAttribute("data-open"), false));
});

it("opens on keyboard focus and keeps the focus on the pill when Escape closes it", async () => {
	const page = await componentPage({ as: "editor" });
	page.render(
		<div>
			<TodoPillView tasks={tasks} />
			<button type="button" data-outside="">
				outside
			</button>
		</div>,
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

it("fits the panel on a phone in the dark scheme and closes it on a press outside", async () => {
	const page = await componentPage({ as: "editor", viewport: PHONE, colorScheme: "dark" });
	page.render(
		<div>
			<TodoPillView tasks={tasks} />
			<button type="button" data-outside="" style={{ position: "fixed", insetBlockEnd: 0, insetInlineStart: 0 }}>
				outside
			</button>
		</div>,
	);
	await waitFor(() => assert.ok(document.querySelector("button[data-todo-pill]") !== null));
	const pill = document.querySelector<HTMLButtonElement>("button[data-todo-pill]");
	const panel = document.querySelector<HTMLElement>("[data-todo-panel]");
	assert.ok(pill !== null && panel !== null);
	assert.equal(window.matchMedia("(prefers-color-scheme: dark)").matches, true);
	await page.user.click(pill);
	await waitFor(() => assert.equal(panel.hasAttribute("data-open"), true));
	const box = panel.getBoundingClientRect();
	const anchor = pill.getBoundingClientRect();
	assert.ok(
		box.left >= 0 && box.right <= window.innerWidth,
		`panel inside the viewport's width: ${box.left}..${box.right}`,
	);
	assert.ok(
		box.top >= 0 && box.bottom <= window.innerHeight,
		`panel inside the viewport's height: ${box.top}..${box.bottom}`,
	);
	assert.ok(box.width > anchor.width, "the expanded panel is wider than the pill");
	assert.ok(box.top >= anchor.bottom, "the panel opens under the pill");
	await page.user.click(document.querySelector("[data-outside]") ?? document.body);
	await waitFor(() => assert.equal(panel.hasAttribute("data-open"), false));
});
