// What the context popover's idle-compact section says, from the stored status: each status kind, the minutes until
// the timer, the signed money and the no-compactions case.

import assert from "node:assert/strict";
import { it } from "node:test";
import { emptyIdleCompactState, type IdleCompactState } from "../contract.ts";
import { formatUsd, idleStatusView, minutesUntil, parseAutoCompactPercent, savedUsdText } from "../ui-status.ts";

function state(patch: Partial<IdleCompactState> = {}): IdleCompactState {
	return { ...emptyIdleCompactState(), ...patch };
}

it("shows compacting while a compaction runs or an idle one is pending", () => {
	assert.deepEqual(idleStatusView(state(), 1000, true), { kind: "compacting" });
	assert.deepEqual(idleStatusView(state({ pendingTaskId: 7 }), 1000, false), { kind: "compacting" });
});

it("shows an armed timer with the minutes left", () => {
	const info = state({ timerTaskId: 5, deadline: 1000 + 5 * 60_000 + 20_000 });
	assert.deepEqual(idleStatusView(info, 1000, false), { kind: "armed", minutes: 5 });
	assert.deepEqual(idleStatusView(info, 1000 + 600_000, false), { kind: "waiting" });
	assert.equal(minutesUntil(1000 + 20_000, 1000), 1);
});

it("maps every idle skip reason to its status", () => {
	const cases: readonly [string, string][] = [
		["below-gate", "below-gate"],
		["cache-cold", "cache-cold"],
		["busy", "waiting"],
		["superseded", "waiting"],
		["nothing-to-compact", "nothing"],
		["compaction-failed", "failed"],
		["compaction-aborted", "aborted"],
		["disabled", "disabled"],
		["not-top-level", "subagent"],
		["no-window", "unavailable"],
		["no-capture", "not-armed"],
		["", "not-armed"],
	];
	for (const [reason, kind] of cases) {
		const view = idleStatusView(state({ lastSkipReason: reason }), 1000, false);
		assert.equal(view?.kind, kind, reason);
	}
	assert.equal(idleStatusView(undefined, 1000, false), undefined);
});

it("prints signed dollars and the saved row value", () => {
	assert.equal(formatUsd(0.42), "+$0.42");
	assert.equal(formatUsd(-0.01), "-$0.01");
	assert.equal(formatUsd(0), "+$0.00");
	assert.equal(formatUsd(0.00346), "+$0.0035");
	assert.equal(savedUsdText(state({ compactions: 2, savedUsd: 0.42 })), "+$0.42");
	assert.equal(savedUsdText(state()), undefined);
	assert.equal(savedUsdText(undefined), undefined);
});

it("accepts a whole auto-compact percentage within 10–95, with or without a percent sign", () => {
	assert.equal(parseAutoCompactPercent("60"), 60);
	assert.equal(parseAutoCompactPercent(" 75% "), 75);
	assert.equal(parseAutoCompactPercent("10"), 10);
	assert.equal(parseAutoCompactPercent("95"), 95);
	assert.equal(parseAutoCompactPercent("9"), undefined);
	assert.equal(parseAutoCompactPercent("96"), undefined);
	assert.equal(parseAutoCompactPercent("60.5"), undefined);
	assert.equal(parseAutoCompactPercent("abc"), undefined);
	assert.equal(parseAutoCompactPercent(""), undefined);
});
