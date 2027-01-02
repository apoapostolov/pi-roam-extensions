import { Stack } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { AddIcon, SwitchRow, thingPage, useAction, useMessages, useWatch } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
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
	const enabled = useWatch(held.can.read?.enabled);
	const edit = held.can.edit;
	const action = useAction(held);
	const scan = useAction(held);
	const [counts, setCounts] = useState<Record<string, number>>({});
	let list: string[] = [];
	try {
		list = JSON.parse((enabled as string) ?? "[]");
	} catch {
		list = [];
	}
	useEffect(() => {
		void scan
			.run((ctx: any) => held.can.read?.scan(ctx))
			.then((r: any) => {
				if (r?.kind === "done" && typeof r.value === "string") {
					try {
						setCounts(JSON.parse(r.value));
					} catch {
						/* ignore */
					}
				}
			});
	}, []);
	const toggle = (path: string) => {
		const next = list.includes(path) ? list.filter((p) => p !== path) : [...list, path];
		if (edit) action.run((ctx: any) => edit.set({ enabled: JSON.stringify(next) }, ctx));
	};
	return (
		<Stack gap="xxSmall">
			{FOLDERS.map((f) => (
				<SwitchRow
					key={f.path}
					checked={list.includes(f.path)}
					label={`${f.name} (${counts[f.path] ?? 0})`}
					onChange={
						edit === undefined || action.pending
							? undefined
							: (on: boolean) => {
									void action.run((ctx: any) =>
										edit.set(
											{ enabled: JSON.stringify(on ? [...list, f.path] : list.filter((p) => p !== f.path)) },
											ctx,
										),
									);
								}
					}
				/>
			))}
		</Stack>
	);
}
