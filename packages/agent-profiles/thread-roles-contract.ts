// Project Orchestrator's thread-role snapshot (`apo.project-orchestrator.thread-roles`, version 2), declared locally
// from `packages/project-orchestrator/contract.ts` so Agent Profiles reads it without an npm dependency on another
// extension: the two plugins are independent, and the name, version, members and ticks here must stay in step with the
// canonical declaration there. Version 2 adds each thread's role complexity level (`levels`) and the optional
// `level` on `setRole`. Project Orchestrator prunes roles from the snapshot when its configured roles change.

import { map, method, nul, obj, oneOf, opt, plugin, Server, SessionId, str } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";

const RoleName = str({ min: 1, max: 30, pattern: "^[a-z][a-z0-9_-]*$" });
const Complexity = oneOf("minimal", "standard", "high");

const projectsPlugin = plugin("apo.project-orchestrator");

export const ThreadRoles = projectsPlugin.remote("thread-roles", {
	version: 2,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { roles: map(RoleName), levels: map(Complexity) },
	methods: {
		setRole: method(obj({ conversation: ConversationKey, role: opt(RoleName), level: opt(Complexity) }), nul()),
	},
	ticks: {
		read: {
			label: { namespace: "apo.project-orchestrator.project", key: "tickRead", params: [] },
			gives: ["roles", "levels"] as const,
		},
		write: {
			label: { namespace: "apo.project-orchestrator.project", key: "tickRead", params: [] },
			gives: ["read", "setRole"] as const,
		},
	},
});
