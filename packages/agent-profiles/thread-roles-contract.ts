// Project Orchestrator's thread-role snapshot (`apo.project-orchestrator.thread-roles`, version 1), declared locally
// from `packages/project-orchestrator/contract.ts` so Agent Profiles reads it without an npm dependency on another
// extension: the two plugins are independent, and the name, version, members and ticks here must stay in step with the
// canonical declaration there. Project Orchestrator prunes roles from the snapshot when its configured roles change.

import { map, method, nul, obj, opt, plugin, Server, SessionId, str } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";

const RoleName = str({ min: 1, max: 30, pattern: "^[a-z][a-z0-9_-]*$" });

const projectsPlugin = plugin("apo.project-orchestrator");

export const ThreadRoles = projectsPlugin.remote("thread-roles", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { roles: map(RoleName) },
	methods: {
		setRole: method(obj({ conversation: ConversationKey, role: opt(RoleName) }), nul()),
	},
	ticks: {
		read: {
			label: { namespace: "apo.project-orchestrator.project", key: "tickRead", params: [] },
			gives: ["roles"] as const,
		},
		write: {
			label: { namespace: "apo.project-orchestrator.project", key: "tickRead", params: [] },
			gives: ["read", "setRole"] as const,
		},
	},
});
