import { Stack, Text } from "@earendil-works/elanor-react";
import { Switch } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { AddIcon, thingPage, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { FoldersKind } from "./contract.ts";
import { messages } from "./messages.ts";

const FOLDERS = [
	{ name: "Claude Code", path: "C:\\Users\\theap\\.claude\\skills" },
	{ name: "Codex", path: "C:\\Users\\theap\\.codex\\skills" },
	{ name: "Gemini", path: "C:\\Users\\theap\\.gemini\\skills" },
	{ name: "Hermes", path: "C:\\Users\\theap\\.hermes\\skills" },
	{ name: "Agents", path: "C:\\Users\\theap\\.config\\agents\\skills" },
	{ name: "Crush", path: "C:\\Users\\theap\\.config\\crush\\skills" },
	{ name: "Goose", path: "C:\\Users\\theap\\.config\\goose\\skills" },
	{ name: "OpenCode", path: "C:\\Users\\theap\\.config\\opencode\\skills" },
	{ name: "Copilot", path: "C:\\Users\\theap\\.copilot\\skills" },
	{ name: "Minimax", path: "C:\\Users\\theap\\.minimax\\skills" },
	{ name: "OMH", path: "C:\\Users\\theap\\.omh\\skills" },
	{ name: "Pine", path: "C:\\Users\\theap\\.pine\\skills" },
	{ name: "Roo", path: "C:\\Users\\theap\\.roo\\skills" },
	{ name: "Zcode", path: "C:\\Users\\theap\\.zcode\\skills" },
];

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	thingPage(self, FoldersKind, {
		title: messages.message("kindTitle"),
		icon: AddIcon,
		views: [],
		configuration: true,
		settings: { component: FoldersSettings },
	});
});

function FoldersSettings({ held }: { held: any }) {
	const { enabled } = held.data;
	const write = held.can.write;
	const action = useAction(held);
	let list: string[] = [];
	try {
		list = JSON.parse(enabled || "[]");
	} catch {
		list = [];
	}
	const toggle = (path: string) => {
		const next = list.includes(path) ? list.filter((p) => p !== path) : [...list, path];
		if (write) action.run((ctx: any) => write.set({ enabled: JSON.stringify(next) }, ctx));
	};
	return (
		<Stack gap="small">
			{FOLDERS.map((f) => (
				<div key={f.path} style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
					<Text>{f.name}</Text>
					<Switch.Root checked={list.includes(f.path)} onCheckedChange={() => toggle(f.path)} disabled={!write}>
						<Switch.Thumb />
					</Switch.Root>
				</div>
			))}
		</Stack>
	);
}
