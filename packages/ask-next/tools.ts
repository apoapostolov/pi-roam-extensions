// The agents' tools (`apo__ask_next__tools__ask`, `__next_steps` and `__artifacts`): each raises its request from its
// own call and parks the call on that request's settlement (`RequestSettled`); the person's answer wakes it, and the
// tool returns the outcome — `{ status: "resolved", text }` with the message the card sent (the person's answer), or
// how the request ended when nobody answered. `ask({})` and `artifacts({})` answer the usage text instead of asking.

import {
	arr,
	bool,
	int,
	invalid,
	num,
	obj,
	oneOf,
	opt,
	type PersonId,
	type RequestId,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import {
	RequestSettled,
	type RequestSettledValue,
	raiseAsAgents,
	type SignalState,
	withRequestInvocation,
} from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool } from "@earendil-works/pi-roam/v1/worker/harness";
import { ARTIFACTS_USAGE, toArtifactsInput } from "./artifacts.ts";
import { ASK_USAGE, toAskInput } from "./ask-input.ts";
import { CONSENT_USAGE, toConsentInput } from "./consent.ts";
import {
	ARTIFACTS_MAX,
	ARTIFACTS_MIN,
	ArtifactsRequest,
	type AskNextOutcome,
	AskRequest,
	CHOICES_MAX,
	type ConsentInput,
	ConsentRequest,
	GrillRequest,
	GrillShowIf,
	NextStepsRequest,
	PointRequest,
	PROMPTS_MAX,
	PreferRequest,
	PrioritizeRequest,
	ProceedRequest,
	RedlineRequest,
	SecretRequest,
	TargetRequest,
	VoteRequest,
} from "./contract.ts";
import { GRILL_USAGE, toGrillInput } from "./grill.ts";
import {
	ARTIFACTS_TOOL,
	ASK_TOOL,
	CONSENT_TOOL,
	GRILL_TOOL,
	NEXT_STEPS_TOOL,
	POINT_TOOL,
	PREFER_TOOL,
	PRIORITIZE_TOOL,
	PROCEED_TOOL,
	REDLINE_TOOL,
	SECRET_TOOL,
	TARGET_TOOL,
	VOTE_TOOL,
} from "./names.ts";
import { askNextPlugin } from "./plugin.ts";
import { POINT_USAGE, toPointInput } from "./point.ts";
import { PREFER_USAGE, toPreferInput } from "./prefer.ts";
import { PRIORITIZE_USAGE, toPrioritizeInput } from "./prioritize.ts";
import { PROCEED_USAGE, toProceedInput } from "./proceed.ts";
import { REDLINE_USAGE, toRedlineInput } from "./redline.ts";
import { SECRET_USAGE, toSecretInput } from "./secret.ts";
import { OPTIONS_MAX, OPTIONS_MIN, toNextStepsInput } from "./steps.ts";
import { TARGET_USAGE, toTargetInput } from "./target.ts";
import { toVoteInput, VOTE_USAGE } from "./vote.ts";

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

/** What `artifacts` returns: the outcome, or the usage text for `artifacts({})`. */
const ArtifactsToolResult = union([
	obj({ status: oneOf("resolved"), text: str() }),
	obj({ status: oneOf("declined", "closed", "expired") }),
	obj({ usage: str() }),
]);

/** The request a parked call asked about, kept in the call's task across its park. */
type Asked = { readonly request: RequestId };

/** The memo names of the three tools' asked requests. */
const ASK_ASKED = askNextPlugin.id("ask-asked");
const STEPS_ASKED = askNextPlugin.id("steps-asked");
const ARTIFACTS_ASKED = askNextPlugin.id("artifacts-asked");
const VOTE_ASKED = askNextPlugin.id("vote-asked");
const SECRET_ASKED = askNextPlugin.id("secret-asked");
const CONSENT_ASKED = askNextPlugin.id("consent-asked");
const TARGET_ASKED = askNextPlugin.id("target-asked");
const REDLINE_ASKED = askNextPlugin.id("redline-asked");
const GRILL_ASKED = askNextPlugin.id("grill-asked");
const PREFER_ASKED = askNextPlugin.id("prefer-asked");
const PRIORITIZE_ASKED = askNextPlugin.id("prioritize-asked");
const POINT_ASKED = askNextPlugin.id("point-asked");
const PROCEED_ASKED = askNextPlugin.id("proceed-asked");

const ToolChoice = obj({
	label: str({ min: 1, max: 200 }),
	description: opt(str({ max: 600 })),
});

const ToolPrompt = obj({
	title: str({ min: 1, max: 300 }),
	body: opt(str({ max: 4000 })),
	multiple: opt(bool()),
	choices: opt(arr(ToolChoice, { max: CHOICES_MAX })),
	kind: opt(oneOf("plain", "number", "range", "date", "datetime", "time", "window", "availability")),
	evidence: opt(bool()),
	min: opt(num()),
	max: opt(num()),
	step: opt(num()),
	unit: opt(str({ max: 40 })),
	from: opt(str({ max: 10 })),
	to: opt(str({ max: 10 })),
	days: opt(arr(str({ max: 20 }), { max: 7 })),
	slots: opt(arr(str({ max: 40 }), { max: 12 })),
});

/** The plugin's tools, offered through its tools kind. */
export function askNextTools() {
	return [
		askTool(),
		nextStepsTool(),
		artifactsTool(),
		voteTool(),
		secretTool(),
		consentTool(),
		targetTool(),
		redlineTool(),
		grillTool(),
		preferTool(),
		prioritizeTool(),
		pointTool(),
		proceedTool(),
	];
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
			'Asks a person one or more questions in a card under the reply: each question has choices (one or several, with `multiple: true`) or is answered in the person\'s own words, and can get a comment or a request to rephrase. With `handoff: true` it opens a handoff for a step only the person can do (sign-in, authorisation, hardware, another manual step) that they mark done or unable to complete. Use it for missing information or decisions before you continue; for 2+ choices at the end of a finished reply use next_steps, for one natural next action use proceed, for a consequential action use consent, and for secrets use secret. Waits for the person: returns `{ status: "resolved", text }` with the answers as the message they sent, or `{ status: "declined" | "closed" | "expired" }` when nobody answered. Call `ask({})` for usage.',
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
			'Offers 2–8 selectable next steps at the end of a reply: a card under the reply with the options to pick from (one, or several while `multi` is true) and a free-text row when `other` is true. Call it at a choice point when a finished reply offers a genuine choice among 2 or more next steps, instead of asking in prose. Provide short options; mark recommended ones with `rec` and risky ones (that could damage files, a build or money) with `risky`, as 1-based indexes. For one natural next action with no decision use proceed; for questions before you can continue use ask. Waits for the person\'s pick: returns `{ status: "resolved", text }` with it as the message they sent, or `{ status: "declined" | "closed" | "expired" }` when nobody picked.',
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

/** One artifact argument: a full path, an optional shown title and description. */
const ToolArtifact = obj({
	path: str({ min: 1, max: 2048 }),
	title: opt(str({ max: 200 })),
	description: opt(str({ max: 600 })),
});

function artifactsTool() {
	return defineTool({
		name: ARTIFACTS_TOOL,
		description:
			'Asks a person to choose between 2 to 6 artifacts (documents, images, videos or any files) in a card at the end of the reply: images show as thumbnails, videos play, text documents preview, and every artifact can be downloaded or copied (images and text); files open in the File pane. With `mode: "one"` (the default) one artifact is picked as the primary to work with and the rest stay as backups; `mode: "ranked"` lets up to `max` (2 to 6, default 3) be chosen in order, rank 1 first. Use it for files; for pairwise image or style taste use prefer, and for marking a region on one image use point. Call `artifacts({})` for usage. Waits for the person: returns `{ status: "resolved", text }` naming the primary and backups, or `{ status: "declined" | "closed" | "expired" }` when nobody chose.',
		parameters: obj({
			artifacts: opt(arr(ToolArtifact, { min: ARTIFACTS_MIN, max: ARTIFACTS_MAX })),
			title: opt(str({ max: 120 })),
			mode: opt(oneOf("one", "ranked")),
			max: opt(int({ min: 2, max: ARTIFACTS_MAX })),
		}),
		structuredOutputSchema: ArtifactsToolResult,
		execute: async (args, api, context) => {
			const asked = await api.memo<Asked>(ARTIFACTS_ASKED, context);
			if (asked !== undefined) {
				const settled = await api.readSignal(RequestSettled, asked.request, context);
				if (settled === undefined) return { kind: "sleep", signals: [RequestSettled.key(asked.request)] };
				return answered(settledOutcome(settled));
			}
			if (args.artifacts === undefined) return answered({ usage: ARTIFACTS_USAGE });
			const parsed = toArtifactsInput(args as Parameters<typeof toArtifactsInput>[0]);
			if (parsed.kind === "refused") throw invalid("args", `artifacts: ${parsed.problem}`);
			const receipt = await raiseAsAgents(
				ArtifactsRequest,
				{ input: parsed.input, why: "" },
				withRequestInvocation(api, context),
			);
			if (receipt.status === "declined" || receipt.status === "closed" || receipt.status === "expired") {
				return answered({ status: receipt.status });
			}
			await api.memo(ARTIFACTS_ASKED, { request: receipt.request }, context);
			return { kind: "sleep", signals: [RequestSettled.key(receipt.request)] };
		},
	});
}

function voteTool() {
	return defineTool({
		name: VOTE_TOOL,
		description:
			'Asks a group (or several people) to vote on a question in a card under the reply, with 2 to 12 choices. Counts and bars are live while options stay in place. With `multiple: true` a ballot picks several choices. Optional `voters` fixes the electorate to person ids; `quorum` closes as soon as that many ballots are cast; otherwise the vote closes after 15 minutes. `showVoters` shows voter names beside counts (anonymous counts by default). Use it for a group or live tally; for one person\'s choice use next_steps or ask. Call `vote({})` for usage. Waits for the person: returns `{ status: "resolved", text }` with the ordered tally, or the status it ended with.',
		parameters: obj({
			title: opt(str({ max: 300 })),
			body: opt(str({ max: 4000 })),
			choices: opt(
				arr(obj({ label: str({ min: 1, max: 200 }), description: opt(str({ max: 600 })) }), {
					min: 2,
					max: CHOICES_MAX,
				}),
			),
			multiple: opt(bool()),
			voters: opt(arr(str({ min: 1, max: 120 }), { max: 100 })),
			quorum: opt(int({ min: 0, max: 100 })),
			showVoters: opt(bool()),
		}),
		structuredOutputSchema: AskToolResult,
		execute: async (args, api, context) => {
			const asked = await api.memo<Asked>(VOTE_ASKED, context);
			if (asked !== undefined) {
				const settled = await api.readSignal(RequestSettled, asked.request, context);
				if (settled === undefined) return { kind: "sleep", signals: [RequestSettled.key(asked.request)] };
				return answered(settledOutcome(settled));
			}
			if (args.title === undefined && args.choices === undefined) return answered({ usage: VOTE_USAGE });
			const parsed = toVoteInput({
				title: args.title,
				body: args.body,
				choices: args.choices ?? [],
				multiple: args.multiple,
				voters: args.voters,
				quorum: args.quorum,
				showVoters: args.showVoters,
			});
			if (parsed.kind === "refused") throw invalid("args", `vote: ${parsed.problem}`);
			const to = parsed.input.voters.length > 0 ? (parsed.input.voters as unknown as PersonId[]) : undefined;
			const receipt = await raiseAsAgents(
				VoteRequest,
				{ input: parsed.input, why: "", ...(to === undefined ? {} : { to }) },
				withRequestInvocation(api, context),
			);
			if (receipt.status === "declined" || receipt.status === "closed" || receipt.status === "expired") {
				return answered({ status: receipt.status });
			}
			await api.memo(VOTE_ASKED, { request: receipt.request }, context);
			return { kind: "sleep", signals: [RequestSettled.key(receipt.request)] };
		},
	});
}

function secretTool() {
	return defineTool({
		name: SECRET_TOOL,
		description:
			'Asks a person for a secret (a token, key or password) in a masked card under the reply. The card stores the value directly in Pi\'s vault on the server; the secret never enters the request, answer, draft, transcript, logs or model. Call `secret({ name, description?, replace? })` with a short name and why it is needed; `replace: true` allows overwriting a secret already stored for this request. Never request secrets in prose or through ask. Call `secret({})` for usage. Waits for the person: returns `{ status: "resolved", text }` with a reference (`secret_…`) and the last characters, or `{ status: "declined" | "closed" | "expired" }` when nobody answered.',
		parameters: obj({
			name: opt(str({ min: 1, max: 200 })),
			description: opt(str({ max: 1000 })),
			replace: opt(bool()),
		}),
		structuredOutputSchema: AskToolResult,
		execute: async (args, api, context) => {
			const asked = await api.memo<Asked>(SECRET_ASKED, context);
			if (asked !== undefined) {
				const settled = await api.readSignal(RequestSettled, asked.request, context);
				if (settled === undefined) return { kind: "sleep", signals: [RequestSettled.key(asked.request)] };
				return answered(settledOutcome(settled));
			}
			const parsed = toSecretInput(args);
			if (parsed.kind === "refused") throw invalid("args", `secret: ${parsed.problem}`);
			if (parsed.kind === "usage") return answered({ usage: SECRET_USAGE });
			const receipt = await raiseAsAgents(
				SecretRequest,
				{ input: parsed.input, why: "" },
				withRequestInvocation(api, context),
			);
			if (receipt.status === "declined" || receipt.status === "closed" || receipt.status === "expired") {
				return answered({ status: receipt.status });
			}
			await api.memo(SECRET_ASKED, { request: receipt.request }, context);
			return { kind: "sleep", signals: [RequestSettled.key(receipt.request)] };
		},
	});
}

function consentTool() {
	return defineTool({
		name: CONSENT_TOOL,
		description:
			'Asks a person to allow or deny one exact consequential action in a card under the reply. Provide `action` ({ kind: command|edit|http|other, summary, details } with the exact command, diff or request), 1–8 consequence `impacts`, `risk` (low, medium or high) and optional `scopes` (once and session by default; include place only when explicitly needed, valid for 24 hours). High-risk actions require typing a confirmation `phrase` (default: the action summary). Use it for consequential actions; for a safe single next action use proceed, and for questions use ask. Call `consent({})` for usage. Waits for the person: returns `{ status: "resolved", text }` with the decision and scope, or the status it ended with.',
		parameters: obj({
			action: opt(
				obj({
					kind: oneOf("command", "edit", "http", "other"),
					summary: str({ min: 1, max: 300 }),
					details: opt(str({ max: 4000 })),
				}),
			),
			impacts: opt(arr(str({ min: 1, max: 500 }), { max: 8 })),
			risk: opt(oneOf("low", "medium", "high")),
			scopes: opt(arr(oneOf("once", "session", "place"), { max: 3 })),
			phrase: opt(str({ max: 120 })),
		}),
		structuredOutputSchema: AskToolResult,
		execute: async (args, api, context) => {
			const asked = await api.memo<Asked>(CONSENT_ASKED, context);
			if (asked !== undefined) {
				const settled = await api.readSignal(RequestSettled, asked.request, context);
				if (settled === undefined) return { kind: "sleep", signals: [RequestSettled.key(asked.request)] };
				return answered(settledOutcome(settled));
			}
			const parsed = toConsentInput(args);
			if (parsed.kind === "refused") throw invalid("args", `consent: ${parsed.problem}`);
			if (parsed.kind === "usage") return answered({ usage: CONSENT_USAGE });
			const receipt = await raiseAsAgents(
				ConsentRequest,
				{ input: parsed.input as ConsentInput, why: "" },
				withRequestInvocation(api, context),
			);
			if (receipt.status === "declined" || receipt.status === "closed" || receipt.status === "expired") {
				return answered({ status: receipt.status });
			}
			await api.memo(CONSENT_ASKED, { request: receipt.request }, context);
			return { kind: "sleep", signals: [RequestSettled.key(receipt.request)] };
		},
	});
}

function targetTool() {
	return defineTool({
		name: TARGET_TOOL,
		description:
			'Asks a person to pick the working target in a card under the reply: the machine, folder, branch and/or session to work with. `parts` is a subset of machine, folder, branch, session (default: machine and folder); `branches` may offer branch suggestions; `title` and `body` explain the task. The card lists reachable machines, browses folders, offers a branch field and lists the person\'s sessions in the project for a handoff target. Use it instead of asking for a path, machine or session in prose; ask handles other missing details. Call `target({})` for usage. Waits for the person: returns `{ status: "resolved", text }` with the chosen target, or the status it ended with. No handoff message is sent automatically.',
		parameters: obj({
			title: opt(str({ max: 120 })),
			body: opt(str({ max: 1000 })),
			parts: opt(arr(oneOf("machine", "folder", "branch", "session"), { max: 4 })),
			branches: opt(arr(str({ max: 200 }), { max: 20 })),
		}),
		structuredOutputSchema: AskToolResult,
		execute: async (args, api, context) => {
			const asked = await api.memo<Asked>(TARGET_ASKED, context);
			if (asked !== undefined) {
				const settled = await api.readSignal(RequestSettled, asked.request, context);
				if (settled === undefined) return { kind: "sleep", signals: [RequestSettled.key(asked.request)] };
				return answered(settledOutcome(settled));
			}
			const parsed = toTargetInput(args);
			if (parsed.kind === "refused") throw invalid("args", `target: ${parsed.problem}`);
			if (parsed.kind === "usage") return answered({ usage: TARGET_USAGE });
			const receipt = await raiseAsAgents(
				TargetRequest,
				{ input: parsed.input, why: "" },
				withRequestInvocation(api, context),
			);
			if (receipt.status === "declined" || receipt.status === "closed" || receipt.status === "expired") {
				return answered({ status: receipt.status });
			}
			await api.memo(TARGET_ASKED, { request: receipt.request }, context);
			return { kind: "sleep", signals: [RequestSettled.key(receipt.request)] };
		},
	});
}

function redlineTool() {
	return defineTool({
		name: REDLINE_TOOL,
		description:
			'Asks a person to review a document or diff block by block in a card under the reply. Provide `title`, an optional `intro`, `mode` ("sections" for markdown sections or "diff" for unified diff hunks) and 1–30 `blocks` `{ title?, body }`. The person accepts, rejects or edits each block and may leave a comment; all blocks must be decided before sending; the verdict is approve or request changes (inferred, overridable). Use it for document or diff edits and comments; for simple approval use ask or proceed. Call `redline({})` for usage. Waits for the person: returns `{ status: "resolved", text }` with the verdict, decisions, comments and reconstructed content, or how the request ended.',
		parameters: obj({
			title: opt(str({ min: 1, max: 200 })),
			intro: opt(str({ max: 2000 })),
			mode: opt(oneOf("sections", "diff")),
			blocks: opt(arr(obj({ title: opt(str({ max: 300 })), body: str({ min: 1, max: 20_000 }) }), { max: 30 })),
		}),
		structuredOutputSchema: AskToolResult,
		execute: async (args, api, context) => {
			const asked = await api.memo<Asked>(REDLINE_ASKED, context);
			if (asked !== undefined) {
				const settled = await api.readSignal(RequestSettled, asked.request, context);
				if (settled === undefined) return { kind: "sleep", signals: [RequestSettled.key(asked.request)] };
				return answered(settledOutcome(settled));
			}
			const parsed = toRedlineInput(args);
			if (parsed.kind === "refused") throw invalid("args", `redline: ${parsed.problem}`);
			if (parsed.kind === "usage") return answered({ usage: REDLINE_USAGE });
			const receipt = await raiseAsAgents(
				RedlineRequest,
				{ input: parsed.input, why: "" },
				withRequestInvocation(api, context),
			);
			if (receipt.status === "declined" || receipt.status === "closed" || receipt.status === "expired") {
				return answered({ status: receipt.status });
			}
			await api.memo(REDLINE_ASKED, { request: receipt.request }, context);
			return { kind: "sleep", signals: [RequestSettled.key(receipt.request)] };
		},
	});
}

function grillTool() {
	return defineTool({
		name: GRILL_TOOL,
		description:
			'Asks a person an adaptive plan interview in a one-question-at-a-time wizard with a question rail, progress, typed answers, frontier rounds and Review. Provide `title`, optional `intro`, `rounds` (auto or manual) and 2–100 `questions` `{ id, title, body?, choices?, kind?, min?, max?, step?, unit?, from?, to?, days?, slots?, recommendation?: { value, why }, showIf?, section?, round?, coverage?, critical?, context?, probe? }`. A question with no choices and no kind is free text; kind adds number/range/date/datetime/time/window/availability/evidence; `showIf` (one `{ id, equals }` or `{ all }`/`{ any }`) references only earlier questions. The card has a clickable all-question rail, Back/Next, Ask later, Not sure, Map/search, kept hidden-branch answers, coverage, confirmation and synthesis Review. Use it for a branching multi-question plan interview; use ask for a few quick questions. Call `grill({})` for usage. Waits for the person: returns `{ status: "resolved", text }` with the summary and decisions/open items, or the status it ended with.',
		parameters: obj({
			title: opt(str({ min: 1, max: 200 })),
			intro: opt(str({ max: 2000 })),
			rounds: opt(oneOf("auto", "manual")),
			questions: opt(
				arr(
					obj({
						id: str({ min: 1, max: 40 }),
						title: str({ min: 1, max: 300 }),
						body: opt(str({ max: 2000 })),
						choices: opt(
							arr(
								obj({
									label: str({ min: 1, max: 200 }),
									description: opt(str({ max: 600 })),
									recommended: opt(bool()),
								}),
								{ max: 12 },
							),
						),
						kind: opt(
							oneOf(
								"choice",
								"text",
								"number",
								"range",
								"date",
								"datetime",
								"time",
								"window",
								"availability",
								"evidence",
							),
						),
						min: opt(num()),
						max: opt(num()),
						step: opt(num()),
						unit: opt(str({ max: 40 })),
						from: opt(str({ max: 10 })),
						to: opt(str({ max: 10 })),
						days: opt(arr(str({ max: 20 }), { max: 7 })),
						slots: opt(arr(str({ max: 40 }), { max: 12 })),
						recommendation: opt(obj({ value: str({ min: 1, max: 300 }), why: opt(str({ max: 600 })) })),
						showIf: opt(GrillShowIf),
						section: opt(str({ max: 120 })),
						round: opt(int({ min: 1, max: 50 })),
						coverage: opt(arr(str({ min: 1, max: 40 }), { max: 12 })),
						critical: opt(bool()),
						context: opt(str({ max: 1000 })),
						probe: opt(oneOf("failure", "worst-case", "scale", "security")),
					}),
					{ max: 100 },
				),
			),
		}),
		structuredOutputSchema: AskToolResult,
		execute: async (args, api, context) => {
			const asked = await api.memo<Asked>(GRILL_ASKED, context);
			if (asked !== undefined) {
				const settled = await api.readSignal(RequestSettled, asked.request, context);
				if (settled === undefined) return { kind: "sleep", signals: [RequestSettled.key(asked.request)] };
				return answered(settledOutcome(settled));
			}
			const parsed = toGrillInput(args);
			if (parsed.kind === "refused") throw invalid("args", `grill: ${parsed.problem}`);
			if (parsed.kind === "usage") return answered({ usage: GRILL_USAGE });
			const receipt = await raiseAsAgents(
				GrillRequest,
				{ input: parsed.input, why: "" },
				withRequestInvocation(api, context),
			);
			if (receipt.status === "declined" || receipt.status === "closed" || receipt.status === "expired") {
				return answered({ status: receipt.status });
			}
			await api.memo(GRILL_ASKED, { request: receipt.request }, context);
			return { kind: "sleep", signals: [RequestSettled.key(receipt.request)] };
		},
	});
}

function preferTool() {
	return defineTool({
		name: PREFER_TOOL,
		description:
			'Asks a person to compare pairs of images or taste cards one at a time and returns a preference profile. Provide `title`, optional `intro` and 1–12 `pairs` `{ a, b }`; each item is `{ path?, label, description? }` (a full image path on the session\'s machine, or a labelled style card). For each pair the person picks A, B, Tie or Neither and may leave a comment. Use it to compare images or styles pairwise; use artifacts to choose files and point to annotate one image. Call `prefer({})` for usage. Waits for the person: returns `{ status: "resolved", text }` with the picks, comments and tally, or the status it ended with.',
		parameters: obj({
			title: opt(str({ min: 1, max: 200 })),
			intro: opt(str({ max: 2000 })),
			pairs: opt(
				arr(
					obj({
						a: obj({
							path: opt(str({ max: 2048 })),
							label: str({ min: 1, max: 200 }),
							description: opt(str({ max: 600 })),
						}),
						b: obj({
							path: opt(str({ max: 2048 })),
							label: str({ min: 1, max: 200 }),
							description: opt(str({ max: 600 })),
						}),
					}),
					{ max: 12 },
				),
			),
		}),
		structuredOutputSchema: AskToolResult,
		execute: async (args, api, context) => {
			const asked = await api.memo<Asked>(PREFER_ASKED, context);
			if (asked !== undefined) {
				const settled = await api.readSignal(RequestSettled, asked.request, context);
				if (settled === undefined) return { kind: "sleep", signals: [RequestSettled.key(asked.request)] };
				return answered(settledOutcome(settled));
			}
			const parsed = toPreferInput(args);
			if (parsed.kind === "refused") throw invalid("args", `prefer: ${parsed.problem}`);
			if (parsed.kind === "usage") return answered({ usage: PREFER_USAGE });
			const receipt = await raiseAsAgents(
				PreferRequest,
				{ input: parsed.input, why: "" },
				withRequestInvocation(api, context),
			);
			if (receipt.status === "declined" || receipt.status === "closed" || receipt.status === "expired") {
				return answered({ status: receipt.status });
			}
			await api.memo(PREFER_ASKED, { request: receipt.request }, context);
			return { kind: "sleep", signals: [RequestSettled.key(receipt.request)] };
		},
	});
}

function prioritizeTool() {
	return defineTool({
		name: PRIORITIZE_TOOL,
		description:
			'Asks a person to prioritize or allocate across 2–12 items and returns the order, scores and normalized shares. Modes: "rank" (order all items), "pairwise" (A/B or tie picks over pairs, returns wins and order), "points" (split a total, default 100), "budget" (split a total with per-item min/max) and "weights" (0–10 per item). Provide `title`, optional `body`, `items` `{ id, label, description?, min?, max?, unit? }`, optional `total`, `pairs` and `allowTies`. Points and budget cap at the total and move other items back proportionally. Use it to rank, compare or allocate items; use next_steps to choose among next actions and prefer for pairwise image or style taste. Call `prioritize({})` for usage. Waits for the person: returns `{ status: "resolved", text }` with the result, or the status it ended with.',
		parameters: obj({
			title: opt(str({ max: 200 })),
			body: opt(str({ max: 2000 })),
			mode: opt(oneOf("rank", "pairwise", "points", "budget", "weights")),
			items: opt(
				arr(
					obj({
						id: str({ min: 1, max: 80 }),
						label: str({ min: 1, max: 200 }),
						description: opt(str({ max: 600 })),
						min: opt(num()),
						max: opt(num()),
						unit: opt(str({ max: 40 })),
					}),
					{ max: 12 },
				),
			),
			total: opt(num()),
			pairs: opt(
				arr(
					obj({
						a: str({ min: 1, max: 80 }),
						b: str({ min: 1, max: 80 }),
					}),
					{ max: 66 },
				),
			),
			allowTies: opt(bool()),
		}),
		structuredOutputSchema: AskToolResult,
		execute: async (args, api, context) => {
			const asked = await api.memo<Asked>(PRIORITIZE_ASKED, context);
			if (asked !== undefined) {
				const settled = await api.readSignal(RequestSettled, asked.request, context);
				if (settled === undefined) return { kind: "sleep", signals: [RequestSettled.key(asked.request)] };
				return answered(settledOutcome(settled));
			}
			const parsed = toPrioritizeInput(args);
			if (parsed.kind === "refused") throw invalid("args", `prioritize: ${parsed.problem}`);
			if (parsed.kind === "usage") return answered({ usage: PRIORITIZE_USAGE });
			const receipt = await raiseAsAgents(
				PrioritizeRequest,
				{ input: parsed.input, why: "" },
				withRequestInvocation(api, context),
			);
			if (receipt.status === "declined" || receipt.status === "closed" || receipt.status === "expired") {
				return answered({ status: receipt.status });
			}
			await api.memo(PRIORITIZE_ASKED, { request: receipt.request }, context);
			return { kind: "sleep", signals: [RequestSettled.key(receipt.request)] };
		},
	});
}

function pointTool() {
	return defineTool({
		name: POINT_TOOL,
		description:
			'Asks a person to point at, box, lasso or outline a polygon on an image or screenshot on the session\'s machine, with optional comments and cropped PNG outputs. Provide `image` `{ path, label? }`, optional `title`, `question`, `mode` ("point"|"box"|"lasso"|"polygon"), `multiple`, `maxMarks` and `crop`. Use it to mark a region on one image; use prefer when choosing between images or styles. Call `point({})` for usage. Waits for the person: returns `{ status: "resolved", text }` with normalized coordinates, natural dimensions and crop paths, or the status it ended with.',
		parameters: obj({
			title: opt(str({ max: 200 })),
			question: opt(str({ max: 1000 })),
			image: opt(obj({ path: str({ max: 2048 }), label: opt(str({ max: 200 })) })),
			mode: opt(oneOf("point", "box", "lasso", "polygon")),
			maxMarks: opt(int({ min: 1, max: 20 })),
			multiple: opt(bool()),
			crop: opt(bool()),
		}),
		structuredOutputSchema: AskToolResult,
		execute: async (args, api, context) => {
			const asked = await api.memo<Asked>(POINT_ASKED, context);
			if (asked !== undefined) {
				const settled = await api.readSignal(RequestSettled, asked.request, context);
				if (settled === undefined) return { kind: "sleep", signals: [RequestSettled.key(asked.request)] };
				return answered(settledOutcome(settled));
			}
			const parsed = toPointInput(args);
			if (parsed.kind === "refused") throw invalid("args", `point: ${parsed.problem}`);
			if (parsed.kind === "usage") return answered({ usage: POINT_USAGE });
			const receipt = await raiseAsAgents(
				PointRequest,
				{ input: parsed.input, why: "" },
				withRequestInvocation(api, context),
			);
			if (receipt.status === "declined" || receipt.status === "closed" || receipt.status === "expired") {
				return answered({ status: receipt.status });
			}
			await api.memo(POINT_ASKED, { request: receipt.request }, context);
			return { kind: "sleep", signals: [RequestSettled.key(receipt.request)] };
		},
	});
}

function proceedTool() {
	return defineTool({
		name: PROCEED_TOOL,
		description:
			'Asks a person to approve one natural next action and start it, with only the minimal Proceed and Propose alternative button row. Use it only when there is exactly one obvious continuation and no decision or branching for the person to make; use next_steps for 2+ options, ask for a decision or missing information, and artifacts for a file choice. Provide a short `action` label and optional `detail`. Never also ask for approval in prose. Call `proceed({})` for usage. Waits for the person: returns `{ status: "resolved", text }` with the approval or alternative request, or the status it ended with.',
		parameters: obj({
			action: opt(str({ max: 300 })),
			detail: opt(str({ max: 2000 })),
		}),
		structuredOutputSchema: AskToolResult,
		execute: async (args, api, context) => {
			const asked = await api.memo<Asked>(PROCEED_ASKED, context);
			if (asked !== undefined) {
				const settled = await api.readSignal(RequestSettled, asked.request, context);
				if (settled === undefined) return { kind: "sleep", signals: [RequestSettled.key(asked.request)] };
				return answered(settledOutcome(settled));
			}
			const parsed = toProceedInput(args);
			if (parsed.kind === "refused") throw invalid("args", `proceed: ${parsed.problem}`);
			if (parsed.kind === "usage") return answered({ usage: PROCEED_USAGE });
			const receipt = await raiseAsAgents(
				ProceedRequest,
				{ input: parsed.input, why: "" },
				withRequestInvocation(api, context),
			);
			if (receipt.status === "declined" || receipt.status === "closed" || receipt.status === "expired") {
				return answered({ status: receipt.status });
			}
			await api.memo(PROCEED_ASKED, { request: receipt.request }, context);
			return { kind: "sleep", signals: [RequestSettled.key(receipt.request)] };
		},
	});
}
