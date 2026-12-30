// The ask & next steps tools kind (`apo.ask-next.tools`, one switch per tool, seeded in Pi), and the two requests the
// agents raise: questions with choices, free text, comments and handoffs (`apo.ask-next.prompts`), and next-step
// options offered under a reply (`apo.ask-next.options`). Data only: every facet imports it.

import {
	arr,
	bool,
	bytes,
	custom,
	type IdOf,
	int,
	method,
	nul,
	num,
	obj,
	oneOf,
	opt,
	participant,
	Server,
	type Static,
	str,
	union,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { switchSchemas, toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { decideConsent, validateConsentAnswer } from "./consent.ts";
import { buildGrillResult, validateGrillAnswer } from "./grill.ts";
import { messages } from "./messages.ts";
import { askNextPlugin } from "./plugin.ts";
import { buildPointResult, validatePointAnswer } from "./point.ts";
import { preferSummary, validatePreferAnswer } from "./prefer.ts";
import { buildPrioritizeResult, validatePrioritizeAnswer } from "./prioritize.ts";
import { buildProceedResult, validateProceedAnswer } from "./proceed.ts";
import { buildRedlineResult, validateRedlineAnswer } from "./redline.ts";
import { decideVote, validateVoteAnswer } from "./vote.ts";

/** The plugin's message catalog, for translations. */
export { messages } from "./messages.ts";

/** The tools kind's first version: only the two switches. */
export const ASK_NEXT_SWITCHES_V1 = ["ask", "next_steps"] as const;
export const AskNextToolsKindV1 = askNextPlugin.thing("tools", toolSwitches(ASK_NEXT_SWITCHES_V1, "Ask & Next Steps"));

/** The plugin's tool switches at version 4: the three tools before vote, secret, consent, target, redline, grill and prefer. */
export const ASK_NEXT_SWITCHES_V4 = ["ask", "next_steps", "artifacts"] as const;

/** Version 5's switches: vote, secret, consent, target, redline, grill and prefer (frozen). */
export const ASK_NEXT_SWITCHES_V5 = [
	...ASK_NEXT_SWITCHES_V4,
	"vote",
	"secret",
	"consent",
	"target",
	"redline",
	"grill",
	"prefer",
] as const;

/** Version 6's switches: prioritize and point (frozen). */
export const ASK_NEXT_SWITCHES_V6 = [...ASK_NEXT_SWITCHES_V5, "prioritize", "point"] as const;

/** The plugin's tool switches, in the order Settings shows them: the last part of each tool's name. */
export const ASK_NEXT_SWITCHES = [...ASK_NEXT_SWITCHES_V6, "proceed"] as const;

/** Version 2's five card settings (frozen: they are that version's schemas). */
const V2_SETTING_NAMES = ["recommended", "risky", "askOther", "askComments", "askRephrase"] as const;
const V2_SETTINGS = obj({
	recommended: bool(),
	risky: bool(),
	askOther: bool(),
	askComments: bool(),
	askRephrase: bool(),
});

/**
 * Version 2: the tools kind also keeps the cards' settings — `recommended` and `risky` for the next-steps card, and
 * `askOther`, `askComments` and `askRephrase` for the ask card — set by `setSetting` (Edit gives it; Read gives the
 * values to the cards). Added members leave a version 1 thing readable.
 */
export const AskNextToolsKindV2 = AskNextToolsKindV1.evolve((e) =>
	e
		.addMembers({
			state: {
				recommended: bool(),
				risky: bool(),
				askOther: bool(),
				askComments: bool(),
				askRephrase: bool(),
			},
			methods: {
				setSetting: method(obj({ name: oneOf(...V2_SETTING_NAMES), on: bool() }), V2_SETTINGS),
			},
		})
		.changeTick("read", { gives: ["disabled", ...V2_SETTING_NAMES] })
		.changeTick("edit", { gives: ["read", "switchTool", "setSetting"] }),
);

/** The cards' settings, by their names: the cards, the Proceed button and the settings page read them from the thing in effect at their place. */
export const ASK_NEXT_SETTING_NAMES = [...V2_SETTING_NAMES, "proceed"] as const;
export type AskNextSettingName = (typeof ASK_NEXT_SETTING_NAMES)[number];

/** The cards' settings of an ask & next steps thing: the five card settings and the reply's Proceed button. */
export const AskNextSettings = obj({
	recommended: bool(),
	risky: bool(),
	askOther: bool(),
	askComments: bool(),
	askRephrase: bool(),
	proceed: bool(),
});
export type AskNextSettings = Static<typeof AskNextSettings>;

/** Until changed: recommended options marked and picked, risky not marked; ask takes own words, comments and rephrase; a reply offering one action gets Proceed. */
export const ASK_NEXT_SETTINGS_DEFAULTS: AskNextSettings = {
	recommended: true,
	risky: false,
	askOther: true,
	askComments: true,
	askRephrase: true,
	proceed: true,
};

/** What a card reads for the settings: the settings, by their names. */
export const ASK_NEXT_SETTINGS_READ = ASK_NEXT_SETTING_NAMES;

/**
 * Version 3: the kind also keeps `proceed`, whether a finished reply that offers one action in words gets the
 * one-click Proceed button under it, set by `setProceed` (a new method, so the version 2 `setSetting` stays as it
 * was); Read gives it too.
 */
export const AskNextToolsKindV3 = AskNextToolsKindV2.evolve((e) =>
	e
		.addState("proceed", bool())
		.addMethod("setProceed", obj({ on: bool() }), bool())
		.changeTick("read", { gives: ["disabled", ...ASK_NEXT_SETTING_NAMES] })
		.changeTick("edit", { gives: ["read", "switchTool", "setSetting", "setProceed"] }),
);

const { Tool: AskNextSwitchV4, Disabled: AskNextDisabledV4 } = switchSchemas(ASK_NEXT_SWITCHES_V4);

/**
 * Version 4: a third switch, `artifacts`, for the artifact choice tool. A version 3 thing keeps its stored switches;
 * the new switch starts on.
 */
export const AskNextToolsKindV4 = AskNextToolsKindV3.evolve(
	(e) =>
		e
			.state("disabled", AskNextDisabledV4)
			.method("switchTool", obj({ tool: AskNextSwitchV4, on: bool() }), AskNextDisabledV4),
	{ input: obj({ disabled: AskNextDisabledV4 }) },
);

const { Tool: AskNextSwitchV5, Disabled: AskNextDisabledV5 } = switchSchemas(ASK_NEXT_SWITCHES_V5);

/**
 * Version 5: the switches of vote, secret, consent, target, redline, grill and prefer. Older things keep their stored
 * switches; the new switches start on.
 */
export const AskNextToolsKindV5 = AskNextToolsKindV4.evolve(
	(e) =>
		e
			.state("disabled", AskNextDisabledV5)
			.method("switchTool", obj({ tool: AskNextSwitchV5, on: bool() }), AskNextDisabledV5),
	{ input: obj({ disabled: AskNextDisabledV5 }) },
);

const { Tool: AskNextSwitchV6, Disabled: AskNextDisabledV6 } = switchSchemas(ASK_NEXT_SWITCHES_V6);

/**
 * Version 6: adds the switches of prioritize and point. Older things keep their stored switches; the new switches
 * start on.
 */
export const AskNextToolsKindV6 = AskNextToolsKindV5.evolve(
	(e) =>
		e
			.state("disabled", AskNextDisabledV6)
			.method("switchTool", obj({ tool: AskNextSwitchV6, on: bool() }), AskNextDisabledV6),
	{ input: obj({ disabled: AskNextDisabledV6 }) },
);

const { Tool: AskNextSwitch, Disabled: AskNextDisabled } = switchSchemas(ASK_NEXT_SWITCHES);

/**
 * Version 7: adds the `proceed` tool switch. Older things keep their stored switches; the new switch starts on.
 */
export const AskNextToolsKind = AskNextToolsKindV6.evolve(
	(e) =>
		e
			.state("disabled", AskNextDisabled)
			.method("switchTool", obj({ tool: AskNextSwitch, on: bool() }), AskNextDisabled),
	{ input: obj({ disabled: AskNextDisabled }) },
);

/** The tools: one switch per tool, plus the cards' settings; Use gives the agents the tools switched on. Seeded in Pi. */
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
export const AskPromptKind = oneOf("plain", "number", "range", "date", "datetime", "time", "window", "availability");
export type AskPromptKind = Static<typeof AskPromptKind>;

export const AskPrompt = obj({
	title: str({ min: 1, max: 300 }),
	body: str({ max: 4000 }),
	multiple: bool(),
	choices: arr(AskChoice, { max: CHOICES_MAX }),
	kind: opt(AskPromptKind),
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
export const AskEvidence = obj({
	question: str({ max: 300 }),
	name: str({ max: 300 }),
	path: str({ max: 2048 }),
});
export type AskEvidence = Static<typeof AskEvidence>;

export const AskAnswer = obj({
	text: str({ min: 1, max: 32000 }),
	evidence: opt(arr(AskEvidence, { max: 20 })),
});
export type AskAnswer = Static<typeof AskAnswer>;

/**
 * What an ask or next-steps tool returns once its request settled: `resolved` with the message the card sent (its
 * `text`), or how the request ended without an answer. Both requests are `notice: false`: settling wakes the parked
 * tool call with this (`RequestSettled`), and the card itself shows the answer.
 */
export const AskNextOutcome = union([
	obj({ status: oneOf("resolved"), text: str() }),
	obj({ status: oneOf("declined", "closed", "expired") }),
]);
export type AskNextOutcome = Static<typeof AskNextOutcome>;

/**
 * The agents' ask (`apo.ask-next.prompts`): one or more questions answered in a card under the reply, or a handoff
 * for a manual step the person marks done or unable to complete. The first answer settles it; the parked tool call
 * wakes with the outcome and its text (the person's message).
 */
export const AskRequest = askNextPlugin.request("prompts", {
	version: 3,
	input: AskInput,
	answer: AskAnswer,
	migrate: {
		input: (old) => old as AskInput,
		answer: (old) => old as AskAnswer,
	},
	title: messages.message("askLabel"),
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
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
 * free-text row. The first answer settles it; the parked tool call wakes with the outcome and its text (the person's
 * message).
 */
export const NextStepsRequest = askNextPlugin.request("options", {
	version: 1,
	input: NextStepsInput,
	answer: NextStepsAnswer,
	title: messages.message("stepsLabel"),
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	answeredBy: { atLeast: participant },
	describe: ({ title }) => (title !== "" ? title : "Pick the next step"),
});

// ── Artifacts: choosing among 2 to 6 files ───────────────────────────────────────────────────────────────────────

/** The fewest and most artifacts one choice offers. */
export const ARTIFACTS_MIN = 2;
export const ARTIFACTS_MAX = 6;

/** One artifact to choose from: its path on the session's machine, a shown title and a one-line description. */
export const Artifact = obj({
	path: str({ min: 1, max: 2048 }),
	title: str({ max: 200 }),
	description: str({ max: 600 }),
});
export type Artifact = Static<typeof Artifact>;

/** How a choice is made: one of all (the primary, the rest backups), or several ranked (rank 1 highest). */
export const ArtifactMode = oneOf("one", "ranked");
export type ArtifactMode = Static<typeof ArtifactMode>;

/** What an artifact choice holds: its title, its artifacts, the mode and the most ranks in ranked mode. */
export const ArtifactsInput = obj({
	title: str({ max: 120 }),
	artifacts: arr(Artifact, { min: ARTIFACTS_MIN, max: ARTIFACTS_MAX }),
	mode: ArtifactMode,
	max: int({ min: 1, max: ARTIFACTS_MAX }),
});
export type ArtifactsInput = Static<typeof ArtifactsInput>;

/**
 * What an artifact choice answers: the message it sends, naming the primary artifact and the backups kept (ranked when
 * the choice is ranked). `{ text }` alone so Pi Roam's settlement row draws it as the person's message.
 */
export const ArtifactsAnswer = obj({ text: str({ min: 1, max: 12000 }) });
export type ArtifactsAnswer = Static<typeof ArtifactsAnswer>;

/**
 * The agents' artifact choice (`apo.ask-next.artifacts`): a card at the end of the reply with 2 to 6 artifacts to choose
 * from. The first answer settles it; the parked tool call wakes with the outcome and its text (the person's message).
 */
export const ArtifactsRequest = askNextPlugin.request("artifacts", {
	version: 1,
	input: ArtifactsInput,
	answer: ArtifactsAnswer,
	title: messages.message("artifactsLabel"),
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	answeredBy: { atLeast: participant },
	describe: ({ artifacts }) => `${artifacts.length} artifacts`,
});

// ── Vote: a question voted on with live ordering ──

/** One choice offered in a vote: its label and an optional description. */
export const VoteChoice = obj({
	label: str({ min: 1, max: 200 }),
	description: str({ max: 600 }),
});
export type VoteChoice = Static<typeof VoteChoice>;

/** What a vote holds: its question, choices, single/multi ballots, optional fixed voters, quorum and anonymity. */
export const VoteInput = obj({
	title: str({ min: 1, max: 300 }),
	body: str({ max: 4000 }),
	choices: arr(VoteChoice, { min: 2, max: CHOICES_MAX }),
	multiple: bool(),
	voters: arr(str({ min: 1, max: 120 }), { max: 100 }),
	quorum: int({ min: 0, max: 100 }),
	showVoters: bool(),
});
export type VoteInput = Static<typeof VoteInput>;

/** One ballot: the chosen choice labels (one, or several when the vote is multiple). */
export const VoteAnswer = obj({
	picks: arr(str({ min: 1, max: 200 }), { min: 1, max: CHOICES_MAX }),
});
export type VoteAnswer = Static<typeof VoteAnswer>;

/** How a vote ended: the tally ordered most votes first, and the answer text for the agent. */
export const VoteResult = obj({
	text: str(),
	order: arr(obj({ label: str(), votes: int({ min: 0 }) }), { max: CHOICES_MAX }),
	ballots: int({ min: 0 }),
});
export type VoteResult = Static<typeof VoteResult>;

/**
 * The agents' vote (`apo.ask-next.vote`): a question answered by ballots, counts visible live (tally: always), resolving
 * when the quorum is reached, every fixed voter responded, or the request's lifetime ends.
 */
export const VoteRequest = askNextPlugin.request("vote", {
	version: 1,
	input: VoteInput,
	answer: VoteAnswer,
	title: messages.message("voteLabel"),
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	answeredBy: { atLeast: participant },
	lasts: 15 * 60 * 1000,
	tally: "always",
	resolve: (input) =>
		custom(
			(tally) => decideVote(input, tally.responses as Parameters<typeof decideVote>[1], tally.expired),
			VoteResult,
		),
	validateAnswer: (input, answer) => validateVoteAnswer(input, answer),
	describe: ({ title }) => title,
});

// ── Secret: asking a person for a secret into Pi's vault ────────────────────────────────────────────────────────

/** The page route the secret card posts to: stores the value in Pi's vault, answers only a reference. */
export const SECRET_STORE_PATH = askNextPlugin.route("secret");

/**
 * A holder of one secret (`apo.ask-next.secret`): metadata only — the request it answers, the name and description
 * the agent gave, and when it was set. The value stays in Pi's vault; the server keeps its opaque token in its own
 * table, never in the thing's state or any answer.
 */
export const SecretHolderKind = askNextPlugin.thing("secret", {
	version: 1,
	state: { requestId: str({ max: 200 }), label: str({ max: 200 }), description: str({ max: 1000 }), setAt: num() },
	methods: {},
	ticks: {
		read: {
			label: messages.message("secretHolderRead"),
			gives: ["requestId", "label", "description", "setAt"],
			atLeast: viewer,
		},
	},
	input: obj({
		request: str({ min: 1, max: 200 }),
		name: str({ min: 1, max: 200 }),
		description: str({ max: 1000 }),
	}),
});
export type SecretHolderId = IdOf<typeof SecretHolderKind>;

/** What a secret request asks for: a name and description, and whether an existing secret may be replaced. */
export const SecretInput = obj({
	name: str({ min: 1, max: 200 }),
	description: str({ max: 1000 }),
	replace: bool(),
});
export type SecretInput = Static<typeof SecretInput>;

/**
 * What a secret request answers: only the reference message, never the secret. `{ text }` alone so Pi Roam's
 * settlement row draws it as the person's message.
 */
export const SecretAnswer = obj({ text: str({ min: 1, max: 2000 }) });
export type SecretAnswer = Static<typeof SecretAnswer>;

/**
 * The agents' secret request (`apo.ask-next.secret`): a masked entry stored straight into Pi's vault by the card's
 * server route; the agent only ever receives a reference (`secret_…`), never the value.
 */
export const SecretRequest = askNextPlugin.request("secret", {
	version: 1,
	input: SecretInput,
	answer: SecretAnswer,
	title: messages.message("secretLabel"),
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	answeredBy: { atLeast: participant },
	describe: ({ name }) => name,
});

/**
 * The server-only secret API (`AskNextSecrets`): looks up a secret's metadata and reads its bytes for trusted server
 * code (which clears them after use). Never held by workers or pages.
 */
export const AskNextSecrets = askNextPlugin.local("secrets", {
	version: 1,
	params: {},
	members: {
		lookup: method(
			obj({ ref: str({ min: 1, max: 200 }) }),
			obj({ found: bool(), name: str(), description: str(), hint: str(), request: str() }),
		),
		/** The stored row's vault binding for the server route: absent when no secret is stored for `ref`. */
		row: method(
			obj({ ref: str({ min: 1, max: 200 }) }),
			obj({ found: bool(), holder: str(), token: str(), hint: str(), replaced: int() }),
		),
		/** Writes one secret's row after its value is in the vault. */
		save: method(
			obj({
				ref: str(),
				request: str(),
				name: str(),
				description: str(),
				hint: str(),
				token: str(),
				holder: str(),
				at: num(),
				replaced: int(),
			}),
			nul(),
		),
		read: method(obj({ ref: str({ min: 1, max: 200 }) }), bytes({ max: 64 * 1024 })),
	},
});

// ── Consent: approving or denying one exact consequential action ────────────────────────────────────────────────

/** Where the consent card sends its decision: the server validates it, records scoped grants and answers the request. */
export const CONSENT_STORE_PATH = askNextPlugin.route("consent");

/** The shape of the action being approved, for the preview. */
export const ConsentAction = obj({
	kind: oneOf("command", "edit", "http", "other"),
	summary: str({ min: 1, max: 300 }),
	details: str({ max: 4000 }),
});
export type ConsentAction = Static<typeof ConsentAction>;

export const ConsentRisk = oneOf("low", "medium", "high");
export type ConsentRisk = Static<typeof ConsentRisk>;
export const ConsentScope = oneOf("once", "session", "place");
export type ConsentScope = Static<typeof ConsentScope>;

/** What a consent request asks: action preview, impact bullets, risk, offered scopes and high-risk confirmation phrase. */
export const ConsentInput = obj({
	action: ConsentAction,
	impacts: arr(str({ min: 1, max: 500 }), { min: 1, max: 8 }),
	risk: ConsentRisk,
	scopes: arr(ConsentScope, { min: 1, max: 3 }),
	phrase: str({ max: 120 }),
});
export type ConsentInput = Static<typeof ConsentInput>;

/** The person's decision: allow once/session/place with the typed phrase (high risk), or deny with an optional reason. */
export const ConsentAnswer = obj({
	decision: oneOf("allow", "deny"),
	scope: ConsentScope,
	typed: str({ max: 120 }),
	reason: str({ max: 1000 }),
});
export type ConsentAnswer = Static<typeof ConsentAnswer>;

/** How a consent request ended: the decision, chosen scope, canonical action key and text for the agent. */
export const ConsentResult = obj({
	text: str(),
	decision: oneOf("allow", "deny"),
	scope: ConsentScope,
	actionKey: str(),
});
export type ConsentResult = Static<typeof ConsentResult>;

/**
 * The agents' consent request (`apo.ask-next.consent`): lets a person approve or deny one exact action, with
 * once/session/place scopes and a typed phrase for high-risk actions.
 */
export const ConsentRequest = askNextPlugin.request("consent", {
	version: 1,
	input: ConsentInput,
	answer: ConsentAnswer,
	title: messages.message("consentLabel"),
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	answeredBy: { atLeast: participant },
	lasts: 15 * 60 * 1000,
	resolve: (input) =>
		custom((tally) => {
			const response = tally.responses.find((entry) => entry.kind === "answer");
			return decideConsent(input, response?.kind === "answer" ? (response.answer as ConsentAnswer) : undefined);
		}, ConsentResult),
	validateAnswer: (input, answer) => validateConsentAnswer(input, answer),
	describe: ({ action }) => action.summary,
});

/**
 * The server-only consent grants API (`AskNextConsent`): records session/place grants, checks or consumes them for an
 * action, lists grants where a person can revoke them, and revokes one. Never held by workers or pages.
 */
export const AskNextConsent = askNextPlugin.local("consent", {
	version: 1,
	params: {},
	members: {
		grant: method(
			obj({
				actionKey: str(),
				kind: str(),
				summary: str(),
				scope: oneOf("session", "place"),
				session: str(),
				place: str(),
				expiresAt: num(),
			}),
			obj({ id: str() }),
		),
		check: method(
			obj({ actionKey: str(), session: str(), place: str() }),
			obj({ allowed: bool(), scope: str(), reason: str() }),
		),
		consume: method(
			obj({ actionKey: str(), session: str(), place: str() }),
			obj({ allowed: bool(), scope: str(), reason: str() }),
		),
		list: method(
			obj({ session: str(), place: str() }),
			arr(
				obj({
					id: str(),
					actionKey: str(),
					kind: str(),
					summary: str(),
					scope: str(),
					session: str(),
					place: str(),
					createdAt: num(),
					expiresAt: num(),
				}),
			),
		),
		revoke: method(obj({ id: str() }), bool()),
	},
});

// ── Target: choosing the machine, folder, branch and handoff session to work with ───────────────────────────────

/** One part of a working target. */
export const TargetPart = oneOf("machine", "folder", "branch", "session");
export type TargetPart = Static<typeof TargetPart>;

/** What a target request asks for: which parts to choose and optional branch suggestions. */
export const TargetInput = obj({
	title: str({ max: 120 }),
	body: str({ max: 1000 }),
	parts: arr(TargetPart, { min: 1, max: 4 }),
	branches: arr(str({ max: 200 }), { max: 20 }),
});
export type TargetInput = Static<typeof TargetInput>;

/** What a target request answers: the chosen target as the message the agent receives. */
export const TargetAnswer = obj({ text: str({ min: 1, max: 4000 }) });
export type TargetAnswer = Static<typeof TargetAnswer>;

/**
 * The agents' target request (`apo.ask-next.target`): the person picks the machine, folder, branch and/or session
 * the agent should work with or hand off to. v1 returns the target; it does not send a handoff message.
 */
export const TargetRequest = askNextPlugin.request("target", {
	version: 1,
	input: TargetInput,
	answer: TargetAnswer,
	title: messages.message("targetLabel"),
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	answeredBy: { atLeast: participant },
	lasts: 15 * 60 * 1000,
	describe: ({ title, parts }) => (title !== "" ? title : parts.join(", ")),
});

// ── Redline: block-by-block document or diff review ─────────────────────────────────────────────────────────────

/** One block under review: its optional heading and its markdown or unified diff hunk body. */
export const RedlineBlock = obj({
	title: str({ max: 300 }),
	body: str({ min: 1, max: 20_000 }),
});
export type RedlineBlock = Static<typeof RedlineBlock>;

/** What a redline review holds: its title, optional intro, mode (markdown sections or unified diff hunks) and blocks. */
export const RedlineInput = obj({
	title: str({ min: 1, max: 200 }),
	intro: str({ max: 2000 }),
	mode: oneOf("sections", "diff"),
	blocks: arr(RedlineBlock, { min: 1, max: 30 }),
});
export type RedlineInput = Static<typeof RedlineInput>;

/** One block's decision: accept, reject, or edit with replacement text, and an optional comment. */
export const RedlineBlockDecision = obj({
	index: int({ min: 0 }),
	decision: oneOf("accept", "reject", "edit"),
	edited: str({ max: 20_000 }),
	comment: str({ max: 2000 }),
});
export type RedlineBlockDecision = Static<typeof RedlineBlockDecision>;

/** What a redline review answers: overall verdict and one decision per block. */
export const RedlineAnswer = obj({
	verdict: oneOf("approve", "changes"),
	blocks: arr(RedlineBlockDecision, { min: 1, max: 30 }),
});
export type RedlineAnswer = Static<typeof RedlineAnswer>;

/** How a redline review ended: verdict, reconstructed content, decisions and the agent-facing text. */
export const RedlineResult = obj({
	title: str(),
	verdict: oneOf("approve", "changes"),
	content: str(),
	decisions: arr(
		obj({
			index: int({ min: 0 }),
			title: str(),
			decision: oneOf("accept", "reject", "edit"),
			edited: str(),
			comment: str(),
		}),
		{ max: 30 },
	),
	text: str(),
});
export type RedlineResult = Static<typeof RedlineResult>;

/**
 * The agents' redline review (`apo.ask-next.redline`): markdown sections or unified diff hunks reviewed block by
 * block, every block decided, returning the verdict, decisions, comments and reconstructed content.
 */
export const RedlineRequest = askNextPlugin.request("redline", {
	version: 1,
	input: RedlineInput,
	answer: RedlineAnswer,
	title: messages.message("redlineLabel"),
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	answeredBy: { atLeast: participant },
	lasts: 30 * 60 * 1000,
	resolve: (input) =>
		custom((tally) => {
			const response = tally.responses.find((entry) => entry.kind === "answer");
			if (response?.kind !== "answer") return undefined;
			const answer = response.answer as RedlineAnswer;
			try {
				validateRedlineAnswer(input, answer);
			} catch {
				return undefined;
			}
			return buildRedlineResult(input, answer);
		}, RedlineResult),
	validateAnswer: (input, answer) => validateRedlineAnswer(input, answer),
	describe: ({ title }) => title,
});

// ── Grill: adaptive branching interview ─────────────────────────────────────────────────────────────────────────

export const GrillChoice = obj({
	label: str({ min: 1, max: 200 }),
	description: str({ max: 600 }),
	recommended: bool(),
});
export type GrillChoice = Static<typeof GrillChoice>;

export const GrillCondition = obj({
	id: str({ min: 1, max: 40 }),
	equals: str({ min: 1, max: 200 }),
});
export type GrillCondition = Static<typeof GrillCondition>;

/** One prerequisite, all prerequisites, or any of them. References only earlier questions. */
export const GrillShowIf = union([
	GrillCondition,
	obj({ all: arr(GrillCondition, { min: 1, max: 10 }) }),
	obj({ any: arr(GrillCondition, { min: 1, max: 10 }) }),
]);
export type GrillShowIf = Static<typeof GrillShowIf>;

export const GrillRecommendation = obj({
	value: str({ min: 1, max: 300 }),
	why: str({ max: 600 }),
});
export type GrillRecommendation = Static<typeof GrillRecommendation>;

export const GrillQuestionKind = oneOf(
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
);
export type GrillQuestionKind = Static<typeof GrillQuestionKind>;

/** One interview question: choices/free text/typed input, recommendation, condition, section/round and coverage. */
export const GrillQuestion = obj({
	id: str({ min: 1, max: 40 }),
	title: str({ min: 1, max: 300 }),
	body: str({ max: 2000 }),
	choices: arr(GrillChoice, { max: 12 }),
	kind: opt(GrillQuestionKind),
	min: opt(num()),
	max: opt(num()),
	step: opt(num()),
	unit: opt(str({ max: 40 })),
	from: opt(str({ max: 10 })),
	to: opt(str({ max: 10 })),
	days: opt(arr(str({ max: 20 }), { max: 7 })),
	slots: opt(arr(str({ max: 40 }), { max: 12 })),
	recommendation: opt(GrillRecommendation),
	showIf: opt(GrillShowIf),
	section: opt(str({ max: 120 })),
	round: opt(int({ min: 1, max: 50 })),
	coverage: opt(arr(str({ min: 1, max: 40 }), { max: 12 })),
	critical: opt(bool()),
	context: opt(str({ max: 1000 })),
	probe: opt(oneOf("failure", "worst-case", "scale", "security")),
});
export type GrillQuestion = Static<typeof GrillQuestion>;

/** What a grill interview holds: title, intro, 2–100 questions and auto/manual frontier rounds. */
export const GrillInput = obj({
	title: str({ min: 1, max: 200 }),
	intro: str({ max: 2000 }),
	questions: arr(GrillQuestion, { min: 2, max: 100 }),
	rounds: opt(oneOf("auto", "manual")),
});
export type GrillInput = Static<typeof GrillInput>;

/** One answer in the wizard: typed answers, Not sure, or Ask later; kept marks a hidden-branch answer kept. */
export const GrillAnswerItem = obj({
	id: str({ min: 1, max: 40 }),
	kind: oneOf(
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
		"unsure",
		"skipped",
	),
	values: arr(str({ max: 2048 }), { max: 12 }),
	text: str({ max: 4000 }),
	kept: opt(bool()),
});
export type GrillAnswerItem = Static<typeof GrillAnswerItem>;

/** What a grill interview answers: its visible answers, kept hidden answers and optional alignment confirmation. */
export const GrillAnswer = obj({
	answers: arr(GrillAnswerItem, { min: 1, max: 100 }),
	aligned: opt(bool()),
});
export type GrillAnswer = Static<typeof GrillAnswer>;

export const GrillDecisionResult = obj({
	id: str(),
	title: str(),
	section: str(),
	answer: str(),
	status: str(),
	recommended: str(),
	overridden: bool(),
});
export type GrillDecisionResult = Static<typeof GrillDecisionResult>;

export const GrillOpenItem = obj({
	id: str(),
	title: str(),
	status: str(),
	recommendation: str(),
});
export type GrillOpenItem = Static<typeof GrillOpenItem>;

export const GrillCoverageResult = obj({
	area: str(),
	status: str(),
	critical: bool(),
});
export type GrillCoverageResult = Static<typeof GrillCoverageResult>;

export const GrillKeptItem = obj({ id: str(), title: str(), answer: str() });
export type GrillKeptItem = Static<typeof GrillKeptItem>;

/** How a grill interview ended: its summary text and structured synthesis for the agent. */
export const GrillResult = obj({
	text: str(),
	decisions: arr(GrillDecisionResult, { max: 100 }),
	openItems: arr(GrillOpenItem, { max: 100 }),
	coverage: arr(GrillCoverageResult, { max: 40 }),
	hiddenKept: arr(GrillKeptItem, { max: 100 }),
	roundCount: int({ min: 0 }),
	aligned: opt(bool()),
});
export type GrillResult = Static<typeof GrillResult>;

/**
 * The agents' grill interview (`apo.ask-next.grill`): 2–100 questions asked one at a time with branching conditions,
 * frontier rounds, typed answers, recommendations, coverage, Back/Next, Skip/Ask later, Not sure, Review and synthesis.
 */
export const GrillRequest = askNextPlugin.request("grill", {
	version: 2,
	input: GrillInput,
	answer: GrillAnswer,
	migrate: {
		input: (old) => old as GrillInput,
		answer: (old) => old as GrillAnswer,
	},
	title: messages.message("grillLabel"),
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	answeredBy: { atLeast: participant },
	lasts: 30 * 60 * 1000,
	resolve: (input) =>
		custom((tally) => {
			const response = tally.responses.find((entry) => entry.kind === "answer");
			if (response?.kind !== "answer") return undefined;
			const answer = response.answer as GrillAnswer;
			try {
				validateGrillAnswer(input, answer);
			} catch {
				return undefined;
			}
			return buildGrillResult(input, answer);
		}, GrillResult),
	validateAnswer: (input, answer) => validateGrillAnswer(input, answer),
	describe: ({ title }) => title,
});
// ── Prefer: pairwise image/taste preference ─────────────────────────────────────────────────────────────────────

export const PreferItem = obj({
	path: str({ max: 2048 }),
	label: str({ min: 1, max: 200 }),
	description: str({ max: 600 }),
});
export type PreferItem = Static<typeof PreferItem>;

export const PreferPair = obj({ a: PreferItem, b: PreferItem });
export type PreferPair = Static<typeof PreferPair>;

/** What a preference request holds: title, intro and 1–12 pairs. */
export const PreferInput = obj({
	title: str({ min: 1, max: 200 }),
	intro: str({ max: 2000 }),
	pairs: arr(PreferPair, { min: 1, max: 12 }),
});
export type PreferInput = Static<typeof PreferInput>;

/** One pair's choice: A, B, Tie or Neither, with an optional comment. */
export const PreferPick = obj({
	index: int({ min: 0 }),
	choice: oneOf("a", "b", "tie", "neither"),
	comment: str({ max: 1000 }),
});
export type PreferPick = Static<typeof PreferPick>;

export const PreferAnswer = obj({ picks: arr(PreferPick, { min: 1, max: 12 }) });
export type PreferAnswer = Static<typeof PreferAnswer>;

export const PreferResult = obj({ text: str() });
export type PreferResult = Static<typeof PreferResult>;

/**
 * The agents' pairwise preference request (`apo.ask-next.prefer`): pairs of images or taste cards compared one at a
 * time; returns the picks, comments and tally as a preference profile.
 */
export const PreferRequest = askNextPlugin.request("prefer", {
	version: 1,
	input: PreferInput,
	answer: PreferAnswer,
	title: messages.message("preferLabel"),
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	answeredBy: { atLeast: participant },
	lasts: 30 * 60 * 1000,
	resolve: (input) =>
		custom((tally) => {
			const response = tally.responses.find((entry) => entry.kind === "answer");
			if (response?.kind !== "answer") return undefined;
			const answer = response.answer as PreferAnswer;
			try {
				validatePreferAnswer(input, answer);
			} catch {
				return undefined;
			}
			return { text: preferSummary(input, answer) };
		}, PreferResult),
	validateAnswer: (input, answer) => validatePreferAnswer(input, answer),
	describe: ({ title }) => title,
});

// ── Prioritize: ranking, pairwise, points, budget and weights ───────────────────────────────────────────────────

export const PrioritizeItem = obj({
	id: str({ min: 1, max: 80 }),
	label: str({ min: 1, max: 200 }),
	description: str({ max: 600 }),
	unit: str({ max: 40 }),
	min: opt(num()),
	max: opt(num()),
});
export type PrioritizeItem = Static<typeof PrioritizeItem>;

export const PrioritizePair = obj({
	a: str({ min: 1, max: 80 }),
	b: str({ min: 1, max: 80 }),
});
export type PrioritizePair = Static<typeof PrioritizePair>;

export const PrioritizeScore = obj({
	id: str({ min: 1, max: 80 }),
	value: num(),
});
export type PrioritizeScore = Static<typeof PrioritizeScore>;

export const PrioritizePick = obj({
	index: int({ min: 0 }),
	choice: oneOf("a", "b", "tie"),
});
export type PrioritizePick = Static<typeof PrioritizePick>;

export const PrioritizeInput = obj({
	title: str({ min: 1, max: 200 }),
	body: str({ max: 2000 }),
	mode: oneOf("rank", "pairwise", "points", "budget", "weights"),
	items: arr(PrioritizeItem, { min: 2, max: 12 }),
	total: num(),
	pairs: arr(PrioritizePair, { max: 66 }),
	allowTies: bool(),
});
export type PrioritizeInput = Static<typeof PrioritizeInput>;

export const PrioritizeAnswer = obj({
	order: arr(str({ max: 80 }), { max: 12 }),
	scores: arr(PrioritizeScore, { max: 12 }),
	picks: arr(PrioritizePick, { max: 66 }),
	notes: str({ max: 2000 }),
});
export type PrioritizeAnswer = Static<typeof PrioritizeAnswer>;

export const PrioritizeResult = obj({
	text: str(),
	order: arr(str()),
	scores: arr(PrioritizeScore),
	normalized: arr(PrioritizeScore),
	picks: arr(PrioritizePick),
	notes: str(),
});
export type PrioritizeResult = Static<typeof PrioritizeResult>;

/**
 * The agents' prioritize request (`apo.ask-next.prioritize`): ranking, pairwise tournament, point or budget
 * allocation, or 0–10 weights across 2–12 items.
 */
export const PrioritizeRequest = askNextPlugin.request("prioritize", {
	version: 1,
	input: PrioritizeInput,
	answer: PrioritizeAnswer,
	title: messages.message("prioritizeLabel"),
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	answeredBy: { atLeast: participant },
	lasts: 30 * 60 * 1000,
	resolve: (input) =>
		custom((tally) => {
			const response = tally.responses.find((entry) => entry.kind === "answer");
			if (response?.kind !== "answer") return undefined;
			const answer = response.answer as PrioritizeAnswer;
			try {
				validatePrioritizeAnswer(input, answer);
			} catch {
				return undefined;
			}
			return buildPrioritizeResult(input, answer);
		}, PrioritizeResult),
	validateAnswer: (input, answer) => validatePrioritizeAnswer(input, answer),
	describe: ({ title }) => title,
});

// ── Point: visual pointing and region annotation ────────────────────────────────────────────────────────────────

export const PointImage = obj({
	path: str({ min: 1, max: 2048 }),
	label: str({ max: 200 }),
});
export type PointImage = Static<typeof PointImage>;

export const PointCoord = obj({ x: num(), y: num() });
export type PointCoord = Static<typeof PointCoord>;

export const PointBox = obj({ x: num(), y: num(), width: num(), height: num() });
export type PointBox = Static<typeof PointBox>;

export const PointMark = obj({
	kind: oneOf("point", "box", "lasso", "polygon"),
	points: arr(PointCoord, { max: 200 }),
	box: opt(PointBox),
	comment: str({ max: 600 }),
});
export type PointMark = Static<typeof PointMark>;

export const PointCrop = obj({
	mark: int({ min: 0 }),
	path: str({ min: 1, max: 2048 }),
	width: int({ min: 1 }),
	height: int({ min: 1 }),
});
export type PointCrop = Static<typeof PointCrop>;

export const PointInput = obj({
	title: str({ min: 1, max: 200 }),
	question: str({ max: 1000 }),
	image: PointImage,
	mode: oneOf("point", "box", "lasso", "polygon"),
	maxMarks: int({ min: 1, max: 20 }),
	multiple: bool(),
	crop: bool(),
});
export type PointInput = Static<typeof PointInput>;

export const PointAnswer = obj({
	marks: arr(PointMark, { min: 1, max: 20 }),
	crops: arr(PointCrop, { max: 20 }),
	naturalWidth: opt(int({ min: 1 })),
	naturalHeight: opt(int({ min: 1 })),
});
export type PointAnswer = Static<typeof PointAnswer>;

export const PointResult = obj({
	text: str(),
	image: PointImage,
	marks: arr(PointMark, { max: 20 }),
	crops: arr(PointCrop, { max: 20 }),
	naturalWidth: opt(int({ min: 1 })),
	naturalHeight: opt(int({ min: 1 })),
});
export type PointResult = Static<typeof PointResult>;

/**
 * The agents' pointing request (`apo.ask-next.point`): mark a point, box, lasso or polygon on an image, with
 * optional per-mark comments and cropped PNG outputs.
 */
export const PointRequest = askNextPlugin.request("point", {
	version: 1,
	input: PointInput,
	answer: PointAnswer,
	title: messages.message("pointLabel"),
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	answeredBy: { atLeast: participant },
	lasts: 30 * 60 * 1000,
	resolve: (input) =>
		custom((tally) => {
			const response = tally.responses.find((entry) => entry.kind === "answer");
			if (response?.kind !== "answer") return undefined;
			const answer = response.answer as PointAnswer;
			try {
				validatePointAnswer(input, answer);
			} catch {
				return undefined;
			}
			return buildPointResult(input, answer);
		}, PointResult),
	validateAnswer: (input, answer) => validatePointAnswer(input, answer),
	describe: ({ title, question }) => (question === "" ? title : question),
});

// ── Proceed: approve one natural next action ─────────────────────────────────────────────────────────────────────

export const ProceedInput = obj({
	action: str({ min: 1, max: 300 }),
	detail: str({ max: 2000 }),
});
export type ProceedInput = Static<typeof ProceedInput>;

export const ProceedAnswer = obj({ choice: oneOf("proceed", "alternative") });
export type ProceedAnswer = Static<typeof ProceedAnswer>;

export const ProceedResult = obj({
	text: str(),
	decision: oneOf("proceed", "alternative"),
	action: str(),
	detail: str(),
});
export type ProceedResult = Static<typeof ProceedResult>;

/**
 * The agents' proceed request (`apo.ask-next.proceed`): approve one natural next action, with Propose alternative
 * beside Proceed.
 */
export const ProceedRequest = askNextPlugin.request("proceed", {
	version: 1,
	input: ProceedInput,
	answer: ProceedAnswer,
	title: messages.message("proceedRequestLabel"),
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	answeredBy: { atLeast: participant },
	lasts: 30 * 60 * 1000,
	resolve: (input) =>
		custom((tally) => {
			const response = tally.responses.find((entry) => entry.kind === "answer");
			if (response?.kind !== "answer") return undefined;
			const answer = response.answer as ProceedAnswer;
			try {
				validateProceedAnswer(input, answer);
			} catch {
				return undefined;
			}
			return buildProceedResult(input, answer);
		}, ProceedResult),
	validateAnswer: (input, answer) => validateProceedAnswer(input, answer),
	describe: ({ action }) => action,
});

// ── Alerts: macOS banner and sound when an Ask & Next card needs the person ────────────────────────────────────

/**
 * The page asks the server to show a macOS banner and system alert sound when a new Ask & Next request is waiting
 * in the Inbox. Owners only: it runs a program on the machine Pi Roam runs on.
 */
export const AskNextAlerts = askNextPlugin.remote("alerts", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		/** A banner and the system alert sound on the machine Pi Roam runs on. */
		notify: method(obj({ title: str(), body: str() }), nul()),
	},
});
