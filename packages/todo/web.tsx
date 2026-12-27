// The plugin on the page: the todo pill declared in the window's title bar (above the chat) whose hover expands it into
// the session's task panel, the todo tools' lines in the transcript, and its texts.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { composerPart, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "./messages.ts";
import { TODO_CLEAR, TODO_CREATE, TODO_DELETE, TODO_GET, TODO_LIST, TODO_UPDATE } from "./names.ts";
import { TodoPillMount } from "./todo-pill.tsx";

/** The words each todo tool's call shows: while it runs and once it ended. */
const CARD_WORDS = [
	{ tool: TODO_CREATE, running: "creating", done: "created" },
	{ tool: TODO_UPDATE, running: "updating", done: "updated" },
	{ tool: TODO_LIST, running: "listing", done: "listed" },
	{ tool: TODO_GET, running: "reading", done: "read" },
	{ tool: TODO_DELETE, running: "deleting", done: "deleted" },
	{ tool: TODO_CLEAR, running: "clearing", done: "cleared" },
] as const;

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	// The composer part draws nothing inline: mounted in a session, it declares the pill in the title bar above the
	// chat, so the pill exists only while a session shows.
	composerPart(self, { slot: "below", part: "apo.todo.pill", component: TodoPillMount });
	for (const { tool, running, done } of CARD_WORDS) {
		toolCard(self, tool, {
			describe: () => ({ kind: "tool", verb: messages.message(done) }),
			running: () => ({ kind: "tool", verb: messages.message(running) }),
			input: () => null,
			detail: () => null,
			callDetail: () => null,
		});
	}
});
