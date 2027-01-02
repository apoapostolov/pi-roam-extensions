import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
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

const CANDIDATE_PATHS = [
	"C:\\Users\\theap\\.claude\\skills",
	"C:\\Users\\theap\\.codex\\skills",
	"C:\\Users\\theap\\.gemini\\skills",
	"C:\\Users\\theap\\.hermes\\skills",
	"C:\\Users\\theap\\.config\\agents\\skills",
	"C:\\Users\\theap\\.config\\crush\\skills",
	"C:\\Users\\theap\\.config\\goose\\skills",
	"C:\\Users\\theap\\.config\\opencode\\skills",
	"C:\\Users\\theap\\.copilot\\skills",
	"C:\\Users\\theap\\.minimax\\skills",
	"C:\\Users\\theap\\.omh\\skills",
	"C:\\Users\\theap\\.pine\\skills",
	"C:\\Users\\theap\\.roo\\skills",
	"C:\\Users\\theap\\.zcode\\skills",
];

function countSkills(folder: string): number {
	if (!existsSync(folder)) return 0;
	let count = 0;
	try {
		for (const entry of readdirSync(folder, { withFileTypes: true })) {
			if (entry.name.startsWith(".")) continue;
			if (entry.name === "node_modules") continue;
			const sub = folder + "\\" + entry.name;
			if (entry.isDirectory()) {
				try {
					if (existsSync(sub + "\\SKILL.md")) count++;
				} catch {
					// ignore
				}
			} else if (entry.isFile() && entry.name.endsWith(".md")) {
				count++;
			}
		}
	} catch {
		// ignore
	}
	return count;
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
				scan: async () => {
					const result: Record<string, number> = {};
					for (const p of CANDIDATE_PATHS) result[p] = countSkills(p);
					return JSON.stringify(result);
				},
			};
		},
	});
});
