// The Pi general settings server as version 1 served it (only the seeded settings kind, its default roles value and
// `setRoles`), for the v1 seed → v2 reload upgrade test: the persisted v1 seed and an open v1 holder survive the swap
// to the current server facet.
import { defineFacet, invalid } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { type ModelRole, type ModelRoleV4, ProjectSettingsKindV1, RolesV4 } from "../contract.ts";
import { projectsPlugin } from "../plugin.ts";
import { normaliseRoles, roleProblem } from "../src/shared/roles.ts";

const SettingsRoles = projectsPlugin.thingValue(ProjectSettingsKindV1, "default-roles", {
	version: 1,
	schema: RolesV4,
	empty: [],
});

export default defineFacet((host) => {
	thingServer(host, ProjectSettingsKindV1, {
		values: [SettingsRoles],
		implement: ({ thing, self }) => {
			const roles = SettingsRoles.at(self, thing);
			return {
				roles: () => roles.value,
				setRoles: async ({ roles: given }, ctx) => {
					const normalised = normaliseRoles(given as readonly ModelRole[]).map(
						({ level: _level, ...rest }): ModelRoleV4 => rest,
					);
					const problem = roleProblem(normalised);
					if (problem !== undefined) throw invalid("args", problem);
					await roles.update(() => normalised, ctx);
					return null;
				},
			};
		},
		making: async ({ thing }, ctx) => {
			await SettingsRoles.start(thing, [], ctx);
		},
	});
});
