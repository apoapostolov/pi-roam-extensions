// The agents' tools (`apo__ask_next__tools__ask` and `__next_steps`): each raises its request from its own call and
// parks the call on that request's settlement (`RequestSettled`); the person's answer wakes it, and the tool returns
// the outcome — `{ status: "resolved", text }` with the message the card sent (the person's answer), or how the
// request ended when nobody answered. `ask({})` answers the usage text instead of asking.

import { arr, bool, invalid, obj, oneOf, opt, type RequestId, str, union } from "@earendil-works/pi-roam/v1";
import {
	RequestSettled,
	type RequestSettledValue,
	raiseAsAgents,
	type SignalState,
	withRequestInvocation,
} from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool } from "@earendil-works/pi-roam/v1/worker/harness";
import { ASK_USAGE, toAskInput } from "./ask-input.ts";
import { type AskNextOutcome, AskRequest, CHOICES_MAX, NextStepsRequest, PROMPTS_MAX } from "./contract.ts";
import { ASK_TOOL, NEXT_STEPS_TOOL } from "./names.ts";
import { askNextPlugin } from "./plugin.ts";
import { OPTIONS_MAX, OPTIONS_MIN, toNextStepsInput } from "./steps.ts";

/** What `ask` returns: the outcome, or the usage text for `ask({})`. */
const AskToolResult = union([
	obj({ status: oneOf("resolved"), text: str() }),
	obj({ status: oneOf("declined", "closed", "expired") }),
	obj({ usage: str() }),
]);

/** What `next_steps` returns: the outcome alone. */
const NextStepsToolResult = union([
	obj({ status: oneOf("resolved"), text: str() }),
	obj({ status: oneOf("declined", "closed", "expired") }),
]);

/** The request a parked call asked about, kept in the call's task across its park. */
type Asked = { readonly request: RequestId };

/** The memo names of the two tools' asked requests. */
const ASK_ASKED = askNextPlugin.id("ask-asked");
const STEPS_ASKED = askNextPlugin.id("steps-asked");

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

/** The outcome of a settled request as the tools answer it: the answer's text, or the status it ended with. */
function settledOutcome(settled: SignalState<RequestSettledValue>): AskNextOutcome {
	if (settled.kind !== "value") return { status: "expired" };
	const { status, result } = settled.value;
	if (status !== "resolved") return { status };
	return { status: "resolved", text: answerText(result) };
}

/** The answer's text from a resolved request's result (`{ text }`), empty when unreadable. */
function answerText(result: RequestSettledValue["result"]): string {
	if (typeof result !== "object" || result === null || Array.isArray(result)) return "";
	const text = (result as { readonly text?: unknown }).text;
	return typeof text === "string" ? text : "";
}

function askTool() {
	return defineTool({
		name: ASK_TOOL,
		description:
			"Asks a person one or more questions in a card under the reply: each question has choices (one or several, " +
			"with `multiple: true`) or is answered in the person's own words, and can get a comment or a request to " +
			"rephrase. With `handoff: true` it opens a handoff for a step only the person can do (sign-in, authorisation, " +
			"hardware, another manual step) that they mark done or unable to complete. Waits for the person: returns " +
			'`{ status: "resolved", text }` with the answers as the message they sent, or `{ status: "declined" | ' +
			'"closed" | "expired" }` when nobody answered. Call `ask({})` for usage.',
		parameters: obj({
			handoff: opt(bool()),
			prompts: opt(arr(ToolPrompt, { max: PROMPTS_MAX })),
		}),
		structuredOutputSchema: AskToolResult,
		execute: async (args, api, context) => {
			const asked = await api.memo<Asked>(ASK_ASKED, context);
			if (asked !== undefined) {
				const settled = await api.readSignal(RequestSettled, asked.request, context);
				if (settled === undefined) return { kind: "sleep", signals: [RequestSettled.key(asked.request)] };
				return answered(settledOutcome(settled));
			}
			const parsed = toAskInput(args);
			if (parsed.kind === "refused") throw invalid("args", `ask: ${parsed.problem}`);
			if (parsed.kind === "usage") return answered({ usage: ASK_USAGE });
			const receipt = await raiseAsAgents(
				AskRequest,
				{ input: parsed.input, why: "" },
				withRequestInvocation(api, context),
			);
			if (receipt.status === "declined" || receipt.status === "closed" || receipt.status === "expired") {
				return answered({ status: receipt.status });
			}
			await api.memo(ASK_ASKED, { request: receipt.request }, context);
			return { kind: "sleep", signals: [RequestSettled.key(receipt.request)] };
		},
	});
}

function nextStepsTool() {
	return defineTool({
		name: NEXT_STEPS_TOOL,
		description:
			"Offers selectable next steps at the end of a reply: a card under the reply with the options to pick from " +
			"(one, or several while `multi` is true) and a free-text row when `other` is true. Call it at a choice " +
			'point or when the reply would end with "say the word and I\'ll…", instead of asking in prose. Provide ' +
			`${OPTIONS_MIN} to ${OPTIONS_MAX} short options; mark recommended ones with \`rec\` and risky ones (that ` +
			"could damage files, a build or money) with `risky`, as 1-based indexes. Waits for the person's pick: returns " +
			'`{ status: "resolved", text }` with it as the message they sent, or `{ status: "declined" | "closed" | ' +
			'"expired" }` when nobody picked.',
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
		structuredOutputSchema: NextStepsToolResult,
		execute: async (args, api, context) => {
			const asked = await api.memo<Asked>(STEPS_ASKED, context);
			if (asked !== undefined) {
				const settled = await api.readSignal(RequestSettled, asked.request, context);
				if (settled === undefined) return { kind: "sleep", signals: [RequestSettled.key(asked.request)] };
				return answered(settledOutcome(settled));
			}
			const parsed = toNextStepsInput(args);
			if (parsed.kind === "refused") throw invalid("args", `next-steps: ${parsed.problem}`);
			const receipt = await raiseAsAgents(
				NextStepsRequest,
				{ input: parsed.input, why: "" },
				withRequestInvocation(api, context),
			);
			if (receipt.status === "declined" || receipt.status === "closed" || receipt.status === "expired") {
				return answered({ status: receipt.status });
			}
			await api.memo(STEPS_ASKED, { request: receipt.request }, context);
			return { kind: "sleep", signals: [RequestSettled.key(receipt.request)] };
		},
	});
}
