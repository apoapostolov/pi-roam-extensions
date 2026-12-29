// The project's context: its instructions, durable knowledge, pinned references and one list of its files and
// artifacts with what adds to it (an upload, a drop, a folder or a file of the machine), followed by the legacy shared
// memory kept for compatibility.

import { Button, Chip, IconButton, Text, TextArea } from "@earendil-works/elanor-react";
import { type Context, formatBytes, type SessionId } from "@earendil-works/pi-roam/v1";
import {
	AddIcon,
	ArrowDownwardIcon,
	ArrowUpwardIcon,
	ChevronRightIcon,
	CloseSmallIcon,
	DescriptionIcon,
	ErrorLine,
	ExpandLessIcon,
	ExpandMoreIcon,
	FolderIcon,
	KeepIcon,
	KeepOffIcon,
	Menu,
	RefreshIcon,
	SearchField,
	UploadFileIcon,
	useAction,
	useKindIcon,
	useMessages,
	useNames,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import { FilePane, FilePicker, FilesPane, FolderPicker } from "@earendil-works/pi-roam/v1/web/files";
import type { SessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { type DragEvent, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { FILES_AT_ONCE, GOAL_MAX, MEMORY_MAX, type Pin, type ProjectFile } from "../../contract.ts";
import { messages } from "../../messages.ts";
import { fileName, type Item, type ItemKindFilter, listItems, pinKey, type SortBy } from "../shared/items.ts";
import { useProject } from "../shared/project-hold.ts";
import styles from "../shared/projects.module.css";
import { type KnowledgeActions, KnowledgeSection } from "./knowledge-section.tsx";
import { pictureUrl } from "./machine-files.tsx";
import { NotProject } from "./not-project.tsx";
import { useProjectFiles } from "./project-files.ts";
import { hasThumbnail, Thumbnail } from "./thumbnail.tsx";

const READ = ["goal", "knowledge", "files", "pins", "memory"] as const;
const NO_FILES: readonly ProjectFile[] = [];
const NO_PINS: readonly Pin[] = [];

/** What a dragged row carries: its key. A type of its own, so nothing else dropped here is taken for a row. */
const DRAGGED = "application/x-apo-project-orchestrator-item";

const FOLDER_SHEET = "add-folder";
const FILE_SHEET = "add-file";

/** How long after the last key a text saves. */
const SAVE_AFTER_MS = 800;

export function ContextView({
	session,
	agent,
}: {
	readonly session: SessionId;
	readonly agent: SessionAgent<readonly ["subagents"]>;
}) {
	const { t } = useMessages(messages);
	const project = useProject(session, READ);
	const held = project.kind === "ready" ? project.held : undefined;
	const edit = held?.can.edit;
	const files = held?.data.files ?? NO_FILES;
	const pins = held?.data.pins ?? NO_PINS;
	const knowledge = held?.data.knowledge ?? [];
	// Which threads run: a thread that stopped may have left files.
	const runs = agent.data.subagents.rows.map(({ conversation, run }) => `${conversation}${run.kind}`).join();
	const source = useProjectFiles(session, files, pins, runs);
	const { machine, where } = source;
	const action = useAction(held);
	const sheet = useSheet();
	const side = useSessionSide();
	const input = useRef<HTMLInputElement>(null);
	const [query, setQuery] = useState("");
	const [sort, setSort] = useState<SortBy>({ by: "changed", down: true });
	const [filter, setFilter] = useState<ItemKindFilter>("all");
	const [over, setOver] = useState(false);
	const dragging = useDragging(DRAGGED);
	const pinned = useMemo(() => new Set(pins.map(pinKey)), [pins]);
	// The pinned section shows every pin; the lower list shows every item, marking pinned rows with a chip.
	const searching = query.trim() !== "";
	const rows = useMemo(() => listItems(source.items, query, sort, filter), [source.items, query, sort, filter]);
	const pinnedRows = useMemo(
		() =>
			[...pins].toReversed().map((pin) => ({
				key: pinKey(pin),
				pin,
				item: source.items.find((each) => each.key === pinKey(pin)),
			})),
		[pins, source.items],
	);

	const add = (paths: readonly string[]) => {
		if (edit === undefined || where === undefined) return;
		void action.overlap((ctx) =>
			edit.addFiles({ files: paths.map((path) => ({ machine: where.machine, path })) }, ctx),
		);
	};
	const setPin = (pin: Pin, on: boolean) => {
		if (edit !== undefined) void action.overlap((ctx) => edit.setPin({ pin, pinned: on }, ctx));
	};
	/** Uploads files of this browser to the session's uploads, adds them, and pins them when they were dropped there. */
	const upload = (list: readonly File[], pin: boolean) => {
		if (edit === undefined || where === undefined || machine === undefined || list.length === 0) return;
		void action.overlap(async (ctx) => {
			for (const file of list.slice(0, FILES_AT_ONCE)) {
				const slot = await machine.plain.attach({ name: file.name }, ctx);
				const answer = await fetch(slot.url, { method: "PUT", body: file });
				if (!answer.ok) throw new Error(t("uploadFailed", file.name));
				const added = { machine: where.machine, path: slot.path };
				await edit.addFiles({ files: [added] }, ctx);
				if (pin) await edit.setPin({ pin: { kind: "file", file: added }, pinned: true }, ctx);
			}
		});
	};
	const mayUpload = edit !== undefined && machine !== undefined;
	const takes = ({ dataTransfer }: DragEvent) =>
		edit !== undefined &&
		(dataTransfer.types.includes(DRAGGED) || (mayUpload && dataTransfer.types.includes("Files")));
	const drop = (event: DragEvent, pin: boolean) => {
		if (!takes(event)) return;
		event.preventDefault();
		event.stopPropagation();
		setOver(false);
		const key = event.dataTransfer.getData(DRAGGED);
		const item = source.items.find((each) => each.key === key);
		if (item !== undefined) {
			if (pin) setPin(item.pin, true);
		} else upload([...event.dataTransfer.files], pin);
	};
	const allow = (event: DragEvent) => {
		if (takes(event)) event.preventDefault();
	};
	const open = (item: Item) => {
		if (item.kind === "thing") side?.open(item.thing);
		else if (item.kind === "folder") side?.open(FilesPane, { spot: item.file });
		else side?.open(FilePane, item.file, { pending: true });
	};
	const row = (item: Item, list: "pinned" | "all") => (
		<ItemRow
			item={item}
			key={item.key}
			list={list}
			markedPinned={list === "all" && pinned.has(item.key)}
			onOpen={side === undefined ? undefined : () => open(item)}
			onPin={edit === undefined ? undefined : () => setPin(item.pin, !pinned.has(item.key))}
			onRemove={
				edit === undefined || list === "pinned" || item.kind === "thing" || !item.added
					? undefined
					: () => void action.overlap((ctx) => edit.removeFile({ file: item.file }, ctx))
			}
			pinned={pinned.has(item.key)}
			url={item.kind === "thing" ? undefined : (ctx) => pictureUrl(source.byMachine, item.file, ctx)}
		/>
	);
	const knowledgeActions: KnowledgeActions | undefined =
		edit === undefined
			? undefined
			: {
					add: (args, ctx) => edit.addKnowledge(args, ctx),
					correct: (args, ctx) => edit.correctKnowledge(args, ctx),
					archive: (args, ctx) => edit.archiveKnowledge(args, ctx),
					restore: (args, ctx) => edit.restoreKnowledge(args, ctx),
					alwaysInclude: (args, ctx) => edit.setKnowledgeAlwaysInclude(args, ctx),
				};

	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: dropping a file has its own control, Add files… in the section header.
		<div className={styles.context} onDragOver={allow} onDrop={(event) => drop(event, false)}>
			{source.holders}
			{project.kind === "none" ? <NotProject session={session} /> : null}
			{project.kind === "failed" ? <ErrorLine text={project.error} /> : null}
			{project.kind === "unavailable" ? <ErrorLine text={project.why ?? t("unavailableContext")} /> : null}
			{project.kind === "loading" || (project.kind === "ready" && held === undefined) ? (
				<div data-projects-loading="">
					<Text className={styles.hint}>{t("loading")}</Text>
				</div>
			) : null}
			{held === undefined ? null : (
				<>
					{edit === undefined ? (
						<div data-projects-readonly="">
							<Text className={styles.hint}>{t("readOnlyContext")}</Text>
						</div>
					) : null}
					<InstructionsSection
						save={edit === undefined ? undefined : (goal, _was, ctx) => edit.setGoal({ goal }, ctx)}
						value={held.data.goal}
					/>
					<KnowledgeSection actions={knowledgeActions} entries={knowledge} />
					<section aria-label={t("pinned")} className={styles.field} data-projects-pinned="">
						<h3 className={styles.fieldTitle}>
							{t("pinned")}
							<span className={styles.count}> · {pins.length}</span>
						</h3>
						<Text className={styles.hint}>{t("pinnedHelp")}</Text>
						{pinnedRows.length === 0 ? (
							<div className={styles.emptyBlock} data-projects-pinned-empty="">
								<Text className={styles.hint}>{t("pinnedEmpty")}</Text>
							</div>
						) : (
							<ul className={styles.items}>
								{pinnedRows.map(({ key, pin, item }) =>
									item === undefined ? (
										<UnavailablePin
											key={key}
											onUnpin={edit === undefined ? undefined : () => setPin(pin, false)}
											pin={pin}
										/>
									) : (
										row(item, "pinned")
									),
								)}
							</ul>
						)}
						{edit === undefined || !dragging ? null : (
							// biome-ignore lint/a11y/noStaticElementInteractions: each row's pin button does the same.
							<div
								className={styles.dropZone}
								data-over={over || undefined}
								data-projects-drop=""
								onDragEnter={(event) => setOver(takes(event))}
								onDragLeave={() => setOver(false)}
								onDragOver={allow}
								onDrop={(event) => drop(event, true)}
							>
								{t("dropToPin")}
							</div>
						)}
					</section>
					<section aria-label={t("files")} className={styles.field} data-projects-files="">
						<div className={styles.sectionHead}>
							<h3 className={styles.fieldTitle}>
								{t("files")}
								<span className={styles.count}> · {source.items.length}</span>
							</h3>
							<div className={styles.sectionActs}>
								{edit === undefined ? null : (
									<Menu.Root>
										<Menu.Trigger
											render={
												<Button
													data-projects-add=""
													density="compact"
													hierarchy="secondary"
													iconStart={<AddIcon />}
												/>
											}
										>
											{t("addFiles")}
										</Menu.Trigger>
										<Menu.Portal>
											<Menu.Positioner align="end" sideOffset={4}>
												<Menu.Popup>
													<Menu.Item
														closeOnClick
														disabled={machine === undefined}
														icon={<UploadFileIcon />}
														onClick={() => input.current?.click()}
													>
														{t("uploadFiles")}
													</Menu.Item>
													<Menu.Item
														closeOnClick
														disabled={where === undefined}
														icon={<DescriptionIcon />}
														onClick={() => sheet.open(FILE_SHEET)}
													>
														{t("addFile")}
													</Menu.Item>
													<Menu.Item
														closeOnClick
														disabled={where === undefined}
														icon={<FolderIcon />}
														onClick={() => sheet.open(FOLDER_SHEET)}
													>
														{t("addFolder")}
													</Menu.Item>
												</Menu.Popup>
											</Menu.Positioner>
										</Menu.Portal>
									</Menu.Root>
								)}
								<IconButton
									aria-label={t("refreshFiles")}
									data-projects-refresh=""
									density="compact"
									hierarchy="tertiary"
									onClick={source.refresh}
									title={t("refreshFiles")}
								>
									<RefreshIcon />
								</IconButton>
							</div>
						</div>
						{edit === undefined ? null : (
							<input
								aria-label={t("uploadFiles")}
								data-projects-upload=""
								hidden
								multiple
								onChange={(event) => {
									upload([...(event.currentTarget.files ?? [])], false);
									event.currentTarget.value = "";
								}}
								ref={input}
								type="file"
							/>
						)}
						<ErrorLine text={action.error} />
						{source.items.length === 0 ? (
							<div className={styles.emptyBlock} data-projects-files-empty="empty">
								<Text className={styles.hint}>{t("noFiles")}</Text>
							</div>
						) : (
							<>
								<div className={styles.filters}>
									<div className={styles.searchField}>
										<SearchField
											autoFocus={false}
											onChange={setQuery}
											placeholder={t("searchFiles")}
											value={query}
										/>
									</div>
								</div>
								<div className={styles.segmented}>
									{(
										[
											["all", "filesAll"],
											["files", "filesOnly"],
											["artifacts", "artifactsOnly"],
										] as const
									).map(([value, key]) => (
										<button
											aria-pressed={filter === value}
											className={styles.filterButton}
											data-projects-files-filter={value}
											key={value}
											onClick={() => setFilter(value)}
											type="button"
										>
											{t(key)}
										</button>
									))}
								</div>
								{rows.length === 0 ? (
									<div
										className={styles.emptyBlock}
										data-projects-files-empty={searching ? "match" : "filter"}
									>
										<Text className={styles.hint}>
											{searching
												? t("noFileMatch")
												: filter === "artifacts"
													? t("noArtifactsFiltered")
													: t("noFilesFiltered")}
										</Text>
									</div>
								) : (
									<>
										{rows.length === 1 ? null : (
											<div className={styles.columns}>
												<SortButton by="name" onSort={setSort} sort={sort} />
												<SortButton by="changed" onSort={setSort} sort={sort} />
											</div>
										)}
										<ul className={styles.items}>{rows.map((item) => row(item, "all"))}</ul>
									</>
								)}
							</>
						)}
						{source.cut && where !== undefined && side !== undefined ? (
							<Button
								className={styles.moreButton}
								density="compact"
								hierarchy="tertiary"
								iconEnd={<ChevronRightIcon />}
								onClick={() => side.open(FilesPane, { spot: { machine: where.machine, path: where.folder } })}
							>
								{t("moreInFolder")}
							</Button>
						) : null}
					</section>
					<LegacyMemory
						save={edit === undefined ? undefined : (memory, was, ctx) => edit.setMemory({ memory, was }, ctx)}
						value={held.data.memory}
					/>
				</>
			)}
			{where !== undefined && sheet.isOpen(FOLDER_SHEET) ? (
				<FolderPicker
					machine={where.machine}
					onClose={sheet.close}
					onPick={(path) => {
						add([path]);
						sheet.close();
					}}
					workspace={session}
				/>
			) : null}
			{where !== undefined && sheet.isOpen(FILE_SHEET) ? (
				<FilePicker
					machine={where.machine}
					onClose={sheet.close}
					onPick={(path) => {
						add([path]);
						sheet.close();
					}}
					start={where.folder}
					workspace={session}
				/>
			) : null}
		</div>
	);
}

/** The project's instructions: explanatory copy, an empty state with Add instructions for editors, and autosave. */
function InstructionsSection({
	value,
	save,
}: {
	readonly value: string;
	readonly save: ((text: string, was: string, ctx: Context) => Promise<unknown>) | undefined;
}) {
	const { t } = useMessages(messages);
	const [adding, setAdding] = useState(false);
	const empty = value.trim() === "";
	return (
		<section aria-label={t("instructions")} className={styles.field} data-projects-instructions="">
			<h3 className={styles.fieldTitle}>{t("instructions")}</h3>
			<Text className={styles.hint}>{t("instructionsHelp")}</Text>
			{empty && save !== undefined && !adding ? (
				<div className={styles.emptyBlock} data-projects-instructions-empty="editor">
					<Text className={styles.hint}>{t("notSet")}</Text>
					<Button
						density="compact"
						hierarchy="secondary"
						iconStart={<AddIcon />}
						onClick={() => setAdding(true)}
						data-projects-add-instructions=""
					>
						{t("addInstructions")}
					</Button>
				</div>
			) : empty && save === undefined ? (
				<div className={styles.emptyBlock} data-projects-instructions-empty="viewer">
					<Text className={styles.hint}>{t("notSet")}</Text>
				</div>
			) : (
				<TextEditor
					ariaLabel={t("instructions")}
					autoFocus={adding}
					max={GOAL_MAX}
					name="instructions"
					placeholder={t("instructionsHint")}
					save={save}
					value={value}
				/>
			)}
		</section>
	);
}

/** The legacy shared memory, collapsed until opened, and editable by editors even when empty. */
function LegacyMemory({
	value,
	save,
}: {
	readonly value: string;
	readonly save: ((text: string, was: string, ctx: Context) => Promise<unknown>) | undefined;
}) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	return (
		<section aria-label={t("memory")} className={styles.field} data-projects-legacy="">
			<button
				aria-expanded={open}
				className={styles.disclosure}
				data-projects-legacy-toggle=""
				onClick={() => setOpen(!open)}
				type="button"
			>
				{open ? <ExpandMoreIcon /> : <ChevronRightIcon />}
				<span className={styles.disclosureTitle}>{t("memory")}</span>
			</button>
			{open ? (
				<>
					<Text className={styles.hint}>{t("memoryHint")}</Text>
					<TextEditor
						ariaLabel={t("memory")}
						max={MEMORY_MAX}
						name="memory"
						placeholder=""
						save={save}
						value={value}
					/>
				</>
			) : null}
		</section>
	);
}

/**
 * A text of the project a person edits: saved a moment after they stop typing, or leave the field; what was typed stays
 * until it is. `save` gets the text the edit started from too, as agents may have added to it since.
 */
function TextEditor({
	name,
	ariaLabel,
	placeholder,
	value,
	max,
	save,
	autoFocus = false,
}: {
	readonly name: string;
	readonly ariaLabel: string;
	readonly placeholder: string;
	readonly value: string;
	readonly max: number;
	readonly save: ((text: string, was: string, ctx: Context) => Promise<unknown>) | undefined;
	readonly autoFocus?: boolean;
}) {
	const { t } = useMessages(messages);
	const action = useAction();
	// A long text is cut until asked for whole; whether it is cut depends on its text and the panel's width.
	const [whole, setWhole] = useState(false);
	const [cut, setCut] = useState(false);
	const field = useRef<HTMLTextAreaElement>(null);
	const [draft, setDraft] = useState<{ readonly text: string; readonly was: string }>();
	const [saved, setSaved] = useState(false);
	const write = async () => {
		// One write at a time: the next starts from the text this one saves.
		if (save === undefined || draft === undefined || action.pending) return;
		const { text, was } = draft;
		if (text === was) return setDraft(undefined);
		const result = await action.run((ctx) => save(text, was, ctx));
		if (result.kind === "done") {
			setSaved(true);
			setDraft((now) => (now === undefined || now.text === text ? undefined : { text: now.text, was: text }));
		} else {
			setSaved(false);
		}
	};
	const writeNow = useEffectEvent(() => void write());
	const text = draft?.text;
	const { pending } = action;
	// Again once a write is in: what was typed meanwhile is still to save.
	useEffect(() => {
		if (text === undefined || pending) return;
		const timer = setTimeout(writeNow, SAVE_AFTER_MS);
		return () => clearTimeout(timer);
	}, [text, pending]);
	const shown = text ?? value;
	const measure = useEffectEvent(() => {
		if (field.current !== null && !whole) setCut(field.current.scrollHeight > field.current.clientHeight + 1);
	});
	// biome-ignore lint/correctness/useExhaustiveDependencies: another text is what asks for a new measure.
	useLayoutEffect(() => measure(), [shown, whole]);
	useEffect(() => {
		if (field.current === null) return;
		const observer = new ResizeObserver(() => measure());
		observer.observe(field.current);
		return () => observer.disconnect();
	}, []);
	const dirty = draft !== undefined && draft.text !== draft.was;
	const status = action.error !== undefined ? "" : pending || dirty ? t("saving") : saved ? t("saved") : "";
	return (
		<>
			<TextArea
				aria-label={ariaLabel}
				autoFocus={autoFocus}
				className={whole ? `${styles.instructions} ${styles.whole}` : styles.instructions}
				data-projects-text={name}
				maxLength={max}
				onBlur={() => void write()}
				onChange={(event) => {
					const typed = event.currentTarget.value;
					setSaved(false);
					setDraft((now) => ({ text: typed, was: now?.was ?? value }));
				}}
				placeholder={placeholder}
				readOnly={save === undefined}
				ref={field}
				rows={2}
				value={shown}
			/>
			{cut || whole || save !== undefined ? (
				<div className={styles.editorFoot}>
					{cut || whole ? (
						<button
							aria-expanded={whole}
							className={styles.quietLink}
							data-projects-whole={name}
							onClick={() => setWhole(!whole)}
							type="button"
						>
							{whole ? <ExpandLessIcon /> : <ExpandMoreIcon />}
							{t(whole ? "less" : "more")}
						</button>
					) : null}
					{save === undefined ? null : (
						<span aria-live="polite" className={styles.saveState} data-projects-save={name}>
							{status}
						</span>
					)}
				</div>
			) : null}
			<ErrorLine text={action.error} />
		</>
	);
}

/** Whether something the project takes is being dragged over the page: a row (`type`), or files from the computer. */
function useDragging(type: string): boolean {
	const [dragging, setDragging] = useState(false);
	useEffect(() => {
		const start = ({ dataTransfer }: globalThis.DragEvent) =>
			setDragging(dataTransfer?.types.includes(type) === true || dataTransfer?.types.includes("Files") === true);
		// Left the window: no element is entered. A drop or an Escape ends it too.
		const leave = ({ relatedTarget }: globalThis.DragEvent) => {
			if (relatedTarget === null) setDragging(false);
		};
		const end = () => setDragging(false);
		document.addEventListener("dragenter", start);
		document.addEventListener("dragleave", leave);
		document.addEventListener("dragend", end);
		document.addEventListener("drop", end, true);
		return () => {
			document.removeEventListener("dragenter", start);
			document.removeEventListener("dragleave", leave);
			document.removeEventListener("dragend", end);
			document.removeEventListener("drop", end, true);
		};
	}, [type]);
	return dragging;
}

function SortButton({
	by,
	sort,
	onSort,
}: {
	readonly by: SortBy["by"];
	readonly sort: SortBy;
	readonly onSort: (sort: SortBy) => void;
}) {
	const { t } = useMessages(messages);
	const on = sort.by === by;
	return (
		<button
			aria-pressed={on}
			className={styles.sort}
			// Names start at A, times at the newest.
			onClick={() => onSort({ by, down: on ? !sort.down : by === "changed" })}
			type="button"
		>
			{t(by)}
			{on ? sort.down ? <ArrowDownwardIcon /> : <ArrowUpwardIcon /> : null}
		</button>
	);
}

/** A pin whose file or artifact can no longer be found: shown with its identity and an Unpin action. */
function UnavailablePin({ pin, onUnpin }: { readonly pin: Pin; readonly onUnpin: (() => void) | undefined }) {
	const { t } = useMessages(messages);
	const name = pin.kind === "thing" ? pin.name : fileName(pin.file.path);
	return (
		<li className={styles.item} data-projects-item="unavailable" data-projects-pinned-unavailable="">
			<div className={styles.itemBody}>
				<div className={styles.itemOpenStatic}>
					<span className={styles.thumbnail}>
						<DescriptionIcon />
					</span>
					<span className={styles.itemName}>{name}</span>
					<span className={styles.itemAbout}>
						<Chip.Root data-projects-chip="unavailable" density="compact" variant="soft">
							<Chip.Label>{t("chipUnavailable")}</Chip.Label>
						</Chip.Root>
						{pin.kind === "file" ? <span className={styles.itemDetail}>{pin.file.path}</span> : null}
					</span>
				</div>
			</div>
			<span className={styles.itemActions}>
				{onUnpin === undefined ? null : (
					<IconButton
						aria-label={t("unpin", name)}
						data-projects-pin="pinned"
						density="compact"
						hierarchy="tertiary"
						onClick={onUnpin}
						title={t("unpin", name)}
					>
						<KeepOffIcon />
					</IconButton>
				)}
			</span>
		</li>
	);
}

function ItemRow({
	item,
	list,
	pinned,
	markedPinned,
	url,
	onOpen,
	onPin,
	onRemove,
}: {
	readonly item: Item;
	readonly list: "pinned" | "all";
	readonly pinned: boolean;
	readonly markedPinned: boolean;
	readonly url: Parameters<typeof Thumbnail>[0]["url"] | undefined;
	readonly onOpen: (() => void) | undefined;
	readonly onPin: (() => void) | undefined;
	readonly onRemove: (() => void) | undefined;
}) {
	const { t } = useMessages(messages);
	const names = useNames();
	const iconOf = useKindIcon();
	const [pathOpen, setPathOpen] = useState(false);
	const missing = item.kind === "missing";
	const Icon =
		item.kind === "thing" ? iconOf(item.thingKind as never) : item.kind === "folder" ? FolderIcon : DescriptionIcon;
	const chips: { readonly key: string; readonly label: string }[] = [];
	if (item.kind === "folder") chips.push({ key: "folder", label: t("chipFolder") });
	if (item.kind === "thing") chips.push({ key: "artifact", label: t("chipArtifact") });
	if (item.kind === "missing") chips.push({ key: "unavailable", label: t("chipUnavailable") });
	if (item.kind !== "thing" && item.added) chips.push({ key: "added", label: t("chipAdded") });
	if (markedPinned) chips.push({ key: "pinned", label: t("chipPinned") });
	const detail =
		item.kind === "thing"
			? names.kind(item.thingKind as never)
			: item.kind === "file"
				? [
						item.name.includes(".") ? item.name.split(".").at(-1)?.toUpperCase() : t("fileItem"),
						item.size > 0 ? formatBytes(item.size) : undefined,
					]
						.filter((part) => part !== undefined && part !== "")
						.join(" · ")
				: item.kind === "folder"
					? item.own === true
						? t("projectFolder")
						: ""
					: missing
						? t("missing")
						: t("fileItem");
	const path = item.kind === "thing" ? item.thing : item.file.path;
	const machine = item.kind === "thing" ? undefined : item.file.machine;
	return (
		<li
			className={styles.item}
			data-projects-item={item.kind}
			draggable={onPin !== undefined}
			onDragStart={(event) => event.dataTransfer.setData(DRAGGED, item.key)}
		>
			<div className={styles.itemBody}>
				<button
					className={styles.itemOpen}
					disabled={onOpen === undefined || missing}
					onClick={onOpen}
					title={item.kind === "thing" ? item.name : item.file.path}
					type="button"
				>
					{item.kind === "file" && url !== undefined && hasThumbnail(item.name, item.size) ? (
						<Thumbnail url={url} version={`${item.key}:${item.at}`} />
					) : (
						<span className={styles.thumbnail}>
							<Icon />
						</span>
					)}
					<span className={styles.itemName}>{item.name}</span>
					<span className={styles.itemAbout}>
						{chips.map((chip) => (
							<Chip.Root data-projects-chip={chip.key} density="compact" key={chip.key} variant="soft">
								<Chip.Label>{chip.label}</Chip.Label>
							</Chip.Root>
						))}
						{detail === "" ? null : <span className={styles.itemDetail}>{detail}</span>}
					</span>
					{item.at === undefined ? null : <TimeAgo at={item.at} className={styles.itemTime} />}
				</button>
				{pathOpen ? (
					<div className={styles.itemPath} data-projects-path={item.name}>
						<span>{path}</span>
						{machine === undefined ? null : <span className={styles.itemPathMachine}>{machine}</span>}
					</div>
				) : null}
			</div>
			<span className={styles.itemActions}>
				<IconButton
					aria-expanded={pathOpen}
					aria-label={t(pathOpen ? "hidePath" : "showPath")}
					data-projects-path-toggle={item.name}
					density="compact"
					hierarchy="tertiary"
					onClick={() => setPathOpen(!pathOpen)}
					title={t(pathOpen ? "hidePath" : "showPath")}
				>
					{pathOpen ? <ExpandMoreIcon /> : <ChevronRightIcon />}
				</IconButton>
				{onRemove === undefined ? null : (
					<IconButton
						aria-label={t("remove", item.name)}
						density="compact"
						hierarchy="tertiary"
						onClick={onRemove}
						title={t("remove", item.name)}
					>
						<CloseSmallIcon />
					</IconButton>
				)}
				{onPin === undefined ? null : (
					<IconButton
						aria-label={t(pinned ? "unpin" : "pin", item.name)}
						data-projects-pin={list}
						density="compact"
						hierarchy="tertiary"
						onClick={onPin}
						title={t(pinned ? "unpin" : "pin", item.name)}
					>
						{pinned ? <KeepOffIcon /> : <KeepIcon />}
					</IconButton>
				)}
			</span>
		</li>
	);
}
