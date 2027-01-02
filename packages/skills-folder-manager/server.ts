import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { defineFacet, str } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { FoldersKind } from "./contract.ts";
import { skillsFolderManagerPlugin } from "./plugin.ts";

const Enabled = skillsFolderManagerPlugin.thingValue(FoldersKind, "enabled", {
	version: 1,
	schema: str(),
	empty: "[]",
});

function writeConfig(enabled: string) {
	try {
		const dir = join(homedir(), ".config", "pi");
		mkdirSync(dir, { recursive: true });
		writeFileSync(join(dir, "skills-folders.json"), enabled, "utf8");
	} catch {
		// best effort
	}
}

export default defineFacet((host) => {
	thingServer(host, FoldersKind, {
		values: [Enabled],
		implement: ({ thing, self }) => {
			const enabled = Enabled.at(self, thing);
			return {
				enabled: () => enabled.value,
				set: async (params: unknown, ctx: any) => {
					const { enabled: next } = params as { enabled: string };
					enabled.update(() => next, ctx);
					writeConfig(next);
					return null;
				},
			};
		},
	});
});
