// The widget block's expressions: JSON trees of literals, references ({ get: "state.x" }) and operators
// ({ op: "add", args: [...] }): the same shape hermes-genui's widget uses, read and evaluated without eval or markup.

export type WidgetExpr =
	| null
	| boolean
	| number
	| string
	| { readonly get: string }
	| { readonly op: WidgetOp; readonly args: readonly WidgetExpr[] };
export type WidgetOp = "add" | "sub" | "mul" | "div" | "eq" | "lt" | "lte" | "and" | "or" | "not" | "if";

export const WIDGET_ARITY: Readonly<Record<WidgetOp, number>> = {
	add: 2,
	sub: 2,
	mul: 2,
	div: 2,
	eq: 2,
	lt: 2,
	lte: 2,
	and: 2,
	or: 2,
	not: 1,
	if: 3,
};

/** A name a reference may use: a letter, then letters, digits, underscore or dash, at most 64. */
const NAME = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;

/** What expressions read: the widget's data, state values, computed values and (in a repeat) the item. */
export type WidgetScope = {
	readonly data: Record<string, unknown>;
	readonly state: Readonly<Record<string, number | string | boolean>>;
	readonly computed: Readonly<Record<string, unknown>>;
	readonly item: Record<string, unknown> | null;
};

export type WidgetResult = { readonly value: unknown; readonly error: string | null };

const ok = (value: unknown): WidgetResult => ({ value, error: null });
const fail = (error: string): WidgetResult => ({ value: undefined, error });

/** Checks an expression's shape (depth at most 6); answers why it is wrong, or null when it is fine. */
export function checkWidgetExpr(expr: unknown, depth = 0): string | null {
	if (depth > 6) return "expression is nested too deep";
	if (expr === null || typeof expr === "boolean" || typeof expr === "number") return null;
	if (typeof expr === "string") return expr.length <= 200 ? null : "expression string is too long";
	if (typeof expr !== "object" || Array.isArray(expr)) return "an expression is a literal, { get } or { op, args }";
	const one = expr as Record<string, unknown>;
	if ("get" in one) {
		return typeof one.get === "string" && one.get.length <= 64 && one.get !== ""
			? null
			: "get needs a reference name";
	}
	const op = one.op;
	if (typeof op !== "string" || !(op in WIDGET_ARITY)) return "unknown operator";
	const args = one.args;
	if (!Array.isArray(args) || args.length !== WIDGET_ARITY[op as WidgetOp]) return "wrong number of arguments";
	for (const arg of args) {
		const why = checkWidgetExpr(arg, depth + 1);
		if (why !== null) return why;
	}
	return null;
}

/** Every reference an expression reads. */
export function widgetRefs(expr: unknown, found: string[] = []): string[] {
	if (expr === null || typeof expr !== "object") return found;
	const one = expr as { get?: unknown; args?: unknown };
	if (typeof one.get === "string") found.push(one.get);
	if (Array.isArray(one.args)) for (const arg of one.args) widgetRefs(arg, found);
	return found;
}

/** Whether a reference name is well shaped: dotted names of these words. */
export function widgetRefName(name: string): boolean {
	const parts = name.split(".");
	return parts.length <= 3 && parts.every((part) => NAME.test(part));
}

/** Evaluates an expression in a scope; an unknown name or a bad operand answers an error instead of throwing. */
export function evalWidgetExpr(expr: unknown, scope: WidgetScope, depth = 0): WidgetResult {
	if (depth > 32) return fail("too deep");
	if (expr === null || typeof expr === "boolean" || typeof expr === "number" || typeof expr === "string")
		return ok(expr);
	if (typeof expr !== "object" || Array.isArray(expr)) return fail("not an expression");
	const one = expr as { get?: unknown; op?: unknown; args?: unknown };
	if (typeof one.get === "string") return resolveRef(one.get, scope);
	const op = one.op;
	const args = Array.isArray(one.args) ? one.args : [];
	const of = (i: number) => evalWidgetExpr(args[i], scope, depth + 1);
	const num = (i: number): number | WidgetResult => {
		const r = of(i);
		return r.error !== null ? r : typeof r.value === "number" ? r.value : fail("number expected");
	};
	const isErr = (v: number | WidgetResult): v is WidgetResult => typeof v === "object" && v !== null;
	switch (op) {
		case "add":
		case "sub":
		case "mul":
		case "div": {
			const a = num(0);
			if (isErr(a)) return a;
			const b = num(1);
			if (isErr(b)) return b;
			if (op === "div" && b === 0) return fail("divided by zero");
			return ok(op === "add" ? a + b : op === "sub" ? a - b : op === "mul" ? a * b : a / b);
		}
		case "eq": {
			const a = of(0);
			if (a.error !== null) return a;
			const b = of(1);
			if (b.error !== null) return b;
			return ok(a.value === b.value);
		}
		case "lt":
		case "lte": {
			const a = of(0);
			if (a.error !== null) return a;
			const b = of(1);
			if (b.error !== null) return b;
			const sameNumber = typeof a.value === "number" && typeof b.value === "number";
			const sameText = typeof a.value === "string" && typeof b.value === "string";
			if (!sameNumber && !sameText) return fail("number or text expected");
			const less = (a.value as number) < (b.value as number);
			return ok(op === "lt" ? less : less || a.value === b.value);
		}
		case "and":
		case "or": {
			const a = of(0);
			if (a.error !== null) return a;
			if (typeof a.value !== "boolean") return fail("true or false expected");
			const b = of(1);
			if (b.error !== null) return b;
			if (typeof b.value !== "boolean") return fail("true or false expected");
			return ok(op === "and" ? a.value && b.value : a.value || b.value);
		}
		case "not": {
			const a = of(0);
			if (a.error !== null) return a;
			return typeof a.value === "boolean" ? ok(!a.value) : fail("true or false expected");
		}
		case "if": {
			const test = of(0);
			if (test.error !== null) return test;
			if (typeof test.value !== "boolean") return fail("true or false expected");
			return of(test.value ? 1 : 2);
		}
		default:
			return fail("unknown operator");
	}
}

/** Reads a reference: state.x, computed.y, data.a.b, item.f or a bare name, looked up in that order. */
function resolveRef(name: string, scope: WidgetScope): WidgetResult {
	const parts = name.split(".");
	const head = parts[0] ?? "";
	const rest = parts.slice(1);
	if (head === "state")
		return rest[0] !== undefined && Object.hasOwn(scope.state, rest[0])
			? ok(scope.state[rest[0]])
			: fail("unknown reference");
	if (head === "computed") {
		return rest[0] !== undefined && Object.hasOwn(scope.computed, rest[0])
			? ok(scope.computed[rest[0]])
			: fail("unknown reference");
	}
	if (head === "data") {
		const value = walk(scope.data, rest);
		return value === undefined ? fail("unknown reference") : ok(value);
	}
	if (head === "item") {
		const value = walk(scope.item ?? {}, rest);
		return value === undefined ? fail("unknown reference") : ok(value);
	}
	if (Object.hasOwn(scope.state, name)) return ok(scope.state[name]);
	if (Object.hasOwn(scope.computed, name)) return ok(scope.computed[name]);
	if (scope.item !== null && Object.hasOwn(scope.item, name)) return ok(scope.item[name]);
	if (Object.hasOwn(scope.data, name)) return ok(scope.data[name]);
	return fail("unknown reference");
}

/** The value at a path of keys (or array indexes) inside the value given. */
export function walk(at: unknown, path: readonly string[]): unknown {
	let here: unknown = at;
	for (const key of path) {
		if (here === null || typeof here !== "object") return undefined;
		if (Array.isArray(here)) {
			const index = Number(key);
			if (!Number.isInteger(index) || index < 0 || index >= here.length) return undefined;
			here = here[index];
		} else {
			if (!Object.hasOwn(here, key)) return undefined;
			here = (here as Record<string, unknown>)[key];
		}
	}
	return here;
}
