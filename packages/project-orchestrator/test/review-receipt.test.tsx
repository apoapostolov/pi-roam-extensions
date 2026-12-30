// The quiet dispatch/result receipt in a real browser: compact summary until expanded, provenance and authorization kept
// apart, what the worker was given (role, fallback, advisory tools, guidance-only skills, playbook, worktree), the live
// verification and outputs, explicit unknowns, and the reader's access.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { ConversationKey, Location, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import type { ProjectFile, PullState, Receipt, VerifiedRecord, Worktree } from "../contract.ts";
import { ReviewReceipt, type ReviewReceiptProps } from "../src/panel/review-receipt.tsx";
import type { ThreadPull } from "../src/shared/threads.ts";

const conversation = "42" as ConversationKey;
const choice = (model: string, thinking: ModelChoice["thinking"] = "high"): ModelChoice =>
	({ provider: "prov", model, thinking }) as ModelChoice;
const machine = "m" as never;
const folder = "/w/cut" as never;

const worktree = {
	id: "wt-1",
	machine,
	repo: "/repos/films/.git",
	root: "/repos/films",
	branch: "cut",
	folder,
	base: "origin/main",
	baseSha: "a".repeat(40),
	state: "bound",
	owner: conversation,
	by: "1" as ConversationKey,
	at: 10 as never,
	boundAt: 20 as never,
} as Worktree;

const receipt: Receipt = {
	dispatch: "spawn",
	requester: { conversation: "1" as ConversationKey, kind: "orchestrator" },
	route: {
		via: "explicit-role",
		role: "coding",
		requested: choice("m-old"),
		chosen: choice("m-new", "low"),
		fallback: 1,
		inventory: "known",
	},
	tools: { names: ["read", "bash"], policy: "advisory" },
	skills: { names: ["requesting-code-review", "systematic-debugging"], delivery: "guidance-only" },
	playbook: true,
	location: { machine, folder },
	review: { at: 500 as never, by: { kind: "person", person: "p1" as never, name: "Ann" } },
	at: 400 as never,
};

const stale: VerifiedRecord = {
	verdict: "passed",
	evidence: "Tests green before the last change.",
	by: "Orchestrator",
	verifier: "1" as ConversationKey,
	fingerprint: "v1:old",
	at: 450 as never,
};

const file = { machine, path: "/w/cut/src/app.ts" } as ProjectFile;
const pull: ThreadPull = {
	url: "https://github.com/acme/films/pull/7",
	number: "7",
	is: { state: "open", checks: "failed", title: "Export" } as PullState,
};

const baseProps: ReviewReceiptProps = {
	conversation,
	receipt,
	verified: stale,
	revision: "v1:current",
	group: "ready",
	model: choice("m-new", "low"),
	location: { machine, folder } as Location,
	worktree,
	files: [file],
	pulls: [pull],
	canEdit: true,
	canArchive: true,
};

const text = (selector: string) => document.querySelector(selector)?.textContent ?? "";
const button = () => document.querySelector<HTMLButtonElement>("[data-projects-receipt-toggle]");

it("shows a compact summary and expands to provenance, authorization, dispatch, result and action", async () => {
	const page = await componentPage({
		as: "owner",
		expectErrors: "the plugin wraps Pi's tool cards and parts in component pages",
	});
	page.render(<ReviewReceipt {...baseProps} />);
	await page.loaded();
	// Quiet until expanded: no panel, a summary naming the role, model and verdict state.
	assert.equal(document.querySelector("[data-projects-receipt-panel]"), null);
	assert.equal(button()?.getAttribute("aria-expanded"), "false");
	const toggle = button();
	assert.ok(toggle !== null);
	assert.match(toggle.textContent ?? "", /Evidence/);
	assert.match(toggle.textContent ?? "", /coding/);
	assert.match(toggle.textContent ?? "", /m-new/);
	assert.match(toggle.textContent ?? "", /verdict stale/);
	await page.user.click(toggle);
	await waitFor(() => assert.ok(document.querySelector("[data-projects-receipt-panel]") !== null));
	assert.equal(button()?.getAttribute("aria-expanded"), "true");
	const panelId = button()?.getAttribute("aria-controls") ?? "";
	assert.ok(panelId !== "");
	assert.equal(document.querySelector(`#${CSS.escape(panelId)}`)?.getAttribute("data-projects-receipt-panel"), "");

	// Provenance: the orchestrator asked; Pi cannot prove which person caused the spawn; the reviewer is Ann, shown
	// separately and never used as the dispatch actor.
	const provenance = document.querySelector('[data-projects-receipt-section="provenance"]');
	assert.ok(provenance !== null);
	assert.match(text('[data-projects-receipt-section="provenance"]'), /Provenance/);
	assert.match(text("[data-projects-receipt-requester]"), /Orchestrator \(1\)/);
	assert.match(text("[data-projects-receipt-source]"), /Spawn role resolution/);
	assert.match(text("[data-projects-receipt-actor]"), /Unknown — Pi cannot prove which person caused this dispatch/);
	assert.equal(
		text("[data-projects-receipt-actor]").includes("Ann"),
		false,
		"the reviewer is never labelled the spawn's actor",
	);
	assert.match(text("[data-projects-receipt-reviewer]"), /Ann/);
	assert.match(text('[data-projects-receipt-section="provenance"]'), /Reviewer/);

	// Authorization is its own section, separate from provenance, and says what this reader can do.
	const authorization = text('[data-projects-receipt-section="authorization"]');
	assert.match(authorization, /Authorization/);
	assert.match(authorization, /Project edit access/);
	assert.match(authorization, /Session archive access/);
	assert.match(authorization, /never the thread itself/);

	// What the worker was given: role, offered backup actually used, advisory tools, guidance-only skill names.
	const dispatch = text('[data-projects-receipt-section="dispatch"]');
	assert.match(dispatch, /coding/);
	assert.match(dispatch, /Explicitly named role/, "the role reason is neutral about spawn or update");
	assert.match(dispatch, /prov\/m-old · high/, "the model the role asked for");
	assert.match(dispatch, /prov\/m-new · low · backup 2/, "the offered backup actually used");
	assert.match(dispatch, /Advisory only: read, bash/, "tools are advisory, not an enforced sandbox");
	assert.match(dispatch, /Guidance only: requesting-code-review, systematic-debugging/);
	assert.match(dispatch, /skill catalogue is not changed or preloaded/);
	assert.match(dispatch, /Appended to the task \(content not stored\)/);
	assert.equal(dispatch.includes("Not appended on update"), false, "a spawn receipt reports what the spawn appended");
	assert.match(dispatch, /m: \/w\/cut/);
	assert.match(dispatch, /bound — \/w\/cut on m/);
	assert.match(text("[data-projects-receipt-worktree-branch]"), /cut/, "the planned worktree branch is shown");
	assert.match(dispatch, /origin\/main @ a{40}/);
	assert.match(text("[data-projects-receipt-branch]"), /Unknown — no result branch is recorded/);
	assert.equal(
		text("[data-projects-receipt-branch]").includes("cut"),
		false,
		"the planned worktree branch is never labelled the observed result branch",
	);
	assert.match(text("[data-projects-receipt-commit]"), /Unknown — no commit is recorded/);
	assert.equal(dispatch.includes("Run the tests"), false, "no playbook or prompt text is shown");

	// Result: stale verdict with evidence and author, checks, changed files and pull links.
	const resultSection = document.querySelector('[data-projects-receipt-section="result"]');
	assert.ok(resultSection !== null);
	assert.equal(document.querySelector("[data-projects-receipt-verification]")?.getAttribute("data-verdict"), "stale");
	assert.match(text("[data-projects-receipt-verification]"), /stale — the result changed since it was checked/);
	assert.match(text("[data-projects-receipt-verification]"), /Tests green before the last change\./);
	assert.match(text("[data-projects-receipt-verification]"), /by Orchestrator/);
	assert.match(text('[data-projects-receipt-section="result"]'), /Requested by Ann/);
	assert.match(text('[data-projects-receipt-section="result"]'), /#7/);
	assert.match(text('[data-projects-receipt-section="result"]'), /open, checks failed/);
	const link = document.querySelector<HTMLAnchorElement>('a[href="https://github.com/acme/films/pull/7"]');
	assert.ok(link !== null && link.target === "_blank");
	assert.match(text("[data-projects-receipt-files]"), /\/w\/cut\/src\/app\.ts/);

	// What needs action: the stale pass is named, not hidden behind a pass.
	assert.match(text('[data-projects-receipt-section="action"]'), /Re-verify: the earlier verdict is stale/);

	// Collapsing hides the panel and keeps the summary.
	await page.user.click(button()!);
	await waitFor(() => assert.equal(document.querySelector("[data-projects-receipt-panel]"), null));

	page.render(null);
	// A viewer with no recorded receipt gets explicit unknowns and read-only authorization.
	page.render(
		<ReviewReceipt
			{...baseProps}
			canArchive={false}
			canEdit={false}
			files={[]}
			key="viewer"
			location={null}
			model={null}
			pulls={[]}
			receipt={undefined}
			verified={undefined}
			worktree={undefined}
		/>,
	);
	await page.loaded();
	assert.match(button()?.textContent ?? "", /No dispatch receipt/);
	await page.user.click(button()!);
	await waitFor(() => assert.ok(document.querySelector("[data-projects-receipt-panel]") !== null));
	const empty = text("[data-projects-receipt-panel]");
	assert.match(empty, /Requested by/);
	assert.match(empty, /Unknown/);
	assert.match(empty, /No role recorded/);
	assert.match(empty, /Model not resolved/);
	assert.match(empty, /Not recorded/);
	assert.match(empty, /No worktree recorded/);
	assert.match(empty, /Unknown — no commit is recorded/);
	assert.match(empty, /No verification verdict recorded/);
	assert.match(empty, /No pull request checks recorded/);
	assert.match(empty, /No files recorded/);
	assert.match(empty, /No review request recorded/);
	assert.match(text('[data-projects-receipt-section="authorization"]'), /Read only/);
	assert.match(text('[data-projects-receipt-section="authorization"]'), /No session archive access/);
	assert.match(text('[data-projects-receipt-section="action"]'), /Needs review/);

	page.render(null);
	// An update receipt tells the truth about what an update delivered: the new role and model, but no spawn-only
	// playbook, advisory tools or skill guidance, even while a review request by Ann sits beside it.
	page.render(
		<ReviewReceipt
			{...baseProps}
			key="update"
			receipt={{
				...receipt,
				dispatch: "update",
				route: {
					via: "explicit-role",
					role: "writing",
					requested: choice("m-new", "low"),
					chosen: choice("m-new", "low"),
					inventory: "known",
				},
				tools: undefined,
				skills: undefined,
				playbook: undefined,
			}}
		/>,
	);
	await page.loaded();
	await page.user.click(button()!);
	await waitFor(() => assert.ok(document.querySelector("[data-projects-receipt-panel]") !== null));
	assert.match(button()?.textContent ?? "", /writing/);
	assert.match(text("[data-projects-receipt-source]"), /Role update/);
	assert.match(text("[data-projects-receipt-actor]"), /Unknown — Pi cannot prove which person caused this dispatch/);
	assert.match(text("[data-projects-receipt-reviewer]"), /Ann/, "the reviewer stays separate from the update actor");
	const updateDispatch = text('[data-projects-receipt-section="dispatch"]');
	assert.match(
		updateDispatch,
		/Explicitly named role/,
		"an update's named role is not described as a spawn-only choice",
	);
	assert.equal(
		updateDispatch.includes("Role named on spawn"),
		false,
		"an update receipt never says the role was named on spawn",
	);
	assert.match(updateDispatch, /Not sent on this update — role tools are advisory text on spawn only/);
	assert.match(updateDispatch, /Not sent on this update — role skill guidance, if any, follows on later turns/);
	assert.match(updateDispatch, /Not appended on update/);
	for (const stale of [
		"Advisory only",
		"Guidance only",
		"requesting-code-review",
		"systematic-debugging",
		"read, bash",
		"Appended to the task",
	]) {
		assert.equal(
			updateDispatch.includes(stale),
			false,
			`an update receipt does not carry the stale spawn value "${stale}"`,
		);
	}

	page.render(null);
	// A fresh pass and a review request without a verdict each change the action, never a fresh claim without a match.
	page.render(
		<ReviewReceipt
			{...baseProps}
			key="fresh"
			receipt={undefined}
			verified={{ ...stale, fingerprint: "v1:current", legacy: undefined }}
			revision="v1:current"
		/>,
	);
	await page.loaded();
	await page.user.click(button()!);
	await waitFor(() => assert.ok(document.querySelector("[data-projects-receipt-panel]") !== null));
	assert.equal(
		document.querySelector("[data-projects-receipt-verification]")?.getAttribute("data-verdict"),
		"fresh-pass",
	);
	assert.match(text('[data-projects-receipt-section="action"]'), /Verification passed — ready to resolve/);

	page.render(null);
	page.render(
		<ReviewReceipt
			{...baseProps}
			key="requested"
			receipt={{ review: { at: 500 as never, by: receipt.review!.by }, at: 500 as never }}
			verified={undefined}
		/>,
	);
	await page.loaded();
	await page.user.click(button()!);
	await waitFor(() => assert.ok(document.querySelector("[data-projects-receipt-panel]") !== null));
	assert.match(
		text('[data-projects-receipt-section="action"]'),
		/Review requested — waiting for an independent verdict/,
	);

	page.render(null);
	// A failed verdict for the current result is named as such, not called stale.
	page.render(
		<ReviewReceipt
			{...baseProps}
			key="failed-current"
			verified={{ ...stale, verdict: "failed", evidence: "Tests failed.", fingerprint: "v1:current" }}
			revision="v1:current"
		/>,
	);
	await page.loaded();
	await page.user.click(button()!);
	await waitFor(() => assert.ok(document.querySelector("[data-projects-receipt-panel]") !== null));
	assert.equal(document.querySelector("[data-projects-receipt-verification]")?.getAttribute("data-verdict"), "failed");
	assert.match(text("[data-projects-receipt-verification]"), /failed — for the current result/);
	assert.equal(text("[data-projects-receipt-verification]").includes("stale"), false);
	assert.match(text('[data-projects-receipt-section="action"]'), /Verification failed/);

	page.render(null);
	// The same failed verdict recorded for an earlier result is distinguished as stale.
	page.render(
		<ReviewReceipt
			{...baseProps}
			key="failed-stale"
			verified={{ ...stale, verdict: "failed", evidence: "Tests failed before.", fingerprint: "v1:old" }}
			revision="v1:current"
		/>,
	);
	await page.loaded();
	await page.user.click(button()!);
	await waitFor(() => assert.ok(document.querySelector("[data-projects-receipt-panel]") !== null));
	assert.match(text("[data-projects-receipt-verification]"), /failed — recorded for an earlier result \(stale\)/);

	page.render(null);
	// A deliberate hold for the person names its action and reason; it is not the generic needs-review state.
	page.render(
		<ReviewReceipt
			{...baseProps}
			key="held"
			hold={{
				kind: "needs-person",
				reason: "Choose the banner",
				by: "Orchestrator",
				fingerprint: "w1:current",
				at: 500 as never,
			}}
			verified={undefined}
		/>,
	);
	await page.loaded();
	await page.user.click(button()!);
	await waitFor(() => assert.ok(document.querySelector("[data-projects-receipt-panel]") !== null));
	assert.equal(
		document.querySelector("[data-projects-receipt-action]")?.getAttribute("data-projects-receipt-action"),
		"needs-person",
	);
	assert.match(text('[data-projects-receipt-section="action"]'), /Needs your review/);
	assert.match(text('[data-projects-receipt-section="action"]'), /Choose the banner/);

	page.render(null);
	// A failed verdict for the current result sent the thread out of Ready: changes requested, not idle.
	page.render(
		<ReviewReceipt
			{...baseProps}
			group="idle"
			key="changes"
			verified={{ ...stale, verdict: "failed", evidence: "Tests failed.", fingerprint: "v1:current" }}
			revision="v1:current"
		/>,
	);
	await page.loaded();
	await page.user.click(button()!);
	await waitFor(() => assert.ok(document.querySelector("[data-projects-receipt-panel]") !== null));
	assert.equal(
		document.querySelector("[data-projects-receipt-action]")?.getAttribute("data-projects-receipt-action"),
		"changes-requested",
	);
	assert.match(text('[data-projects-receipt-section="action"]'), /Changes requested/);
	assert.match(text('[data-projects-receipt-section="action"]'), /back in rework/);

	page.render(null);
	// External PR check drift changes the full verification fingerprint (the failed verdict reads for an earlier
	// result) but the work-bound review state still names Changes requested for the row and the receipt action.
	page.render(
		<ReviewReceipt
			{...baseProps}
			group="idle"
			key="changes-drift"
			review="changes-requested"
			verified={{ ...stale, verdict: "failed", evidence: "Tests failed.", fingerprint: "v1:old" }}
			revision="v1:current"
		/>,
	);
	await page.loaded();
	await page.user.click(button()!);
	await waitFor(() => assert.ok(document.querySelector("[data-projects-receipt-panel]") !== null));
	assert.equal(
		document.querySelector("[data-projects-receipt-action]")?.getAttribute("data-projects-receipt-action"),
		"changes-requested",
	);
	assert.match(text('[data-projects-receipt-section="action"]'), /Changes requested/);
	assert.match(text("[data-projects-receipt-verification]"), /failed — recorded for an earlier result \(stale\)/);
});
