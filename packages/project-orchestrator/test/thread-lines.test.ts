// Regression: the thread-lines wrappers must not remount Sent/SubagentsBar on every
// registry publish. An unstable wrapper identity + a mount-time layout-effect setState
// in Sent caused React #185 / CPU spikes when workers woke or were created.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";

const source = readFileSync(new URL("../src/chat/thread-lines.tsx", import.meta.url), "utf8");

it("uses stable wrapper component identities (no inline componentOf wrappers)", () => {
	// The wrappers passed to componentOf must be stable module-level components, not
	// inline arrow functions created inside the effect. Inline arrows remount Sent on
	// every publish, and Sent's mount layout effect calls setSession.
	assert.doesNotMatch(
		source,
		/componentOf\(SenderLine,\s*\(props/,
		"SenderLine wrapper must be a stable module-level component, not an inline arrow",
	);
	assert.doesNotMatch(
		source,
		/componentOf\(\s*SubagentsBar,\s*\(props/,
		"SubagentsBar wrapper must be a stable module-level component, not an inline arrow",
	);
});

it("does not call setSession unconditionally on mount for every sender line", () => {
	// Sent renders for every non-reader sender line. It must not do a mount-time
	// setState for sender lines that can never be a project thread report.
	// The session lookup should be gated to subagent outcomes (the only case drawn here).
	const sent = source.slice(source.indexOf("function Sent("), source.indexOf("/** A thread's line"));
	assert.match(sent, /needsSession/, "Sent should gate session lookup to subagent reports");
	// No unconditional setSession(view...) directly; guard same value to avoid loops.
	assert.match(
		sent,
		/prev\s*===\s*next|Object\.is\(prev,\s*next\)/,
		"Sent must not call setSession when the value is unchanged",
	);
});
