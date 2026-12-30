// The peer intercom's shared rules, tested without a server: safe roster metadata, target policy (no broadcast,
// no accidental wake), durable idempotent batching, anti-loop/rate controls and the ack/fail/due state machine.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { ConversationKey, InputAuthor, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { ConversationInfo, SubagentRow } from "@earendil-works/pi-roam/v1/sessions";
import { EMPTY_ADMISSIONS } from "../src/shared/admission.ts";
import {
	ackIntercomMessage,
	claimIntercomRetry,
	dueIntercomMessages,
	enqueueIntercomBatch,
	failIntercomMessage,
	INTERCOM_CHAIN_MAX,
	type IntercomBatchRequest,
	type IntercomMessage,
	type IntercomRosterSource,
	intercomRoster,
	intercomStatusOf,
	intercomTextHash,
	intercomWakeFor,
	isWildcardRecipient,
	planIntercomTargets,
	pruneWakeReservations,
	sanitizeIntercomMessage,
	sanitizeIntercomSummary,
} from "../src/shared/intercom.ts";

const MAIN = "1" as ConversationKey;
const A = "2" as ConversationKey;
const B = "3" as ConversationKey;
const C = "4" as ConversationKey;

const MODEL: ModelChoice = { provider: "test", model: "m", thinking: "off" } as ModelChoice;
const AUTHOR: InputAuthor = { kind: "conversation", conversation: A, name: "A" };

function row(
	conversation: ConversationKey,
	name: string,
	options: { readonly run?: SubagentRow["run"]; readonly at?: number } = {},
): SubagentRow {
	return {
		conversation,
		name,
		model: MODEL,
		location: null,
		run: options.run ?? { kind: "idle" },
		lastActivityAt: options.at ?? 10,
		forked: false,
	} as SubagentRow;
}

function info(conversation: ConversationKey, name: string, run: ConversationInfo["run"]): ConversationInfo {
	return { conversation, name, model: MODEL, location: null, run, lastActivityAt: 10 } as ConversationInfo;
}

function source(overrides: Partial<IntercomRosterSource> = {}): IntercomRosterSource {
	return {
		main: MAIN,
		caller: MAIN,
		open: [row(A, "Alpha"), row(B, "Beta"), row(C, "Gamma")],
		archived: [],
		conversations: [info(A, "Alpha", { kind: "idle" }), info(B, "Beta", { kind: "idle" })],
		roles: new Map(),
		conversationSettings: new Map(),
		known: true,
		notes: {},
		outputs: {},
		pulls: {},
		worktrees: [],
		asked: new Map(),
		admissions: EMPTY_ADMISSIONS,
		maxExecuting: 0,
		now: 1_000,
		...overrides,
	};
}

type LooseTarget = Omit<IntercomBatchRequest["targets"][number], "wakes"> & { readonly wakes?: boolean };

function request(
	text: string,
	targets: readonly LooseTarget[],
	batch = "intercom:2:op1",
	options: {
		readonly maxExecuting?: number;
		readonly executingBase?: number;
		readonly observedBusy?: readonly ConversationKey[];
	} = {},
): IntercomBatchRequest {
	return {
		session: "session-1" as never,
		project: "project-1",
		batch,
		sender: A,
		senderName: "Alpha",
		author: AUTHOR,
		text,
		targets: targets.map((target) => ({ ...target, wakes: target.wakes ?? true })),
		maxExecuting: options.maxExecuting ?? 0,
		executingBase: options.executingBase ?? 0,
		...(options.observedBusy === undefined ? {} : { observedBusy: [...options.observedBusy] }),
	};
}

function enqueue(
	messages: Parameters<typeof enqueueIntercomBatch>[0],
	req: IntercomBatchRequest,
	now: number,
	limits?: Parameters<typeof enqueueIntercomBatch>[4],
	reservations: Parameters<typeof enqueueIntercomBatch>[1] = [],
	replay: Parameters<typeof enqueueIntercomBatch>[5] = {},
) {
	return enqueueIntercomBatch(messages, reservations, req, now, limits, replay);
}

it("sanitizes summaries and messages and redacts credential-like text", () => {
	const clean = sanitizeIntercomSummary("  Half\n\nway   done\u0000 with token=abc123  ");
	assert.equal(clean, "Half way done with token=[redacted]");
	assert.match(
		sanitizeIntercomMessage("Use ghp_abcdefghijklmnopqrstuvwxyz0123456789 and sk-live-abcdef123456"),
		/\[redacted\]/,
	);
	assert.doesNotMatch(sanitizeIntercomMessage("Authorization: Bearer abcdefghijklmnop"), /abcdefghijklmnop/);
	assert.ok(Array.from(sanitizeIntercomSummary("x".repeat(400))).length <= 160);
	assert.match(sanitizeIntercomSummary("x".repeat(400)), /…$/);
	assert.equal(isWildcardRecipient("all"), true);
	assert.equal(isWildcardRecipient(" ALL "), true);
	assert.equal(isWildcardRecipient("*"), true);
	assert.equal(isWildcardRecipient("all-*"), true);
	assert.equal(isWildcardRecipient("Alpha"), false);
	assert.equal(isWildcardRecipient("All hands"), false);
});

it("builds a safe roster: siblings only, notes sanitized, unknown markers explicit", () => {
	const roles = new Map<ConversationKey, string>([[A, "coding"]]);
	const notes = {
		[A]: { line: "Half done with token=secret123", at: 5 },
		[MAIN]: { line: "orchestrator note never shown", at: 5 },
	};
	const worktrees = [
		{
			id: "w1",
			repo: "r",
			root: "/private/root",
			branch: "po-feature",
			folder: "/private/root/wt",
			base: "main",
			baseSha: "abcd1234",
			state: "bound",
			owner: A,
			by: MAIN,
			at: 1,
			boundAt: 2,
		},
	] as never;
	const roster = intercomRoster(
		source({
			caller: A,
			roles,
			notes: notes as never,
			worktrees,
			asked: new Map([[B, { request: "req-1" }]]),
			outputs: { [B]: { status: "ready", files: [], pulls: [] } } as never,
		}),
	);
	assert.deepEqual(
		roster.map((entry) => entry.conversation),
		[B, C],
		"never self, never main",
	);
	const alphaSelfGone = roster.find((entry) => entry.conversation === A);
	assert.equal(alphaSelfGone, undefined);
	const beta = roster.find((entry) => entry.conversation === B)!;
	assert.equal(beta.name, "Beta");
	assert.equal(beta.role, null);
	assert.equal(beta.roleKnown, true);
	assert.equal(beta.modelSource, "inherited");
	assert.equal(beta.assignment.source, "unknown");
	assert.equal(beta.assignment.summary, null);
	assert.equal(beta.status, "ready");
	assert.equal(beta.reviewReady, true);
	assert.equal(beta.needsPerson, true);
	assert.equal(beta.messageable, false);
	assert.match(beta.messageableReason, /ready for review|waiting on a person/);
	const gamma = roster.find((entry) => entry.conversation === C)!;
	assert.equal(gamma.messageable, true);
	assert.match(gamma.messageableReason, /idle/);
	assert.equal(gamma.lastActivityAt, 10);
	assert.equal(gamma.worktree, null);
	assert.equal(gamma.worktreeKnown, true);

	// From the orchestrator, Alpha is listed with its role, sanitized note, worktree branch/base only (no paths).
	const fromMain = intercomRoster(source({ notes: notes as never, roles, worktrees }));
	const alpha = fromMain.find((entry) => entry.conversation === A)!;
	assert.equal(alpha.role, "coding");
	assert.equal(alpha.modelSource, "role");
	assert.equal(alpha.assignment.source, "thread-note");
	assert.equal(alpha.assignment.summary, "Half done with token=[redacted]");
	assert.equal(alpha.worktree?.branch, "po-feature");
	assert.equal(alpha.worktree?.base, "main");
	assert.doesNotMatch(JSON.stringify(fromMain), /private\/root|secret123|orchestrator note/);

	// Unknown project state produces explicit unknown markers rather than guessed defaults.
	const unknown = intercomRoster(source({ known: false, roles: undefined, caller: A })).find(
		(entry) => entry.conversation === B,
	)!;
	assert.equal(unknown.roleKnown, false);
	assert.equal(unknown.reviewReady, null);
	assert.equal(unknown.needsPerson, null);
	assert.equal(unknown.worktreeKnown, false);
	assert.equal(unknown.assignment.source, "unknown");
});

it("plans explicit targets: no self/main/archived/wildcard, no accidental wake, executing cap respected", () => {
	const plans = planIntercomTargets(
		source({
			caller: A,
			outputs: { [B]: { status: "ready", files: [], pulls: [] } } as never,
			asked: new Map([[C, { request: "r" }]]),
		}),
		["Alpha", "Beta", "Gamma", "main", "Ghost", "all", "*", "Alpha"],
	);
	const byTo = new Map(plans.map((plan) => [plan.to, plan]));
	assert.equal(plans.filter((plan) => plan.to === "Alpha").length, 1, "duplicates are removed");
	assert.equal(byTo.get("Alpha")?.ok, false, "self refused");
	assert.match((byTo.get("Alpha") as { reason: string }).reason, /yourself/);
	assert.equal(byTo.get("Beta")?.ok, false);
	assert.match((byTo.get("Beta") as { reason: string }).reason, /ready for review/);
	assert.equal(byTo.get("Gamma")?.ok, false);
	assert.match((byTo.get("Gamma") as { reason: string }).reason, /person/);
	assert.equal(byTo.get("main")?.ok, false);
	assert.equal(byTo.get("Ghost")?.ok, false);
	assert.match((byTo.get("Ghost") as { reason: string }).reason, /no open thread/);
	assert.equal(byTo.get("all")?.ok, false);
	assert.equal(byTo.get("*")?.ok, false);

	const archived = planIntercomTargets(
		source({ archived: [row(C, "Gamma")], open: [row(A, "Alpha"), row(B, "Beta")] }),
		["Gamma"],
	);
	assert.equal(archived[0]?.ok, false);
	assert.match((archived[0] as { reason: string }).reason, /archived/);

	const failed = planIntercomTargets(
		source({ open: [row(A, "Alpha"), row(B, "Beta", { run: { kind: "failed", reason: "x" } })] }),
		["Beta"],
	);
	assert.equal(failed[0]?.ok, false);
	assert.match((failed[0] as { reason: string }).reason, /failed/);

	// A busy recipient is allowed (the follow-up queues; no wake) even at the executing cap.
	const busy = planIntercomTargets(
		source({
			open: [row(A, "Alpha"), row(B, "Beta", { run: { kind: "busy" } })],
			conversations: [info(B, "Beta", { kind: "busy" })],
			maxExecuting: 1,
		}),
		["Beta"],
	);
	assert.equal(busy[0]?.ok, true);
	assert.equal((busy[0] as { wakes: boolean }).wakes, false);

	// An idle wake at the executing cap is refused; two idle wakes with one slot allow only one.
	const capped = planIntercomTargets(
		source({
			open: [row(A, "Alpha"), row(B, "Beta", { run: { kind: "busy" } }), row(C, "Gamma")],
			conversations: [info(B, "Beta", { kind: "busy" })],
			maxExecuting: 1,
		}),
		["Gamma"],
	);
	assert.equal(capped[0]?.ok, false);
	assert.match((capped[0] as { reason: string }).reason, /executing limit/);
	const oneSlot = planIntercomTargets(
		source({
			open: [row(A, "Alpha"), row(B, "Beta"), row(C, "Gamma")],
			maxExecuting: 1,
		}),
		["Beta", "Gamma"],
	);
	assert.equal(oneSlot[0]?.ok, true);
	assert.equal(oneSlot[1]?.ok, false);
	assert.match((oneSlot[1] as { reason: string }).reason, /executing limit/);

	// A thread marked waiting (even without a person request) is not woken.
	const waitingSource = source({ outputs: { [B]: { status: "waiting", files: [], pulls: [] } } as never });
	const waitingPlan = planIntercomTargets(waitingSource, ["Beta"]);
	assert.equal(waitingPlan[0]?.ok, false);
	assert.match((waitingPlan[0] as { reason: string }).reason, /waiting/);
	assert.equal(intercomWakeFor(waitingSource, B).eligible, false);
});

it("enqueues an explicit batch durably, idempotently and without expanding the audience on replay", () => {
	const req = request("Please check the parser", [
		{ to: "Beta", target: B, refusal: null },
		{ to: "Gamma", target: C, refusal: null },
	]);
	const first = enqueue([], req, 1_000);
	assert.ok(first.ok && first.changed);
	if (!first.ok) return;
	assert.equal(first.messages.length, 2);
	assert.deepEqual(
		first.messages.map((m) => m.state),
		["pending", "pending"],
	);
	assert.deepEqual(
		first.results.map((r) => r.state),
		["queued", "queued"],
	);
	assert.match(first.results[0]!.requestId ?? "", /^projects:intercom:2:op1:3$/);
	assert.equal(first.messages[0]!.text, "Please check the parser");

	const mismatch = enqueue(first.messages, request("Changed text", [{ to: "Beta", target: B, refusal: null }]), 1_100);
	assert.equal(mismatch.ok, false, "a replayed request id with different text is refused");
	if (!mismatch.ok) assert.match(mismatch.error, /different message/);
	const replay = enqueue(
		first.messages,
		request("Please check the parser", [{ to: "Beta", target: B, refusal: null }]),
		1_100,
	);
	assert.ok(replay.ok && !replay.changed);
	if (!replay.ok) return;
	assert.equal(replay.messages.length, 2, "no new row on replay");
	assert.equal(replay.results[0]!.state, "queued");
	const expanded = enqueue(
		first.messages,
		request("Please check the parser", [
			{ to: "Beta", target: B, refusal: null },
			{ to: "Gamma", target: C, refusal: null },
			{ to: "Delta", target: "5" as ConversationKey, refusal: null },
		]),
		1_200,
	);
	assert.ok(expanded.ok && !expanded.changed);
	if (!expanded.ok) return;
	assert.equal(expanded.messages.length, 2, "a replay never adds recipients");
	assert.equal(expanded.results[2]!.state, "refused");
	assert.match(expanded.results[2]!.reason ?? "", /already used/);
});

it("refuses refused targets, rate limits, duplicates, ping-pong and long reply chains", () => {
	const refused = enqueue(
		[],
		request("Hello", [
			{ to: "Ghost", target: null, refusal: "no open thread named Ghost" },
			{ to: "Beta", target: B, refusal: null },
		]),
		1_000,
	);
	assert.ok(refused.ok);
	if (!refused.ok) return;
	assert.equal(refused.results[0]!.state, "refused");
	assert.equal(refused.messages.find((m) => m.targetName === "Ghost")?.state, "refused");
	assert.equal(refused.results[1]!.state, "queued");

	const sent = ackIntercomMessage(refused.messages, [], refused.results[1]!.id!, 1_100);
	assert.equal(sent.changed, true);
	const sentRow = sent.messages.find((m) => m.id === refused.results[1]!.id)!;
	assert.equal(sentRow.state, "sent");
	assert.equal(sentRow.text, undefined, "body dropped once admitted");

	const duplicate = enqueue(
		sent.messages,
		request("Hello", [{ to: "Beta", target: B, refusal: null }], "intercom:2:op2"),
		2_000,
	);
	assert.ok(duplicate.ok);
	if (!duplicate.ok) return;
	assert.equal(duplicate.results[0]!.state, "refused");
	assert.match(duplicate.results[0]!.reason ?? "", /identical message/);

	const reverse = enqueue(
		sent.messages,
		{
			...request("Hello", [{ to: "Alpha", target: A, refusal: null }], "intercom:3:op1"),
			sender: B,
			senderName: "Beta",
			author: { kind: "conversation", conversation: B, name: "Beta" },
		},
		2_000,
	);
	assert.ok(reverse.ok);
	if (!reverse.ok) return;
	assert.equal(reverse.results[0]!.state, "refused");
	assert.match(reverse.results[0]!.reason ?? "", /ping-pong/);

	// Long chain: build rows with depth up to the max by direct replies.
	let messages: readonly IntercomMessage[] = [];
	let lastId = "";
	for (let at = 0; at <= INTERCOM_CHAIN_MAX; at++) {
		const from = at % 2 === 0 ? A : B;
		const to = at % 2 === 0 ? B : A;
		const out = enqueue(
			messages,
			{
				...request(
					`Body ${at}`,
					[{ to: to === A ? "Alpha" : "Beta", target: to, refusal: null }],
					`intercom:${from}:chain${at}`,
				),
				sender: from,
				senderName: from === A ? "Alpha" : "Beta",
				author: { kind: "conversation", conversation: from, name: from === A ? "Alpha" : "Beta" },
				...(lastId === "" ? {} : { replyTo: lastId }),
			},
			3_000 + at,
		);
		assert.ok(out.ok, out.ok ? "" : out.error);
		if (!out.ok) return;
		lastId = out.results[0]!.id!;
		messages = out.messages;
	}
	const tooLong = enqueue(
		messages,
		{
			...request("One more", [{ to: "Alpha", target: A, refusal: null }], "intercom:3:chain-final"),
			sender: B,
			senderName: "Beta",
			author: { kind: "conversation", conversation: B, name: "Beta" },
			replyTo: lastId,
		},
		4_000,
	);
	assert.equal(tooLong.ok, false);
	if (!tooLong.ok) assert.match(tooLong.error, /reply chain is too long/);

	// Rate limit counts deliveries, not refused rows.
	const rate = enqueue(
		[],
		request(
			"Burst",
			[
				{ to: "Beta", target: B, refusal: null },
				{ to: "Gamma", target: C, refusal: null },
			],
			"intercom:2:burst",
		),
		5_000,
		{ senderWindowMax: 1 },
	);
	assert.ok(rate.ok);
	if (!rate.ok) return;
	assert.equal(rate.results[0]!.state, "queued");
	assert.equal(rate.results[1]!.state, "refused");
	assert.match(rate.results[1]!.reason ?? "", /rate limit/);
});

it("fails, retries due rows, dead-letters and keeps status per sender without bodies", () => {
	const inserted = enqueue([], request("Retry me", [{ to: "Beta", target: B, refusal: null }]), 1_000);
	assert.ok(inserted.ok);
	if (!inserted.ok) return;
	const id = inserted.results[0]!.id!;
	const transient = failIntercomMessage(inserted.messages, [], id, {
		now: 2_000,
		error: "temporarily unavailable",
		permanent: false,
		random: () => 0.5,
		backoffBaseMs: 100,
	});
	assert.equal(transient.state, "pending");
	const rowAfter = transient.messages.find((m) => m.id === id)!;
	assert.equal(rowAfter.attempts, 1);
	assert.ok(rowAfter.dueAt > 2_000);
	assert.ok(rowAfter.text !== undefined, "body kept for retry");
	assert.equal(dueIntercomMessages(transient.messages, { now: 2_000, project: "project-1" }).length, 0);
	assert.equal(dueIntercomMessages(transient.messages, { now: rowAfter.dueAt, project: "project-1" }).length, 1);
	assert.equal(dueIntercomMessages(transient.messages, { now: rowAfter.dueAt, project: "other" }).length, 0);

	const dead = failIntercomMessage(transient.messages, [], id, {
		now: 3_000,
		error: "recipient archived",
		permanent: true,
	});
	assert.equal(dead.state, "dead");
	const deadRow = dead.messages.find((m) => m.id === id)!;
	assert.equal(deadRow.text, undefined);
	assert.equal(deadRow.lastError, "recipient archived");

	// Status only shows this sender's rows and never the body.
	const other = enqueue(
		dead.messages,
		{
			...request("From Beta", [{ to: "Alpha", target: A, refusal: null }], "intercom:3:own"),
			sender: B,
			senderName: "Beta",
			author: { kind: "conversation", conversation: B, name: "Beta" },
		},
		4_000,
	);
	assert.ok(other.ok);
	if (!other.ok) return;
	const alphaStatus = intercomStatusOf(other.messages, { sender: A });
	assert.equal(alphaStatus.length, 1);
	assert.equal(alphaStatus[0]!.state, "failed");
	assert.equal(alphaStatus[0]!.reason, "recipient archived");
	assert.doesNotMatch(JSON.stringify(alphaStatus), /Retry me/);
	const betaStatus = intercomStatusOf(other.messages, { sender: B });
	assert.equal(betaStatus.length, 1);
	assert.match(betaStatus[0]!.requestId ?? "", /intercom:3:own/);
	assert.equal(intercomTextHash("A  B") === intercomTextHash("a b"), true);
});

it("atomically reserves idle wake slots across concurrent batches and releases them on ack", () => {
	const first = enqueue(
		[],
		request("Wake Beta", [{ to: "Beta", target: B, refusal: null }], "intercom:2:w1", {
			maxExecuting: 1,
			executingBase: 0,
		}),
		10_000,
	);
	assert.ok(first.ok);
	if (!first.ok) return;
	assert.equal(first.results[0]?.state, "queued");
	assert.equal(first.wakeReservations.length, 1);
	assert.equal(first.wakeReservations[0]?.target, B);
	assert.equal(first.messages[0]?.wakes, true);

	const refused = enqueue(
		first.messages,
		request("Wake Gamma", [{ to: "Gamma", target: C, refusal: null }], "intercom:2:w2", {
			maxExecuting: 1,
			executingBase: 0,
		}),
		10_100,
		undefined,
		first.wakeReservations,
	);
	assert.ok(refused.ok);
	if (!refused.ok) return;
	assert.equal(refused.results[0]?.state, "refused");
	assert.match(refused.results[0]?.reason ?? "", /executing limit/);
	assert.equal(refused.wakeReservations.length, 1, "the refused target takes no slot");

	const shared = enqueue(
		refused.messages,
		request("Wake Beta again", [{ to: "Beta", target: B, refusal: null }], "intercom:2:w3", {
			maxExecuting: 1,
			executingBase: 0,
		}),
		10_200,
		undefined,
		refused.wakeReservations,
	);
	assert.ok(shared.ok);
	if (!shared.ok) return;
	assert.equal(shared.results[0]?.state, "queued");
	assert.equal(shared.wakeReservations.length, 1, "two pending wakes to one target share one slot");
	assert.equal(shared.wakeReservations[0]?.rows.length, 2);

	const firstId = first.results[0]!.id!;
	const secondId = shared.results[0]!.id!;
	const ackOne = ackIntercomMessage(shared.messages, shared.wakeReservations, firstId, 10_300);
	assert.equal(ackOne.wakeReservations.length, 1, "one pending row still holds the slot");
	const ackTwo = ackIntercomMessage(ackOne.messages, ackOne.wakeReservations, secondId, 10_400);
	assert.equal(ackTwo.wakeReservations.length, 1, "the last ack keeps a held capacity commitment");
	assert.equal(ackTwo.wakeReservations[0]?.rows.length, 0);
	const released = pruneWakeReservations(ackTwo.wakeReservations, 10_450, [B]);
	assert.equal(released.length, 0, "observing the target busy releases the held commitment");
	assert.equal(
		pruneWakeReservations(ackTwo.wakeReservations, 10_400 + 60_001, []).length,
		0,
		"the held commitment expires after its bounded grace",
	);

	const afterRelease = enqueue(
		ackTwo.messages,
		request("Wake Gamma now", [{ to: "Gamma", target: C, refusal: null }], "intercom:2:w4", {
			maxExecuting: 1,
			executingBase: 0,
		}),
		10_500,
		undefined,
		released,
	);
	assert.ok(afterRelease.ok);
	if (!afterRelease.ok) return;
	assert.equal(afterRelease.results[0]?.state, "queued");
	assert.equal(afterRelease.wakeReservations.length, 1);
});

it("rechecks full wake eligibility on retry and atomically claims/reserves slots for concurrent retries", () => {
	const pending = enqueue(
		[],
		request("Retry check", [{ to: "Beta", target: B, refusal: null }], "intercom:2:r1"),
		1_000,
	);
	assert.ok(pending.ok);
	if (!pending.ok) return;
	const id = pending.results[0]!.id!;

	const blocked = claimIntercomRetry(
		pending.messages,
		pending.wakeReservations,
		{
			id,
			eligible: false,
			reason: "ready for review; a follow-up would wake it",
			wakes: false,
			maxExecuting: 0,
			executingBase: 0,
		},
		2_000,
	);
	assert.equal(blocked.ok, false);
	assert.equal(blocked.row, null);
	const dead = blocked.messages.find((row) => row.id === id)!;
	assert.equal(dead.state, "dead");
	assert.match(dead.lastError ?? "", /ready for review/);

	const one = enqueue([], request("Claim one", [{ to: "Beta", target: B, refusal: null }], "intercom:2:r2"), 3_000);
	const two = enqueue(
		one.ok ? one.messages : [],
		request("Claim Gamma", [{ to: "Gamma", target: C, refusal: null }], "intercom:2:r3"),
		3_100,
	);
	assert.ok(one.ok && two.ok);
	if (!one.ok || !two.ok) return;
	const rowOne = one.results[0]!.id!;
	const rowTwo = two.results[0]!.id!;

	const full = claimIntercomRetry(
		two.messages,
		two.wakeReservations,
		{ id: rowOne, eligible: true, reason: null, wakes: true, maxExecuting: 1, executingBase: 1 },
		4_000,
	);
	assert.equal(full.ok, false);
	assert.equal(full.row, null);
	assert.equal(full.messages.find((row) => row.id === rowOne)?.state, "pending");
	assert.ok(full.messages.find((row) => row.id === rowOne)!.attempts > 0);

	const claimed = claimIntercomRetry(
		full.messages,
		full.wakeReservations,
		{ id: rowOne, eligible: true, reason: null, wakes: true, maxExecuting: 1, executingBase: 0 },
		5_000,
	);
	assert.equal(claimed.ok, true);
	assert.ok(claimed.row?.text !== undefined);
	assert.equal(claimed.wakeReservations.length, 1);

	const concurrent = claimIntercomRetry(
		claimed.messages,
		claimed.wakeReservations,
		{ id: rowTwo, eligible: true, reason: null, wakes: true, maxExecuting: 1, executingBase: 0 },
		5_100,
	);
	assert.equal(concurrent.ok, false, "a concurrent retry cannot take the reserved slot");
	assert.equal(concurrent.row, null);

	const settled = ackIntercomMessage(claimed.messages, claimed.wakeReservations, rowOne, 5_200);
	const whileBusy = claimIntercomRetry(
		settled.messages,
		settled.wakeReservations,
		{
			id: rowTwo,
			eligible: true,
			reason: null,
			wakes: true,
			observedBusy: [B],
			maxExecuting: 1,
			executingBase: 1,
		},
		5_300,
	);
	assert.equal(whileBusy.ok, false, "while the first target is observed busy the slot is still occupied");
	assert.equal(whileBusy.wakeReservations.length, 0, "the busy report releases the held commitment");
	const second = claimIntercomRetry(
		whileBusy.messages,
		whileBusy.wakeReservations,
		{ id: rowTwo, eligible: true, reason: null, wakes: true, maxExecuting: 1, executingBase: 0 },
		5_400,
	);
	assert.equal(second.ok, true);
	assert.equal(second.wakeReservations.length, 1);
});

it("keeps rate-window rows despite refusal floods and the settled history cap", () => {
	let messages: readonly IntercomMessage[] = [];
	let reservations: Parameters<typeof enqueueIntercomBatch>[1] = [];
	const limits = { senderWindowMax: 1_000, sessionWindowMax: 1_000 };
	for (let at = 0; at < 320; at++) {
		const out = enqueue(
			messages,
			request("Unique body " + at, [{ to: "Beta", target: B, refusal: null }], "intercom:2:hist" + at),
			10_000 + at,
			limits,
			reservations,
		);
		assert.ok(out.ok);
		if (!out.ok) return;
		const settled = ackIntercomMessage(out.messages, out.wakeReservations, out.results[0]!.id!, 10_000 + at);
		messages = settled.messages;
		reservations = settled.wakeReservations;
	}
	assert.ok(messages.length > 300, "all accepted rows inside the rate window are kept");
	for (let at = 0; at < 220; at++) {
		const out = enqueue(
			messages,
			request(
				"Refused " + at,
				[{ to: "Ghost", target: null, refusal: "no open thread named Ghost" }],
				"intercom:2:ref" + at,
			),
			10_400 + at,
			limits,
			reservations,
		);
		assert.ok(out.ok);
		if (!out.ok) return;
		messages = out.messages;
		reservations = out.wakeReservations;
	}
	const accepted = messages.filter((row) => row.state === "sent");
	assert.equal(accepted.length, 320, "refusal floods never evict accepted delivery rows still in the window");
	const limited = enqueue(
		messages,
		request("One more", [{ to: "Beta", target: B, refusal: null }], "intercom:2:limit-after"),
		11_000,
		{ senderWindowMax: 320, sessionWindowMax: 1_000 },
		reservations,
	);
	assert.ok(limited.ok);
	if (!limited.ok) return;
	assert.equal(limited.results[0]?.state, "refused");
	assert.match(limited.results[0]?.reason ?? "", /sender rate limit/);
});

it("retains replay identity for refused-only batches across refused floods and accepted floods", () => {
	let messages: readonly IntercomMessage[] = [];
	let replay: NonNullable<Parameters<typeof enqueueIntercomBatch>[5]> = {};
	const limits = { senderWindowMax: 1_000, sessionWindowMax: 1_000 };
	// Refused-only batches: first one will be evicted from the row history by a 220-refusal flood.
	const firstRefused = enqueue(
		messages,
		request(
			"Refused replay",
			[{ to: "Ghost", target: null, refusal: "no open thread named Ghost" }],
			"intercom:2:ref-first",
		),
		20_000,
		limits,
		[],
		replay,
	);
	assert.ok(firstRefused.ok);
	if (!firstRefused.ok) return;
	messages = firstRefused.messages;
	replay = firstRefused.replay;
	for (let at = 0; at < 220; at++) {
		const out = enqueue(
			messages,
			request(
				"Flood " + at,
				[{ to: "Ghost", target: null, refusal: "no open thread named Ghost" }],
				"intercom:2:ref-flood" + at,
			),
			20_001 + at,
			limits,
			[],
			replay,
		);
		assert.ok(out.ok);
		if (!out.ok) return;
		messages = out.messages;
		replay = out.replay;
	}
	const rowsBefore = messages.length;
	const replaySame = enqueue(
		messages,
		request(
			"Refused replay",
			[{ to: "Ghost", target: null, refusal: "no open thread named Ghost" }],
			"intercom:2:ref-first",
		),
		20_300,
		limits,
		[],
		replay,
	);
	assert.ok(replaySame.ok);
	if (!replaySame.ok) return;
	assert.equal(replaySame.changed, false, "a refused-only batch replay never creates a new row");
	assert.equal(replaySame.messages.length, rowsBefore);
	assert.equal(replaySame.results[0]?.state, "refused");
	assert.match(replaySame.results[0]?.reason ?? "", /already used/);
	const mismatch = enqueue(
		messages,
		request(
			"Different refused body",
			[{ to: "Ghost", target: null, refusal: "no open thread named Ghost" }],
			"intercom:2:ref-first",
		),
		20_301,
		limits,
		[],
		replaySame.replay,
	);
	assert.equal(mismatch.ok, false);
	if (!mismatch.ok) assert.match(mismatch.error, /different message/);

	// Accepted flood: every accepted row and its replay identity stay usable within the window too.
	let acceptedMessages: readonly IntercomMessage[] = [];
	let acceptedReplay: typeof replay = {};
	let reservations: Parameters<typeof enqueueIntercomBatch>[1] = [];
	for (let at = 0; at < 320; at++) {
		const out = enqueue(
			acceptedMessages,
			request("Accepted flood " + at, [{ to: "Beta", target: B, refusal: null }], "intercom:2:accepted" + at),
			30_000 + at,
			limits,
			reservations,
			acceptedReplay,
		);
		assert.ok(out.ok);
		if (!out.ok) return;
		const acked = ackIntercomMessage(out.messages, out.wakeReservations, out.results[0]!.id!, 30_000 + at);
		acceptedMessages = acked.messages;
		reservations = acked.wakeReservations;
		acceptedReplay = out.replay;
	}
	const acceptedReplaySame = enqueue(
		acceptedMessages,
		request("Accepted flood 0", [{ to: "Beta", target: B, refusal: null }], "intercom:2:accepted0"),
		31_000,
		limits,
		reservations,
		acceptedReplay,
	);
	assert.ok(acceptedReplaySame.ok && !acceptedReplaySame.changed);
	if (!acceptedReplaySame.ok) return;
	assert.equal(acceptedReplaySame.results[0]?.state, "admitted", "the accepted row replay stays admitted");
});

it("keeps a shared reservation's post-ack hold after a sibling pending row is dead-lettered", () => {
	const first = enqueue(
		[],
		request("Shared A", [{ to: "Beta", target: B, refusal: null }], "intercom:2:shared-a", {
			maxExecuting: 1,
			executingBase: 0,
		}),
		50_000,
	);
	assert.ok(first.ok);
	if (!first.ok) return;
	const second = enqueue(
		first.messages,
		request("Shared B", [{ to: "Beta", target: B, refusal: null }], "intercom:2:shared-b", {
			maxExecuting: 1,
			executingBase: 0,
		}),
		50_001,
		undefined,
		first.wakeReservations,
		first.replay,
	);
	assert.ok(second.ok);
	if (!second.ok) return;
	assert.equal(second.wakeReservations.length, 1);
	assert.equal(second.wakeReservations[0]?.rows.length, 2, "two pending rows share one target reservation");
	const acked = ackIntercomMessage(
		second.messages,
		second.wakeReservations,
		first.results[0]!.id!,
		50_002,
		undefined,
		60_000,
	);
	assert.equal(acked.wakeReservations[0]?.rows.length, 1);
	assert.equal(acked.wakeReservations[0]?.heldUntil, 110_002);
	const dead = failIntercomMessage(acked.messages, acked.wakeReservations, second.results[0]!.id!, {
		now: 50_003,
		error: "recipient archived",
		permanent: true,
	});
	assert.equal(dead.state, "dead");
	assert.equal(dead.wakeReservations.length, 1, "the admitted sibling's hold survives the dead pending row");
	assert.equal(dead.wakeReservations[0]?.rows.length, 0);
	assert.equal(dead.wakeReservations[0]?.heldUntil, 110_002);
	const blocked = enqueue(
		dead.messages,
		request("Another target", [{ to: "Gamma", target: C, refusal: null }], "intercom:2:shared-c", {
			maxExecuting: 1,
			executingBase: 0,
		}),
		50_004,
		undefined,
		dead.wakeReservations,
	);
	assert.ok(blocked.ok);
	if (!blocked.ok) return;
	assert.equal(blocked.results[0]?.state, "refused");
	assert.match(blocked.results[0]?.reason ?? "", /executing limit/);
	// Busy observation releases the hold once the target is counted in executingBase.
	const afterBusy = enqueue(
		dead.messages,
		request("Another target", [{ to: "Gamma", target: C, refusal: null }], "intercom:2:shared-d", {
			maxExecuting: 1,
			executingBase: 0,
			observedBusy: [B],
		}),
		50_005,
		undefined,
		dead.wakeReservations,
	);
	assert.ok(afterBusy.ok);
	if (!afterBusy.ok) return;
	assert.equal(afterBusy.results[0]?.state, "queued");
});
