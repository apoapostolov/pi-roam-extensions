// The command menu's GenUI preset command and the typed /genui command:
// - "GenUI: Choose preset…" (⌘K) opens a page of the five presets for this session (an override at the session's
//   leaf place, removed by Use project setting) and for the project (its own GenUI tools thing, made there if the
//   project only inherits Pi's). Never edits Pi's seed: a project that inherits it gets its own copy, and a session
//   its own.
// - Typed "/genui" (with an optional preset and scope word) is offered in the "/" completion list; the composer part
//   intercepts the send (Enter), clears the field and opens the same preset page in the command menu. The words
//   themselves are read by genuiCommandOf (typed-command.ts).

import { idOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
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
import {
	CommandGroup,
	CommandItem,
	useCommandMenuQuery,
	useOpenCommandMenu,
} from "@earendil-works/pi-roam/v1/web/commands";
import type { ComposerButtonProps, TextSourceProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect } from "react";
import { GenuiToolsKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { genuiPlugin } from "./plugin.ts";
import { PRESET_NAMES, type PresetName, presetCounts, presetKeptOff, presetOf } from "./presets.ts";
import { genuiCommandOf } from "./typed-command.ts";

/** GenUI: Choose preset…: the command menu's page of the presets for this session and the project. */
export const ChoosePreset: Command = {
	id: genuiPlugin.id("preset"),
	title: messages.message("presetCommand"),
	icon: AutoAwesomeIcon,
};

/** The composer part that handles Choose preset… and the typed /genui while its composer is mounted. */
export function PresetCommand(props: ComposerButtonProps) {
	const { t } = useMessages(messages);
	const workspace = props.where?.workspace;
	const session = props.where?.session;
	const ready = workspace !== undefined && workspace !== null && workspace !== "";
	const open = useOpenCommandMenu();
	useCommand(
		ChoosePreset,
		ready ? () => ({ page: <PresetPage session={session} workspace={workspace} /> }) : undefined,
	);
	useEffect(() => {
		if (!ready || open === undefined) return;
		const onKey = (event: KeyboardEvent) => {
			if (event.key !== "Enter" || event.isComposing) return;
			if (event.shiftKey || event.metaKey || event.ctrlKey) return;
			const field = editableOf(document.activeElement);
			if (field === null) return;
			const asked = genuiCommandOf(fieldText(field));
			if (asked === undefined) return;
			event.preventDefault();
			event.stopImmediatePropagation();
			clearField(field);
			open({
				title: t("presetMenuTitle"),
				page: <PresetPage initial={asked.preset} session={session} workspace={workspace} />,
			});
		};
		document.addEventListener("keydown", onKey, true);
		return () => document.removeEventListener("keydown", onKey, true);
	}, [ready, open, workspace, session, t]);
	return null;
}

/** The composer's editable field around `active`, or null. */
function editableOf(active: Element | null): HTMLTextAreaElement | HTMLInputElement | HTMLElement | null {
	if (!(active instanceof HTMLElement)) return null;
	if (active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement) return active;
	const editable = active.closest('[contenteditable="true"], [contenteditable=""]');
	return editable instanceof HTMLElement ? editable : null;
}

/** The text of the composer's field. */
function fieldText(field: HTMLTextAreaElement | HTMLInputElement | HTMLElement): string {
	if (field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement) return field.value;
	return field.innerText ?? field.textContent ?? "";
}

/** Empties the composer's field through its own input events, as a person selecting all and deleting would. */
function clearField(field: HTMLTextAreaElement | HTMLInputElement | HTMLElement): void {
	field.focus();
	if (field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement) {
		const proto = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
		const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
		setter?.call(field, "");
		field.dispatchEvent(new Event("input", { bubbles: true }));
		return;
	}
	try {
		const range = document.createRange();
		range.selectNodeContents(field);
		const selection = window.getSelection();
		selection?.removeAllRanges();
		selection?.addRange(range);
		document.execCommand("delete");
		field.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "deleteContentBackward" }));
	} catch {
		field.textContent = "";
		field.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "deleteContentBackward" }));
	}
}

/** The "/" completion list's /genui entry: what it is for. */
export function GenuiCommandSource({ query, report }: TextSourceProps) {
	const { t } = useMessages(messages);
	const hint = t("genuiCommandHint");
	useEffect(() => {
		const score = rankLabel(query, "genui");
		const items = score > 0 ? [{ key: "genui", label: "genui", hint, score, insert: "/genui " }] : [];
		report({ query, items, done: true });
	}, [query, report, hint]);
	return null;
}

/** The command's page: this session's own preset (in a session) and the project's. */
function PresetPage({
	workspace,
	session,
	initial,
}: {
	readonly workspace: WorkspaceId;
	readonly session?: string;
	readonly initial?: PresetName;
}) {
	if (session === undefined) return <PresetScope initial={initial} place={workspace} sessionScope={false} />;
	return (
		<>
			<PresetScope initial={initial} place={session as unknown as WorkspaceId} sessionScope />
			<ParentScope initial={initial} session={session} />
		</>
	);
}

/** The project's preset: where the session works, the workspace above the session's leaf place. */
function ParentScope({ session, initial }: { readonly session: string; readonly initial?: PresetName }) {
	const ws = useWorkspace(session as unknown as WorkspaceId, ["info"]);
	const parent = ws.kind === "ready" ? ws.held.data.info.parent : undefined;
	if (parent === undefined || parent === null) return null;
	return <PresetScope initial={initial} place={parent} sessionScope={false} />;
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
function PresetScope({
	place,
	sessionScope,
	initial,
}: {
	readonly place: WorkspaceId;
	readonly sessionScope: boolean;
	readonly initial?: PresetName;
}) {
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
				makeIn(
					place,
					GenuiToolsKind,
					{ name, input: { disabled: presetKeptOff(off ?? [], preset) as never } },
					ctx,
				),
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
	const presets = PRESET_NAMES.filter((preset) => matches(labelOf(preset))).sort((a, b) =>
		a === initial ? -1 : b === initial ? 1 : 0,
	);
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
