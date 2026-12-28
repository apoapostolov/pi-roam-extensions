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
	"Ask & next steps: questions, choices, comments, handoffs and artifact choices, or next-step options under a reply, answered in a card.";

/** What the model reads on demand (`api("apo__ask_next__tools")`). */
export const ASK_NEXT_INSTRUCTIONS =
	"`ask({ prompts?, handoff? })`: prompts are `{ title, body?, multiple?, choices?: [{ label, description? }], kind?, min?, max?, step?, unit?, from?, to?, days?, slots? }`, " +
	"1 to 10; a prompt with no choices is answered in the person's own words; `kind` adds number/range/date/datetime/time/window/availability; `evidence: true` allows file attachments. `handoff: true` asks for a manual step " +
	"only they can do, with the prompts as its steps. `next_steps({ options, title?, multi?, rec?, risky?, " +
	"subtitles?, tags?, alternates?, other? })`: options are 2–8 short labels; rec and risky are 1-based indexes; " +
	'alternates groups mutually exclusive options as "1,3|2"; other adds a free-text row. `artifacts({ artifacts, title?, ' +
	'mode?, max? })`: artifacts are 2–6 `{ path, title?, description? }` full paths on the session\'s machine; mode "one" ' +
	'(default) picks a primary and keeps the rest as backups, "ranked" ranks up to max (2–6, default 3). All wait for ' +
	'the person and return `{ status: "resolved", text }` — the message they sent — or `{ status: "declined" | "closed" ' +
	'| "expired" }` when nobody answered. `secret({ name, description?, replace? })` asks a person for a secret into Pi\'s vault and answers only a reference (`secret_…`).';
("`prioritize({ title?, body?, mode, items, total?, pairs?, allowTies? })` ranks, compares pairwise, splits points or a budget, or weights 2–12 items. `point({ image: { path, label? }, mode?, title?, question?, maxMarks?, multiple?, crop? })` marks a point, box, lasso or polygon on an image and can save PNG crops.");

/** The prompt section's words for `ask`, shown while that tool is callable. */
export const ASK_GUIDANCE =
	`When you need a decision, missing information, or the person's approval, or a step only they can do, call ` +
	`\`${ASK_TOOL}\` (in a \`codemode\` script) instead of asking in prose: present each question with clear choices ` +
	"(natural options as `choices`, `multiple: true` when several may be picked), or `handoff: true` for a manual step. " +
	'The call waits for the person\'s answer and returns it (`{ status: "resolved", text }`); do not also ask the ' +
	"questions in prose. Use `kind` for typed questions (number, range, date, datetime, time, window, availability) " +
	"and `evidence: true` when files may be attached.";

/** The prompt section's words for `next_steps`, shown while that tool is callable. */
export const NEXT_STEPS_GUIDANCE =
	`When a reply naturally ends with a choice or a promise of what comes next ("say the word and I'll…"), call ` +
	`\`${NEXT_STEPS_TOOL}\` (in a \`codemode\` script) with 2–6 short options instead of asking in prose. Mark ` +
	"recommended options in `rec`, put a `subtitles` line on an option whose label alone would be misread, mark " +
	"options that could damage files, a build or money in `risky`, and set `other: true` when none of the options " +
	'fits. The call waits for the person\'s pick and returns it (`{ status: "resolved", text }`). If that answer asks ' +
	"you to explain the options first, explain them simply (pros, cons and risks) and then offer the same next " +
	"steps again at the end of your reply. Use `ask` instead when you need answers before you can go on; " +
	"`next_steps` only ends a finished reply.";

/** The prompt section's words for `artifacts`, shown while that tool is callable. */
export const ARTIFACTS_GUIDANCE =
	`When the person should choose between 2 to 6 files — documents, images, videos or other files — call ` +
	`\`${ARTIFACTS_TOOL}\` (in a \`codemode\` script) with their full paths on the session's machine and instead of ` +
	`describing them in prose: each artifact has \`path\`, and optional \`title\` and \`description\`. The card shows ` +
	"images as thumbnails, plays videos, previews text documents and lets every artifact be downloaded or copied. " +
	'With `mode: "one"` (the default) the person picks one primary artifact and the rest stay as backups; with ' +
	'`mode: "ranked"` and `max` they rank up to that many (rank 1 is primary). The call waits for the person and ' +
	'returns the primary and backups (`{ status: "resolved", text }`).';

/** The prompt section's words for `vote`, shown while that tool is callable. */
export const VOTE_GUIDANCE =
	`When a group (or one person) should vote on a question and the tally should be visible live, call ` +
	`\`${VOTE_TOOL}\` (in a \`codemode\` script) with 2–12 \`choices\` and a \`title\`. Options reorder from most ` +
	"selected to least selected as ballots arrive. Set `multiple: true` to allow several picks per ballot, `quorum` " +
	"to close early after that many ballots, or `voters` to fix the electorate; `showVoters` reveals names " +
	'(counts are anonymous by default). The call waits for the tally (`{ status: "resolved", text }`).';

/** The prompt section's words for `secret`, shown while that tool is callable. */
export const SECRET_GUIDANCE =
	`When you need a secret (a token, key or password) from the person, call \`${SECRET_TOOL}\` (in a \`codemode\` ` +
	"script) with a short `name` and `description` instead of asking for it in prose. The value goes straight " +
	"into Pi's vault and never reaches you: the call returns only a reference (`secret_…`) and the last characters. " +
	"Set `replace: true` only when an existing secret for this request may be overwritten.";

/** The prompt section's words for `consent`, shown while that tool is callable. */
export const CONSENT_GUIDANCE =
	`Before a consequential action — one that could change files, run a command, spend money or reach an external ` +
	`service — call \`${CONSENT_TOOL}\` (in a \`codemode\` script) with the exact \`action\` preview, 1–8 ` +
	"`impacts`, `risk` (low/medium/high) and the offered `scopes`. Include `place` only when the person explicitly " +
	"wants a 24-hour grant for this place; high-risk actions need a typed confirmation `phrase`. Never act on broad " +
	"prose approval: the card's answer names the decision and scope.";

/** The prompt section's words for `target`, shown while that tool is callable. */
export const TARGET_GUIDANCE =
	`When the work needs a machine, folder, branch or handoff session the person should choose, call ` +
	`\`${TARGET_TOOL}\` (in a \`codemode\` script) with the \`parts\` needed (default machine and folder), an optional ` +
	"`title`/`body` and branch suggestions. The card lists reachable machines and the person's sessions; it returns " +
	'the chosen target text (`{ status: "resolved", text }`). No handoff message is sent automatically.';

/** The prompt section's words for `redline`, shown while that tool is callable. */
export const REDLINE_GUIDANCE =
	`When the person should review a document or diff block by block — accepting, rejecting or editing parts with ` +
	`comments — call \`${REDLINE_TOOL}\` (in a \`codemode\` script) with \`title\`, optional \`intro\`, \`mode\` ` +
	'("sections" or "diff") and 1–30 `blocks` `{ title?, body }`. The call waits and returns the verdict, decisions, ' +
	"comments and reconstructed content.";

/** The prompt section's words for `grill`, shown while that tool is callable. */
export const GRILL_GUIDANCE =
	`When you need to understand a subject through a branching plan interview, call \`${GRILL_TOOL}\` (in a ` +
	"`codemode` script) with 2–100 questions; use `choices`, free text or typed `kind`, `recommendation: { value, why }` " +
	"with every decision question, and `showIf` (one condition or `{ all }`/`{ any }`) only on earlier questions. " +
	'Use `section`, `round` / `rounds: "auto"`, `coverage` (Goal, Scope, Constraints, Technical, Edge cases, Rollback, ' +
	"Security), `critical`, `context` for facts you checked, and `probe` for adversarial checks. Resolve facts yourself " +
	"instead of asking the person; make every question revisitable and never act before Review confirmation.";

/** The prompt section's words for `proceed`, shown while that tool is callable. */
export const PROCEED_GUIDANCE =
	`When there is exactly one natural next action to take and no decision or branching for the person to make — only ` +
	`approval to go ahead — call \`${PROCEED_TOOL}\` (in a \`codemode\` script) with a short \`action\` and optional ` +
	'`detail` instead of ending with prose like "say the word". Use `next_steps` when there are two or more genuine ' +
	"options, and `ask` when you need a decision or missing information. The card shows Proceed and Propose " +
	"alternative; the call waits and returns the approval or the alternative request.";

/** The prompt section's words for `prioritize`, shown while that tool is callable. */
export const PRIORITIZE_GUIDANCE =
	`When the person should rank or allocate across 2–12 items, call \`${PRIORITIZE_TOOL}\` (in a \`codemode\` script) ` +
	'with `mode` "rank", "pairwise", "points", "budget" or "weights", `items` `{ id, label, description?, min?, max?, ' +
	"unit? }`, and `title`/`body`; give `total` for points (default 100) or budget, and optional `pairs`/`allowTies` for " +
	"pairwise. It returns the order, scores and normalized shares.";

/** The prompt section's words for `point`, shown while that tool is callable. */
export const POINT_GUIDANCE =
	`When the person should point at or outline a region on an image or screenshot, call \`${POINT_TOOL}\` (in a ` +
	"`codemode` script) with `image` `{ path, label? }` and `mode` point/box/lasso/polygon; use `multiple`/`maxMarks` " +
	"for several marks, `crop: true` to save a PNG crop for each mark, and `question` to say what to look for.";

/** The prompt section's words for `prefer`, shown while that tool is callable. */
export const PREFER_GUIDANCE =
	`When the person should choose between images or styles pairwise, call \`${PREFER_TOOL}\` (in a ` +
	"`codemode` script) with 1–12 `pairs` of `{ path?, label, description? }`; the card shows each pair one at a time " +
	"with A/B/Tie/Neither and an optional comment, and returns a preference profile with the tally.";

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
