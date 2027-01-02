import { Stack, Text } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { AddIcon, thingPage, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { FoldersKind } from "./contract.ts";
import { messages } from "./messages.ts";

const CANDIDATES = [
	"~/.claude/skills",
	"~/.codex/skills",
	"~/.gemini/skills",
	"~/.hermes/skills",
	"~/.config/agents/skills",
	"~/.config/crush/skills",
	"~/.config/goose/skills",
	"~/.config/opencode/skills",
	"~/.copilot/skills",
	"~/.minimax/skills",
	"~/.omh/skills",
	"~/.pine/skills",
	"~/.roo/skills",
	"~/.zcode/skills",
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
	const { t } = useMessages(messages);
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
			{CANDIDATES.map((p) => (
				<label key={p}>
					<input type="checkbox" checked={list.includes(p)} onChange={() => toggle(p)} disabled={!write} />
					<Text>{p}</Text>
				</label>
			))}
		</Stack>
	);
}
