// The plugin on the page: the todo tools kind's Settings page, the todo pill centered above the composer whose hover
// expands it into the session's task panel above it, the todo tools' lines in the transcript, and its texts.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { TaskAltIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { type CardCall, composerPart, type Label, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { TODO_SWITCHES, TodoSettingsKind, TodoToolsKind } from "./contract.ts";
import { messages } from "./messages.ts";
import {
	TODO_BULK,
	TODO_CLEANUP,
	TODO_CLEAR,
	TODO_CREATE,
	TODO_DELETE,
	TODO_GET,
	TODO_LIST,
	TODO_NEXT,
	TODO_REORDER,
	TODO_UPDATE,
} from "./names.ts";
import { todoPlugin } from "./plugin.ts";
import { TodoSettings } from "./settings.tsx";
import { TodoCommand, TodoCommandSource } from "./todo-command.tsx";
import { TodoPillMount } from "./todo-pill.tsx";

/** The words each todo tool's call shows: while it runs and once it ended. */
const CARD_WORDS = [
	{ tool: TODO_CREATE, running: "creating", done: "created" },
	{ tool: TODO_UPDATE, running: "updating", done: "updated" },
	{ tool: TODO_REORDER, running: "reordering", done: "reordered" },
	{ tool: TODO_LIST, running: "listing", done: "listed" },
	{ tool: TODO_NEXT, running: "readingNext", done: "readNext" },
	{ tool: TODO_GET, running: "reading", done: "read" },
	{ tool: TODO_BULK, running: "bulkUpdating", done: "bulkUpdated" },
	{ tool: TODO_CLEANUP, running: "cleaningUp", done: "cleanedUp" },
	{ tool: TODO_DELETE, running: "deleting", done: "deleted" },
	{ tool: TODO_CLEAR, running: "clearing", done: "cleared" },
] as const;

type CardWord = (typeof CARD_WORDS)[number];

/** The status filter a list call names, as its message key. */
const STATUS_KEYS: Readonly<
	Record<string, "statusPending" | "statusInProgress" | "statusCompleted" | "statusCancelled" | "statusDeleted">
> = {
	pending: "statusPending",
	in_progress: "statusInProgress",
	completed: "statusCompleted",
	cancelled: "statusCancelled",
	deleted: "statusDeleted",
};

/** A call's arguments as an object, or none while they are cut. */
function argsOf(call: CardCall): Readonly<Record<string, unknown>> {
	return call.args.kind === "object" ? call.args.value : {};
}

/** A task id as the call names it (`#3`), or undefined. */
function taskId(value: unknown): string | undefined {
	return typeof value === "number" ? `#${value}` : undefined;
}

/** What one call's line says: the verb, plus the task subject, id, count or status filter where the call names one. */
function cardLabel({ tool, running, done }: CardWord, isRunning: boolean, call: CardCall): Label {
	const args = argsOf(call);
	const base: Label = { kind: "tool", verb: messages.message(isRunning ? running : done) };
	if (tool === TODO_CREATE) {
		if (Array.isArray(args.tasks)) {
			return { ...base, extra: messages.message("taskCount", args.tasks.length) };
		}
		const subject = typeof args.subject === "string" ? args.subject.trim() : "";
		return subject === "" ? base : { ...base, object: subject };
	}
	if (tool === TODO_UPDATE || tool === TODO_GET || tool === TODO_DELETE) {
		const object = taskId(args.id);
		return object === undefined ? base : { ...base, object };
	}
	if ((tool === TODO_REORDER || tool === TODO_BULK) && Array.isArray(args.ids)) {
		return { ...base, extra: messages.message("taskCount", args.ids.length) };
	}
	if (tool === TODO_LIST && typeof args.status === "string") {
		const key = STATUS_KEYS[args.status];
		return key === undefined ? base : { ...base, extra: messages.message(key) };
	}
	return base;
}

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	// The plugin's general Settings page: Markdown and Project Management, both off by default, seeded as a configuration thing in Pi.
	thingPage(self, TodoSettingsKind, {
		title: messages.message("kindTitle"),
		icon: TaskAltIcon,
		views: [],
		configuration: true,
		settings: { component: TodoSettings },
	});
	// The tools kind's Settings page: the ten switches, the manage row and the note above them, so a place can turn one
	// tool off or override the kind as Pi Roam's own tools are.
	switchesPage(self, TodoToolsKind, {
		title: messages.message("toolsTitle"),
		icon: TaskAltIcon,
		switches: TODO_SWITCHES,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		labels: {
			create: {
				heading: messages.message("settingsHeadTools"),
				label: messages.message("createSwitch"),
				line: messages.message("createSwitchLine"),
			},
			update: { label: messages.message("updateSwitch"), line: messages.message("updateSwitchLine") },
			reorder: { label: messages.message("reorderSwitch"), line: messages.message("reorderSwitchLine") },
			list: { label: messages.message("listSwitch"), line: messages.message("listSwitchLine") },
			next: { label: messages.message("nextSwitch"), line: messages.message("nextSwitchLine") },
			get: { label: messages.message("getSwitch"), line: messages.message("getSwitchLine") },
			bulk: { label: messages.message("bulkSwitch"), line: messages.message("bulkSwitchLine") },
			cleanup: { label: messages.message("cleanupSwitch"), line: messages.message("cleanupSwitchLine") },
			delete: { label: messages.message("deleteSwitch"), line: messages.message("deleteSwitchLine") },
			clear: { label: messages.message("clearSwitch"), line: messages.message("clearSwitchLine") },
		},
	});
	// The composer part leaves no visible row: mounted in a session, it marks the composer and portals the pill just above
	// it, so the pill exists only while a session shows.
	composerPart(self, { slot: "below", part: "apo.todo.pill", component: TodoPillMount });
	// /todo and /todo clear in the "/" completion list, beside the prompt templates and /compact.
	composerPart(self, {
		slot: "suggestions",
		part: todoPlugin.id("commands"),
		trigger: { character: "/", position: "start" },
		completes: { kind: "text", title: messages.message("commandsTitle"), source: TodoCommandSource },
	});
	// Typed /todo (or /todo build) asks the agent to build the remaining plan as todos; /todo clear cleans completed.
	composerPart(self, { slot: "below", part: todoPlugin.id("command"), component: TodoCommand });
	for (const words of CARD_WORDS) {
		toolCard(self, words.tool, {
			describe: (call) => cardLabel(words, false, call),
			running: (call) => cardLabel(words, true, call),
			input: () => null,
			detail: () => null,
			callDetail: () => null,
		});
	}
});
