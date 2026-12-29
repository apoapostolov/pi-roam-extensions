// Typed /todo commands: empty or "build" asks the session agent to build the todo list of the non-completed planned
// parts from the session's context; "clear" removes completed tasks; "remove" clears every task.

/** What a typed /todo command asks for. */
export type TodoCommand = { readonly kind: "build" } | { readonly kind: "clear" } | { readonly kind: "remove" };

/** The message /todo and /todo build send to the session's agent. */
export const TODO_BUILD_PROMPT =
	"Review this session's context and the existing todo list, then build the todo list of the planned parts that are not completed yet. " +
	"Include every remaining planned part in order, use subtasks (parentId) where a planned part breaks into steps, and keep siblings in order. " +
	"Keep unfinished items that still apply, drop or cancel parts that are no longer planned, " +
	"and do not recreate work that is already completed. Use the todo tools to make the list match the plan.";

/** The /todo command in text, or undefined when text is not exactly /todo, /todo build, /todo clear or /todo remove. */
export function todoCommandOf(text: string): TodoCommand | undefined {
	const match = /^\s*\/todo(?:\s+(\S+))?\s*$/i.exec(text);
	if (match === null) return undefined;
	const word = match[1]?.toLowerCase();
	if (word === undefined || word === "build") return { kind: "build" };
	if (word === "clear") return { kind: "clear" };
	if (word === "remove") return { kind: "remove" };
	return undefined;
}
