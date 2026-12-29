import {
	admin,
	arr,
	bool,
	editor,
	int,
	method,
	nul,
	obj,
	oneOf,
	opt,
	Server,
	SessionId,
	type Static,
	str,
	ThingId,
	union,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { AgentTools, ConversationKey, ModelChoice, ThinkingLevel } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { profilesPlugin, profileTitle } from "./plugin.ts";

export { messages } from "./messages.ts";

export const ModelRefSchema = obj({ provider: str({ min: 1, max: 200 }), model: str({ min: 1, max: 200 }) });
export const ProfileSchema = obj({
	id: str({ max: 64, pattern: "^[a-z][a-z0-9_-]{0,63}$" }),
	name: str({ min: 1, max: 80 }),
	description: str({ max: 500 }),
	rolePrompt: str({ min: 1, max: 24000 }),
	model: opt(ModelRefSchema),
	fallbackModel: opt(ModelRefSchema),
	thinking: opt(ThinkingLevel),
	main: bool(),
	subagent: bool(),
	context: oneOf("fresh", "fork"),
	tools: opt(arr(str({ min: 1, max: 128 }), { max: 128 })),
	policy: oneOf("allow-switch", "prefer-fresh", "fresh-only"),
	enabled: bool(),
});

export const Profiles = arr(ProfileSchema, { max: 100 });
export const DefaultId = str({ max: 64 });
/** How often a profile was bound to a conversation, for the optional most-used-first menu order. */
export const ProfileUsage = obj({ id: str({ max: 64 }), count: int({ min: 0 }) });
export type ProfileUsage = Static<typeof ProfileUsage>;
export const Usage = arr(ProfileUsage, { max: 100 });
const editors = { people: editor, agents: admin } as const;

/** Version 1 of the profiles kind: profiles had no `fallbackModel` field. */
const ProfilesKindV1 = profilesPlugin.thing("profiles", {
	implements: AgentTools,
	version: 1,
	make: { atLeast: editors },
	override: true,
	state: { profiles: Profiles, defaultId: DefaultId },
	methods: {
		setProfiles: method(
			obj({
				profiles: Profiles,
				expected: opt(Profiles),
				defaultId: opt(DefaultId),
				expectedDefaultId: opt(DefaultId),
			}),
			nul(),
		),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["profiles", "defaultId"], atLeast: viewer },
		use: { label: messages.message("tickUse"), for: "agents", gives: ["read"], atLeast: viewer },
		edit: { label: messages.message("tickEdit"), gives: ["read", "setProfiles"], atLeast: editors },
	},
	input: obj({ profiles: opt(Profiles), defaultId: opt(DefaultId) }),
	seed: { name: profileTitle, input: {} },
});
/** Version 2 adds `fallbackModel` to each profile; older things read unchanged (the field is optional). */
const ProfilesKindV2 = ProfilesKindV1.evolve((e) => e.state("profiles", Profiles));
/** Version 3 adds the sort-by-usage switch, the profile usage counts and their methods. */
export const ProfilesKind = ProfilesKindV2.evolve((e) =>
	e
		.addState("sortByUsage", bool())
		.addState("usage", Usage)
		.addMethod("setSortByUsage", obj({ value: bool() }), nul())
		.addMethod("recordUse", obj({ id: str({ max: 64 }) }), nul())
		.changeTick("read", { gives: ["profiles", "defaultId", "sortByUsage", "usage", "recordUse"] })
		.changeTick("edit", { gives: ["read", "setProfiles", "setSortByUsage"] }),
);

const profileOrNull = union([ProfileSchema, nul()]);
const modelOrNull = union([ModelChoice, nul()]);
const fields = {
	conversation: ConversationKey,
	profile: profileOrNull,
	baseline: modelOrNull,
	revision: int({ min: 0 }),
};
export const HISTORY_LIMIT = 50;
export const Binding = obj({
	...fields,
	history: arr(obj({ at: int({ min: 0 }), name: str({ max: 80 }) }), { max: HISTORY_LIMIT }),
});
export type Binding = Static<typeof Binding>;
export const SwitchProfile = obj({ ...fields, model: opt(modelOrNull), confirmFresh: opt(bool()) });
export type SwitchProfile = Static<typeof SwitchProfile>;

/** Snapshots are keyed by session, never on a movable or shared settings thing. */
export const SessionBindings = profilesPlugin.remote("session-bindings", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({ agentThing: ThingId }),
	state: { bindings: arr(Binding) },
	methods: { switchProfile: method(SwitchProfile, nul()) },
	ticks: { edit: { gives: ["switchProfile"] } },
});

/**
 * The profile catalog this session's agent party is actually given (`use` on the nearest list). The picker compares
 * it with the person's nearest list: when they differ, no offered profile can satisfy the binding's access check.
 */
export const SessionAgentCatalog = profilesPlugin.remote("session-agent-catalog", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { thing: union([ThingId, nul()]) },
});
