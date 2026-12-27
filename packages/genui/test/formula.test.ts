// Calculator formulas: arithmetic, input names, comparisons, guarded if() and the loan and savings helpers.

import assert from "node:assert/strict";
import { it } from "node:test";
import { balance, emi, evaluateFormula, namesIn, parseFormula, sip } from "../formula.ts";

const values = new Map([
	["p", 40000],
	["r", 6.5],
	["n", 10],
	["q", 0],
]);

it("works out arithmetic with precedence and parentheses", () => {
	assert.equal(evaluateFormula("1 + 2 * 3", values), 7);
	assert.equal(evaluateFormula("(1 + 2) * 3", values), 9);
	assert.equal(evaluateFormula("2 ^ 3 ^ 2", new Map()), 512);
	assert.equal(evaluateFormula("-2 ^ 2", new Map()), -4);
	assert.equal(evaluateFormula("p / 2", values), 20000);
});

it("answers null for what cannot be worked out", () => {
	assert.equal(evaluateFormula("1 +", values), null);
	assert.equal(evaluateFormula("unknown * 2", values), null);
	assert.equal(evaluateFormula("p / q", values), null);
	assert.equal(evaluateFormula("p / n", values), 4000);
});

it("gives comparisons 1 or 0 and guards the branch not taken in if()", () => {
	assert.equal(evaluateFormula("p > 1000", values), 1);
	assert.equal(evaluateFormula("p < 1000", values), 0);
	assert.equal(evaluateFormula("if(q == 0, 0, p / q)", values), 0);
});

it("names the inputs a formula uses and refuses a broken one", () => {
	assert.deepEqual(namesIn(parseFormula("emi(p, r, n) - p")).sort(), ["n", "p", "r"]);
	assert.throws(() => parseFormula("a.b"));
	assert.throws(() => parseFormula("nope(1)"));
});

it("works out the loan helpers", () => {
	const monthly = emi(40000, 6.5, 10);
	assert.ok(Math.abs(monthly - 454.19) < 0.02, String(monthly));
	const computed = evaluateFormula("emi(p, r, n)", values);
	assert.ok(computed !== null && Math.abs(computed - monthly) < 1e-9);
	assert.ok(balance(40000, 6.5, 10, 5) > 1000);
	assert.equal(balance(40000, 6.5, 10, 10), 0);
	assert.ok(sip(1000, 12, 10) > 230000);
	assert.equal(evaluateFormula("pct(25, 200)", values), 12.5);
});
