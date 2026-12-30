// Pulse on the server: the people-only card methods (setPulse, addPulseCard, setPulseCard, removePulseCard,
// pausePulse, runPulseNow) and the write-tick scheduling methods on the project kind (roles, validation, edits,
// persistence across reload), and the server's Pulse pass on a real session with its agent thing: a quiet baseline
// recorded in a card's ledger, a changed result after state moves, two cards checked independently, a missed slot
// recorded once without replay, one catch-up inside the grace window, a single in-flight claim per card with
// stale-lease recovery, and nothing sent to the orchestrator (no model run, no notice, no outbox row).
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
import {
	PULSE_LEASE_MS,
	type PulseCard,
	type PulseCardFields,
	type PulseSchedule,
	type PulseState,
} from "../src/shared/pulse.ts";
import { installed, pluginCopy } from "./plugin-copy.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const SUBAGENTS = join(installed("@earendil-works/pi-roam"), "plugins", "subagents");

const scheduleOf = (over: Partial<PulseSchedule> = {}): PulseSchedule => ({
	mode: "daily",
	time: "09:00",
	everyMinutes: 30,
	activeFrom: "",
	activeTo: "",
	cron: "",
	zone: "UTC",
	...over,
});

const fieldsOf = (over: Partial<PulseCardFields> = {}): PulseCardFields => ({
	name: "Morning",
	schedule: scheduleOf(),
	instruction: "Keep an eye on reviews",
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

function cardOf(state: PulseState, id: string): PulseCard {
	const card = state.cards.find((one) => one.id === id);
	assert.ok(card !== undefined, `card ${id} exists`);
	return card;
}

async function addCard(thing: string, fields: PulseCardFields = fieldsOf()): Promise<string> {
	const added = await editProject(thing, (edit, ctx) => edit.addPulseCard(fields, ctx));
	return added.id;
}

it("keeps Pulse off by default, lets an editor add, edit, remove and pause cards, and refuses check-now off or paused (persisted across reload)", async () => {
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
			assert.deepEqual(ref.pulse!.value.cards, [], "a project starts with no pulses");
			assert.notEqual(ref.setPulse, undefined);
			assert.notEqual(ref.addPulseCard, undefined);
			assert.notEqual(ref.setPulseCard, undefined);
			assert.notEqual(ref.removePulseCard, undefined);
			assert.notEqual(ref.pausePulse, undefined);
			assert.notEqual(ref.runPulseNow, undefined);
			assert.equal(ref.claimPulseRun, undefined, "the scheduling methods are the server's, not a person's");
			// Refused plainly: a bad time, an unknown zone, an interval under the floor, half an active window, a bad cron.
			await assert.rejects(
				ref.addPulseCard!({ ...fieldsOf(), schedule: scheduleOf({ time: "9:00" }) }, ctx),
				/HH:MM/,
			);
			await assert.rejects(
				ref.addPulseCard!({ ...fieldsOf(), schedule: scheduleOf({ zone: "Mars/Olympus" }) }, ctx),
				/not a known time zone/,
			);
			await assert.rejects(
				ref.addPulseCard!({ ...fieldsOf(), schedule: scheduleOf({ mode: "interval", everyMinutes: 5 }) }, ctx),
				/between 15 and 1440/,
			);
			await assert.rejects(
				ref.addPulseCard!(
					{ ...fieldsOf(), schedule: scheduleOf({ mode: "interval", everyMinutes: 30, activeFrom: "09:00" }) },
					ctx,
				),
				/both a start and an end/,
			);
			await assert.rejects(
				ref.addPulseCard!({ ...fieldsOf(), schedule: scheduleOf({ mode: "cron", cron: "* * * *" }) }, ctx),
				/five fields/,
			);
			await assert.rejects(
				ref.addPulseCard!({ ...fieldsOf(), schedule: scheduleOf({ mode: "cron", cron: "0 0 31 2 *" }) }, ctx),
				/never matches a date/,
			);
			await assert.rejects(ref.addPulseCard!({ ...fieldsOf(), name: "  " }, ctx), /needs a name/);
			await assert.rejects(ref.runPulseNow!({ op: "off" }, ctx), /off/);
			assert.deepEqual(ref.pulse!.value.cards, []);

			// Turning Pulse on with no cards runs nothing yet; a card added while on arms its next slot in the future.
			await ref.setPulse!({ enabled: true }, ctx);
			await until(ref.pulse!, (value) => value.enabled, within("Pulse on", ctx));
			const morning = await ref.addPulseCard!(
				{
					name: "Morning",
					schedule: scheduleOf({ zone: "Europe/Sofia" }),
					instruction: "Keep an eye on reviews",
				},
				ctx,
			);
			const workdays = await ref.addPulseCard!(
				{
					name: "Workdays",
					schedule: scheduleOf({ mode: "cron", cron: "*/15 9-17 * * 1-5", zone: "UTC" }),
					instruction: "",
				},
				ctx,
			);
			const armed = await until(
				ref.pulse!,
				(value) => value.cards.length === 2 && value.cards.every((card) => card.runtime.nextAt !== undefined),
				within("the armed cards", ctx),
			);
			assert.equal(armed.paused, false);
			const first = cardOf(armed, morning.id);
			assert.equal(first.name, "Morning");
			assert.equal(first.instruction, "Keep an eye on reviews");
			assert.equal(first.schedule.zone, "Europe/Sofia");
			assert.equal(first.runtime.pending, undefined);
			assert.ok((first.runtime.nextAt ?? 0) > Date.now(), "the first check is ahead, never immediate");
			assert.match(first.runtime.nextSlot ?? "", /^daily:\d{4}-\d{2}-\d{2}T09:00@Europe\/Sofia$/);
			const second = cardOf(armed, workdays.id);
			assert.equal(second.schedule.mode, "cron");
			assert.match(second.runtime.nextSlot ?? "", /^cron:\d{4}-\d{2}-\d{2}T\d{2}:\d{2}@UTC$/);
			// Editing a card's schedule re-arms that card and leaves the other alone.
			const before = first.runtime.nextSlot;
			await ref.setPulseCard!(
				{
					id: morning.id,
					name: "Morning",
					schedule: scheduleOf({ time: "10:00", zone: "Europe/Sofia" }),
					instruction: "Keep an eye on reviews",
				},
				ctx,
			);
			const edited = await until(
				ref.pulse!,
				(value) => cardOf(value, morning.id).runtime.nextSlot?.includes("T10:00@") === true,
				within("the edited card", ctx),
			);
			assert.notEqual(cardOf(edited, morning.id).runtime.nextSlot, before);
			assert.equal(cardOf(edited, workdays.id).runtime.nextSlot, second.runtime.nextSlot);
			await assert.rejects(
				ref.setPulseCard!({ id: "nope", name: "x", schedule: scheduleOf(), instruction: "" }, ctx),
				/no Pulse with that id/,
			);
			await assert.rejects(
				ref.setPulseCard!(
					{
						id: morning.id,
						name: "Morning",
						schedule: scheduleOf({ mode: "interval", everyMinutes: 5 }),
						instruction: "",
					},
					ctx,
				),
				/between 15 and 1440/,
			);

			// Check now waits as one pending occurrence on that card (and a second click coalesces onto it).
			const asked = await ref.runPulseNow!({ card: morning.id, op: "first" }, ctx);
			assert.equal(asked.created, true);
			assert.equal(asked.state, "pending");
			const again = await ref.runPulseNow!({ card: morning.id, op: "second" }, ctx);
			assert.deepEqual(again, { ...asked, created: false });
			// Another card's check now is its own pending occurrence.
			const other = await ref.runPulseNow!({ card: workdays.id, op: "other" }, ctx);
			assert.notEqual(other.id, asked.id);
			assert.equal(other.created, true);
			await until(
				ref.pulse!,
				(value) => cardOf(value, morning.id).runtime.pending?.runId === asked.id,
				within("the pending check", ctx),
			);

			// Pause clears every card's next slot and waiting check; check now is refused while paused; resume starts fresh.
			await ref.pausePulse!({ paused: true }, ctx);
			const paused = await until(
				ref.pulse!,
				(value) =>
					value.paused &&
					value.cards.every(
						(card) =>
							card.runtime.nextAt === undefined &&
							card.runtime.nextSlot === undefined &&
							card.runtime.pending === undefined,
					),
				within("Pulse paused", ctx),
			);
			assert.equal(paused.enabled, true, "pause keeps Pulse on; it only stops scheduling");
			await assert.rejects(ref.runPulseNow!({ card: morning.id, op: "paused" }, ctx), /paused/);
			await ref.pausePulse!({ paused: false }, ctx);
			await until(
				ref.pulse!,
				(value) => !value.paused && value.cards.every((card) => card.runtime.nextAt !== undefined),
				within("Pulse resumed", ctx),
			);
			// Removing a card takes it and its ledger away; an unknown id is refused.
			await ref.removePulseCard!({ id: workdays.id }, ctx);
			await until(ref.pulse!, (value) => value.cards.length === 1, within("the removed card", ctx));
			await assert.rejects(ref.removePulseCard!({ id: workdays.id }, ctx), /no Pulse with that id/);
			// Turning Pulse off clears the next slot and refuses check now.
			await ref.setPulse!({ enabled: false }, ctx);
			await until(
				ref.pulse!,
				(value) => !value.enabled && value.cards.every((card) => card.runtime.nextAt === undefined),
				within("Pulse off", ctx),
			);
			await assert.rejects(ref.runPulseNow!({ card: morning.id, op: "off-again" }, ctx), /off/);
			// Turn it back on for the viewer and reload checks.
			await ref.setPulse!({ enabled: true }, ctx);
			await until(
				ref.pulse!,
				(value) => value.enabled && value.cards.every((card) => card.runtime.nextAt !== undefined),
				within("on again", ctx),
			);
		});
		// A viewer reads Pulse (cards, status, history) and has none of the editing methods.
		await k.holding(vic, where, project, async (ref) => {
			assert.equal(ref.pulse!.value.enabled, true);
			assert.equal(ref.pulse!.value.cards.length, 1);
			assert.equal(ref.pulse!.value.cards[0]?.name, "Morning");
			assert.equal(ref.pulse!.value.cards[0]?.instruction, "Keep an eye on reviews");
			assert.equal(ref.setPulse, undefined);
			assert.equal(ref.addPulseCard, undefined);
			assert.equal(ref.setPulseCard, undefined);
			assert.equal(ref.removePulseCard, undefined);
			assert.equal(ref.pausePulse, undefined);
			assert.equal(ref.runPulseNow, undefined);
			assert.equal(ref.claimPulseRun, undefined);
		});
		// The session's agent has the write tick's scheduling methods, never the people-only editing methods.
		await k.host.root(
			async (ctx) => {
				const ref = await ctx.get(ProjectKind.contract, { workspace: where, thing: project as never });
				try {
					const write = withTicks(ref, "write");
					assert.notEqual(write?.claimPulseRun, undefined);
					const loose = ref as unknown as {
						readonly setPulse?: unknown;
						readonly addPulseCard?: unknown;
						readonly setPulseCard?: unknown;
						readonly removePulseCard?: unknown;
						readonly pausePulse?: unknown;
						readonly runPulseNow?: unknown;
					};
					assert.equal(loose.setPulse, undefined, "an agent cannot change Pulse's cards or turn it on");
					assert.equal(loose.addPulseCard, undefined);
					assert.equal(loose.setPulseCard, undefined);
					assert.equal(loose.removePulseCard, undefined);
					assert.equal(loose.pausePulse, undefined);
					assert.equal(loose.runPulseNow, undefined);
				} finally {
					ref.release();
				}
			},
			context,
			{ principal: { kind: "worker", session: session as SessionId } },
		);
		// Reload: the stored Pulse survives (enabled, cards, schedules, instructions, next slots).
		await k.reload();
		await k.holding(vic, where, project, async (ref) => {
			const stored = await until(
				ref.pulse!,
				(value) => value.enabled && value.cards.length === 1 && value.cards[0]?.runtime.nextAt !== undefined,
				within("the reloaded Pulse", context),
			);
			assert.equal(stored.cards[0]?.schedule.zone, "Europe/Sofia");
			assert.equal(stored.cards[0]?.instruction, "Keep an eye on reviews");
			assert.equal(stored.cards[0]?.runtime.inFlight, undefined);
		});
	} finally {
		k.close();
	}
});

it("records a quiet baseline on a card's first check, a changed result after state moves, and never sends or wakes anything", async () => {
	const thing = await makeProject();
	await editProject(thing, (edit, ctx) => edit.setPulse({ enabled: true }, ctx));
	const cardId = await addCard(thing, fieldsOf({ schedule: scheduleOf({ zone: "Europe/Sofia" }) }));
	const enabled = await pulseOf(thing);
	const armedNext = cardOf(enabled, cardId).runtime.nextAt;
	const resultsBefore = h.results().length;

	// Check now asks for one manual check on that card; the pass records it as a quiet baseline.
	const asked = await editProject(thing, (edit, ctx) => edit.runPulseNow({ card: cardId, op: "first" }, ctx));
	assert.equal(asked.created, true);
	assert.equal(asked.state, "pending");
	const now = Date.now();
	await pulseAsServer(now);
	let state = await pulseOf(thing);
	let card = cardOf(state, cardId);
	assert.equal(card.runtime.pending, undefined);
	assert.equal(card.runtime.inFlight, undefined);
	assert.equal(card.runtime.nextAt, armedNext, "check now does not shift the regular schedule");
	assert.equal(card.runtime.lastCheckedAt, now);
	assert.ok((card.runtime.lastFingerprint ?? "") !== "");
	assert.equal(card.history.length, 1);
	const first = card.history[0]!;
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
	assert.deepEqual(card.runtime.lastCounts?.threads, 0);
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

	// The project state moves (an open question appears): that card's next check reports the change.
	await writeProject(thing, async (write, ctx) => {
		await write.recordAsked({ conversation: "1" as ConversationKey, question: "Which way?" }, ctx);
	});
	const second = await editProject(thing, (edit, ctx) => edit.runPulseNow({ card: cardId, op: "second" }, ctx));
	assert.equal(second.created, true);
	await pulseAsServer(now + 60_000);
	state = await pulseOf(thing);
	card = cardOf(state, cardId);
	assert.equal(card.history.length, 2);
	const changed = card.history[1]!;
	assert.equal(changed.id, second.id);
	assert.equal(changed.outcome, "changed");
	assert.ok(changed.changes.includes("Waiting on you: 0 → 1"), `changes: ${JSON.stringify(changed.changes)}`);
	assert.match(changed.summary, /1 waiting on you/);
	assert.equal(changed.fingerprint !== card.history[0]?.fingerprint, true);
	// The question text never reaches the ledger or the summary.
	assert.equal(JSON.stringify(state).includes("Which way"), false);

	// No state change: the next check is quiet again.
	const third = await editProject(thing, (edit, ctx) => edit.runPulseNow({ card: cardId, op: "third" }, ctx));
	assert.equal(third.created, true);
	await pulseAsServer(now + 120_000);
	state = await pulseOf(thing);
	card = cardOf(state, cardId);
	assert.equal(card.history.length, 3);
	assert.equal(card.history[2]?.outcome, "quiet");
	assert.deepEqual(card.history[2]?.changes, []);
	assert.equal(h.results().length, resultsBefore, "still nothing sent or woken");
});

it("checks each due card on its own ledger in one pass, and a running check on one card never blocks another", async () => {
	const thing = await makeProject();
	await editProject(thing, (edit, ctx) => edit.setPulse({ enabled: true }, ctx));
	// Two cards due at the same moment (both the next 09:00 UTC), and a third armed on a cron schedule.
	const morning = await addCard(thing, fieldsOf({ name: "Morning" }));
	const evening = await addCard(thing, fieldsOf({ name: "Evening" }));
	const state = await pulseOf(thing);
	const due = cardOf(state, morning).runtime.nextAt!;
	const slot = cardOf(state, morning).runtime.nextSlot!;
	assert.equal(cardOf(state, evening).runtime.nextAt, due);
	assert.equal(cardOf(state, evening).runtime.nextSlot, slot);
	// Check now on one card does not queue a check on the other.
	const asked = await editProject(thing, (edit, ctx) => edit.runPulseNow({ card: morning, op: "only-morning" }, ctx));
	assert.equal(asked.created, true);
	const one = await pulseOf(thing);
	assert.equal(cardOf(one, morning).runtime.pending?.runId, asked.id);

	// One pass records the manual check on Morning only; Evening's due slot waits for its own turn.
	await pulseAsServer(due - 60_000);
	let after = await pulseOf(thing);
	assert.equal(cardOf(after, morning).history.length, 1);
	assert.equal(cardOf(after, morning).history[0]?.id, asked.id);
	assert.equal(cardOf(after, evening).history.length, 0);

	// Now Evening is due: a fresh claim on Evening itself is cleared as stale after the lease, and a fresh claim on
	// Morning blocks only Morning.
	const dueSlot = cardOf(after, evening).runtime.nextSlot!;
	const eveningRun = `pulse:${thing}:${evening}:${dueSlot}`;
	const claimed = await writeProject(thing, (write, ctx) =>
		write.claimPulseRun(
			{ card: evening, now: due, runId: eveningRun, trigger: "scheduled", slot: dueSlot, plannedAt: due },
			ctx,
		),
	);
	assert.equal(claimed.claimed, true);
	after = await pulseOf(thing);
	assert.equal(cardOf(after, evening).runtime.inFlight?.runId, eveningRun);
	assert.ok((cardOf(after, evening).runtime.nextAt ?? 0) > due, "the next slot advanced at claim time");

	// A pass during Evening's fresh claim: Evening waits (single flight), Morning's due slot runs.
	await pulseAsServer(due + 60_000);
	after = await pulseOf(thing);
	assert.equal(cardOf(after, evening).history.length, 0, "a fresh in-flight claim blocks that card");
	assert.equal(cardOf(after, morning).history.length, 2, "the other card still ran its due slot");
	const scheduled = cardOf(after, morning).history[1]!;
	assert.equal(scheduled.trigger, "scheduled");
	assert.equal(scheduled.id, `pulse:${thing}:${morning}:${slot}`);
	assert.equal(scheduled.outcome, "quiet");

	// Past the lease, Evening's lost claim is cleared and recorded once as a failed row in Evening's ledger only.
	await pulseAsServer(due + PULSE_LEASE_MS + 60_000);
	after = await pulseOf(thing);
	assert.equal(cardOf(after, evening).runtime.inFlight, undefined);
	assert.equal(cardOf(after, evening).history.length, 1);
	assert.equal(cardOf(after, evening).history[0]?.id, eveningRun);
	assert.equal(cardOf(after, evening).history[0]?.outcome, "failed");
	assert.match(cardOf(after, evening).history[0]?.summary ?? "", /did not finish/);
	assert.equal(cardOf(after, evening).runtime.lastFingerprint, undefined, "a lost check never sets an observation");
	assert.equal(cardOf(after, morning).runtime.lastFingerprint !== undefined, true, "Morning keeps its observation");
});

it("records a missed slot once without replay, catches up once inside the grace window, and otherwise waits for the next slot", async () => {
	const thing = await makeProject();
	await editProject(thing, (edit, ctx) => edit.setPulse({ enabled: true }, ctx));
	const cardId = await addCard(thing);
	const enabled = await pulseOf(thing);
	const due = cardOf(enabled, cardId).runtime.nextAt!;
	const slot = cardOf(enabled, cardId).runtime.nextSlot!;

	// Three hours after the due time (beyond the two-hour grace): one missed row, no replay, the next slot moves on.
	await pulseAsServer(due + 3 * 60 * 60_000);
	let state = await pulseOf(thing);
	let card = cardOf(state, cardId);
	assert.equal(card.history.length, 1);
	const missed = card.history[0]!;
	assert.equal(missed.outcome, "missed");
	assert.equal(missed.trigger, "missed");
	assert.equal(missed.plannedAt, due);
	assert.equal(missed.slot, slot);
	assert.equal(missed.id, `pulse:${thing}:${cardId}:missed:${slot}`);
	assert.match(missed.summary, /missed/i);
	assert.equal(card.runtime.lastCheckedAt, undefined, "a missed slot is not a check");
	assert.equal(card.runtime.inFlight, undefined);
	const next = card.runtime.nextAt!;
	assert.ok(next > due + 3 * 60 * 60_000, "the next slot is in the future");
	// The same pass again records nothing more: nine days of downtime would still be one missed row.
	await pulseAsServer(due + 9 * 24 * 60 * 60_000);
	state = await pulseOf(thing);
	card = cardOf(state, cardId);
	assert.equal(card.history.length, 2, "a much later pass misses that slot too, once");
	assert.equal(card.history[1]?.outcome, "missed");
	const farNext = card.runtime.nextAt!;
	assert.ok(farNext > due + 9 * 24 * 60 * 60_000);

	// One minute late the next slot is on time: a scheduled check.
	await pulseAsServer(farNext + 60_000);
	state = await pulseOf(thing);
	card = cardOf(state, cardId);
	assert.equal(card.history.length, 3);
	assert.equal(card.history[2]?.outcome, "quiet");
	assert.equal(card.history[2]?.trigger, "scheduled");
	assert.equal(card.history[2]?.plannedAt, farNext);

	// Half an hour late (past the on-time window, inside the grace): one catch-up, never a pile.
	const catchDue = card.runtime.nextAt!;
	await pulseAsServer(catchDue + 30 * 60_000);
	state = await pulseOf(thing);
	card = cardOf(state, cardId);
	assert.equal(card.history.length, 4);
	assert.equal(card.history[3]?.trigger, "catchup");
	assert.equal(card.history[3]?.plannedAt, catchDue);
	assert.equal(card.history[3]?.outcome, "quiet");
	// An early pass (before the next slot) does nothing.
	await pulseAsServer((card.runtime.nextAt ?? 0) - 60_000);
	assert.equal(cardOf(await pulseOf(thing), cardId).history.length, 4);
});

it("single flight: a fresh in-flight claim blocks that card's pass and check-now, and a stale lease is cleared as one failed row", async () => {
	const thing = await makeProject();
	await editProject(thing, (edit, ctx) => edit.setPulse({ enabled: true }, ctx));
	const cardId = await addCard(thing);
	const enabled = await pulseOf(thing);
	const due = cardOf(enabled, cardId).runtime.nextAt!;
	const slot = cardOf(enabled, cardId).runtime.nextSlot!;
	const runId = `pulse:${thing}:${cardId}:${slot}`;
	// The server claims the slot, then (simulating a process that stopped mid-check) never completes it.
	const claimed = await writeProject(thing, (write, ctx) =>
		write.claimPulseRun({ card: cardId, now: due, runId, trigger: "scheduled", slot, plannedAt: due }, ctx),
	);
	assert.equal(claimed.claimed, true);
	let state = await pulseOf(thing);
	let card = cardOf(state, cardId);
	assert.equal(card.runtime.inFlight?.runId, runId);
	assert.ok((card.runtime.nextAt ?? 0) > due, "the next slot advanced at claim time, so the slot cannot replay");
	// Check now while a check is running coalesces onto the running one: never a second queued check.
	const during = await editProject(thing, (edit, ctx) => edit.runPulseNow({ card: cardId, op: "during" }, ctx));
	assert.deepEqual(during, { id: runId, state: "running", created: false });
	assert.equal(cardOf(await pulseOf(thing), cardId).runtime.pending, undefined);
	// A fresh claim blocks the pass: no second check, no history row.
	await pulseAsServer(due + 60_000);
	state = await pulseOf(thing);
	card = cardOf(state, cardId);
	assert.equal(card.history.length, 0);
	assert.equal(card.runtime.inFlight?.runId, runId);
	// Past the lease the lost claim is cleared and recorded once as a failed row.
	await pulseAsServer(due + PULSE_LEASE_MS + 60_000);
	state = await pulseOf(thing);
	card = cardOf(state, cardId);
	assert.equal(card.runtime.inFlight, undefined);
	assert.equal(card.history.length, 1);
	assert.equal(card.history[0]?.id, runId);
	assert.equal(card.history[0]?.outcome, "failed");
	assert.match(card.history[0]?.summary ?? "", /did not finish/);
	assert.equal(card.runtime.lastFingerprint, undefined, "a lost check never sets an observation");
	// A late completion for the cleared claim is ignored.
	const late = await writeProject(thing, (write, ctx) =>
		write.completePulseRun(
			{
				card: cardId,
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
	assert.equal(cardOf(await pulseOf(thing), cardId).history.length, 1);
});

it("refuses a manual claim without its pending marker and a scheduled claim that is not due, and clears on pause/off in the pass", async () => {
	const thing = await makeProject();
	await editProject(thing, (edit, ctx) => edit.setPulse({ enabled: true }, ctx));
	const cardId = await addCard(thing);
	const enabled = await pulseOf(thing);
	const due = cardOf(enabled, cardId).runtime.nextAt!;
	const slot = cardOf(enabled, cardId).runtime.nextSlot!;
	const forged = await writeProject(thing, (write, ctx) =>
		write.claimPulseRun(
			{ card: cardId, now: due, runId: "pulse:forged", trigger: "manual", slot: "forged", plannedAt: due },
			ctx,
		),
	);
	assert.equal(forged.claimed, false, "a manual claim needs the pending marker `runPulseNow` wrote");
	const early = await writeProject(thing, (write, ctx) =>
		write.claimPulseRun(
			{
				card: cardId,
				now: due - 60_000,
				runId: `pulse:${thing}:${cardId}:${slot}`,
				trigger: "scheduled",
				slot,
				plannedAt: due,
			},
			ctx,
		),
	);
	assert.equal(early.claimed, false, "a scheduled claim before its due time is refused");
	const wrongSlot = await writeProject(thing, (write, ctx) =>
		write.claimPulseRun(
			{
				card: cardId,
				now: due,
				runId: `pulse:${thing}:${cardId}:other`,
				trigger: "scheduled",
				slot: "other",
				plannedAt: due,
			},
			ctx,
		),
	);
	assert.equal(wrongSlot.claimed, false);
	const wrongCard = await writeProject(thing, (write, ctx) =>
		write.claimPulseRun(
			{ card: "nope", now: due, runId: `pulse:${thing}:nope:${slot}`, trigger: "scheduled", slot, plannedAt: due },
			ctx,
		),
	);
	assert.equal(wrongCard.claimed, false);

	// Paused: the pass does nothing even at the due time, and a pending check was cleared by the pause.
	await editProject(thing, (edit, ctx) => edit.pausePulse({ paused: true }, ctx));
	await pulseAsServer(due + 60_000);
	let state = await pulseOf(thing);
	assert.equal(cardOf(state, cardId).history.length, 0);
	assert.equal(state.paused, true);
	// Disabled: the pass does nothing either.
	await editProject(thing, (edit, ctx) => edit.setPulse({ enabled: false }, ctx));
	await pulseAsServer(due + 60_000);
	state = await pulseOf(thing);
	assert.equal(cardOf(state, cardId).history.length, 0);
	assert.equal(state.enabled, false);
});
