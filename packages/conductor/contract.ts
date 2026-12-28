// The conductor tools kind (`apo.conductor.tools`): one switch per tool, seeded in Pi, and (version 2) one policy
// value per thing holding the place-level defaults, caps and guardrails for new orchestrations. A place may override
// the thing, hide it, or lock it in pi.json as with any kind. Data only: every facet imports it.

import {
	arr,
	bool,
	type IdOf,
	int,
	map,
	method,
	nul,
	obj,
	oneOf,
	opt,
	Session,
	SessionId,
	type Static,
	str,
	union,
	unknown,
} from "@earendil-works/pi-roam/v1";
import { type MANAGE, switchSchemas, toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { conductorPlugin } from "./plugin.ts";

/** The plugin's tool switches at version 1 (frozen for the version chain), in the order Settings shows them. */
export const CONDUCTOR_SWITCHES_V1 = [
	"init",
	"status",
	"task_add",
	"task_update",
	"task_list",
	"next_tasks",
	"task_invalidate",
	"delegate",
	"agents",
	"agent_send",
	"agent_stop",
	"compact",
	"checkpoint",
	"recover",
	"validate",
	"knowledge",
	"budget",
] as const;

/** The plugin's tool switches, in the order Settings shows them: version 1's seventeen plus `configure`. */
export const CONDUCTOR_SWITCHES = [...CONDUCTOR_SWITCHES_V1, "configure"] as const;

/** A tool switch: one of the conductor's tools, or `manage` (the kind's own make, config, switch). */
export type ConductorSwitch = (typeof CONDUCTOR_SWITCHES)[number] | typeof MANAGE;

/** The version 1 kind: the seventeen switches and `manage` only (frozen for the version chain). */
export const ConductorToolsKindV1 = conductorPlugin.thing("tools", toolSwitches(CONDUCTOR_SWITCHES_V1, "Conductor"));

/** A model reference in the policy: `provider/modelId`, or null for inherited. */
const PolicyModelRef = union([str({ max: 300 }), nul()]);

/** The policy shape's schema, matching `PolicyShape` in types.ts. */
export const PolicySchema = obj({
	version: int({ min: 1, max: 1 }),
	defaults: obj({
		profile: oneOf("economy", "balanced", "thorough"),
		maxConcurrentAgents: int({ min: 1, max: 64 }),
		maxAttempts: int({ min: 1, max: 20 }),
		targetCeilingTokens: int({ min: 1 }),
		compactionInstructions: str({ max: 20_000 }),
		preserveTopics: arr(str({ max: 200 })),
		modelRouting: obj({
			light: PolicyModelRef,
			general: PolicyModelRef,
			reasoning: PolicyModelRef,
			verification: PolicyModelRef,
		}),
		defaultPersistenceMode: oneOf("ephemeral", "persistent"),
		waitByDefault: bool(),
		independentVerifier: oneOf("off", "optional", "critical", "high"),
	}),
	caps: obj({
		maxConcurrentAgents: union([int({ min: 1, max: 64 }), nul()]),
		maxAttempts: union([int({ min: 1, max: 20 }), nul()]),
		targetCeilingTokens: union([int({ min: 1 }), nul()]),
		maxTotalTokens: union([int({ min: 1 }), nul()]),
		maxTaskTokens: union([int({ min: 1 }), nul()]),
		maxAgentTokens: union([int({ min: 1 }), nul()]),
		maxExecutionMs: union([int({ min: 0 }), nul()]),
		verificationCap: oneOf("off", "optional", "critical", "high"),
		allowDelegation: bool(),
		allowFork: bool(),
		allowValidationCommands: bool(),
		allowAgentConfig: bool(),
		forbiddenSubagentTools: arr(str({ max: 200 })),
		subagentToolCeiling: union([arr(str({ max: 200 })), nul()]),
		humanOnlyPaths: arr(str({ max: 200 })),
		allowedProfiles: arr(oneOf("economy", "balanced", "thorough")),
	}),
});

/**
 * Version 2: the kind also keeps the place policy — `policy` (Read, Viewer; the defaults, caps and guardrails in effect
 * for new objectives below the place), changed with `setPolicy({ patch })` and `resetPolicy({})` (Edit: people at
 * Editor, agents at Admin, as switches already are). The value itself lives in the kind's `policy` value, so an older
 * version 1 thing stays readable and starts from the built-in policy. Seeded in Pi.
 */
export const ConductorToolsKindV2 = ConductorToolsKindV1.evolve((e) =>
	e
		.addMembers({
			state: { policy: PolicySchema },
			methods: {
				setPolicy: method(obj({ patch: map(unknown()) }), PolicySchema),
				resetPolicy: method(obj({}), PolicySchema),
			},
		})
		.changeTick("read", { gives: ["disabled", "policy"] })
		.changeTick("edit", { gives: ["read", "switchTool", "setPolicy", "resetPolicy"] }),
);

const { Tool: ConductorSwitchV3, Disabled: ConductorDisabledV3 } = switchSchemas(CONDUCTOR_SWITCHES);

/**
 * Version 3: the `configure` switch (a tool for the agent to tune this project's settings within policy). A version 2
 * thing keeps its stored switches; the new switch starts on. The policy state and its methods are kept as version 2
 * added them.
 */
export const ConductorToolsKind = ConductorToolsKindV2.evolve(
	(e) =>
		e
			.state("disabled", ConductorDisabledV3)
			.method("switchTool", obj({ tool: ConductorSwitchV3, on: bool() }), ConductorDisabledV3),
	{ input: obj({ disabled: ConductorDisabledV3 }) },
);

/** An conductor tools thing's id. */
export type ConductorToolsId = IdOf<typeof ConductorToolsKind>;

/** An conductor tools thing's id as a schema. */
export const ConductorToolsId = str<ConductorToolsId>();

/** One field a place policy clamped (path, requested, effective, cap, why). */
export const ControlClampSchema = obj({
	path: str({ max: 200 }),
	requested: unknown(),
	effective: unknown(),
	cap: unknown(),
	why: str({ max: 500 }),
});
export type ControlClamp = Static<typeof ControlClampSchema>;

/** One field a settings change touches. */
export const ControlChangeSchema = obj({
	path: str({ max: 200 }),
	before: unknown(),
	after: unknown(),
});
export type ControlChange = Static<typeof ControlChangeSchema>;

/** What `ConductorControl.validate` answers: whether the change would apply, its errors, clamps and field changes. */
export const ControlValidationSchema = obj({
	ok: bool(),
	errors: arr(obj({ path: opt(str({ max: 200 })), message: str({ max: 1000 }) })),
	clamped: arr(ControlClampSchema),
	changes: arr(ControlChangeSchema),
});
export type ControlValidation = Static<typeof ControlValidationSchema>;

/** The answer of a settings write: the stored requested values, the effective values and every clamp. */
export const ControlPatchResultSchema = obj({
	requested: unknown(),
	effective: unknown(),
	clamped: arr(ControlClampSchema),
	changes: arr(ControlChangeSchema),
	checkpoint: union([str({ max: 100 }), nul()]),
});
export type ControlPatchResult = Static<typeof ControlPatchResultSchema>;

/** One self-check result. */
export const ControlCheckSchema = obj({
	id: str({ max: 100 }),
	ok: bool(),
	label: str({ max: 200 }),
	detail: str({ max: 1000 }),
	hint: opt(str({ max: 500 })),
});
export type ControlCheck = Static<typeof ControlCheckSchema>;

/** The conductor panel's whole view of the project: state, configuration and live status. */
export const ControlViewSchema = obj({
	initialized: bool(),
	folder: str({ max: 2000 }),
	configVersion: int({ min: 0, max: 100 }),
	state: unknown(),
	config: unknown(),
	effective: unknown(),
	preset: str({ max: 40 }),
	clamped: arr(ControlClampSchema),
	policy: PolicySchema,
	tasks: unknown(),
	agents: unknown(),
	knowledge: unknown(),
	metrics: unknown(),
	checkpoint: unknown(),
	warnings: arr(str({ max: 1000 })),
	notices: arr(
		obj({
			id: str({ max: 100 }),
			event: str({ max: 60 }),
			severity: oneOf("info", "warning", "error"),
			message: str({ max: 1000 }),
			at: int({ min: 0 }),
			taskId: opt(str({ max: 100 })),
		}),
	),
	journal: arr(unknown()),
	prompt: str({ max: 200_000 }),
	budget: unknown(),
});
export type ControlView = Static<typeof ControlViewSchema>;

/**
 * The session panel's control of the project under `.conductor/` (`apo.conductor.control`), served on the session's
 * worker and held by the Conductor pill and panel. `view`, `previewPrompt`, `selfCheck` and `journal` are the read
 * tick; `validate`, `patch`, `applyPreset` and `reset` are the configure tick (people with Configure on the session, the
 * session's own worker and the server). Subagents are refused by the tools' scope and the worker admission.
 */
export const ConductorControl = conductorPlugin.remote("control", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: {},
	methods: {
		view: method(obj({}), ControlViewSchema),
		validate: method(obj({ change: map(unknown()) }), ControlValidationSchema),
		patch: method(obj({ change: map(unknown()), actorNote: opt(str({ max: 200 })) }), ControlPatchResultSchema),
		applyPreset: method(obj({ profile: oneOf("economy", "balanced", "thorough") }), ControlPatchResultSchema),
		reset: method(
			obj({ scope: oneOf("field", "group", "all"), path: opt(str({ max: 200 })) }),
			ControlPatchResultSchema,
		),
		previewPrompt: method(obj({}), obj({ text: str({ max: 200_000 }) })),
		selfCheck: method(obj({}), obj({ ok: bool(), checks: arr(ControlCheckSchema) })),
		journal: method(obj({ limit: opt(int({ min: 1, max: 500 })) }), obj({ events: arr(unknown()) })),
	},
	ticks: {
		read: { gives: ["view", "previewPrompt", "selfCheck", "journal"] },
		configure: { gives: ["validate", "patch", "applyPreset", "reset"] },
	},
});
