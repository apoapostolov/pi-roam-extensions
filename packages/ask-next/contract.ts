// The ask & next steps tools kind (`apo.ask-next.tools`, one switch per tool, seeded in Pi), and the two requests the
// agents raise: questions with choices, free text, comments and handoffs (`apo.ask-next.prompts`), and next-step
// options offered under a reply (`apo.ask-next.options`). Data only: every facet imports it.

import { arr, bool, type IdOf, int, obj, participant, type Static, str } from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { askNextPlugin } from "./plugin.ts";

/** The plugin's message catalog, for translations. */
export { messages } from "./messages.ts";

/** The plugin's tool switches, in the order Settings shows them: the last part of each tool's name. */
export const ASK_NEXT_SWITCHES = ["ask", "next_steps"] as const;

/** The tools: one switch per tool; Use gives the agents those switched on. Seeded in Pi. */
export const AskNextToolsKind = askNextPlugin.thing("tools", toolSwitches(ASK_NEXT_SWITCHES, "Ask & Next Steps"));

/** An ask & next steps tools thing's id. */
export type AskNextToolsId = IdOf<typeof AskNextToolsKind>;
export const AskNextToolsId = str<AskNextToolsId>();

// ── Ask: questions and handoffs ──────────────────────────────────────────────────────────────────────────────────

/** The most questions one ask holds. */
export const PROMPTS_MAX = 10;
/** The most choices one question offers. */
export const CHOICES_MAX = 12;

/** One choice of a question: its label and an optional description. */
export const AskChoice = obj({
	label: str({ min: 1, max: 200 }),
	description: str({ max: 600 }),
});
export type AskChoice = Static<typeof AskChoice>;

/**
 * One question: its title, an optional body, whether several choices may be picked, and its choices. No choices: an
 * open question answered in the person's own words.
 */
export const AskPrompt = obj({
	title: str({ min: 1, max: 300 }),
	body: str({ max: 4000 }),
	multiple: bool(),
	choices: arr(AskChoice, { max: CHOICES_MAX }),
});
export type AskPrompt = Static<typeof AskPrompt>;

/** What an ask holds: whether it is a handoff for a manual step, and its questions (the handoff's steps among them). */
export const AskInput = obj({
	handoff: bool(),
	prompts: arr(AskPrompt, { max: PROMPTS_MAX }),
});
export type AskInput = Static<typeof AskInput>;

/**
 * What an ask answers: the message it sends back, with each question, its answer and any comment. The answer is
 * `{ text }` alone so Pi Roam's settlement row draws it as the person's message, not a bare "Answered".
 */
export const AskAnswer = obj({ text: str({ min: 1, max: 32000 }) });
export type AskAnswer = Static<typeof AskAnswer>;

/**
 * The agents' ask (`apo.ask-next.prompts`): one or more questions answered in a card under the reply, or a handoff
 * for a manual step the person marks done or unable to complete. The first answer settles it and its text reaches the
 * conversation as the next message.
 */
export const AskRequest = askNextPlugin.request("prompts", {
	version: 1,
	input: AskInput,
	answer: AskAnswer,
	title: messages.message("askLabel"),
	raisedBy: "agents",
	workerRaise: true,
	answeredBy: { atLeast: participant },
	describe: ({ handoff, prompts }) =>
		handoff ? "Human action needed" : prompts.length === 1 ? prompts[0]!.title : `${prompts.length} questions`,
});

// ── Next steps: options offered under a reply ────────────────────────────────────────────────────────────────────

/** One offered option: its label, an optional subtitle, the recommended and risky marks, a display-only tag, and the options it excludes. */
export const NextStepOption = obj({
	label: str({ min: 1, max: 400 }),
	subtitle: str({ max: 600 }),
	recommended: bool(),
	risky: bool(),
	tag: str({ max: 80 }),
	excludes: arr(int({ min: 0, max: 7 }), { max: 7 }),
});
export type NextStepOption = Static<typeof NextStepOption>;

/** What an offer holds: its title, its options, whether several may be picked, and whether a free-text row is offered. */
export const NextStepsInput = obj({
	title: str({ max: 120 }),
	options: arr(NextStepOption, { min: 2, max: 8 }),
	multi: bool(),
	other: bool(),
});
export type NextStepsInput = Static<typeof NextStepsInput>;

/**
 * What a pick answers: the message it sends, formatted with the offer's title and the picked (and other) lines. The
 * answer is `{ text }` alone so Pi Roam's settlement row draws it as the person's message.
 */
export const NextStepsAnswer = obj({ text: str({ min: 1, max: 4000 }) });
export type NextStepsAnswer = Static<typeof NextStepsAnswer>;

/**
 * The agents' next-steps offer (`apo.ask-next.options`): a card under the reply with the options and, when offered, a
 * free-text row. The first answer settles it and its text reaches the conversation as the next message.
 */
export const NextStepsRequest = askNextPlugin.request("options", {
	version: 1,
	input: NextStepsInput,
	answer: NextStepsAnswer,
	title: messages.message("stepsLabel"),
	raisedBy: "agents",
	workerRaise: true,
	answeredBy: { atLeast: participant },
	describe: ({ title }) => (title !== "" ? title : "Pick the next step"),
});
