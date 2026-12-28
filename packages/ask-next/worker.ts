// The plugin on a session's worker: the `ask`, `next_steps` and `artifacts` tools through the ask & next steps tools
// kind (each switch in effect decides whether the agents get it), and one prompt section that teaches the split
// between them: `ask` before the agent can go on (questions, approvals, handoffs), `next_steps` to end a finished reply
// with choices and `artifacts` to let a person choose among 2 to 6 files. Every tool waits for the person and returns
// their answer.

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { defineExtension, section } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins, switchedTools, switchesTools } from "@earendil-works/pi-roam/v1/worker/harness";
import { ASK_NEXT_SWITCHES, AskNextToolsKind } from "./contract.ts";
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
import { askNextTools } from "./tools.ts";

/** The namespace's one line in every request's code-mode section. */
export const ASK_NEXT_DESCRIPTION =
	"Ask & Next Steps: questions, handoffs, next steps, artifact choices, votes, secrets, consent, targets, redlines, " +
	"interviews, preferences, priorities, image pointing and approval of one next action — all in cards.";

/** What the model reads on demand (`api("apo__ask_next__tools")`). */
export const ASK_NEXT_INSTRUCTIONS = [
	'Every tool waits for the person and returns `{ status: "resolved", text }` — the person\'s answer or decision — or `{ status: "declined" | "closed" | "expired" }` when nobody answered. Calling a tool with `{}` returns its usage where offered (`next_steps` requires `options`). Pick the tool by intent:',
	`- \`${ASK_TOOL}({ prompts?, handoff? })\`: missing information or decisions before you can continue, typed questions, optional evidence attachments, or a manual step only the person can do (\`handoff: true\`). Prompts are 1–10 \`{ title, body?, multiple?, choices?: [{ label, description? }], kind?, min?, max?, step?, unit?, from?, to?, days?, slots?, evidence? }\`; \`kind\` adds number/range/date/datetime/time/window/availability. Use next_steps for a finished reply's choices, proceed for one natural next action, and consent for a consequential action.`,
	`- \`${NEXT_STEPS_TOOL}({ options, title?, multi?, rec?, risky?, subtitles?, tags?, alternates?, other? })\`: end a finished reply with 2–6 genuine next-step options for the person to pick; rec/risky are 1-based indexes, alternates groups mutual exclusions like "1,3|2", other adds a free-text row. For one natural next action with no decision use proceed.`,
	`- \`${PROCEED_TOOL}({ action, detail? })\`: ask approval for exactly one natural next action when there is no decision or branching — the minimal Proceed / Propose alternative row. Use next_steps when there are 2+ genuine options and ask when you need a decision.`,
	`- \`${ARTIFACTS_TOOL}({ artifacts, title?, mode?, max? })\`: choose between 2–6 files \`{ path, title?, description? }\` on the session's machine; mode "one" (default) picks a primary with backups, "ranked" ranks up to max (2–6, default 3). Use prefer for pairwise image/style taste and point to mark a region on an image.`,
	`- \`${VOTE_TOOL}({ title, choices, body?, multiple?, voters?, quorum?, showVoters? })\`: a group vote over 2–12 choices with live counts and bars; options stay in order; quorum ends early; voters limits the electorate; anonymous unless showVoters. Use next_steps for one person's choice.`,
	`- \`${SECRET_TOOL}({ name, description?, replace? })\`: request a token, key or password; the value goes straight into Pi's vault and only a reference (\`secret_…\`) and last characters come back. Never request secrets in prose or ask.`,
	`- \`${CONSENT_TOOL}({ action, impacts, risk, scopes?, phrase? })\`: permission for one exact consequential action — action preview, 1–8 impacts, low/medium/high risk, once/session/place scope, typed phrase for high risk. Never act on broad prose approval; use proceed for a safe single next step.`,
	`- \`${TARGET_TOOL}({ parts?, title?, body?, branches? })\`: pick the machine, folder, branch and/or handoff session (parts default machine and folder); returns the chosen target and sends no handoff automatically. Use instead of asking for a path or machine in prose.`,
	`- \`${REDLINE_TOOL}({ title, intro?, mode, blocks })\`: block-by-block review of markdown sections or unified diff hunks with accept/reject/edit, comments and a verdict. Use ask for a simple approval and proceed for one next action.`,
	`- \`${GRILL_TOOL}({ title, intro?, rounds?, questions })\`: 2–100 question branching plan interview with rail, rounds, typed/evidence questions, recommendations and confirmation Review. Use ask for a few quick questions.`,
	`- \`${PREFER_TOOL}({ title, intro?, pairs })\`: 1–12 pairwise image or style comparisons with A/B/Tie/Neither and comments, returning a preference profile. Use artifacts to choose files and point to annotate one image.`,
	`- \`${PRIORITIZE_TOOL}({ title?, body?, mode, items, total?, pairs?, allowTies? })\`: rank, pairwise-tournament, split points or a budget (with smart capping), or set 0–10 weights across 2–12 items \`{ id, label, description?, min?, max?, unit? }\`. Use next_steps to choose among options and prefer for pairwise image/style taste.`,
	`- \`${POINT_TOOL}({ image, mode?, title?, question?, maxMarks?, multiple?, crop? })\`: point, box, lasso or outline a polygon on one image \`{ path, label? }\` with per-mark comments and optional PNG crops. Use prefer for pairwise image preference.`,
].join("\n");

/** The prompt section's words for `ask`, shown while that tool is callable. */
export const ASK_GUIDANCE =
	`When you need missing information, a decision among options, typed input, or a manual step only the person can do, call ` +
	`\`${ASK_TOOL}\` (in a \`codemode\` script) instead of asking in prose: present each question with clear choices ` +
	"(natural options as `choices`, `multiple: true` when several may be picked), or `handoff: true` for a manual step. " +
	'The call waits for the person\'s answer and returns it (`{ status: "resolved", text }`); do not also ask the ' +
	"questions in prose. Use `kind` for typed questions (number, range, date, datetime, time, window, availability) " +
	"and `evidence: true` when files may be attached. For a finished reply's 2+ choices use next_steps; for one " +
	"natural next action use proceed; for a consequential action's permission use consent.";

/** The prompt section's words for `next_steps`, shown while that tool is callable. */
export const NEXT_STEPS_GUIDANCE =
	`When a finished reply offers a genuine choice among 2 or more next steps, call ` +
	`\`${NEXT_STEPS_TOOL}\` (in a \`codemode\` script) with 2–6 short options instead of asking in prose. Mark ` +
	"recommended options in `rec`, put a `subtitles` line on an option whose label alone would be misread, mark " +
	"options that could damage files, a build or money in `risky`, and set `other: true` when none of the options " +
	'fits. The call waits for the person\'s pick and returns it (`{ status: "resolved", text }`). If that answer asks ' +
	"you to explain the options first, explain them simply (pros, cons and risks) and then offer the same next " +
	"steps again at the end of your reply. Use proceed when there is only one natural next action with no decision; " +
	"use ask when you need answers before you can go on; next_steps only ends a finished reply.";

/** The prompt section's words for `artifacts`, shown while that tool is callable. */
export const ARTIFACTS_GUIDANCE =
	`When the person should choose between 2 to 6 files — documents, images, videos or other files — call ` +
	`\`${ARTIFACTS_TOOL}\` (in a \`codemode\` script) with their full paths on the session's machine and instead of ` +
	`describing them in prose: each artifact has \`path\`, and optional \`title\` and \`description\`. The card shows ` +
	"images as thumbnails, plays videos, previews text documents and lets every artifact be downloaded or copied. " +
	'With `mode: "one"` (the default) the person picks one primary artifact and the rest stay as backups; with ' +
	'`mode: "ranked"` and `max` they rank up to that many (rank 1 is primary). The call waits for the person and ' +
	'returns the primary and backups (`{ status: "resolved", text }`). Use prefer for pairwise image/style taste and point to mark a region on one image.';

/** The prompt section's words for `vote`, shown while that tool is callable. */
export const VOTE_GUIDANCE =
	`When a group or several people should vote on a question and the tally should be visible live, call ` +
	`\`${VOTE_TOOL}\` (in a \`codemode\` script) with 2–12 \`choices\` and a \`title\`. Options stay in their ` +
	"original order; counts, percentages and ratio bars update live. Set `multiple: true` to allow several picks per " +
	"ballot, `quorum` to close early after that many ballots, or `voters` to fix the electorate; `showVoters` reveals " +
	'names (anonymous counts by default). The call waits for the tally (`{ status: "resolved", text }`). Use ' +
	"next_steps or ask for one person's choice.";

/** The prompt section's words for `secret`, shown while that tool is callable. */
export const SECRET_GUIDANCE =
	`When you need a secret (a token, key or password) from the person, call \`${SECRET_TOOL}\` (in a \`codemode\` ` +
	"script) with a short `name` and `description` instead of asking for it in prose. The value goes straight " +
	"into Pi's vault and never reaches you: the call returns only a reference (`secret_…`) and the last characters. " +
	"Set `replace: true` only when an existing secret for this request may be overwritten. Never request secrets " +
	"through ask or in chat.";

/** The prompt section's words for `consent`, shown while that tool is callable. */
export const CONSENT_GUIDANCE =
	`Before a consequential action — one that could change files, run a command, spend money or reach an external ` +
	`service — call \`${CONSENT_TOOL}\` (in a \`codemode\` script) with the exact \`action\` preview, 1–8 ` +
	"`impacts`, `risk` (low/medium/high) and the offered `scopes`. Include `place` only when the person explicitly " +
	"wants a 24-hour grant for this place; high-risk actions need a typed confirmation `phrase`. Never act on broad " +
	"prose approval: the card's answer names the decision and scope. Use proceed for a safe single next action.";

/** The prompt section's words for `target`, shown while that tool is callable. */
export const TARGET_GUIDANCE =
	`When the work needs a machine, folder, branch or handoff session the person should choose, call ` +
	`\`${TARGET_TOOL}\` (in a \`codemode\` script) with the \`parts\` needed (default machine and folder), an optional ` +
	"`title`/`body` and branch suggestions. The card lists reachable machines and the person's sessions; it returns " +
	'the chosen target text (`{ status: "resolved", text }`). No handoff message is sent automatically. Use it instead of asking for a path, machine or session in prose.';

/** The prompt section's words for `redline`, shown while that tool is callable. */
export const REDLINE_GUIDANCE =
	`When the person should review a document or diff block by block — accepting, rejecting or editing parts with ` +
	`comments — call \`${REDLINE_TOOL}\` (in a \`codemode\` script) with \`title\`, optional \`intro\`, \`mode\` ` +
	'("sections" or "diff") and 1–30 `blocks` `{ title?, body }`. The call waits and returns the verdict, decisions, ' +
	"comments and reconstructed content. Use ask for a simple approval and proceed for one next action.";

/** The prompt section's words for `grill`, shown while that tool is callable. */
export const GRILL_GUIDANCE =
	`When you need to understand a subject through a branching plan interview, call \`${GRILL_TOOL}\` (in a ` +
	"`codemode` script) with 2–100 questions; use `choices`, free text or typed `kind`, `recommendation: { value, why }` " +
	"with every decision question, and `showIf` (one condition or `{ all }`/`{ any }`) only on earlier questions. " +
	'Use `section`, `round` / `rounds: "auto"`, `coverage` (Goal, Scope, Constraints, Technical, Edge cases, Rollback, ' +
	"Security), `critical`, `context` for facts you checked, and `probe` for adversarial checks. Resolve facts yourself " +
	"instead of asking the person; make every question revisitable and never act before Review confirmation. Use ask " +
	"for a few quick questions.";

/** The prompt section's words for `proceed`, shown while that tool is callable. */
export const PROCEED_GUIDANCE =
	`When there is exactly one natural next action to take and no decision or branching for the person to make — only ` +
	`approval to go ahead — call \`${PROCEED_TOOL}\` (in a \`codemode\` script) with a short \`action\` and optional ` +
	'`detail` instead of ending with prose like "say the word". Use `next_steps` when there are two or more genuine ' +
	"options, and `ask` when you need a decision or missing information. The card shows only the minimal Proceed and " +
	"Propose alternative row; the call waits and returns the approval or the alternative request.";

/** The prompt section's words for `prioritize`, shown while that tool is callable. */
export const PRIORITIZE_GUIDANCE =
	`When the person should rank or allocate across 2–12 items, call \`${PRIORITIZE_TOOL}\` (in a \`codemode\` script) ` +
	'with `mode` "rank", "pairwise", "points", "budget" or "weights", `items` `{ id, label, description?, min?, max?, ' +
	"unit? }`, and `title`/`body`; give `total` for points (default 100) or budget, and optional `pairs`/`allowTies` for " +
	"pairwise. Points and budget cap at the total and automatically move other items back proportionally. It returns " +
	"the order, scores and normalized shares. Use next_steps to choose among options and prefer for pairwise image/style taste.";

/** The prompt section's words for `point`, shown while that tool is callable. */
export const POINT_GUIDANCE =
	`When the person should point at or outline a region on an image or screenshot, call \`${POINT_TOOL}\` (in a ` +
	"`codemode` script) with `image` `{ path, label? }` and `mode` point/box/lasso/polygon; use `multiple`/`maxMarks` " +
	"for several marks, `crop: true` to save a PNG crop for each mark, and `question` to say what to look for. Use " +
	"prefer when the choice is between images or styles.";

/** The prompt section's words for `prefer`, shown while that tool is callable. */
export const PREFER_GUIDANCE =
	`When the person should choose between images or styles pairwise, call \`${PREFER_TOOL}\` (in a ` +
	"`codemode` script) with 1–12 `pairs` of `{ path?, label, description? }`; the card shows each pair one at a time " +
	"with A/B/Tie/Neither and an optional comment, and returns a preference profile with the tally. Use artifacts to " +
	"choose files and point to annotate one image.";

/** The one prompt section, each tool's paragraph only while that tool is callable. */
export function guidanceFor(
	hasAsk: boolean,
	hasSteps: boolean,
	hasArtifacts = false,
	hasVote = false,
	hasSecret = false,
	hasConsent = false,
	hasTarget = false,
	hasRedline = false,
	hasGrill = false,
	hasPrefer = false,
	hasPrioritize = false,
	hasPoint = false,
	hasProceed = false,
): string | undefined {
	const parts = [
		hasAsk ? ASK_GUIDANCE : "",
		hasSteps ? NEXT_STEPS_GUIDANCE : "",
		hasArtifacts ? ARTIFACTS_GUIDANCE : "",
		hasVote ? VOTE_GUIDANCE : "",
		hasSecret ? SECRET_GUIDANCE : "",
		hasConsent ? CONSENT_GUIDANCE : "",
		hasTarget ? TARGET_GUIDANCE : "",
		hasRedline ? REDLINE_GUIDANCE : "",
		hasGrill ? GRILL_GUIDANCE : "",
		hasPrefer ? PREFER_GUIDANCE : "",
		hasPrioritize ? PRIORITIZE_GUIDANCE : "",
		hasPoint ? POINT_GUIDANCE : "",
		hasProceed ? PROCEED_GUIDANCE : "",
	].filter((part) => part !== "");
	return parts.length === 0 ? undefined : parts.join("\n\n");
}

export default defineFacet((host, self) => {
	contribute(host, askNextPlugin.id("prompt"), (part) => {
		part.contribute(HarnessPlugins, [
			defineExtension({
				name: askNextPlugin.id("prompt"),
				sections: [
					section("ask-next", ({ agent }) =>
						guidanceFor(
							agent.callable.some(({ name }) => name === ASK_TOOL),
							agent.callable.some(({ name }) => name === NEXT_STEPS_TOOL),
							agent.callable.some(({ name }) => name === ARTIFACTS_TOOL),
							agent.callable.some(({ name }) => name === VOTE_TOOL),
							agent.callable.some(({ name }) => name === SECRET_TOOL),
							agent.callable.some(({ name }) => name === CONSENT_TOOL),
							agent.callable.some(({ name }) => name === TARGET_TOOL),
							agent.callable.some(({ name }) => name === REDLINE_TOOL),
							agent.callable.some(({ name }) => name === GRILL_TOOL),
							agent.callable.some(({ name }) => name === PREFER_TOOL),
							agent.callable.some(({ name }) => name === PRIORITIZE_TOOL),
							agent.callable.some(({ name }) => name === POINT_TOOL),
							agent.callable.some(({ name }) => name === PROCEED_TOOL),
						),
					),
				],
			}),
		]);
	});
	switchedTools(self, AskNextToolsKind, askNextTools());
	switchesTools(self, AskNextToolsKind, {
		description: ASK_NEXT_DESCRIPTION,
		instructions: ASK_NEXT_INSTRUCTIONS,
		names: ASK_NEXT_SWITCHES,
		seed: "Ask & Next Steps",
	});
});
