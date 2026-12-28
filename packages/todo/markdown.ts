// The checkbox markdown todo file: a portable handoff document mirroring the session's non-deleted tasks in order.
// Pure: the server renders it after every successful board change when Markdown is on.

import type { TodoItem } from "./contract.ts";

/** One piece of text on a markdown line: runs of whitespace folded, trimmed. */
function oneLine(text: string): string {
	return text.replace(/\s+/g, " ").trim();
}

/**
 * Renders the task list as a GitHub-style checkbox markdown document: heading with done/total, one checkbox per
 * non-deleted task (completed checked, open tasks unchecked; cancelled tasks named as cancelled), then indented
 * sublines for the present-continuous label, important mark, owner, blockedBy, cancellation reason and description.
 * Task ids appear when any visible task is blocked by another, matching the panel.
 */
export function renderTodoMarkdown(tasks: readonly TodoItem[], showTags = false): string {
	const visible = tasks
		.filter((task) => task.status !== "deleted")
		.slice()
		.sort((a, b) => a.order - b.order || a.id - b.id);
	const done = visible.filter((task) => task.status === "completed").length;
	const showIds = visible.some((task) => task.blockedBy.length > 0);
	const lines = [`# Todos (${done}/${visible.length})`, ""];
	if (visible.length === 0) {
		lines.push("No todos.");
		return `${lines.join("\n")}\n`;
	}
	for (const task of visible) {
		const checkbox = task.status === "completed" ? "x" : " ";
		const id = showIds ? `#${task.id} ` : "";
		lines.push(`- [${checkbox}] ${id}${oneLine(task.subject)}`);
		if (task.status === "in_progress" && oneLine(task.activeForm) !== "") {
			lines.push(`  - In progress: ${oneLine(task.activeForm)}`);
		}
		if (showTags && task.tags.length > 0) {
			lines.push(`  - Tags: ${task.tags.map((tag) => `${tag.name} (×${tag.weight})`).join(", ")}`);
		}
		if (task.important) lines.push("  - Important");
		if (oneLine(task.owner) !== "") lines.push(`  - For ${oneLine(task.owner)}`);
		if (task.blockedBy.length > 0) {
			lines.push(`  - Blocked by ${task.blockedBy.map((id) => `#${id}`).join(", ")}`);
		}
		if (task.status === "cancelled") {
			const reason = oneLine(task.cancelReason);
			lines.push(reason === "" ? "  - Cancelled" : `  - Cancelled: ${reason}`);
		}
		const description = task.description
			.split(/\r?\n/)
			.map((line) => line.trim())
			.filter((line) => line !== "");
		if (description.length > 0) {
			lines.push(`  - Description: ${description[0]}`);
			for (const line of description.slice(1)) lines.push(`    ${line}`);
		}
	}
	return `${lines.join("\n")}\n`;
}
