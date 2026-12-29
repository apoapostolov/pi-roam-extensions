// A project's orchestrator names a model role as `model: "<role name>"` on the subagents' `spawn` and `update`; the
// worker's model hook swaps the name for the role's model (its own model, else its first offered backup). Durable
// validates a tool call's arguments once before its hooks run, and the subagents' tools take a model choice or null
// there, so the name would be refused before the hook sees it. A wrap widens those two tools' `model` parameter to
// also take a role's name, and refuses a string no hook replaced with a plain message.
//
// The spawn wrap also adds the optional admission arguments `priority` and `after` (prerequisites by thread name) to
// the spawn tool's parameters, so a spawn given them passes Durable's validation; the worker's admission hook reads
// and strips them before the subagents tool runs.

import type { Extension } from "@earendil-works/pi-roam/v1/worker";

/** A tool wrap over one tool (the tool-shaped side of Durable's `Wrap`). */
type ToolWrap = Extract<NonNullable<Extension["wraps"]>[number], { readonly kind: "tool" }>;

/** A tool as such a wrap sees it. */
type WrappedTool = Parameters<ToolWrap["wrap"]>[0];

/** The longest role name the widened `model` parameter takes: a role name is 30 at most. */
const ROLE_MODEL_MAX = 60;

/** The most prerequisites (after) a spawn takes and how long each name may be. */
const AFTER_MAX = 8;
const AFTER_NAME_MAX = 200;

/** A role's name as the widened `model` parameter takes it. */
function roleName(): object {
	return {
		type: "string",
		minLength: 1,
		maxLength: ROLE_MODEL_MAX,
		description:
			"A model role's name (in a project's orchestrator): the role decides the thread's model (its own, or its first backup the session offers). In a project with roles, a model object is refused.",
	};
}

/** The optional admission arguments the spawn wrap adds to the spawn tool's parameters. */
function admissionProperties(): Record<string, object> {
	return {
		priority: {
			type: "integer",
			minimum: -10,
			maximum: 10,
			description:
				"Where this thread starts among queued work: higher starts first (default 0; aging adds up to 3 while it waits). Only used when the project's limits queue the spawn.",
		},
		after: {
			type: "array",
			maxItems: AFTER_MAX,
			items: { type: "string", minLength: 1, maxLength: AFTER_NAME_MAX },
			description:
				"Names of threads or queued work this thread waits to start after (used only in a project's orchestrator, when admission queues it).",
		},
	};
}

/**
 * `parameters` with its `model` property widened to also take a role's name (a string), when it has one, and with the
 * optional `priority` and `after` properties when `spawn`; any other schema as it is. Never throws: a wrapper that
 * throws drops its tool from the agent's tools.
 */
export function withRoleModel(parameters: unknown, spawn = false): unknown {
	try {
		if (typeof parameters !== "object" || parameters === null) return parameters;
		const properties = (parameters as { readonly properties?: unknown }).properties;
		if (typeof properties !== "object" || properties === null) return parameters;
		const fields = properties as Record<string, unknown>;
		const model = fields.model;
		const widen = typeof model === "object" && model !== null;
		if (!widen && !spawn) return parameters;
		const next: Record<string, unknown> = { ...fields };
		if (widen) {
			const current = model as { readonly anyOf?: unknown };
			const branches = Array.isArray(current.anyOf) ? [...current.anyOf, roleName()] : [model, roleName()];
			next.model = { ...current, anyOf: branches };
		}
		if (spawn) Object.assign(next, admissionProperties());
		return { ...parameters, properties: next };
	} catch {
		return parameters;
	}
}

function wrapWith(tool: WrappedTool, spawn: boolean): WrappedTool {
	const parameters = withRoleModel(tool.parameters, spawn);
	if (parameters === tool.parameters) return tool;
	const execute = tool.execute;
	return {
		...tool,
		parameters: parameters as WrappedTool["parameters"],
		// A string left in `model` reached here only because no hook resolved it: outside a project, or for a role the
		// project doesn't have.
		execute: async (args, api, context) => {
			const model = (args as { readonly model?: unknown }).model;
			if (typeof model === "string")
				return {
					isError: true,
					output: [
						{
							type: "text",
							text: `projects: "${model}" is not a model here: pass a model object (or null), or name a model role only in a project's orchestrator (to spawn or update a thread), where its model is used.`,
						},
					],
				};
			return await execute(args, api, context);
		},
	};
}

/**
 * `tool` wrapped for `wrap`: its `model` parameter also takes a role's name, and `execute` refuses a string left in
 * `model` — no project's hook swapped it for a role's model — with a message that says so. A tool whose parameter
 * schema has no `model` comes back as it is.
 */
export function wrapRoleModel(tool: WrappedTool): WrappedTool {
	return wrapWith(tool, false);
}

/** The spawn tool wrapped: the role-name `model` widening plus the optional `priority` and `after` arguments. */
export function wrapSpawnRoleModel(tool: WrappedTool): WrappedTool {
	return wrapWith(tool, true);
}

/** The wrap of the subagents' tool named `tool`: its `model` parameter also takes a model role's name. */
export function roleModelWrap(tool: string): ToolWrap {
	return { kind: "tool", tool, wrap: wrapRoleModel };
}

/** The wrap of the subagents' spawn tool: the role-name `model` plus the optional admission arguments. */
export function spawnRoleModelWrap(tool: string): ToolWrap {
	return { kind: "tool", tool, wrap: wrapSpawnRoleModel };
}
