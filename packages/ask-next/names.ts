// The names the plugin installs its tools under: the tools kind's agent form, the ask verb and the next-steps verb.
// Data only.

import { agentKind, agentTool } from "@earendil-works/pi-roam/v1";
import { AskNextToolsKind } from "./contract.ts";

/** The tools' namespace: the ask & next steps tools kind's. */
export const ASK_NEXT_TOOLS = agentKind(AskNextToolsKind.name);

/** The prefix every ask & next steps tool's name starts with (`apo__ask_next__tools__`). */
export const ASK_NEXT_TOOL_PREFIX = `${ASK_NEXT_TOOLS}__`;

/** `ask`: asks a person questions, or opens a handoff for a manual step. */
export const ASK_TOOL = agentTool(AskNextToolsKind.name, "ask");

/** `next_steps`: offers selectable next steps at the end of a reply. */
export const NEXT_STEPS_TOOL = agentTool(AskNextToolsKind.name, "next-steps");

/** `artifacts`: asks a person to pick 2 to 6 artifacts (or rank several) at the end of a reply. */
export const ARTIFACTS_TOOL = agentTool(AskNextToolsKind.name, "artifacts");

/** `vote`: asks a group (or one person) to vote on a question with live ordering. */
export const VOTE_TOOL = agentTool(AskNextToolsKind.name, "vote");

/** `secret`: asks a person for a secret into Pi's vault; the agent gets only a reference. */
export const SECRET_TOOL = agentTool(AskNextToolsKind.name, "secret");

/** `consent`: asks a person to allow or deny one exact consequential action. */
export const CONSENT_TOOL = agentTool(AskNextToolsKind.name, "consent");

/** `target`: lets a person pick the machine, folder, branch and/or handoff session. */
export const TARGET_TOOL = agentTool(AskNextToolsKind.name, "target");

/** `redline`: block-by-block review of markdown sections or unified diff hunks. */
export const REDLINE_TOOL = agentTool(AskNextToolsKind.name, "redline");

/** `grill`: adaptive branching interview with 2–100 questions. */
export const GRILL_TOOL = agentTool(AskNextToolsKind.name, "grill");

/** `prefer`: pairwise image or style preference comparisons. */
export const PREFER_TOOL = agentTool(AskNextToolsKind.name, "prefer");

/** `prioritize`: rank, compare pairwise, allocate points/budget or set weights across items. */
export const PRIORITIZE_TOOL = agentTool(AskNextToolsKind.name, "prioritize");

/** `point`: mark a point, box, lasso or polygon on an image with optional crops. */
export const POINT_TOOL = agentTool(AskNextToolsKind.name, "point");

/** `proceed`: asks a person to approve one natural next action, with Propose alternative. */
export const PROCEED_TOOL = agentTool(AskNextToolsKind.name, "proceed");
