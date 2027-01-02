import { Stack, Switch, Text } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { AddIcon, thingPage, useAction, useMessages, useWatch } from "@earendil-works/pi-roam/v1/web";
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
	const edit = held.can.read;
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
		<Stack gap="xxSmall" style={{ width: "100%" }}>
			{FOLDERS.map((f) => (
				<div
					key={f.path}
					style={{
						display: "flex",
						alignItems: "center",
						justifyContent: "space-between",
						width: "100%",
						padding: "4px 0",
						borderBottom: "1px dotted rgba(128,128,128,0.4)",
					}}
				>
					<Text style={{ fontSize: "14px" }}>{f.name}</Text>
					<div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
						<Text style={{ fontSize: "14px", opacity: 0.6 }}>{counts[f.path] ?? 0}</Text>
						<Switch.Root
							checked={list.includes(f.path)}
							onCheckedChange={(on: boolean) => {
								if (on) {
									if (!list.includes(f.path)) toggle(f.path);
								} else {
									if (list.includes(f.path)) toggle(f.path);
								}
							}}
							disabled={edit === undefined || action.pending}
						>
							<Switch.Thumb />
						</Switch.Root>
					</div>
				</div>
			))}
		</Stack>
	);
}
