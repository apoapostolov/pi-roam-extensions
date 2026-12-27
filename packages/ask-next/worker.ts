// The plugin on a session's worker: the `ask` and `next_steps` tools through the ask & next steps tools kind (each
// switch in effect decides whether the agents get it), and one prompt section that teaches the split between them:
// `ask` before the agent can go on (questions, approvals, handoffs), `next_steps` to end a finished reply with choices.
// Both tools wait for the person and return their answer.

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { defineExtension, section } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins, switchedTools, switchesTools } from "@earendil-works/pi-roam/v1/worker/harness";
import { ASK_NEXT_SWITCHES, AskNextToolsKind } from "./contract.ts";
import { ASK_TOOL, NEXT_STEPS_TOOL } from "./names.ts";
import { askNextPlugin } from "./plugin.ts";
import { askNextTools } from "./tools.ts";

/** The namespace's one line in every request's code-mode section. */
export const ASK_NEXT_DESCRIPTION =
	"Ask & next steps: questions, choices, comments and handoffs, or next-step options under a reply, answered in a card.";

/** What the model reads on demand (`api("apo__ask_next__tools")`). */
export const ASK_NEXT_INSTRUCTIONS =
	"`ask({ prompts?, handoff? })`: prompts are `{ title, body?, multiple?, choices?: [{ label, description? }] }`, " +
	"1 to 10; a prompt with no choices is answered in the person's own words. `handoff: true` asks for a manual step " +
	"only they can do, with the prompts as its steps. `next_steps({ options, title?, multi?, rec?, risky?, " +
	"subtitles?, tags?, alternates?, other? })`: options are 2–8 short labels; rec and risky are 1-based indexes; " +
	'alternates groups mutually exclusive options as "1,3|2"; other adds a free-text row. Both wait for the person and ' +
	'return `{ status: "resolved", text }` — the message they sent — or `{ status: "declined" | "closed" | ' +
	'"expired" }` when nobody answered.';

/** The prompt section's words for `ask`, shown while that tool is callable. */
export const ASK_GUIDANCE =
	`When you need a decision, missing information, or the person's approval, or a step only they can do, call ` +
	`\`${ASK_TOOL}\` (in a \`codemode\` script) instead of asking in prose: present each question with clear choices ` +
	"(natural options as `choices`, `multiple: true` when several may be picked), or `handoff: true` for a manual step. " +
	'The call waits for the person\'s answer and returns it (`{ status: "resolved", text }`); do not also ask the ' +
	"questions in prose.";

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

/** The one prompt section, each tool's paragraph only while that tool is callable. */
export function guidanceFor(hasAsk: boolean, hasSteps: boolean): string | undefined {
	const parts = [hasAsk ? ASK_GUIDANCE : "", hasSteps ? NEXT_STEPS_GUIDANCE : ""].filter((part) => part !== "");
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
