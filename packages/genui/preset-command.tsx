// The command menu's GenUI preset command: "GenUI: Choose preset…" opens a page of the five presets for this
// session (an override at the session's leaf place, removed by Use project setting) and for the project (its own
// GenUI tools thing, made there if the project only inherits Pi's). Never edits Pi's seed: a project that inherits
// it gets its own copy, and a session its own.

import { idOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	AutoAwesomeIcon,
	CheckIcon,
	type Command,
	useAction,
	useCommand,
	useMakeIn,
	useMessages,
	useThing,
	useThings,
	useWatch,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { CommandGroup, CommandItem, useCommandMenuQuery } from "@earendil-works/pi-roam/v1/web/commands";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { GenuiToolsKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { genuiPlugin } from "./plugin.ts";
import { maskFor, PRESET_NAMES, type PresetName, presetCounts, presetOf } from "./presets.ts";

/** GenUI: Choose preset…: the command menu's page of the presets for this session and the project. */
export const ChoosePreset: Command = {
	id: genuiPlugin.id("preset"),
	title: messages.message("presetCommand"),
	icon: AutoAwesomeIcon,
};

/** The composer part that handles Choose preset… while its composer is mounted: nothing drawn, only the handler. */
export function PresetCommand(props: ComposerButtonProps) {
	const workspace = props.where?.workspace;
	const session = props.where?.session;
	const ready = workspace !== undefined && workspace !== null && workspace !== "";
	useCommand(
		ChoosePreset,
		ready ? () => ({ page: <PresetPage session={session} workspace={workspace} /> }) : undefined,
	);
	return null;
}

/** The command's page: this session's own preset (in a session) and the project's. */
function PresetPage({ workspace, session }: { readonly workspace: WorkspaceId; readonly session?: string }) {
	return (
		<>
			{session === undefined ? null : <PresetScope place={session as unknown as WorkspaceId} sessionScope />}
			<PresetScope place={workspace} sessionScope={false} />
		</>
	);
}

/** What a scope reads for: the switches off. */
const SWITCHES = ["disabled"] as const;
/** What a place is read for when its preset is made there: what the reader may make there. */
const MAKES = ["makes"] as const;

const LABEL_KEYS = {
	off: "presetOffLabel",
	minimal: "presetMinimalLabel",
	standard: "presetStandardLabel",
	infographic: "presetInfographicLabel",
	full: "presetFullLabel",
} as const;

/** The presets of one place: a session's own (an override there) or the project's own thing. */
function PresetScope({ place, sessionScope }: { readonly place: WorkspaceId; readonly sessionScope: boolean }) {
	const { t } = useMessages(messages);
	const labelOf = (preset: PresetName) => t(LABEL_KEYS[preset]);
	const query = useCommandMenuQuery().trim().toLowerCase();
	const list = useThings(place, { kind: GenuiToolsKind });
	const row = list.kind === "ready" ? list.rows.findLast((each) => !each.hidden) : undefined;
	const id = row === undefined ? undefined : idOf(GenuiToolsKind, row);
	// A row from the listed place itself comes from no workspace (from null): it lives there.
	const home = row === undefined ? undefined : (row.from ?? place);
	const own = home !== undefined && home === place;
	const held = useThing(GenuiToolsKind, place, id, SWITCHES);
	const heldThing = held.kind === "ready" ? held.held : undefined;
	const off = useWatch(heldThing?.can.read?.disabled);
	const action = useAction(heldThing);
	const edit = heldThing?.can.edit;
	// Making a thing at the place: only when the reader may make this kind there (a session leaf allows it too).
	const at = useWorkspace(own ? undefined : place, MAKES);
	const canMake = at.kind === "ready" && at.held.data.makes.includes(GenuiToolsKind.name);
	const making = useAction(at.kind === "ready" ? at.held : undefined);
	const makeIn = useMakeIn();
	const name = t("kindTitle");
	const current = off === undefined ? undefined : presetOf(off);
	const canWriteOwn = own && edit !== undefined;
	const apply = (preset: PresetName): Promise<unknown> | undefined => {
		if (canWriteOwn) return action.run((ctx) => edit.setPreset({ preset }, ctx));
		if (canMake) {
			return making.run((ctx) =>
				makeIn(place, GenuiToolsKind, { name, input: { disabled: maskFor(preset) as never } }, ctx),
			);
		}
		return undefined;
	};
	const inherit =
		sessionScope && own && edit !== undefined
			? (): Promise<unknown> => action.run((ctx) => edit.inherit({}, ctx))
			: undefined;
	const writable = canWriteOwn || canMake;
	const matches = (label: string) => query === "" || label.toLowerCase().includes(query);
	const presets = PRESET_NAMES.filter((preset) => matches(labelOf(preset)));
	return (
		<CommandGroup title={messages.message(sessionScope ? "presetSessionGroup" : "presetProjectGroup")}>
			{presets.map((preset) => {
				const count = presetCounts(preset);
				const line = `${count.blocks} blocks · ${count.tools} tools`;
				const hint = current === preset ? `${line} · ${t("presetCurrentHint")}` : line;
				return (
					<CommandItem
						disabled={!writable}
						hint={hint}
						icon={current === preset ? CheckIcon : undefined}
						key={preset}
						onPick={() => apply(preset)}
						title={labelOf(preset)}
					/>
				);
			})}
			{sessionScope ? (
				inherit === undefined ? (
					<CommandItem
						disabled
						hint={t("presetSessionFollows")}
						key="inherit"
						onPick={() => {}}
						title={own ? t("presetReadOnly") : t("presetNoOverride")}
					/>
				) : (
					<CommandItem
						hint={t("presetUseProjectLine")}
						key="inherit"
						onPick={() => inherit()}
						title={t("presetUseProject")}
					/>
				)
			) : !writable && query === "" ? (
				<CommandItem
					disabled
					hint={t("presetFromAbove")}
					key="note"
					onPick={() => {}}
					title={t("presetReadOnly")}
				/>
			) : null}
		</CommandGroup>
	);
}
