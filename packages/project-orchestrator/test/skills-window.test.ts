// The Skills tab's windowing arithmetic: a bounded slice around the viewport with overscan, clamped at the ends,
// with the spacer height for the full list. The end-to-end test renders a thousand skills through it.
import assert from "node:assert/strict";
import { it } from "node:test";
import { SKILL_OVERSCAN, SKILL_ROW_HEIGHT, skillWindow } from "../src/panel/skills-window.ts";

it("renders nothing for an empty list", () => {
	assert.deepEqual(skillWindow({ count: 0, scrollTop: 100, viewportHeight: 400 }), {
		start: 0,
		end: 0,
		offset: 0,
		totalHeight: 0,
		rendered: 0,
	});
});

it("takes the visible rows plus overscan at the top, middle and end of a thousand-row list", () => {
	const base = { count: 1000, viewportHeight: SKILL_ROW_HEIGHT * 10 };
	const top = skillWindow({ ...base, scrollTop: 0 });
	assert.equal(top.start, 0);
	assert.equal(top.end, 10 + SKILL_OVERSCAN);
	assert.equal(top.offset, 0);
	assert.equal(top.totalHeight, 1000 * SKILL_ROW_HEIGHT);
	assert.equal(top.rendered, 10 + SKILL_OVERSCAN);

	const middle = skillWindow({ ...base, scrollTop: SKILL_ROW_HEIGHT * 500 });
	assert.equal(middle.start, 500 - SKILL_OVERSCAN);
	assert.equal(middle.end, 510 + SKILL_OVERSCAN);
	assert.equal(middle.offset, middle.start * SKILL_ROW_HEIGHT);
	assert.ok(middle.rendered <= 10 + 2 * SKILL_OVERSCAN, "bounded slice");

	const bottom = skillWindow({ ...base, scrollTop: SKILL_ROW_HEIGHT * 990 });
	assert.equal(bottom.end, 1000);
	assert.equal(bottom.start, 990 - SKILL_OVERSCAN);
});

it("clamps scroll past the end, fractional offsets, tiny/viewportless and invalid inputs", () => {
	const atEnd = skillWindow({ count: 1000, scrollTop: 1e12, viewportHeight: 0 });
	assert.equal(atEnd.end, 1000);
	assert.ok(atEnd.start < 1000);
	assert.ok(atEnd.rendered <= SKILL_OVERSCAN);
	const fractional = skillWindow({
		count: 100,
		scrollTop: SKILL_ROW_HEIGHT * 10.9,
		viewportHeight: SKILL_ROW_HEIGHT * 2,
	});
	assert.equal(fractional.start, 10 - SKILL_OVERSCAN);
	assert.equal(fractional.end, 13 + SKILL_OVERSCAN);
	const small = skillWindow({ count: 3, scrollTop: 0, viewportHeight: 1000 });
	assert.deepEqual(
		{ start: small.start, end: small.end, rendered: small.rendered },
		{ start: 0, end: 3, rendered: 3 },
		"no more rows than the list has",
	);
	const invalid = skillWindow({
		count: Number.NaN,
		scrollTop: Number.NaN,
		viewportHeight: -50,
	});
	assert.equal(invalid.rendered, 0);
	const zeroRow = skillWindow({ count: 5, scrollTop: 0, viewportHeight: 100, rowHeight: 0 });
	assert.equal(zeroRow.totalHeight, 5 * SKILL_ROW_HEIGHT, "a non-positive row height falls back to the default");
	const noOverscan = skillWindow({
		count: 100,
		scrollTop: SKILL_ROW_HEIGHT * 20,
		viewportHeight: SKILL_ROW_HEIGHT * 4,
		overscan: -3,
	});
	assert.deepEqual(
		{ start: noOverscan.start, end: noOverscan.end },
		{ start: 20, end: 24 },
		"negative overscan is zero",
	);
});
