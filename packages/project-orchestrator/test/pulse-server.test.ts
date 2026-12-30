// Pulse on the server: the people-only configuration methods and the write-tick scheduling methods on the project
// kind (roles, validation, pause, check now, persistence across reload), and the server's Pulse pass on a real
// session with its agent thing: a quiet baseline recorded in history, a changed result after state moves, a missed
// slot recorded once without replay, one catch-up inside the grace window, a single in-flight claim with stale-lease
// recovery, and nothing sent to the orchestrator (no model run, no notice, no outbox row).
import assert from "node:assert/strict";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type SessionId,
	until,
	type WithTicks,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	type KindServer,
	kindServer,
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { ProjectKind } from "../contract.ts";
import { projectsPlugin } from "../plugin.ts";
import server from "../server.ts";
import { pulsePass } from "../src/pulse.ts";
import { PULSE_LEASE_MS, type PulseConfig, type PulseState } from "../src/shared/pulse.ts";
import { installed, pluginCopy } from "./plugin-copy.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const SUBAGENTS = join(installed("@earendil-works/pi-roam"), "plugins", "subagents");

const daily = (over: Partial<PulseConfig> = {}): PulseConfig => ({
	mode: "daily",
	time: "09:00",
	everyMinutes: 30,
	activeFrom: "",
	activeTo: "",
	zone: "UTC",
	payload: "Keep an eye on reviews",
	...over,
});

let t: TestServer;
let h: TestHarness;
let copy: Awaited<ReturnType<typeof pluginCopy>>;

beforeEach(async () => {
	copy = await pluginCopy();
	t = await testServer({ plugins: [copy.dir, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [copy.dir, SUBAGENTS], settings: "agent thing" }, context);
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
		await copy?.remove();
	}
});

async function asOwner<V>(work: (ctx: Ctx<PiRoamPrincipal>) => Promise<V>): Promise<V> {
	const principal = await owner(t, context);
	return t.host.root(work, context, { principal });
}

async function asWorker<V>(work: (ctx: Ctx<PiRoamPrincipal>) => Promise<V>): Promise<V> {
	return t.host.root(work, context, { principal: { kind: "worker", session: h.session } });
}

type Edit = WithTicks<(typeof ProjectKind)["contract"], ["edit"]>;
type Write = WithTicks<(typeof ProjectKind)["contract"], ["write"]>;

async function pulseAsServer(now: number): Promise<void> {
	await t.host.root(async (ctx) => await pulsePass(ctx, { now }), context, { principal: { kind: "server" } });
}

async function makeProject(): Promise<string> {
	return asOwner(async (ctx) => {
		const here = await ctx.get(Workspace, { workspace: h.workspace });
		return (await here.makeThing!({ kind: ProjectKind.name, name: "Films", input: {} }, ctx)).thing;
	});
}

async function editProject<V>(thing: string, work: (edit: Edit, ctx: Ctx<PiRoamPrincipal>) => Promise<V>): Promise<V> {
	return asOwner(async (ctx) => {
		const project = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: thing as never });
		try {
			const edit = withTicks(project, "edit");
			if (edit === undefined) throw new Error("projects: no edit tick");
			return await work(edit, ctx);
		} finally {
			project.release();
		}
	});
}

async function writeProject<V>(
	thing: string,
	work: (write: Write, ctx: Ctx<PiRoamPrincipal>) => Promise<V>,
): Promise<V> {
	return asWorker(async (ctx) => {
		const project = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: thing as never });
		try {
			const write = withTicks(project, "write");
			if (write === undefined) throw new Error("projects: no write tick");
			return await work(write, ctx);
		} finally {
			project.release();
		}
	});
}

async function pulseOf(thing: string): Promise<PulseState> {
	return asOwner(async (ctx) => {
		const project = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: thing as never });
		try {
			const read = withTicks(project, "read");
			if (read === undefined) throw new Error("projects: no read tick");
			return (await until(
				read.pulse as never,
				(value: unknown) => value !== undefined,
				within("the pulse value", ctx),
			)) as PulseState;
		} finally {
			project.release();
		}
	});
}

async function enable(thing: string, config: PulseConfig = daily()): Promise<PulseState> {
	await editProject(thing, async (edit, ctx) => {
		await edit.setPulse({ enabled: true, config }, ctx);
	});
	return await pulseOf(thing);
}

it("keeps Pulse off by default, lets an editor configure and pause it, and refuses check-now off or paused (persisted across reload)", async () => {
	const k: KindServer<typeof ProjectKind> = await kindServer(
		{ name: projectsPlugin.name, root: ROOT, server },
		ProjectKind,
		context,
	);
	try {
		const ann = await k.person("Ann");
		const vic = await k.person("Vic");
		const session = "01999999-0000-7000-8000-000000000501";
		const where = await k.workspace(session as SessionId);
		const project = await k.thingIn(where);
		await k.role(where, project, { kind: "person", person: ann.person }, "editor");
		await k.role(where, project, { kind: "person", person: vic.person }, "viewer");
		await k.holding(ann, where, project, async (ref, ctx) => {
			assert.equal(ref.pulse!.value.enabled, false, "Pulse is off by default");
			assert.deepEqual(ref.pulse!.value.history, []);
			assert.notEqual(ref.setPulse, undefined);
			assert.notEqual(ref.pausePulse, undefined);
			assert.notEqual(ref.runPulseNow, undefined);
			assert.equal(ref.claimPulseRun, undefined, "the scheduling methods are the server's, not a person's");
			// Refused plainly: a bad time, an unknown zone, an interval under the floor, half an active window.
			await assert.rejects(ref.setPulse!({ enabled: true, config: daily({ time: "9:00" }) }, ctx), /HH:MM/);
			await assert.rejects(
				ref.setPulse!({ enabled: true, config: daily({ zone: "Mars/Olympus" }) }, ctx),
				/not a known time zone/,
			);
			await assert.rejects(
				ref.setPulse!({ enabled: true, config: daily({ mode: "interval", everyMinutes: 5 }) }, ctx),
				/between 15 and 1440/,
			);
			await assert.rejects(
				ref.setPulse!(
					{ enabled: true, config: daily({ mode: "interval", everyMinutes: 30, activeFrom: "09:00" }) },
					ctx,
				),
				/both a start and an end/,
			);
			await assert.rejects(ref.runPulseNow!({ op: "off" }, ctx), /off/);
			// Valid: turns on, arms the next daily slot in the future, saves the notes.
			await ref.setPulse!({ enabled: true, config: daily({ zone: "Europe/Sofia" }) }, ctx);
			const on = await until(
				ref.pulse!,
				(value) => value.enabled && value.runtime.nextAt !== undefined,
				within("Pulse on", ctx),
			);
			assert.equal(on.paused, false);
			assert.equal(on.config.zone, "Europe/Sofia");
			assert.equal(on.config.payload, "Keep an eye on reviews");
			assert.equal(on.runtime.pending, undefined);
			assert.ok((on.runtime.nextAt ?? 0) > Date.now(), "the first check is ahead, never immediate");
			assert.match(on.runtime.nextSlot ?? "", /^daily:\d{4}-\d{2}-\d{2}T09:00@Europe\/Sofia$/);
			// Check now waits as one pending occurrence (and a second click coalesces onto it).
			const asked = await ref.runPulseNow!({ op: "first" }, ctx);
			assert.equal(asked.created, true);
			assert.equal(asked.state, "pending");
			const again = await ref.runPulseNow!({ op: "second" }, ctx);
			assert.deepEqual(again, { ...asked, created: false });
			await until(
				ref.pulse!,
				(value) => value.runtime.pending?.runId === asked.id,
				within("the pending check", ctx),
			);
			// Pause clears the next slot and the waiting check; check now is refused while paused; resume starts fresh.
			await ref.pausePulse!({ paused: true }, ctx);
			const paused = await until(
				ref.pulse!,
				(value) => value.paused && value.runtime.nextAt === undefined && value.runtime.pending === undefined,
				within("Pulse paused", ctx),
			);
			assert.equal(paused.enabled, true, "pause keeps Pulse on; it only stops scheduling");
			await assert.rejects(ref.runPulseNow!({ op: "paused" }, ctx), /paused/);
			await ref.pausePulse!({ paused: false }, ctx);
			await until(
				ref.pulse!,
				(value) => !value.paused && value.runtime.nextAt !== undefined,
				within("Pulse resumed", ctx),
			);
			// Turning it off clears the next slot and refuses check now.
			await ref.setPulse!({ enabled: false, config: daily({ zone: "Europe/Sofia" }) }, ctx);
			await until(
				ref.pulse!,
				(value) => !value.enabled && value.runtime.nextAt === undefined,
				within("Pulse off", ctx),
			);
			await assert.rejects(ref.runPulseNow!({ op: "off-again" }, ctx), /off/);
			// Turn it back on for the viewer and reload checks.
			await ref.setPulse!({ enabled: true, config: daily({ zone: "Europe/Sofia" }) }, ctx);
			await until(
				ref.pulse!,
				(value) => value.enabled && value.runtime.nextAt !== undefined,
				within("on again", ctx),
			);
		});
		// A viewer reads Pulse (config, status, history) and has none of the editing methods.
		await k.holding(vic, where, project, async (ref) => {
			assert.equal(ref.pulse!.value.enabled, true);
			assert.equal(ref.pulse!.value.config.payload, "Keep an eye on reviews");
			assert.equal(ref.setPulse, undefined);
			assert.equal(ref.pausePulse, undefined);
			assert.equal(ref.runPulseNow, undefined);
			assert.equal(ref.claimPulseRun, undefined);
		});
		// The session's agent has the write tick's scheduling methods, never the people-only configuration methods.
		await k.host.root(
			async (ctx) => {
				const ref = await ctx.get(ProjectKind.contract, { workspace: where, thing: project as never });
				try {
					const write = withTicks(ref, "write");
					assert.notEqual(write?.claimPulseRun, undefined);
					const loose = ref as unknown as {
						readonly setPulse?: unknown;
						readonly pausePulse?: unknown;
						readonly runPulseNow?: unknown;
					};
					assert.equal(loose.setPulse, undefined, "an agent cannot change Pulse's schedule or turn it on");
					assert.equal(loose.pausePulse, undefined);
					assert.equal(loose.runPulseNow, undefined);
				} finally {
					ref.release();
				}
			},
			context,
			{ principal: { kind: "worker", session: session as SessionId } },
		);
		// Reload: the stored Pulse survives (enabled, schedule, notes, next slot).
		await k.reload();
		await k.holding(vic, where, project, async (ref) => {
			const stored = await until(
				ref.pulse!,
				(value) => value.enabled && value.runtime.nextAt !== undefined,
				within("the reloaded Pulse", context),
			);
			assert.equal(stored.config.zone, "Europe/Sofia");
			assert.equal(stored.config.payload, "Keep an eye on reviews");
			assert.equal(stored.runtime.inFlight, undefined);
		});
	} finally {
		k.close();
	}
});

it("records a quiet baseline on the first check, a changed result after state moves, and never sends or wakes anything", async () => {
	const thing = await makeProject();
	const enabled = await enable(thing, daily());
	const armedNext = enabled.runtime.nextAt;
	const resultsBefore = h.results().length;

	// Check now asks for one manual check; the pass records it as a quiet baseline (no previous observation).
	const asked = await editProject(thing, (edit, ctx) => edit.runPulseNow({ op: "first" }, ctx));
	assert.equal(asked.created, true);
	assert.equal(asked.state, "pending");
	const now = Date.now();
	await pulseAsServer(now);
	let state = await pulseOf(thing);
	assert.equal(state.runtime.pending, undefined);
	assert.equal(state.runtime.inFlight, undefined);
	assert.equal(state.runtime.nextAt, armedNext, "check now does not shift the regular schedule");
	assert.equal(state.runtime.lastCheckedAt, now);
	assert.ok((state.runtime.lastFingerprint ?? "") !== "");
	assert.equal(state.history.length, 1);
	const first = state.history[0]!;
	assert.equal(first.id, asked.id);
	assert.equal(first.trigger, "manual");
	assert.equal(first.outcome, "quiet", "the first check is a baseline, never a change alarm");
	assert.equal(first.startedAt, now);
	assert.equal(first.finishedAt, now);
	assert.ok(first.plannedAt <= first.startedAt, "the manual occurrence was requested before it ran");
	assert.match(first.summary, /0 threads/);
	assert.deepEqual(first.changes, []);
	// Nothing chatty happened: no model turn, no notice, no outbox row.
	assert.equal(h.results().length, resultsBefore, "the orchestrator was not woken and no model ran");
	assert.deepEqual(state.runtime.lastCounts?.threads, 0);
	const silent = await asOwner(async (ctx) => {
		const project = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing: thing as never });
		try {
			const read = withTicks(project, "read");
			if (read === undefined) throw new Error("projects: no read tick");
			const notices = await until(read.notices, (value) => value !== undefined, within("notices", ctx));
			const outbox = await until(read.outbox, (value) => value !== undefined, within("outbox", ctx));
			return { notices: notices ?? [], outbox: outbox ?? [] };
		} finally {
			project.release();
		}
	});
	assert.deepEqual(silent.notices, [], "a quiet check records history only");
	assert.deepEqual(silent.outbox, [], "no message is queued");

	// The project state moves (an open question appears): the next check reports the change.
	await writeProject(thing, async (write, ctx) => {
		await write.recordAsked({ conversation: "1" as ConversationKey, question: "Which way?" }, ctx);
	});
	const second = await editProject(thing, (edit, ctx) => edit.runPulseNow({ op: "second" }, ctx));
	assert.equal(second.created, true);
	await pulseAsServer(now + 60_000);
	state = await pulseOf(thing);
	assert.equal(state.history.length, 2);
	const changed = state.history[1]!;
	assert.equal(changed.id, second.id);
	assert.equal(changed.outcome, "changed");
	assert.ok(changed.changes.includes("Waiting on you: 0 → 1"), `changes: ${JSON.stringify(changed.changes)}`);
	assert.match(changed.summary, /1 waiting on you/);
	assert.equal(changed.fingerprint !== state.history[0]?.fingerprint, true);
	// The question text never reaches the ledger or the summary.
	assert.equal(JSON.stringify(state.history).includes("Which way"), false);

	// No state change: the next check is quiet again.
	const third = await editProject(thing, (edit, ctx) => edit.runPulseNow({ op: "third" }, ctx));
	assert.equal(third.created, true);
	await pulseAsServer(now + 120_000);
	state = await pulseOf(thing);
	assert.equal(state.history.length, 3);
	assert.equal(state.history[2]?.outcome, "quiet");
	assert.deepEqual(state.history[2]?.changes, []);
	assert.equal(h.results().length, resultsBefore, "still nothing sent or woken");
});

it("records a missed slot once without replay, catches up once inside the grace window, and otherwise waits for the next slot", async () => {
	const thing = await makeProject();
	const enabled = await enable(thing, daily());
	const due = enabled.runtime.nextAt!;
	const slot = enabled.runtime.nextSlot!;

	// Three hours after the due time (beyond the two-hour grace): one missed row, no replay, the next slot moves on.
	await pulseAsServer(due + 3 * 60 * 60_000);
	let state = await pulseOf(thing);
	assert.equal(state.history.length, 1);
	const missed = state.history[0]!;
	assert.equal(missed.outcome, "missed");
	assert.equal(missed.trigger, "missed");
	assert.equal(missed.plannedAt, due);
	assert.equal(missed.slot, slot);
	assert.equal(missed.id, `pulse:${thing}:missed:${slot}`);
	assert.match(missed.summary, /missed/i);
	assert.equal(state.runtime.lastCheckedAt, undefined, "a missed slot is not a check");
	assert.equal(state.runtime.inFlight, undefined);
	const next = state.runtime.nextAt!;
	assert.ok(next > due + 3 * 60 * 60_000, "the next slot is in the future");
	// The same pass again records nothing more: nine days of downtime would still be one missed row.
	await pulseAsServer(due + 9 * 24 * 60 * 60_000);
	state = await pulseOf(thing);
	assert.equal(state.history.length, 2, "a much later pass misses that slot too, once");
	assert.equal(state.history[1]?.outcome, "missed");
	const farNext = state.runtime.nextAt!;
	assert.ok(farNext > due + 9 * 24 * 60 * 60_000);

	// One minute late the next slot is on time: a scheduled check.
	await pulseAsServer(farNext + 60_000);
	state = await pulseOf(thing);
	assert.equal(state.history.length, 3);
	assert.equal(state.history[2]?.outcome, "quiet");
	assert.equal(state.history[2]?.trigger, "scheduled");
	assert.equal(state.history[2]?.plannedAt, farNext);

	// Half an hour late (past the on-time window, inside the grace): one catch-up, never a pile.
	const catchDue = state.runtime.nextAt!;
	await pulseAsServer(catchDue + 30 * 60_000);
	state = await pulseOf(thing);
	assert.equal(state.history.length, 4);
	assert.equal(state.history[3]?.trigger, "catchup");
	assert.equal(state.history[3]?.plannedAt, catchDue);
	assert.equal(state.history[3]?.outcome, "quiet");
	// An early pass (before the next slot) does nothing.
	await pulseAsServer((state.runtime.nextAt ?? 0) - 60_000);
	assert.equal((await pulseOf(thing)).history.length, 4);
});

it("single flight: a fresh in-flight claim blocks the pass and check-now, and a stale lease is cleared as one failed row", async () => {
	const thing = await makeProject();
	const enabled = await enable(thing, daily());
	const due = enabled.runtime.nextAt!;
	const slot = enabled.runtime.nextSlot!;
	const runId = `pulse:${thing}:${slot}`;
	// The server claims the slot, then (simulating a process that stopped mid-check) never completes it.
	const claimed = await writeProject(thing, (write, ctx) =>
		write.claimPulseRun({ now: due, runId, trigger: "scheduled", slot, plannedAt: due }, ctx),
	);
	assert.equal(claimed.claimed, true);
	let state = await pulseOf(thing);
	assert.equal(state.runtime.inFlight?.runId, runId);
	assert.ok((state.runtime.nextAt ?? 0) > due, "the next slot advanced at claim time, so the slot cannot replay");
	// Check now while a check is running coalesces onto the running one: never a second queued check.
	const during = await editProject(thing, (edit, ctx) => edit.runPulseNow({ op: "during" }, ctx));
	assert.deepEqual(during, { id: runId, state: "running", created: false });
	assert.equal((await pulseOf(thing)).runtime.pending, undefined);
	// A fresh claim blocks the pass: no second check, no history row.
	await pulseAsServer(due + 60_000);
	state = await pulseOf(thing);
	assert.equal(state.history.length, 0);
	assert.equal(state.runtime.inFlight?.runId, runId);
	// Past the lease the lost claim is cleared and recorded once as a failed row.
	await pulseAsServer(due + PULSE_LEASE_MS + 60_000);
	state = await pulseOf(thing);
	assert.equal(state.runtime.inFlight, undefined);
	assert.equal(state.history.length, 1);
	assert.equal(state.history[0]?.id, runId);
	assert.equal(state.history[0]?.outcome, "failed");
	assert.match(state.history[0]?.summary ?? "", /did not finish/);
	assert.equal(state.runtime.lastFingerprint, undefined, "a lost check never sets an observation");
	// A late completion for the cleared claim is ignored.
	const late = await writeProject(thing, (write, ctx) =>
		write.completePulseRun(
			{
				now: due + PULSE_LEASE_MS + 120_000,
				runId,
				outcome: "quiet",
				summary: "too late",
				changes: [],
			},
			ctx,
		),
	);
	assert.equal(late.recorded, false);
	assert.equal((await pulseOf(thing)).history.length, 1);
});

it("refuses a manual claim without its pending marker and a scheduled claim that is not due, and clears on pause/off in the pass", async () => {
	const thing = await makeProject();
	const enabled = await enable(thing, daily());
	const due = enabled.runtime.nextAt!;
	const slot = enabled.runtime.nextSlot!;
	const forged = await writeProject(thing, (write, ctx) =>
		write.claimPulseRun({ now: due, runId: "pulse:forged", trigger: "manual", slot: "forged", plannedAt: due }, ctx),
	);
	assert.equal(forged.claimed, false, "a manual claim needs the pending marker `runPulseNow` wrote");
	const early = await writeProject(thing, (write, ctx) =>
		write.claimPulseRun(
			{ now: due - 60_000, runId: `pulse:${thing}:${slot}`, trigger: "scheduled", slot, plannedAt: due },
			ctx,
		),
	);
	assert.equal(early.claimed, false, "a scheduled claim before its due time is refused");
	const wrongSlot = await writeProject(thing, (write, ctx) =>
		write.claimPulseRun(
			{ now: due, runId: `pulse:${thing}:other`, trigger: "scheduled", slot: "other", plannedAt: due },
			ctx,
		),
	);
	assert.equal(wrongSlot.claimed, false);

	// Paused: the pass does nothing even at the due time, and a pending check was cleared by the pause.
	await editProject(thing, (edit, ctx) => edit.pausePulse({ paused: true }, ctx));
	await pulseAsServer(due + 60_000);
	let state = await pulseOf(thing);
	assert.equal(state.history.length, 0);
	assert.equal(state.paused, true);
	// Disabled: the pass does nothing either.
	await editProject(thing, (edit, ctx) => edit.setPulse({ enabled: false, config: daily() }, ctx));
	await pulseAsServer(due + 60_000);
	state = await pulseOf(thing);
	assert.equal(state.history.length, 0);
	assert.equal(state.enabled, false);
});
