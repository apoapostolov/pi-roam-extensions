// OpenCode Go's usage answer and the pool's choice of key, pure: parsing the payload, a window's remaining quota, a
// key's headroom, and which key the pool should use (or keep) now.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { KeyInfo, KeyUsage, WindowUse } from "../contract.ts";
import { bestKey, headroom, keyCycle, keyPace, paceWarning, parseUsage, pickKey, remaining } from "../quota.ts";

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

it("chooses the key with the most headroom when none is active or the active one is unavailable", () => {
	const a = key("a", { rolling: used(0), weekly: used(0), monthly: used(10) }); // 90
	const b = key("b", { rolling: used(4), weekly: used(33), monthly: used(68) }); // 32
	const c = key("c", null);
	assert.deepEqual(pickKey([a, b, c], "", 15), { id: "a", why: "first" });
	assert.deepEqual(pickKey([a, b, c], "c", 15), { id: "a", why: "first" });
});

it("keeps the active key while it has headroom and no other key beats it enough", () => {
	const active = key("a", { rolling: used(40), weekly: used(40), monthly: used(40) }); // 60
	const other = key("b", { rolling: used(30), weekly: used(30), monthly: used(30) }); // 70 (10 less)
	// 70 is not 10 points above 60? it is: at the margin a switch is due only from 10 above. Equal headroom stays.
	const same = key("c", { rolling: used(40), weekly: used(40), monthly: used(40) });
	assert.equal(pickKey([active, same], "a", 15), undefined);
	assert.deepEqual(pickKey([active, other], "a", 15), { id: "b", why: "better" });
	const close = key("d", { rolling: used(35), weekly: used(35), monthly: used(35) }); // 65, only 5 above
	assert.equal(pickKey([active, close], "a", 15), undefined);
});

it("rotates away when the active key's headroom is at or below the threshold, to the best key", () => {
	const active = key("a", { rolling: used(10), weekly: used(90), monthly: used(10) }); // 10 left (weekly)
	const best = key("b", { rolling: used(10), weekly: used(20), monthly: used(10) }); // 80 left
	const worse = key("c", { rolling: used(50), weekly: used(50), monthly: used(50) }); // 50 left
	assert.deepEqual(pickKey([active, best, worse], "a", 15), { id: "b", why: "near-limit" });
	assert.deepEqual(pickKey([active, best, worse], "a", 10), { id: "b", why: "near-limit" });
});

it("keeps the active key when it is itself the best, even below the threshold", () => {
	const active = key("a", { rolling: used(10), weekly: used(95), monthly: used(10) }); // 5 left
	const worse = key("b", { rolling: used(10), weekly: used(98), monthly: used(10) }); // 2 left
	assert.equal(pickKey([active, worse], "a", 15), undefined);
	assert.equal(bestKey([active, worse]), "a");
});

it("never chooses a key whose usage is unknown", () => {
	const known = key("a", { rolling: used(90), weekly: used(90), monthly: used(90) }); // 10 left, still usable
	const unknown = key("b", null);
	assert.equal(bestKey([unknown, known]), "a");
	assert.deepEqual(pickKey([unknown, known], "", 15), { id: "a", why: "first" });
	assert.equal(bestKey([unknown]), undefined);
	assert.equal(pickKey([unknown], "", 15), undefined);
});

const DAY = 86_400_000;
const utc = (iso: string): number => Date.parse(iso);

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
