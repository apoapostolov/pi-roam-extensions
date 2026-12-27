// Calculator formulas, read by hand (no library, no eval): numbers, input ids, + - * / ^, parentheses, comparisons
// (< <= > >= == !=, giving 1 or 0) and a fixed list of helpers. Nothing else: no property access, no strings, no
// assignment, no function definitions. A name is looked up only among the calculator's input values, so "constructor"
// or "__proto__" are just unknown names.

type Node =
	| { kind: "number"; value: number }
	| { kind: "name"; name: string }
	| { kind: "negate"; arg: Node }
	| { kind: "binary"; op: string; left: Node; right: Node }
	| { kind: "call"; fn: string; args: Node[] };

const MAX_LENGTH = 300;
const MAX_DEPTH = 30;

/** How many arguments each helper takes: [fewest, most]. */
const HELPERS: Record<string, [number, number]> = {
	min: [1, 10],
	max: [1, 10],
	round: [1, 2],
	abs: [1, 1],
	if: [3, 3],
	emi: [3, 3],
	sip: [3, 3],
	pct: [2, 2],
	prepay_years: [4, 4],
	prepay_interest: [4, 4],
	balance: [4, 4],
	principal_paid: [4, 4],
	interest_paid: [4, 4],
	sip_value: [3, 3],
};

/** Whether a name is one of the helpers (so it can't be an input's id). */
export function isHelper(name: string): boolean {
	return Object.hasOwn(HELPERS, name);
}

const TOKEN = /\s*(?:((?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)|([A-Za-z_][A-Za-z0-9_]*)|(<=|>=|==|!=|[-+*/^(),<>]))/iy;

function tokenize(text: string): string[] {
	if (text.length > MAX_LENGTH) throw new Error("formula too long");
	const tokens: string[] = [];
	TOKEN.lastIndex = 0;
	while (TOKEN.lastIndex < text.length) {
		const from = TOKEN.lastIndex;
		if (/^\s*$/.test(text.slice(from))) break;
		const m = TOKEN.exec(text);
		if (!m) throw new Error(`can't read "${text.slice(from).trim().slice(0, 12)}"`);
		tokens.push(m[1] ?? m[2] ?? m[3] ?? "");
	}
	return tokens;
}

/** A formula's text → its tree; throws with a reason when it isn't one. */
export function parseFormula(text: string): Node {
	const tokens = tokenize(text);
	let at = 0;
	let depth = 0;
	const peek = () => tokens[at];
	const take = (want?: string) => {
		const t = tokens[at];
		if (want !== undefined && t !== want) throw new Error(`expected ${want}`);
		at += 1;
		return t;
	};
	const deeper = () => {
		depth += 1;
		if (depth > MAX_DEPTH) throw new Error("formula nests too deep");
	};

	function comparison(): Node {
		const left = sum();
		if (["<", "<=", ">", ">=", "==", "!="].includes(peek() ?? "")) {
			return { kind: "binary", op: take() ?? "", left, right: sum() };
		}
		return left;
	}
	function sum(): Node {
		let left = product();
		while (peek() === "+" || peek() === "-") left = { kind: "binary", op: take() ?? "", left, right: product() };
		return left;
	}
	function product(): Node {
		let left = unary();
		while (peek() === "*" || peek() === "/") left = { kind: "binary", op: take() ?? "", left, right: unary() };
		return left;
	}
	function unary(): Node {
		deeper();
		let node: Node;
		if (peek() === "-") {
			take();
			node = { kind: "negate", arg: unary() };
		} else if (peek() === "+") {
			take();
			node = unary();
		} else node = power();
		depth -= 1;
		return node;
	}
	function power(): Node {
		const base = primary();
		if (peek() === "^") {
			take();
			return { kind: "binary", op: "^", left: base, right: unary() };
		}
		return base;
	}
	function primary(): Node {
		const t = take();
		if (t === undefined) throw new Error("formula ends too soon");
		if (/^[\d.]/.test(t)) return { kind: "number", value: Number(t) };
		if (t === "(") {
			const inside = comparison();
			take(")");
			return inside;
		}
		if (!/^[A-Za-z_]/.test(t)) throw new Error(`unexpected "${t}"`);
		if (peek() !== "(") return { kind: "name", name: t };
		if (!isHelper(t)) throw new Error(`unknown helper ${t}()`);
		take("(");
		const args = [comparison()];
		while (peek() === ",") {
			take();
			args.push(comparison());
		}
		take(")");
		const [fewest, most] = HELPERS[t] ?? [0, 99];
		if (args.length < fewest || args.length > most) {
			throw new Error(`${t}() takes ${fewest === most ? fewest : `${fewest}-${most}`} values`);
		}
		return { kind: "call", fn: t, args };
	}

	const tree = comparison();
	if (at < tokens.length) throw new Error(`unexpected "${tokens[at]}"`);
	return tree;
}

/** The input names a formula uses. */
export function namesIn(node: Node, found = new Set<string>()): string[] {
	if (node.kind === "name") found.add(node.name);
	if (node.kind === "negate") namesIn(node.arg, found);
	if (node.kind === "binary") {
		namesIn(node.left, found);
		namesIn(node.right, found);
	}
	if (node.kind === "call") for (const arg of node.args) namesIn(arg, found);
	return [...found];
}

/** How much work an evaluation may do: each step of the formula and each month a loan helper walks through spends 1. */
export type Budget = { left: number };

export function newBudget(operations: number): Budget {
	return { left: operations };
}

function spend(budget: Budget | undefined, n = 1): void {
	if (!budget) return;
	budget.left -= n;
	if (budget.left < 0) throw new Error("too much work");
}

/** A formula's value with these inputs, or null when it can't be worked out (bad syntax, unknown name, /0, not finite). */
export function evaluateFormula(
	formula: string | Node,
	values: ReadonlyMap<string, number>,
	budget?: Budget,
): number | null {
	try {
		const tree = typeof formula === "string" ? parseFormula(formula) : formula;
		const result = evaluateNode(tree, values, budget);
		if (!Number.isFinite(result)) return null;
		return result;
	} catch {
		return null;
	}
}

function evaluateNode(node: Node, values: ReadonlyMap<string, number>, budget?: Budget): number {
	spend(budget);
	const of = (n: Node) => evaluateNode(n, values, budget);
	switch (node.kind) {
		case "number":
			return node.value;
		case "name": {
			const v = values.get(node.name);
			if (v === undefined) throw new Error(`unknown name ${node.name}`);
			return v;
		}
		case "negate":
			return -of(node.arg);
		case "binary":
			return binary(node.op, of(node.left), of(node.right));
		case "call": {
			if (node.fn === "if")
				return of(node.args[0] ?? { kind: "number", value: 0 }) !== 0
					? of(node.args[1] ?? { kind: "number", value: 0 })
					: of(node.args[2] ?? { kind: "number", value: 0 });
			return helper(node.fn, node.args.map(of), budget);
		}
		default:
			throw new Error("bad formula");
	}
}

function binary(op: string, a: number, b: number): number {
	if (op === "+") return a + b;
	if (op === "-") return a - b;
	if (op === "*") return a * b;
	if (op === "/") return divide(a, b);
	if (op === "^") return a ** b;
	const comparisons: Record<string, boolean> = {
		"<": a < b,
		"<=": a <= b,
		">": a > b,
		">=": a >= b,
		"==": a === b,
		"!=": a !== b,
	};
	return comparisons[op] === true ? 1 : 0;
}

function divide(a: number, b: number): number {
	if (b === 0) throw new Error("division by zero");
	return a / b;
}

function helper(fn: string, args: number[], budget?: Budget): number {
	switch (fn) {
		case "min":
			return Math.min(...args);
		case "max":
			return Math.max(...args);
		case "abs":
			return Math.abs(args[0] ?? 0);
		case "round":
			return roundTo(args[0] ?? 0, args[1] ?? 0);
		case "pct":
			return divide(args[0] ?? 0, args[1] ?? 1) * 100;
		case "emi":
			return emi(args[0] ?? 0, args[1] ?? 0, args[2] ?? 0);
		case "sip":
		case "sip_value":
			return sip(args[0] ?? 0, args[1] ?? 0, args[2] ?? 0);
		case "prepay_years":
			return prepay(args[0] ?? 0, args[1] ?? 0, args[2] ?? 0, args[3] ?? 0, budget).months / 12;
		case "prepay_interest":
			return prepay(args[0] ?? 0, args[1] ?? 0, args[2] ?? 0, args[3] ?? 0, budget).interest;
		case "balance":
			return balance(args[0] ?? 0, args[1] ?? 0, args[2] ?? 0, args[3] ?? 0);
		case "principal_paid":
			return principalPaid(args[0] ?? 0, args[1] ?? 0, args[2] ?? 0, args[3] ?? 0);
		case "interest_paid":
			return interestPaid(args[0] ?? 0, args[1] ?? 0, args[2] ?? 0, args[3] ?? 0);
		default:
			throw new Error(`unknown helper ${fn}()`);
	}
}

function roundTo(x: number, digits: number): number {
	const scale = 10 ** Math.round(digits);
	return Math.round(x * scale) / scale;
}

export const MAX_YEARS = 100;

function termMonths(years: number): number {
	if (!(years <= MAX_YEARS)) throw new Error(`a loan term is at most ${MAX_YEARS} years`);
	return years * 12;
}

/** The monthly payment on a loan repaid in equal instalments (reducing balance). */
export function emi(principal: number, ratePct: number, years: number): number {
	const months = termMonths(years);
	if (months <= 0) throw new Error("emi needs a term");
	const r = ratePct / 12 / 100;
	if (r === 0) return principal / months;
	const growth = (1 + r) ** months;
	return (principal * r * growth) / (growth - 1);
}

/** What a monthly SIP is worth at the end (each payment made at the start of its month). */
export function sip(monthly: number, ratePct: number, years: number): number {
	const months = years * 12;
	const i = ratePct / 12 / 100;
	if (i === 0) return monthly * months;
	return ((monthly * ((1 + i) ** months - 1)) / i) * (1 + i);
}

/** What is still owed on a loan after `afterYears` of EMIs. */
export function balance(principal: number, ratePct: number, years: number, afterYears: number): number {
	const months = termMonths(years);
	if (months <= 0) throw new Error("balance needs a term");
	const paid = afterYears * 12;
	if (paid <= 0) return principal;
	if (paid >= months) return 0;
	const r = ratePct / 12 / 100;
	if (r === 0) return principal * (1 - paid / months);
	const growth = (1 + r) ** paid;
	return Math.max(0, principal * growth - (emi(principal, ratePct, years) * (growth - 1)) / r);
}

export function principalPaid(principal: number, ratePct: number, years: number, afterYears: number): number {
	return principal - balance(principal, ratePct, years, afterYears);
}

export function interestPaid(principal: number, ratePct: number, years: number, afterYears: number): number {
	const monthsPaid = Math.min(Math.max(afterYears * 12, 0), years * 12);
	return emi(principal, ratePct, years) * monthsPaid - principalPaid(principal, ratePct, years, afterYears);
}

/** Paying a loan off early with a lump sum once a year: the months it takes and the total interest paid. */
export function prepay(
	principal: number,
	ratePct: number,
	years: number,
	yearlyExtra: number,
	budget?: Budget,
): { months: number; interest: number } {
	if (yearlyExtra < 0) throw new Error("the yearly extra can't be negative");
	const monthly = emi(principal, ratePct, years);
	const r = ratePct / 12 / 100;
	const lastMonth = Math.ceil(termMonths(years));
	let owed = principal;
	let interest = 0;
	let months = 0;
	while (owed > 0.005 && months < lastMonth) {
		spend(budget);
		months += 1;
		const thisMonth = owed * r;
		interest += thisMonth;
		owed = Math.max(0, owed + thisMonth - monthly);
		if (months % 12 === 0) owed = Math.max(0, owed - yearlyExtra);
	}
	return { months, interest };
}
