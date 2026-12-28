// The names the plugin installs its tools under: the tools kind's agent form, and every verb. Data only.

import { agentKind, agentTool } from "@earendil-works/pi-roam/v1";
import { ConductorToolsKind } from "./contract.ts";

/** The tools' namespace: the conductor tools kind's. */
export const CONDUCTOR_TOOLS = agentKind(ConductorToolsKind.name);

/** The prefix every conductor tool's name starts with (`apo__conductor__tools__`). */
export const CONDUCTOR_TOOL_PREFIX = `${CONDUCTOR_TOOLS}__`;

/** `init`: establishes the persistent .conductor state for an objective. */
export const INIT_TOOL = agentTool(ConductorToolsKind.name, "init");
/** `status`: the compact operational status of the orchestration. */
export const STATUS_TOOL = agentTool(ConductorToolsKind.name, "status");
/** `task_add`: adds one or more tasks to the persistent task graph. */
export const TASK_ADD_TOOL = agentTool(ConductorToolsKind.name, "task_add");
/** `task_update`: transitions or edits a task (never completing it without validation). */
export const TASK_UPDATE_TOOL = agentTool(ConductorToolsKind.name, "task_update");
/** `task_list`: the tasks of the graph, optionally by status. */
export const TASK_LIST_TOOL = agentTool(ConductorToolsKind.name, "task_list");
/** `next_tasks`: the scheduler's eligible tasks, leases and free concurrency slots. */
export const NEXT_TASKS_TOOL = agentTool(ConductorToolsKind.name, "next_tasks");
/** `task_invalidate`: reopens completed downstream results after an upstream task changed. */
export const TASK_INVALIDATE_TOOL = agentTool(ConductorToolsKind.name, "task_invalidate");
/** `delegate`: spawns or reuses a subagent for a task with a context package. */
export const DELEGATE_TOOL = agentTool(ConductorToolsKind.name, "delegate");
/** `agents`: lists active agents, reconciles them with the subagent runtime, or reads one agent's result. */
export const AGENTS_TOOL = agentTool(ConductorToolsKind.name, "agents");
/** `agent_send`: sends a message to an active agent. */
export const AGENT_SEND_TOOL = agentTool(ConductorToolsKind.name, "agent_send");
/** `agent_stop`: stops an agent (and optionally archives it), releasing its task. */
export const AGENT_STOP_TOOL = agentTool(ConductorToolsKind.name, "agent_stop");
/** `compact`: the transactional semantic compaction tool. */
export const COMPACT_TOOL = agentTool(ConductorToolsKind.name, "compact");
/** `checkpoint`: writes a numbered checkpoint of the whole state. */
export const CHECKPOINT_TOOL = agentTool(ConductorToolsKind.name, "checkpoint");
/** `recover`: recovers from the latest valid checkpoint and journal and reconciles tasks and agents. */
export const RECOVER_TOOL = agentTool(ConductorToolsKind.name, "recover");
/** `validate`: records independent verification of a task's result. */
export const VALIDATE_TOOL = agentTool(ConductorToolsKind.name, "validate");
/** `knowledge`: stores a project knowledge entry with provenance and status. */
export const KNOWLEDGE_TOOL = agentTool(ConductorToolsKind.name, "knowledge");
/** `budget`: reads or changes budgets and reports exhaustion. */
export const BUDGET_TOOL = agentTool(ConductorToolsKind.name, "budget");
/** `configure`: changes this project's orchestration settings within the place policy (and reads them back). */
export const CONFIGURE_TOOL = agentTool(ConductorToolsKind.name, "configure");

/** Every conductor tool name, in switch order. */
export const CONDUCTOR_TOOL_NAMES = [
	INIT_TOOL,
	STATUS_TOOL,
	TASK_ADD_TOOL,
	TASK_UPDATE_TOOL,
	TASK_LIST_TOOL,
	NEXT_TASKS_TOOL,
	TASK_INVALIDATE_TOOL,
	DELEGATE_TOOL,
	AGENTS_TOOL,
	AGENT_SEND_TOOL,
	AGENT_STOP_TOOL,
	COMPACT_TOOL,
	CHECKPOINT_TOOL,
	RECOVER_TOOL,
	VALIDATE_TOOL,
	KNOWLEDGE_TOOL,
	BUDGET_TOOL,
	CONFIGURE_TOOL,
] as const;

/** The subagent tools the conductor delegates through, as the subagents plugin installs them. */
export const SUBAGENT_SPAWN_TOOL = "pi__subagents__tools__spawn";
export const SUBAGENT_SEND_TOOL = "pi__subagents__tools__send";
export const SUBAGENT_ANSWER_TOOL = "pi__subagents__tools__answer";
export const SUBAGENT_STOP_TOOL = "pi__subagents__tools__stop";
export const SUBAGENT_LIST_TOOL = "pi__subagents__tools__list";
