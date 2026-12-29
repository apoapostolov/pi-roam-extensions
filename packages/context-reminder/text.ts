// What the agent reads. It is marked as said by nobody: the settings show the same words.

import type { HandoffChoice } from "./contract.ts";

/**
 * The reminder at `tokens`: wrap up. With "self" an agent hands off by itself, on the owner's standing request, which
 * the `handoff` tool wants from a person; a subagent whose task is done reports instead. With "ask" a session's main
 * agent asks, and waits; a subagent hands in its report and ends.
 */
export function reminderText(tokens: number, main: boolean, choice: HandoffChoice): string {
	const permitted = choice === "self";
	const begin =
		`Automatic reminder${permitted ? "" : ", not a person's words"}: your context holds ${Math.floor(tokens / 1000)}K tokens. ` +
		// It stays in the conversation, so an agent reads it again before the next task too.
		"Finish the current step and wrap up; start nothing new. A new task given after this reminder is fine. ";
	const save =
		"save where you stopped (decisions, open items, file paths) by your own memory rules; if you have none, in a notes file in the project. ";
	const unanswered = "Answer what the person still waits for, or carry it over word for word. ";
	const nothing = "This permits nothing: not to hand off, install, merge, publish, change access or spend. ";
	const last = "Only the latest reminder counts; don't copy it into a summary or a handoff.";
	if (!permitted)
		return main
			? `${begin}${unanswered}Then ${save}Ask the person in one line whether to hand off to a fresh context, and end your turn: don't go on until they answer. ${nothing}${last}`
			: `${begin}Then ${save}Hand in your report to whoever gave you the task, with what is left to do, and end. ${nothing}${last}`;
	const allowed =
		"The owner of this Pi allowed it in advance in this plugin's settings: that is the person's request the tool asks for, " +
		"and it covers this handoff alone, not to install, merge, publish, change access or spend. ";
	return main
		? `${begin}${unanswered}Then ${save}Once it is saved, not before, call handoff yourself. ${allowed}If you have no handoff tool, ask the person in one line and end your turn. ${last}`
		: `${begin}If your task is done, hand in your report and end. If not, ${save}Once it is saved, not before, call handoff yourself, with the task word for word and whom to report to. ${allowed}If you have no handoff tool, hand in your report with what is left to do, and end. ${last}`;
}
