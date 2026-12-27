// The plugin on a session's worker: the todo tools through the todo tools kind (each switch in effect decides whether
// the agents get it), built with the session id the board is held by, and a prompt section asking for a todo list on
// multi-step work while any todo tool is callable.

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { defineExtension, section, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins, switchedTools, switchesTools } from "@earendil-works/pi-roam/v1/worker/harness";
import { TODO_SWITCHES, TodoToolsKind } from "./contract.ts";
import { TODO_CREATE, TODO_GET, TODO_LIST, TODO_TOOL_PREFIX, TODO_UPDATE } from "./names.ts";
import { todoPlugin } from "./plugin.ts";
import { todoTools } from "./tools.ts";

/** The namespace's one line in every request's code-mode section. */
export const TODO_DESCRIPTION =
	"Todo: the session's task list, with statuses and blockedBy dependencies, shown live to the people in the session.";

/** What the model reads on demand (`api("apo__todo__tools")`). */
export const TODO_INSTRUCTIONS =
	`\`create({ subject, description?, activeForm?, owner?, blockedBy? })\` or \`create({ tasks: [...] })\`; ` +
	"`update({ id, status?, subject?, description?, activeForm?, owner?, important?, addBlockedBy?, removeBlockedBy? })`; " +
	`\`list({ status?, includeDeleted? })\`; \`get({ id })\`; \`delete({ id })\`; \`clear()\`. Statuses: pending, ` +
	"in_progress, completed, deleted (terminal); completed cannot go back to in_progress. Answers: create `{ tasks }`, " +
	"update `{ task, changed }`, list `{ tasks }`, get `{ task, blocks }`, delete `{ task }`, clear `{ cleared }`.";

/** The prompt section, shown while any todo tool is callable. */
export const TODO_GUIDANCE =
	`Use the session's todo list for work with three or more steps, more than one file, or anything another session ` +
	`could pick up; a single lookup or one mechanical edit needs no task list. Add tasks with \`${TODO_CREATE}\` ` +
	`(independent ones in one \`tasks\` call), change status with \`${TODO_UPDATE}\`: keep exactly one \`in_progress\` ` +
	"at a time and finish it before starting the next, mark a task `completed` as soon as it lands (never with failing " +
	"tests), use `blockedBy` only for real ordering dependencies, and complete or delete tasks that turned out to be " +
	`unnecessary instead of leaving them pending. Read the list with \`${TODO_LIST}\` or \`${TODO_GET}\`; do not leave ` +
	"a stale list behind when the work is done. A task marked `important` is a priority: complete it as quickly as " +
	"possible, before the order you chose. The people in the session see the list live.";

export default defineFacet((host, self) => {
	contribute(host, todoPlugin.id("prompt"), (part) => {
		part.contribute(HarnessPlugins, [
			defineExtension({
				name: todoPlugin.id("prompt"),
				sections: [
					section("todo", ({ agent }) =>
						agent.callable.some(({ name }) => name.startsWith(TODO_TOOL_PREFIX)) ? TODO_GUIDANCE : undefined,
					),
				],
			}),
		]);
	});
	// The tools hold the session's board, so they come from a host-lifetime object that reads the worker's session.
	contribute(host, todoPlugin.id("tools"), (part) => {
		const session = part.registry(WorkerRuntime).value.session;
		switchedTools(part, TodoToolsKind, todoTools(session));
	});
	switchesTools(self, TodoToolsKind, {
		description: TODO_DESCRIPTION,
		instructions: TODO_INSTRUCTIONS,
		names: TODO_SWITCHES,
		seed: "Todo",
	});
});
