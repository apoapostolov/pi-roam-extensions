// The names the plugin installs its tools under: the tools kind's agent form and one tool per verb. Data only.

import { agentKind, agentTool } from "@earendil-works/pi-roam/v1";
import { ServiceToolsKind } from "./contract.ts";

/** The tools' namespace: the service tools kind's. */
export const SERVICE_TOOLS = agentKind(ServiceToolsKind.name);

/** The prefix every service tool's name starts with (`apo__service_manager__tools__`). */
export const SERVICE_TOOL_PREFIX = `${SERVICE_TOOLS}__`;

/** `register`: detects the project's web services and writes or extends its .pi-service.json. */
export const SERVICE_REGISTER = agentTool(ServiceToolsKind.name, "register");
/** `modify`: adds, changes or removes one service in the project's .pi-service.json. */
export const SERVICE_MODIFY = agentTool(ServiceToolsKind.name, "modify");
/** `list`: reads the service file and what detection finds in the project. */
export const SERVICE_LIST = agentTool(ServiceToolsKind.name, "list");
