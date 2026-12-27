// OpenCode Go's usage answer and the pool's choice of key, pure: parsing the payload, a window's remaining quota, a
// key's headroom, and which key the pool should use (or keep) now.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { KeyInfo, KeyUsage, WindowUse } from "../contract.ts";
import {
	bestKey,
	compareCandidates,
	headroom,
	keyCycle,
	keyPace,
	manualKeyOf,
	paceWarning,
	parseUsage,
	pickKey,
	remaining,
} from "../quota.ts";

const at = (iso: string): number => Date.parse(iso);

/** A window used `percent` percent. */
function used(percent: number, status = "ok", resetsAt = 0): WindowUse {
	return { percent, status, resetsAt: resetsAt as WindowUse["resetsAt"] };
}

/** A key with the usage given (state "ok"), renewing on day `renewDay` (0: not set). */
function key(id: string, usage: KeyUsage | null, renewDay = 0): KeyInfo {
	return {
		id,
		label: id,
		account: "",
		hint: "0000",
		renewDay,
		addedAt: 0 as KeyInfo["addedAt"],
		checkedAt: 0 as KeyInfo["checkedAt"],
		state: usage === null ? "error" : "ok",
		error: usage === null ? "HTTP 401" : "",
		usage,
	};
}

it("reads OpenCode Go's usage answer: its three windows, used percent, status and reset time", () => {
	const usage = parseUsage({
		usage: {
			rolling: { status: "ok", percent: 4, resetsAt: "2026-12-27T17:26:23.000Z" },
			weekly: { status: "ok", percent: 33, resetsAt: "2026-12-28T00:00:00.000Z" },
			monthly: { status: "rate-limited", percent: 100, resetsAt: "2027-01-13T14:38:16.000Z" },
		},
	});
	assert.deepEqual(usage, {
		rolling: { percent: 4, status: "ok", resetsAt: at("2026-12-27T17:26:23.000Z") },
		weekly: { percent: 33, status: "ok", resetsAt: at("2026-12-28T00:00:00.000Z") },
		monthly: { percent: 100, status: "rate-limited", resetsAt: at("2027-01-13T14:38:16.000Z") },
	});
});

it("reads the wrapped and partly named shapes and leaves out a missing window as untouched", () => {
	const usage = parseUsage({
		data: {
			rollingUsage: { usagePercent: "12", resetsAt: "2026-12-27T17:26:23.000Z" },
			window_weekly: { percent: 50 },
		},
	});
	assert.deepEqual(usage, {
		rolling: { percent: 12, status: "ok", resetsAt: at("2026-12-27T17:26:23.000Z") },
		weekly: { percent: 50, status: "ok", resetsAt: 0 },
		monthly: { percent: 0, status: "ok", resetsAt: 0 },
	});
});

it("refuses a payload without any window", () => {
	assert.equal(parseUsage(null), null);
	assert.equal(parseUsage("ok"), null);
	assert.equal(parseUsage({ usage: {} }), null);
	assert.equal(parseUsage({ usage: { rolling: { percent: 101, status: "ok" } } }), null);
});

it("counts a window that is not ok as nothing left", () => {
	assert.equal(remaining(used(20)), 80);
	assert.equal(remaining(used(100)), 0);
	assert.equal(remaining(used(0, "rate-limited")), 0);
});

it("measures a key's headroom by its least remaining window", () => {
	assert.equal(headroom(key("a", { rolling: used(5), weekly: used(79), monthly: used(51) })), 21);
	assert.equal(headroom(key("b", { rolling: used(4), weekly: used(33), monthly: used(68) })), 32);
	assert.equal(headroom(key("c", null)), -1);
});

/** A full usage triple from used percents. */
function usages(rolling: number, weekly: number, monthly: number): KeyUsage {
	return { rolling: used(rolling), weekly: used(weekly), monthly: used(monthly) };
}

const DAY = 86_400_000;
const utc = (iso: string): number => Date.parse(iso);

it("orders candidates: nearest renewal, least monthly left, most weekly, then most 5h, then id", () => {
	const now = utc("2026-12-27T12:00:00Z");
	// 1. The account whose quota renews soonest comes first; one with no renewal day comes last.
	const soon = key("soon", usages(50, 50, 50), 28); // renews December 28
	const later = key("later", usages(0, 0, 0), 20); // renews January 20, ahead of every other quota
	const none = key("none", usages(0, 0, 0), 0);
	assert.ok(compareCandidates(soon, later, now) < 0, "nearest renewal first");
	assert.ok(compareCandidates(later, none, now) < 0, "no renewal day last");

	// 2. Same renewal: the least remaining monthly quota first (the month drained before it renews).
	const drained = key("drained", usages(0, 0, 80), 13); // 20 left this month
	const fresh = key("fresh", usages(0, 0, 10), 13); // 90 left this month
	assert.ok(compareCandidates(drained, fresh, now) < 0, "least monthly left first");

	// 3. Same renewal and month: the most remaining weekly quota first.
	const goodWeek = key("week", usages(0, 20, 50), 13);
	const thinWeek = key("thin", usages(0, 50, 50), 13);
	assert.ok(compareCandidates(goodWeek, thinWeek, now) < 0, "most weekly left next");

	// 4. Same renewal, month and week: the most remaining 5-hour quota first.
	const goodRolling = key("rolling", usages(10, 50, 50), 13);
	const thinRolling = key("thinrolling", usages(40, 50, 50), 13);
	assert.ok(compareCandidates(goodRolling, thinRolling, now) < 0, "most 5h left last");

	// Weekly outweighs 5h: a small weekly edge wins over a big 5h edge.
	const weeklyEdge = key("weeklyEdge", usages(90, 40, 50), 13); // 10 left rolling, 60 left weekly
	const rollingEdge = key("rollingEdge", usages(0, 45, 50), 13); // 100 left rolling, 55 left weekly
	assert.ok(compareCandidates(weeklyEdge, rollingEdge, now) < 0, "weekly is the stronger tie-break");

	// 5. All equal: a stable order by id.
	assert.ok(compareCandidates(key("a", usages(0, 0, 0), 13), key("b", usages(0, 0, 0), 13), now) < 0);
});

it("keeps a healthy active key even when another key ranks higher: no switch by a better key alone", () => {
	const now = utc("2026-12-27T12:00:00Z");
	// The active renews later and has less headroom (21), yet its headroom is above the threshold.
	const active = key("a", usages(5, 79, 51), 19); // headroom 21
	const other = key("b", usages(4, 33, 68), 13); // headroom 32, renews sooner too
	assert.equal(pickKey([active, other], "a", 15, now), undefined);
});

it("switches off a near-limit key to the first candidate in order, not the one with the most headroom", () => {
	const now = utc("2026-12-27T12:00:00Z");
	const active = key("a", usages(10, 90, 10), 19); // headroom 10, at or below the threshold
	const soon = key("b", usages(50, 50, 50), 28); // renews December 28, headroom 50
	const roomier = key("c", usages(0, 10, 10), 20); // headroom 90, renews later
	assert.deepEqual(pickKey([active, roomier, soon], "a", 15, now), { id: "b", why: "near-limit" });
});

it("picks a key when none is active or the active key's usage is unknown", () => {
	const now = utc("2026-12-27T12:00:00Z");
	const better = key("a", usages(0, 0, 10), 13);
	const worse = key("b", usages(4, 33, 68), 19);
	const unknown = key("c", null);
	assert.deepEqual(pickKey([worse, unknown, better], "", 15, now), { id: "a", why: "first" });
	assert.deepEqual(pickKey([worse, unknown, better], "c", 15, now), { id: "a", why: "first" });
});

it("never switches among keys with nothing comfortable left, and off an exhausted key to any that has quota", () => {
	const now = utc("2026-12-27T12:00:00Z");
	// No key above the threshold: the active keeps the pool going even though another has more headroom.
	const active = key("a", usages(90, 90, 90), 13); // headroom 10, above zero
	const other = key("b", usages(88, 88, 88), 13); // headroom 12
	assert.equal(pickKey([active, other], "a", 15, now), undefined);
	// An exhausted active key gives way to the best key that still has quota.
	const empty = key("a", usages(100, 0, 0), 13); // headroom 0
	assert.deepEqual(pickKey([empty, other], "a", 15, now), { id: "b", why: "near-limit" });
	// Nothing has quota: keep the active and rotate to nothing.
	assert.equal(pickKey([empty], "a", 15, now), undefined);
	assert.equal(pickKey([key("x", null)], "", 15, now), undefined);
});

it("never chooses a key whose usage is unknown", () => {
	const now = utc("2026-12-27T12:00:00Z");
	const known = key("a", usages(90, 90, 90), 13); // 10 left, still usable
	const unknown = key("b", null);
	assert.equal(bestKey([unknown, known], 15, now), "a");
	assert.deepEqual(pickKey([unknown, known], "", 15, now), { id: "a", why: "first" });
	assert.equal(bestKey([unknown], 15, now), undefined);
	assert.equal(pickKey([unknown], "", 15, now), undefined);
});

it("does not switch back after a switch: the new active stays until it nears a limit", () => {
	const now = utc("2026-12-27T12:00:00Z");
	// a was switched away from when it neared a limit; b took over and is healthy.
	const a = key("a", usages(0, 0, 50), 13); // recovered or renewed: ranks first now
	const b = key("b", usages(30, 30, 60), 19); // healthy, headroom 40
	assert.equal(pickKey([a, b], "b", 15, now), undefined, "no switch back on rank alone");
	// Only b nearing a limit moves the pool again — and then a is the first candidate in order.
	const bNear = key("b", usages(30, 30, 60), 19);
	bNear.usage = usages(90, 30, 60); // headroom 10
	assert.deepEqual(pickKey([a, bNear], "b", 15, now), { id: "a", why: "near-limit" });
});

it("bestKey ranks above-threshold keys first for a forced rotation, else any usable key", () => {
	const now = utc("2026-12-27T12:00:00Z");
	const soon = key("b", usages(50, 50, 50), 28);
	const later = key("c", usages(0, 10, 10), 20);
	assert.equal(bestKey([later, soon], 15, now), "b");
	// Both under the threshold: the first usable in order still is chosen for "Rotate to best".
	const nearSoon = key("nearSoon", usages(90, 90, 90), 28); // headroom 10
	const nearLater = key("nearLater", usages(80, 80, 80), 20); // headroom 20
	assert.equal(bestKey([nearLater, nearSoon], 15, now), "nearLater", "above threshold first");
	assert.equal(
		bestKey([nearSoon, key("empty", usages(100, 0, 0), 13)], 15, now),
		"nearSoon",
		"usable before exhausted",
	);
});

it("holds a manual key choice until its hold passes, or its key leaves the pool", () => {
	const now = utc("2026-12-27T12:00:00Z");
	const a = key("a", usages(0, 0, 0), 13);
	const b = key("b", usages(0, 0, 0), 19);
	assert.equal(manualKeyOf([a, b], "", now + 1000, now), undefined, "no manual choice");
	assert.equal(manualKeyOf([a, b], "b", now + 1000, now)?.id, "b");
	assert.equal(manualKeyOf([a, b], "b", now, now), undefined, "the hold ends at its time");
	assert.equal(manualKeyOf([a, b], "gone", now + 1000, now), undefined, "a key no longer in the pool");
});

it("gives a lone key a full-month period from its renewal day to its next renewal", () => {
	const single = key("a", null, 13);
	const cycle = keyCycle(single, [single], utc("2026-12-27T12:00:00Z"));
	assert.ok(cycle);
	assert.equal(cycle.start, utc("2026-12-13T00:00:00Z"));
	assert.equal(cycle.end, utc("2027-01-13T00:00:00Z"));
	assert.equal(cycle.totalDays, 31);
	assert.equal(cycle.resting, false);
	assert.ok(Math.abs(cycle.remainingDays - 16.5) < 1e-9);
	assert.ok(Math.abs(cycle.elapsed - 14.5 / 31) < 1e-9);
	assert.ok(Math.abs(cycle.remaining - 16.5 / 31) < 1e-9);
});

it("ends a key's period at the next key's renewal day when the pool's keys renew on different days", () => {
	const a = key("a", null, 3);
	const b = key("b", null, 13);
	const c = key("c", null, 19);
	const keys = [a, b, c];
	const now = utc("2026-12-27T12:00:00Z");
	// The 19th renewer is in its turn: the 19th to the 3rd, six days left of fifteen.
	const turn = keyCycle(c, keys, now);
	assert.ok(turn);
	assert.equal(turn.start, utc("2026-12-19T00:00:00Z"));
	assert.equal(turn.end, utc("2027-01-03T00:00:00Z"));
	assert.equal(turn.totalDays, 15);
	assert.equal(turn.resting, false);
	assert.ok(Math.abs(turn.remainingDays - 6.5) < 1e-9);
	// The 13th renewer's turn ended on the 19th: it rests until its own next renewal.
	const rest = keyCycle(b, keys, now);
	assert.ok(rest);
	assert.equal(rest.start, utc("2026-12-13T00:00:00Z"));
	assert.equal(rest.end, utc("2026-12-19T00:00:00Z"));
	assert.equal(rest.resting, true);
	assert.equal(rest.remaining, 0);
	assert.equal(rest.remainingDays, 0);
	assert.equal(rest.elapsed, 1);
	// Its own month runs the 13th to the 13th: the days left in it fill the bar while it rests.
	assert.equal(rest.ownTotalDays, 31);
	assert.ok(Math.abs(rest.ownRemainingDays - 16.5) < 1e-9);
	assert.ok(Math.abs(rest.ownRemaining - 16.5 / 31) < 1e-9);
	// The 3rd renewer's month runs from the 3rd to the 13th.
	const early = keyCycle(a, keys, utc("2026-12-05T00:00:00Z"));
	assert.ok(early);
	assert.equal(early.start, utc("2026-12-03T00:00:00Z"));
	assert.equal(early.end, utc("2026-12-13T00:00:00Z"));
	assert.ok(Math.abs(early.elapsed - 0.2) < 1e-9);
});

it("clamps a renewal day past a short month's end and has no cycle without a renewal day", () => {
	const thirtyFirst = key("a", null, 31);
	const cycle = keyCycle(thirtyFirst, [thirtyFirst], utc("2027-02-15T00:00:00Z"));
	assert.ok(cycle);
	assert.equal(cycle.start, utc("2027-01-31T00:00:00Z"));
	assert.equal(cycle.end, utc("2027-02-28T00:00:00Z"));
	assert.equal(cycle.totalDays, 28);
	assert.equal(keyCycle(key("b", null, 0), [key("b", null, 0)], utc("2027-02-15T00:00:00Z")), null);
});

it("flags a quota burning too fast against its period, in the Hermes usage widgets' thresholds", () => {
	// Half a period elapsed: 10pp ahead is "!", 15pp "!!", 30pp "!!!"; on pace is quiet.
	assert.equal(paceWarning(50, 0.5).level, "");
	assert.equal(paceWarning(55, 0.5).level, "!");
	assert.equal(paceWarning(62, 0.5).level, "!!");
	assert.equal(paceWarning(80, 0.5).level, "!!!");
	// Under pace is quiet; 90% used with more than a quarter left is "!!!".
	assert.equal(paceWarning(30, 0.5).level, "");
	assert.equal(paceWarning(90, 0.6).level, "!!!");
	// In the first tenth of a period, use alone decides.
	assert.equal(paceWarning(16, 0.05).level, "!");
	assert.equal(paceWarning(30, 0.05).level, "!!");
	assert.equal(paceWarning(45, 0.05).level, "!!!");
	assert.equal(paceWarning(10, 0.05).level, "");
	// A nearly full key has no pace warning; neither has an unknown elapsed part.
	assert.equal(paceWarning(99.5, 0.5).level, "");
	assert.equal(paceWarning(Number.NaN, 0.5).level, "");
});

it("measures a key's pace on its monthly use against its own period, never while resting or unknown", () => {
	const a = key("a", { rolling: used(0), weekly: used(0), monthly: used(60) }, 19);
	const b = key("b", { rolling: used(0), weekly: used(0), monthly: used(20) }, 3);
	const keys = [a, b];
	// Dec 24: the 19th renewer's turn is 5 of 15 days in (a third), 60% used: far over pace.
	const inTurn = keyPace(a, keys, utc("2026-12-24T00:00:00Z"));
	assert.ok(inTurn);
	assert.equal(inTurn.level, "!!!");
	// The 3rd renewer rests during the 19th's turn: no pace.
	assert.equal(keyPace(b, keys, utc("2026-12-24T00:00:00Z")), null);
	// No usage at all: no pace.
	assert.equal(keyPace(key("c", null, 19), [key("c", null, 19)], utc("2026-12-24T00:00:00Z")), null);
	assert.ok(utc("2026-12-24T00:00:00Z") - utc("2026-12-19T00:00:00Z") === 5 * DAY);
});
