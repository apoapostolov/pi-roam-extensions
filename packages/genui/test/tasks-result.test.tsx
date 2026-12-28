// tasks and result: what they read (statuses, priorities, owner, due, notes, runs, details; a result body with its
// sources and model) and how they draw and act.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { type Block, readBoard } from "../blocks.ts";
import { Board, type BoardProps } from "../board.tsx";
import type { GenuiInput } from "../contract.ts";

it("reads tasks: titles, statuses and priorities, owner, due, notes, runs and details; bad values refused", () => {
	const read = readBoard([
		{
			type: "tasks",
			title: "Launch",
			items: [
				{
					title: "Brand review",
					owner: "Mia",
					due: "Fri",
					status: "doing",
					priority: "high",
					note: "Waiting on colours",
					info: [{ type: "text", text: "Notes" }],
				},
				{ title: "Press kit", status: "todo", priority: "low" },
			],
		},
	]);
	assert.deepEqual(read.problems, []);
	const tasks = read.blocks[0] as Extract<Block, { type: "tasks" }>;
	assert.equal(tasks.items[0]?.status, "doing");
	assert.equal(tasks.items[0]?.priority, "high");
	assert.equal(tasks.items[0]?.info?.[0]?.type, "text");
	assert.equal(tasks.items[1]?.status, "todo");
	assert.deepEqual(readBoard(read.blocks).blocks, read.blocks);
	assert.match(
		readBoard([{ type: "tasks", items: [{ title: "X", status: "lost" }] }]).problems[0] ?? "",
		/status is todo, doing, blocked or done/,
	);
	assert.match(
		readBoard([{ type: "tasks", items: [{ title: "X", priority: "urgent" }] }]).problems[0] ?? "",
		/priority is low, med or high/,
	);
	assert.match(
		readBoard([{ type: "tasks", items: [{ title: "X", run: "/reset" }] }]).problems[0] ?? "",
		/can't start with/,
	);
	assert.match(readBoard([{ type: "tasks" }]).problems[0] ?? "", /tasks needs items/);
});

it("reads a result: body required, sources with https links, the model", () => {
	const read = readBoard([
		{
			type: "result",
			title: "Verdict",
			body: "Team wins past six seats.",
			sources: [{ label: "Pricing", url: "https://example.org/pricing" }, { label: "Memo" }],
			model: "GPT",
		},
	]);
	assert.deepEqual(read.problems, []);
	assert.deepEqual(read.blocks[0], {
		type: "result",
		title: "Verdict",
		body: "Team wins past six seats.",
		sources: [
			{ label: "Pricing", url: "https://example.org/pricing" },
			{ label: "Memo", url: "" },
		],
		model: "GPT",
	});
	assert.deepEqual(readBoard(read.blocks).blocks, read.blocks);
	assert.match(readBoard([{ type: "result" }]).problems[0] ?? "", /result needs body text/);
	assert.match(
		readBoard([{ type: "result", body: "x", sources: [{ label: "S", url: "http://x.example" }] }]).problems[0] ?? "",
		/url must be an https url/,
	);
});

it("draws task rows with their status glyphs and sends a task's run; draws the result card", async () => {
	const RAW = [
		{
			type: "tasks",
			title: "Launch",
			items: [
				{ title: "Brand review", owner: "Mia", due: "Fri", status: "doing", priority: "high" },
				{ title: "Press kit", status: "done" },
				{ title: "Blocked one", status: "blocked" },
				{ title: "Send it", run: "Send the kit" },
			],
		},
		{
			type: "result",
			title: "Verdict",
			body: "Team wins past six seats.",
			sources: [{ label: "Pricing", url: "https://example.org/pricing" }],
			model: "GPT",
		},
	];
	const read = readBoard(RAW);
	assert.deepEqual(read.problems, []);
	const sent: string[] = [];
	const input: GenuiInput = { title: "", blocks: RAW as never, follow_ups: [] };
	const props: BoardProps = {
		input,
		blocks: read.blocks,
		draft: undefined,
		onDraft: () => undefined,
		active: true,
		pending: false,
		failed: false,
		closed: false,
		mine: null,
		onSend: (answer) => void sent.push(answer.text),
		onDismiss: () => undefined,
	};
	const page = await componentPage({ as: "editor" });
	page.render(<Board {...props} />);
	await waitFor(() => assert.ok(document.querySelector("[data-genui-tasks]") !== null));
	const tasks = document.querySelector("[data-genui-tasks]");
	assert.deepEqual(
		[
			...new Set(
				[...(tasks?.querySelectorAll("[data-status]") ?? [])].map((node) => node.getAttribute("data-status")),
			),
		],
		["doing", "done", "blocked", "todo"],
	);
	assert.match(tasks?.textContent ?? "", /Mia · due Fri/);
	assert.match(tasks?.textContent ?? "", /high/);
	await page.user.click(document.querySelector("[data-genui-task-run='3']") as HTMLElement);
	await waitFor(() => assert.deepEqual(sent, ["Send the kit"]));
	const result = document.querySelector("[data-genui-result]");
	assert.match(result?.textContent ?? "", /Team wins past six seats\./);
	assert.equal(result?.querySelector("a")?.getAttribute("href"), "https://example.org/pricing");
	assert.match(result?.textContent ?? "", /Made with GPT/);
});
