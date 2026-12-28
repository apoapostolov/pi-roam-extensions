// The document's one view (`DocumentView`, editor.tsx): a header (the document's name and the View/Edit switch), the
// Markdown rendered by Elanor in view mode, and in edit mode a toolbar of Markdown controls over the source, saved as
// the person types (`autosave.ts`). Its mode is a stored page slot per document (`editing.ts`): a switch of tabs or a
// reload finds the editor open where it was.

import { Markdown } from "@earendil-works/elanor-markdown/react";
import { Button, IconButton, Text } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	type Access,
	CodeIcon,
	DescriptionIcon,
	EditIcon,
	ErrorLine,
	ImageIcon,
	LinkIcon,
	TaskAltIcon,
	type ThingViewProps,
	useAction,
	useMessages,
	usePageSlot,
	useThings,
	VisibilityIcon,
} from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createSaver } from "./autosave.ts";
import { type DocumentId, DocumentKind } from "./contract.ts";
import { DocumentEditing } from "./editing.ts";
import styles from "./markdown.module.css";
import { type Action, act } from "./markdown.ts";
import { messages } from "./messages.ts";

/** What the view reads: the document's Markdown, in the hold's first answer. */
export const DOCUMENT_READ = ["markdown"] as const;

/** A message's key, as the toolbar names its controls. */
type Key = Parameters<typeof messages.message>[0];

/** A document's Write, as the editor acts on it. */
type Write = Access<typeof DocumentKind.contract, "write">;

/** How long typing waits after the last change before it is saved. */
const SAVE_DELAY = 300;

/** The view (`DocumentView`). */
export function DocumentScreen({ workspace, thing, held }: ThingViewProps<typeof DocumentKind, typeof DOCUMENT_READ>) {
	const [editing, setEditing] = usePageSlot(DocumentEditing, thing);
	const write = held.can.write;
	// Write withdrawn while editing shows the document read only; the mode is kept for when it comes back.
	if (editing && write !== undefined)
		return (
			<Editing
				markdown={held.data.markdown}
				onView={() => setEditing(false)}
				thing={thing}
				workspace={workspace}
				write={write}
			/>
		);
	return (
		<Reading
			markdown={held.data.markdown}
			onEdit={write === undefined ? undefined : () => setEditing(true)}
			thing={thing}
			workspace={workspace}
		/>
	);
}

/** What both modes share: where the document is seen from, and the document itself. */
type Place = {
	readonly workspace: WorkspaceId;
	readonly thing: DocumentId;
};

/** The document read: its Markdown rendered, Edit for a writer. */
function Reading({
	markdown,
	onEdit,
	...place
}: Place & { readonly markdown: string; readonly onEdit: (() => void) | undefined }) {
	const { t } = useMessages(messages);
	const name = useDocumentName(place.workspace, place.thing);
	return (
		<div className={styles.view} data-markdown-editor-view="">
			<Header name={name}>
				{onEdit === undefined ? null : (
					<Button
						className={styles.switch}
						data-markdown-editor-edit=""
						density="compact"
						hierarchy="secondary"
						iconStart={<EditIcon />}
						onClick={onEdit}
					>
						{t("edit")}
					</Button>
				)}
			</Header>
			<div className={styles.body} data-markdown-editor-body="">
				{markdown === "" ? (
					<div className={styles.empty} data-markdown-editor-empty="">
						<Text className={styles.faded}>{t("empty")}</Text>
						{onEdit === undefined ? null : <Text className={styles.faded}>{t("emptyWrite")}</Text>}
					</div>
				) : (
					<article className={styles.prose} data-markdown-editor-text="" data-selectable="">
						<Markdown text={markdown} />
					</article>
				)}
			</div>
		</div>
	);
}

/** The document edited: the toolbar over its source, the View switch saving first. */
function Editing({
	markdown,
	onView,
	write,
	...place
}: Place & { readonly markdown: string; readonly onView: () => void; readonly write: Write }) {
	const { t } = useMessages(messages);
	const name = useDocumentName(place.workspace, place.thing);
	// The text the editor opened on: a change of the document while it is open is not typed over.
	const [initial] = useState(markdown);
	const [draft, setDraft] = useState(initial);
	const [leaving, setLeaving] = useState(false);
	const source = useRef<HTMLTextAreaElement>(null);
	// Where a toolbar action left the selection, set once the text it changed is drawn.
	const wanted = useRef<{ readonly start: number; readonly end: number } | null>(null);
	const action = useAction(write);
	// The latest action and write snapshot, for the saver's calls, which outlive a render.
	const latest = useRef({ action, write });
	useLayoutEffect(() => {
		latest.current = { action, write };
	});
	const saver = useMemo(
		() =>
			createSaver({
				initial,
				delay: SAVE_DELAY,
				save: async (text) => {
					const { action: current, write: call } = latest.current;
					const result = await current.overlap((ctx) => call.writeText({ markdown: text }, ctx));
					return result.kind;
				},
			}),
		[initial],
	);
	// A draft still waiting is sent as the view goes, or the person leaves the document mid-typing.
	useEffect(() => () => saver.close(), [saver]);
	const change = (next: string) => {
		setDraft(next);
		saver.changed(next);
	};
	const apply = (each: Action) => {
		const element = source.current;
		if (element === null) return;
		const next = act(each, { text: draft, start: element.selectionStart, end: element.selectionEnd });
		wanted.current = { start: next.start, end: next.end };
		change(next.text);
	};
	// The selection an action left, once its text is drawn: the editor keeps the focus and the caret goes there.
	useLayoutEffect(() => {
		const selection = wanted.current;
		const element = source.current;
		if (selection === null || element === null || element.value !== draft) return;
		wanted.current = null;
		element.focus();
		element.setSelectionRange(selection.start, selection.end);
	}, [draft]);
	const toView = async () => {
		setLeaving(true);
		const saved = await saver.flush();
		setLeaving(false);
		// A refused save stays in the editor with its words under the toolbar.
		if (saved) onView();
	};
	return (
		<div className={styles.view} data-markdown-editor-editing="">
			<Header name={name}>
				<Button
					className={styles.switch}
					data-markdown-editor-view-button=""
					density="compact"
					disabled={leaving}
					hierarchy="secondary"
					iconStart={<VisibilityIcon />}
					onClick={() => void toView()}
				>
					{t("viewMode")}
				</Button>
			</Header>
			<Toolbar onAction={apply} />
			<ErrorLine text={action.error} />
			<textarea
				aria-label={t("source")}
				className={styles.source}
				data-markdown-editor-source=""
				data-selectable=""
				onChange={(event) => change(event.target.value)}
				placeholder={t("placeholder")}
				ref={source}
				spellCheck
				value={draft}
			/>
		</div>
	);
}

/** The header: the document's name at the start, the View/Edit switch (or nothing) at the end. */
function Header({ name, children }: { readonly name: string; readonly children?: ReactNode }) {
	return (
		<div className={styles.header} data-markdown-editor-header="">
			<span className={styles.title}>
				<DescriptionIcon className={styles.titleIcon} />
				<span className={styles.name} data-markdown-editor-name="">
					{name}
				</span>
			</span>
			{children}
		</div>
	);
}

/** A toolbar control: a Markdown action, its name in the messages, and the glyph or icon it shows. */
type Tool = {
	readonly action: Action;
	readonly key: Key;
} & ({ readonly glyph: string; readonly look: string } | { readonly icon: ReactNode });

/** The toolbar's groups, in the order they show: the heading levels; the text marks; the blocks; the insertions. */
const GROUPS: readonly { readonly key: Key; readonly tools: readonly Tool[] }[] = [
	{
		key: "groupHeadings",
		tools: [
			{ action: "heading1", key: "heading1", glyph: "H1", look: "heading" },
			{ action: "heading2", key: "heading2", glyph: "H2", look: "heading" },
			{ action: "heading3", key: "heading3", glyph: "H3", look: "heading" },
		],
	},
	{
		key: "groupText",
		tools: [
			{ action: "bold", key: "bold", glyph: "B", look: "bold" },
			{ action: "italic", key: "italic", glyph: "I", look: "italic" },
			{ action: "strikethrough", key: "strikethrough", glyph: "S", look: "strike" },
			{ action: "code", key: "code", icon: <CodeIcon /> },
		],
	},
	{
		key: "groupBlocks",
		tools: [
			{ action: "quote", key: "quote", glyph: "❝", look: "quote" },
			{ action: "bullets", key: "bullets", glyph: "•", look: "bullets" },
			{ action: "numbers", key: "numbers", glyph: "1.", look: "numbers" },
			{ action: "tasks", key: "tasks", icon: <TaskAltIcon /> },
			{ action: "codeBlock", key: "codeBlock", glyph: "```", look: "fence" },
		],
	},
	{
		key: "groupInsert",
		tools: [
			{ action: "link", key: "link", icon: <LinkIcon /> },
			{ action: "image", key: "image", icon: <ImageIcon /> },
			{ action: "table", key: "table", glyph: "▦", look: "table" },
			{ action: "rule", key: "rule", glyph: "―", look: "rule" },
		],
	},
];

/** Every Markdown control: a group per kind, each a button that acts on the source's selection. */
function Toolbar({ onAction }: { readonly onAction: (action: Action) => void }) {
	const { t } = useMessages(messages);
	return (
		<div aria-label={t("toolbar")} className={styles.toolbar} data-markdown-editor-toolbar="" role="toolbar">
			{GROUPS.map((group) => (
				<fieldset
					aria-label={t(group.key)}
					className={styles.group}
					data-markdown-editor-group={group.key}
					key={group.key}
				>
					{group.tools.map((tool) => (
						<IconButton
							aria-label={t(tool.key)}
							className={styles.tool}
							data-markdown-editor-tool={tool.action}
							density="compact"
							hierarchy="tertiary"
							key={tool.action}
							// The selection stays in the editor as a control is pressed: the press would take it.
							onMouseDown={keepSelection}
							onPointerDown={keepSelection}
							onClick={() => onAction(tool.action)}
							title={t(tool.key)}
						>
							{"icon" in tool ? (
								tool.icon
							) : (
								<span aria-hidden="true" className={styles.glyph} data-glyph={tool.look}>
									{tool.glyph}
								</span>
							)}
						</IconButton>
					))}
				</fieldset>
			))}
		</div>
	);
}

/** Keeps the editor's selection as a toolbar control is pressed. */
function keepSelection(event: { preventDefault(): void }): void {
	event.preventDefault();
}

/** The document's name, from the things of its kind around the place: live, so a rename shows as it is made. */
function useDocumentName(workspace: WorkspaceId, thing: DocumentId): string {
	const { t } = useMessages(messages);
	const things = useThings(workspace, { kind: DocumentKind });
	if (things.kind !== "ready") return t("kindTitle");
	return things.rows.find((row) => row.thing === thing)?.name ?? t("kindTitle");
}
