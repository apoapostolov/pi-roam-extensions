// The coordination rules as pure functions: which threads to nudge, which refusals end when a room frees, which
// questions are settled, how many thread rooms are in use, the notices' wording, the once-only delivery, and what the
// prompt tells the two roles about verification and knowledge.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { noRoom, openThreads, refused } from "../src/agents/backpressure.ts";
import { projectPrompt, type ToolNames } from "../src/agents/prompt.ts";
import { type OutgoingNotice, sendNotice } from "../src/agents/tell.ts";
import { byOf, needsVerification, threadNamed } from "../src/agents/verify.ts";
import {
	NOTICE_MAX,
	noticeText,
	nudgeNotice,
	questionNotice,
	reportNotice,
	reviewNotice,
	roomNotice,
} from "../src/shared/notices.ts";
import { missedRuns, roomFreed, settledQuestions } from "../src/shared/sweep.ts";

const key = (value: string) => value as ConversationKey;

it("nudges a thread that rested with activity after the orchestrator's own, once per activity", () => {
	const subagents = [
		{ conversation: key("a"), name: "Cut it", run: "idle", lastActivityAt: 300 },
		{ conversation: key("b"), name: "Trim it", run: "idle", lastActivityAt: 200 },
		{ conversation: key("c"), name: "Still working", run: "busy", lastActivityAt: 400 },
	];
	assert.deepEqual(
		missedRuns({ main: { run: "idle", lastActivityAt: 100 }, subagents, nudged: {} }).map(({ name }) => name),
		["Cut it", "Trim it"],
		"threads active while the orchestrator was away",
	);
	assert.deepEqual(
		missedRuns({ main: { run: "busy", lastActivityAt: 50 }, subagents, nudged: {} }),
		[],
		"a busy orchestrator is told nothing",
	);
	assert.deepEqual(
		missedRuns({ main: { run: "idle", lastActivityAt: 250 }, subagents, nudged: {} }).map(({ name }) => name),
		["Cut it"],
		"only newer than the orchestrator's own activity",
	);
	assert.deepEqual(
		missedRuns({ main: { run: "idle", lastActivityAt: 100 }, subagents, nudged: { a: 300, b: 200 } }),
		[],
		"nudged once per activity",
	);
	assert.deepEqual(
		missedRuns({ main: { run: "idle", lastActivityAt: 100 }, subagents, nudged: { a: 250 } }).map(({ name, at }) => [
			name,
			at,
		]),
		[
			["Cut it", 300],
			["Trim it", 200],
		],
		"a newer run is nudged again",
	);
});

it("frees a room for refused threads once the open threads are below the limit", () => {
	const refusals = [
		{ name: "Cut it", at: 100, by: "1" },
		{ name: "Trim it", at: 200, by: "1" },
	];
	assert.deepEqual(roomFreed(refusals, 0, 2), { names: ["Cut it", "Trim it"], at: 200, name: "Trim it" });
	assert.equal(roomFreed(refusals, 2, 2), undefined, "still full");
	assert.equal(roomFreed(refusals, 1, 0), undefined, "no limit");
	assert.equal(roomFreed([], 0, 2), undefined, "nothing refused");
});

it("takes a question as settled only after the grace and once it is no longer open", () => {
	const asked = {
		a: { question: "Which cut?", at: 1_000, request: "r1" },
		b: { question: "When?", at: 9_000, request: "r2" },
	};
	const settled = settledQuestions(asked, new Set(["b"]), 10_000, 5_000);
	assert.deepEqual(
		settled.map(({ conversation }) => conversation),
		["a"],
		"a past the grace and closed; b still open and within the grace",
	);
	assert.deepEqual(
		settledQuestions({ b: { question: "When?", at: 1_000 } }, new Set(), 10_000, 5_000).map(
			({ conversation }) => conversation,
		),
		["b"],
	);
});

it("counts the open thread rooms: named, not archived, never the main conversation", () => {
	const conversations = new Map<ConversationKey, { name?: string; archived?: boolean }>([
		[key("main"), { name: "Project" }],
		[key("a"), { name: "Cut it" }],
		[key("b"), { name: "Trim it", archived: true }],
		[key("c"), {}],
		[key("d"), { name: "Research" }],
	]);
	assert.equal(openThreads(conversations, key("main")), 2);
	assert.equal(refused(2, 2), true);
	assert.equal(refused(2, 1), false);
	assert.equal(refused(0, 99), false, "0 is no limit");
	assert.match(noRoom(2, "Cut it"), /all 2 thread rooms are in use \(the project's limit\): "Cut it" was not started/);
});

it("words the review nudge with the thread's name and what the orchestrator should do", () => {
	const text = reviewNotice("Cut it");
	assert.match(text, /review the thread "Cut it"/);
	assert.match(text, /ready for review/);
	assert.match(text, /verify its result/);
	assert.match(text, /resolve it if it is done/);
});

it("words each notice once and clips what the project keeps", () => {
	assert.equal(reportNotice("progress", "Half done"), "Thread report (progress): Half done");
	assert.equal(reportNotice("problem", "No sandbox", "Need one"), "Thread report (problem): No sandbox\n\nNeed one");
	assert.match(nudgeNotice("Cut it"), /the thread "Cut it" finished a run and nothing reached you since/);
	assert.equal(
		roomNotice(1, 2, ["Cut it", "Trim it"]),
		'Room is free: 1 of 2 threads run now. Start again the thread(s) you tried before: "Cut it", "Trim it".',
	);
	assert.match(questionNotice("Cut it"), /Thread "Cut it" asked the person a question, and it is settled now/);
	assert.equal(noticeText("short"), "short");
	const long = noticeText("x".repeat(NOTICE_MAX + 50));
	assert.equal(long.length, NOTICE_MAX);
	assert.ok(long.endsWith("…"));
});

it("sends a notice once per id: a claimed id sends and remembers nothing again", async () => {
	const claimed = new Set<string>();
	const sent: { text: string; requestId: string; whenBusy: string }[] = [];
	const remembered: { id: string; text: string }[] = [];
	const steps = {
		claim: async (id: string) => {
			if (claimed.has(id)) return false;
			claimed.add(id);
			return true;
		},
		send: async (message: { text: string; requestId: string; whenBusy: string }) => {
			sent.push(message);
		},
		remember: async (notice: { id: string; text: string }) => {
			remembered.push(notice);
		},
	};
	const notice: OutgoingNotice = {
		id: "report:19:40",
		kind: "report",
		conversation: key("19"),
		text: "Thread report (progress): Half done",
		author: { kind: "conversation", conversation: key("19"), name: "Cut it" },
		whenBusy: "steer",
	};
	assert.equal(await sendNotice(steps, notice), true);
	assert.equal(await sendNotice(steps, notice), false, "a replay of the same run sends nothing");
	assert.equal(sent.length, 1);
	assert.equal(sent[0]?.requestId, "projects:report:19:40");
	assert.equal(remembered.length, 1);
	assert.equal(remembered[0]?.id, "report:19:40");
	// A different run's id delivers.
	assert.equal(await sendNotice(steps, { ...notice, id: "report:19:41" }), true);
	assert.equal(sent.length, 2);
});

it("names the author by identity and refuses resolving until verification passes", () => {
	const conversations = new Map<ConversationKey, { name?: string }>([
		[key("1"), { name: "Project" }],
		[key("19"), { name: "Cut it" }],
	]);
	const now = { main: key("1"), conversations };
	assert.equal(byOf(now, key("1")), "Orchestrator");
	assert.equal(byOf(now, key("19")), "Cut it");
	assert.equal(byOf(now, key("99")), "thread");
	assert.deepEqual(threadNamed(now, "Cut it")?.conversation, key("19"));
	assert.equal(threadNamed(now, "Project"), undefined, "the main conversation is no thread");
	assert.equal(threadNamed(now, "Nope"), undefined);
	assert.match(needsVerification("Cut it"), /resolving "Cut it" needs a passed verification first/);
});

const names: ToolNames = {
	spawn: "spawn",
	send: "send",
	stop: "stop",
	ask: "ask",
	note: "note",
	report: "report",
	addFiles: "add",
	showArtifact: "show",
	remember: "remember",
	editMemory: "edit",
	makeWorktree: "make",
	bindWorktree: "bind",
	removeWorktree: "remove",
	verify: "verify",
	learn: "learn",
	unlearn: "unlearn",
	resolveRole: "resolve-role",
};
const nothing = { instructions: "", memory: "", places: [], roles: [], pins: [], files: [] };

it("tells the orchestrator to verify before resolving, and tells both roles about knowledge, limits and questions", () => {
	const orchestrator = projectPrompt(
		"orchestrator",
		{
			...nothing,
			maxThreads: 2,
			knowledge: [
				{ id: "a1b2c3d4", kind: "decision", text: "Use bun, not npm", by: "Research", evidence: "README" },
				{ id: "abcd1234", kind: "preference", text: "Short replies", by: "Orchestrator" },
			],
		},
		names,
	);
	assert.match(orchestrator, /verify its result before you resolve it/);
	assert.match(orchestrator, /Only once a passed verdict exists, resolve it with stop/);
	assert.match(orchestrator, /you are told once a thread's question is settled \(do not re-ask or duplicate it\)/);
	assert.match(orchestrator, /runs at most 2 threads at once/);
	assert.match(orchestrator, /Record anything another thread will rely on with learn/);
	assert.match(orchestrator, /Do not add new notes to it: record durable context with learn instead/);
	assert.doesNotMatch(orchestrator, /Add a line with remember/);
	assert.match(
		orchestrator,
		/decision:\n- \[decision\] Use bun, not npm — by Research \(evidence: README\) \[a1b2c3d4\]/,
	);
	assert.match(orchestrator, /preference:\n- \[preference\] Short replies — by Orchestrator \[abcd1234\]/);
	const thread = projectPrompt("thread", { ...nothing, maxThreads: 2 }, names);
	assert.doesNotMatch(thread, /runs at most 2 threads at once/, "only the orchestrator is told the limit");
	assert.match(thread, /Record what another thread will rely on with learn/);
	assert.match(thread, /A verifier records its verdict with verify/);
	assert.match(projectPrompt("orchestrator", nothing, names), /The project's knowledge[^\n]*\nIt is empty so far\./);
});

it("lists always-included knowledge first and leaves archived knowledge out of the prompt", () => {
	const text = projectPrompt(
		"thread",
		{
			...nothing,
			knowledge: [
				{ id: "aaa11111", kind: "decision", text: "Keep me close", by: "Ann", alwaysInclude: true },
				{ id: "bbb22222", kind: "decision", text: "Archived old call", by: "Ann", archivedAt: 5 },
				{ id: "ccc33333", kind: "fact", text: "Films are 4K", by: "Orchestrator" },
			],
		},
		names,
	);
	assert.match(text, /Entries marked always included are listed first/);
	assert.match(text, /always included:\n- \[decision\] Keep me close — by Ann \[aaa11111\]/);
	assert.match(text, /fact:\n- \[fact\] Films are 4K — by Orchestrator \[ccc33333\]/);
	assert.doesNotMatch(text, /Archived old call/);
	// An entry marked always included is not listed a second time under its kind.
	assert.equal(text.split("Keep me close").length - 1, 1);
	const allArchived = projectPrompt(
		"orchestrator",
		{
			...nothing,
			knowledge: [{ id: "ddd44444", kind: "fact", text: "Old", by: "Ann", archivedAt: 1 }],
		},
		names,
	);
	assert.match(allArchived, /The project's knowledge[^\n]*\nIt is empty so far\./);
	assert.doesNotMatch(allArchived, /\[fact\] Old/);
});

it("tells the orchestrator when a broken default role refuses spawns, only when on and there are roles", () => {
	const roles = ["coding — Write code — default"];
	assert.doesNotMatch(
		projectPrompt("orchestrator", { ...nothing, roles }, names),
		/refuses a spawn without/,
		"continue is the default and says nothing",
	);
	const on = projectPrompt("orchestrator", { ...nothing, roles, refuseDefault: true }, names);
	assert.match(on, /refuses a spawn without `model` while its default role has no model offered/);
	assert.match(on, /pass a role that has one, or `null` to follow your model/);
	assert.doesNotMatch(
		projectPrompt("thread", { ...nothing, roles, refuseDefault: true }, names),
		/refuses a spawn without/,
		"only the orchestrator spawns",
	);
	assert.doesNotMatch(
		projectPrompt("orchestrator", { ...nothing, refuseDefault: true }, names),
		/refuses a spawn without/,
		"nothing to refuse without roles",
	);
});

it("tells the orchestrator about classifier routing only when it is on and there are roles to pick", () => {
	const roles = ["coding — Write code — model m (thinking off)"];
	const on = projectPrompt("orchestrator", { ...nothing, roles, classifyRoles: true }, names);
	assert.match(on, /A classifier also picks a role for a spawn that leaves `model` out/);
	assert.match(on, /pass its name as `model`/);
	assert.doesNotMatch(
		projectPrompt("orchestrator", { ...nothing, roles, classifyRoles: false }, names),
		/classifier/i,
	);
	assert.doesNotMatch(
		projectPrompt("orchestrator", { ...nothing, classifyRoles: true }, names),
		/classifier/i,
		"nothing to classify into without roles",
	);
	assert.doesNotMatch(
		projectPrompt("thread", { ...nothing, roles, classifyRoles: true }, names),
		/classifier/i,
		"only the orchestrator spawns",
	);
});
