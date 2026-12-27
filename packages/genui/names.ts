// The names the plugin installs its tool under: the tools kind's agent form, and the show verb. Data only.

import { agentKind, agentTool } from "@earendil-works/pi-roam/v1";
import { GenuiToolsKind } from "./contract.ts";

/** The tools' namespace: the genui tools kind's. */
export const GENUI_TOOLS = agentKind(GenuiToolsKind.name);

/** `show`: draws a board of blocks in the reply; the person's response comes back as the next message. */
export const GENUI_SHOW = agentTool(GenuiToolsKind.name, "show");
