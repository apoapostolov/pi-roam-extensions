// The agents' tools (`apo__ask_next__tools__ask` and `__next_steps`): ask raises the questions or handoff request from
// the asking conversation (or answers the usage text to `ask({})`); next_steps raises the offer. Both answer their
// receipt at once; the person's answers arrive in the conversation as a message.

import { arr, bool, invalid, obj, opt, SessionRequestReceipt, str, union } from "@earendil-works/pi-roam/v1";
import { raiseAsAgents } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool } from "@earendil-works/pi-roam/v1/worker/harness";
import { ASK_USAGE, toAskInput } from "./ask-input.ts";
import { AskRequest, CHOICES_MAX, NextStepsRequest, PROMPTS_MAX } from "./contract.ts";
import { ASK_TOOL, NEXT_STEPS_TOOL } from "./names.ts";
import { OPTIONS_MAX, OPTIONS_MIN, toNextStepsInput } from "./steps.ts";

/** The tool's answer: the request's receipt, or the usage text when asked without prompts. */
const AskReceipt = union([SessionRequestReceipt, obj({ usage: str() })]);

const ToolChoice = obj({
	label: str({ min: 1, max: 200 }),
	description: opt(str({ max: 600 })),
});

const ToolPrompt = obj({
	title: str({ min: 1, max: 300 }),
	body: opt(str({ max: 4000 })),
	multiple: opt(bool()),
	choices: opt(arr(ToolChoice, { max: CHOICES_MAX })),
});

/** The plugin's tools, offered through its tools kind. */
export function askNextTools() {
	return [askTool(), nextStepsTool()];
}

function askTool() {
	return defineTool({
		name: ASK_TOOL,
		description:
			"Asks a person one or more questions in a card under the reply: each question has choices (one or several, " +
			"with `multiple: true`) or is answered in the person's own words, and can get a comment or a request to " +
			"rephrase. With `handoff: true` it opens a handoff for a step only the person can do (sign-in, authorisation, " +
			"hardware, another manual step) that they mark done or unable to complete. Returns a receipt at once; the " +
			"answers arrive in this conversation as a message. Call `ask({})` for usage.",
		parameters: obj({
			handoff: opt(bool()),
			prompts: opt(arr(ToolPrompt, { max: PROMPTS_MAX })),
		}),
		structuredOutputSchema: AskReceipt,
		execute: async (args, _api, context) => {
			const parsed = toAskInput(args);
			if (parsed.kind === "refused") throw invalid("args", `ask: ${parsed.problem}`);
			if (parsed.kind === "usage") return answered({ usage: ASK_USAGE });
			return answered(await raiseAsAgents(AskRequest, { input: parsed.input, why: "" }, context));
		},
	});
}

function nextStepsTool() {
	return defineTool({
		name: NEXT_STEPS_TOOL,
		description:
			"Offers selectable next steps at the end of a reply: a card under the reply with the options to pick from " +
			`(one, or several while \`multi\` is true) and a free-text row when \`other\` is true. Call it at a choice ` +
			'point or when the reply would end with "say the word and I\'ll…", instead of asking in prose. Provide ' +
			`${OPTIONS_MIN} to ${OPTIONS_MAX} short options; mark recommended ones with \`rec\` and risky ones (that ` +
			"could damage files, a build or money) with `risky`, as 1-based indexes. Returns a receipt at once; the " +
			"person's pick arrives in this conversation as a message.",
		parameters: obj({
			options: arr(str({ min: 1, max: 400 }), { min: OPTIONS_MIN, max: OPTIONS_MAX }),
			title: opt(str({ max: 120 })),
			multi: opt(bool()),
			rec: opt(str({ max: 80 })),
			risky: opt(str({ max: 80 })),
			subtitles: opt(arr(str({ max: 600 }), { max: OPTIONS_MAX })),
			tags: opt(arr(str({ max: 80 }), { max: OPTIONS_MAX })),
			alternates: opt(str({ max: 120 })),
			other: opt(bool()),
		}),
		structuredOutputSchema: SessionRequestReceipt,
		execute: async (args, _api, context) => {
			const parsed = toNextStepsInput(args);
			if (parsed.kind === "refused") throw invalid("args", `next-steps: ${parsed.problem}`);
			return answered(await raiseAsAgents(NextStepsRequest, { input: parsed.input, why: "" }, context));
		},
	});
}
