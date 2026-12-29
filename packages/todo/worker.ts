// The plugin on a session's worker: the todo tools through the todo tools kind (each switch in effect decides whether
// the agents get it), built with the session id the board is held by and the session's settings that say which
// conversation is the main one (each call holds its own conversation's board), and a prompt section asking for a todo
// list on multi-step work while any todo tool is callable.

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { defineExtension, section, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import {
	HarnessPlugins,
	SessionSettings,
	switchedTools,
	switchesTools,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { TODO_SWITCHES, TodoToolsKind } from "./contract.ts";
import {
	TODO_BULK,
	TODO_CLEANUP,
	TODO_CREATE,
	TODO_GET,
	TODO_LIST,
	TODO_NEXT,
	TODO_REORDER,
	TODO_TOOL_PREFIX,
	TODO_UPDATE,
} from "./names.ts";
import { todoPlugin } from "./plugin.ts";
import { type ThreadOf, todoTools } from "./tools.ts";

/** The namespace's one line in every request's code-mode section. */
export const TODO_DESCRIPTION =
	"Todo: a conversation's ordered tree of tasks and subtasks (the session's for the main conversation, its own for a subagent), with statuses, cancellation, timestamps, blockedBy dependencies and parent progress bars, shown live to the people in the session.";

/** What the model reads on demand (`api("apo__todo__tools")`). */
export const TODO_INSTRUCTIONS = `\`create({ subject, parentId?, description?, activeForm?, owner?, blockedBy?, tags?, insertAfterId?, insertBeforeId? })\` or \`create({ parentId?, tasks: [...] , insertAfterId?, insertBeforeId? })\`; \`update({ id, parentId?, insertAfterId?, insertBeforeId?, status?, subject?, description?, activeForm?, owner?, important?, tags?, cancelReason?, addBlockedBy?, removeBlockedBy? })\`; \`reorder({ ids })\`; \`list({ status?, includeDeleted? })\`; \`next()\`; \`get({ id })\`; \`bulk({ ids, parentId?, status?, cancelReason?, important?, delete?, insertAfterId?, insertBeforeId? })\`; \`cleanup({ statuses? })\`; \`delete({ id })\`; \`clear()\`. Tasks form a tree: parentId names the parent (null = root), order is sibling-local under the parent, and list/tree order is depth-first pre-order (up to 8 levels below a root). insertAfterId/insertBeforeId name siblings under the same parent; reorder takes every non-deleted id once in a valid tree pre-order. Each call edits your conversation's own list: the session's in the main conversation, a list of its own in a subagent conversation. Statuses: pending, in_progress, completed, cancelled, deleted (terminal; delete tombstones the whole subtree; completed and cancelled reopen to pending); cancelReason requires cancelled; next skips cancelled/deleted and blocked tasks, important first then tree order. Cleanup reparents surviving children of removed tasks. Tags: \`tags: [{ name, weight? }]\` freeform labels; weight defaults to 1, integer 1–13 story-point multiplier; a task counts as its highest tag weight toward the progress bar; requires Project Management on in Todo Settings. Answers: create \`{ tasks }\`, update \`{ task, changed }\`, reorder \`{ tasks, changed }\`, list \`{ tasks }\`, next \`{ task }\`, get \`{ task, blocks }\`, bulk \`{ tasks, changed }\`, cleanup \`{ cleared }\`, delete \`{ task }\`, clear \`{ cleared }\`.`;

/** The prompt section, shown while any todo tool is callable. */
export const TODO_GUIDANCE =
	`Use the todo list of your conversation for work with three or more steps, more than one file, or anything another ` +
	`session could pick up; a single lookup or one mechanical edit needs no task list. In the main conversation that is ` +
	"the session's list; a subagent conversation has a list of its own, separate from the session's and from other " +
	"subagents' lists. Add tasks with " +
	`\`${TODO_CREATE}\` ` +
	`(independent ones in one \`tasks\` call), change status with \`${TODO_UPDATE}\`: keep exactly one \`in_progress\` ` +
	"at a time and finish it before starting the next, mark a task `completed` as soon as it lands (never with failing " +
	"tests), use `blockedBy` only for real ordering dependencies, and complete or delete tasks that turned out to be " +
	`unnecessary instead of leaving them pending. Read the list with \`${TODO_LIST}\` or \`${TODO_GET}\`; do not leave ` +
	"a stale list behind when the work is done. For a task that breaks into subtasks, create its children with " +
	"`parentId`; siblings are ordered under their parent and listed in tree pre-order. When the plan changes mid-flight, " +
	"insert new steps between existing siblings " +
	`with \`${TODO_CREATE}\`'s \`insertAfterId\`/\`insertBeforeId\` (or reparent/move with \`${TODO_UPDATE}\`'s ` +
	`\`parentId\`/\`insertAfterId\` or a block with \`${TODO_BULK}\`), and reorder ` +
	`with \`${TODO_REORDER}\` if the sequence changes (pass every non-deleted id in valid tree pre-order). When the person drops or changes their mind about points, close ` +
	`them with \`${TODO_UPDATE}\` \`status: "cancelled"\` and a \`cancelReason\` (or \`${TODO_BULK}\` to cancel or delete ` +
	"several at once); cancelled and deleted tasks are skipped and must never be started or completed. Use " +
	`\`${TODO_NEXT}\` to pick the next ready task (important first, then list order). When many completed tasks pile ` +
	`up, run \`${TODO_CLEANUP}\` (defaults to completed; pass statuses for cancelled/deleted too) so long sessions stay small. ` +
	"A task marked `important` is a priority: complete it as quickly as possible, before the order you chose. The " +
	"people in the session see the list live. When Project Management is on in Todo Settings, judge tasks with freeform tags whose story-point weights (1–13, normal 1; e.g. epic 5, feature 2, test 1, approval 1) are the AI's estimate of effort; a task counts as its highest tag weight toward the weighted progress bar. Only tag tasks when Project Management is on; a tags call is refused while it is off. When Markdown is on in Todo Settings, the session's own list also keeps " +
	"a checkbox TODO.md in the session's working folder in step with it (a subagent's own list never writes TODO.md); change tasks through the " +
	"todo tools, never by editing TODO.md by hand.";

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
	// The tools hold the session's boards, and each call picks the one of the conversation it is made in: the session's
	// main conversation its own (`TodoBoard`), any other conversation (a subagent's) its own thread list. The settings
	// are read at the call, as the sessions plugin follows them.
	contribute(host, todoPlugin.id("tools"), (part) => {
		const session = part.registry(WorkerRuntime).value.session;
		const settings = part.registry(SessionSettings);
		const threadOf: ThreadOf = (conversation) => {
			const now = settings.value;
			if (now?.known !== true) return undefined;
			const key = conversationKey(conversation);
			return key === now.main ? undefined : key;
		};
		switchedTools(part, TodoToolsKind, todoTools(session, threadOf));
	});
	switchesTools(self, TodoToolsKind, {
		description: TODO_DESCRIPTION,
		instructions: TODO_INSTRUCTIONS,
		names: TODO_SWITCHES,
		seed: "Todo",
	});
});
