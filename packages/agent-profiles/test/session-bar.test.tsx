// The subagents' summary and rows in a real browser: on a phone the summary fits the viewport, failed rows say their
// failure in words (with the detail in the tooltip), and Archive/Restore carry a tooltip and stay focusable while pending.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { SubagentRow } from "@earendil-works/pi-roam/v1/sessions";
import { PHONE } from "@earendil-works/pi-roam/v1/testing";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { SubagentRowView, SubagentSummary } from "../session-bar.tsx";

const row = (run: SubagentRow["run"], over: Partial<SubagentRow> = {}): SubagentRow => ({
	conversation: "1" as ConversationKey,
	name: "Fix the failing test",
	model: null,
	location: null,
	run,
	lastActivityAt: 1_767_225_600_000 as SubagentRow["lastActivityAt"],
	forked: false,
	...over,
});

const controls = {
	onOpen: () => {},
	modelName: () => undefined,
	archive: () => {},
	pending: false,
};

it("fits the phone viewport and keeps the running and failed counts readable", async () => {
	const page = await componentPage({ as: "owner", viewport: PHONE });
	const line = { current: null };
	page.render(
		<div data-summary-bar="">
			<SubagentSummary
				failed={1}
				line={line}
				open={() => {}}
				running={2}
				session={"session-1" as SessionId}
				title="A rather long subagent name that must not overflow a phone"
				total={4}
			/>
		</div>,
	);
	await page.loaded();
	const summary = document.querySelector<HTMLElement>("[data-subagents-summary]");
	assert.ok(summary, "summary renders on a phone");
	const box = summary.getBoundingClientRect();
	assert.ok(box.width > 0 && box.height > 0, "summary is laid out");
	assert.ok(box.left >= 0 && box.right <= window.innerWidth, "summary fits the phone viewport");
	assert.equal(
		summary.getAttribute("aria-label"),
		"A rather long subagent name that must not overflow a phone · 2 running · 1 failed",
	);
	assert.equal(summary.querySelector('[data-subagents-count="running"]')?.textContent?.trim(), "· 2 running");
	assert.equal(summary.querySelector('[data-subagents-count="failed"]')?.textContent?.trim(), "· 1 failed");
});

it("says why a subagent failed in words and puts the detail in the tooltip", async () => {
	const page = await componentPage({ as: "owner" });
	page.render(
		<ul>
			<SubagentRowView
				{...controls}
				key="detail"
				row={row(
					{ kind: "failed", reason: "model_error", detail: "Rate limited by provider" },
					{ name: "Detailed" },
				)}
			/>
			<SubagentRowView
				{...controls}
				key="wordless"
				row={row(
					{ kind: "failed", reason: "orphaned", detail: "missing_task" },
					{ conversation: "2" as ConversationKey, name: "Orphan" },
				)}
			/>
			<SubagentRowView
				{...controls}
				key="unknown"
				row={row(
					{ kind: "failed", reason: "custom_code" },
					{ conversation: "3" as ConversationKey, name: "Unknown" },
				)}
			/>
		</ul>,
	);
	await page.loaded();
	const failures = [...document.querySelectorAll<HTMLElement>("[data-subagents-failure]")];
	assert.equal(failures.length, 3, "every failed row shows a reason");
	assert.equal(failures[0].textContent, "Rate limited by provider");
	assert.equal(failures[0].title, "Rate limited by provider");
	assert.equal(failures[1].textContent, "Couldn't be continued");
	assert.equal(failures[1].title, "missing_task");
	assert.equal(failures[2].textContent, "Ended without an answer");
	assert.equal(failures[2].title, "Ended without an answer");
});

it("wraps Archive and Restore in a tooltip and keeps them focusable while pending", async () => {
	const page = await componentPage({ as: "owner" });
	page.render(
		<ul>
			<SubagentRowView {...controls} archive={() => {}} row={row({ kind: "idle" }, { name: "Worker" })} />
			<SubagentRowView
				{...controls}
				archive={() => {}}
				archived
				row={row({ kind: "idle" }, { conversation: "2" as ConversationKey, name: "Worker" })}
			/>
		</ul>,
	);
	await page.loaded();
	const archive = document.querySelector<HTMLElement>("[data-subagents-archive]");
	const restore = document.querySelector<HTMLElement>("[data-subagents-restore]");
	assert.ok(archive && restore, "both row actions render");
	assert.equal(archive.getAttribute("aria-label"), "Archive Worker");
	assert.equal(restore.getAttribute("aria-label"), "Restore Worker");
	await page.user.hover(archive);
	await waitFor(() => {
		const tooltip = document.querySelector<HTMLElement>("[data-base-ui-focusable]");
		assert.ok(tooltip, "hovering the action shows its tooltip");
		assert.equal(tooltip.textContent?.trim(), "Archive Worker");
	});

	page.render(
		<ul>
			<SubagentRowView {...controls} archive={() => {}} pending row={row({ kind: "idle" }, { name: "Worker" })} />
		</ul>,
	);
	await page.loaded();
	const disabled = document.querySelector<HTMLElement>("[data-subagents-archive]");
	assert.ok(disabled, "pending action renders");
	assert.equal(disabled.getAttribute("aria-disabled"), "true", "disabled button stays focusable");
	assert.equal(disabled.hasAttribute("disabled"), false);
});
