// The plugin on the page: the questions/handoff card and the next-steps card, its texts, and both tools' lines in
// the transcript.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { ForumIcon, requestForm, StepsIcon } from "@earendil-works/pi-roam/v1/web";
import { type CardCall, type Label, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { AskForm } from "./ask-form.tsx";
import { AskRequest, NextStepsRequest } from "./contract.ts";
import { messages } from "./messages.ts";
import { ASK_TOOL, NEXT_STEPS_TOOL } from "./names.ts";
import { NextStepsForm } from "./steps-form.tsx";

/** The ask tool's words in a run: how many questions, or a handoff. */
function askLabel(running: boolean, call: CardCall): Label {
	const args = call.args.kind === "object" ? call.args.value : {};
	if (args.handoff === true) {
		return { kind: "tool", verb: messages.message(running ? "askHandoffAsking" : "askHandoffAsked") };
	}
	const prompts = Array.isArray(args.prompts) ? args.prompts.length : 0;
	return {
		kind: "tool",
		verb: messages.message(running ? "askAsking" : "askAsked"),
		...(prompts > 0 ? { extra: messages.message("askQuestionsCount", prompts) } : {}),
	};
}

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	// The agents' ask: its questions or handoff drawn in the conversation's card.
	requestForm(self, AskRequest, AskForm, {
		title: messages.message("askLabel"),
		icon: ForumIcon,
	});
	// The agents' next steps: its options and other row drawn in the conversation's card.
	requestForm(self, NextStepsRequest, NextStepsForm, {
		title: messages.message("stepsLabel"),
		icon: StepsIcon,
	});
	toolCard(self, ASK_TOOL, {
		describe: (call) => askLabel(false, call),
		running: (call) => askLabel(true, call),
		input: () => null,
		detail: () => null,
		callDetail: () => null,
	});
	toolCard(self, NEXT_STEPS_TOOL, {
		describe: () => ({ kind: "tool", verb: messages.message("stepsOffered") }),
		running: () => ({ kind: "tool", verb: messages.message("stepsOffering") }),
		input: () => null,
		detail: () => null,
		callDetail: () => null,
	});
});
