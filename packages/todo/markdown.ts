// The checkbox markdown todo file: a portable handoff document mirroring the session's non-deleted tasks in tree
// pre-order. Pure: the server renders it after every successful board change when Markdown is on.

import type { TodoItem } from "./contract.ts";
import { todoTree } from "./todo.ts";

/** One piece of text on a markdown line: runs of whitespace folded, trimmed. */
function oneLine(text: string): string {
	return text.replace(/\s+/g, " ").trim();
}

/**
 * Renders the task list as a GitHub-style checkbox markdown document: heading with done/total, one checkbox per
 * non-deleted task in tree pre-order (children indented two spaces per depth; completed checked, open unchecked;
 * cancelled tasks named as cancelled), then indented sublines for the present-continuous label, important mark,
 * owner, blockedBy, cancellation reason and description. Task ids appear when any visible task is blocked by another,
 * matching the panel.
 */
export function renderTodoMarkdown(tasks: readonly TodoItem[], showTags = false): string {
	const visible = todoTree(tasks);
	const done = visible.filter(({ task }) => task.status === "completed").length;
	const showIds = visible.some(({ task }) => task.blockedBy.length > 0);
	const lines = [`# Todos (${done}/${visible.length})`, ""];
	if (visible.length === 0) {
		lines.push("No todos.");
		return `${lines.join("\n")}\n`;
	}
	for (const { task, depth } of visible) {
		const indent = "  ".repeat(depth);
		const metaIndent = `${indent}  `;
		const checkbox = task.status === "completed" ? "x" : " ";
		const id = showIds ? `#${task.id} ` : "";
		lines.push(`${indent}- [${checkbox}] ${id}${oneLine(task.subject)}`);
		if (task.status === "in_progress" && oneLine(task.activeForm) !== "") {
			lines.push(`${metaIndent}- In progress: ${oneLine(task.activeForm)}`);
		}
		if (showTags && task.tags.length > 0) {
			lines.push(`${metaIndent}- Tags: ${task.tags.map((tag) => `${tag.name} (×${tag.weight})`).join(", ")}`);
		}
		if (task.important) lines.push(`${metaIndent}- Important`);
		if (oneLine(task.owner) !== "") lines.push(`${metaIndent}- For ${oneLine(task.owner)}`);
		if (task.blockedBy.length > 0) {
			lines.push(`${metaIndent}- Blocked by ${task.blockedBy.map((id) => `#${id}`).join(", ")}`);
		}
		if (task.status === "cancelled") {
			const reason = oneLine(task.cancelReason);
			lines.push(reason === "" ? `${metaIndent}- Cancelled` : `${metaIndent}- Cancelled: ${reason}`);
		}
		const description = task.description
			.split(/\r?\n/)
			.map((line) => line.trim())
			.filter((line) => line !== "");
		if (description.length > 0) {
			lines.push(`${metaIndent}- Description: ${description[0]}`);
			for (const line of description.slice(1)) lines.push(`${metaIndent}  ${line}`);
		}
	}
	return `${lines.join("\n")}\n`;
}
