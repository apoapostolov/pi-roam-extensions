// The project's knowledge in Context: grouped by kind with counts, search, a kind filter, Active/Archive, and for
// editors an inline add form plus per-row edit, always-include, archive, restore and undo. Read-only for viewers.

import { Button, Chip, IconButton, Input, Text, TextArea } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/pi-roam/v1";
import {
	ArchiveIcon,
	CheckIcon,
	ChevronRightIcon,
	CloseSmallIcon,
	EditIcon,
	ErrorLine,
	ExpandLessIcon,
	ExpandMoreIcon,
	HowToVoteIcon,
	InfoIcon,
	KeepIcon,
	PolicyIcon,
	SearchField,
	UnarchiveIcon,
	UndoIcon,
	useAction,
	useMessages,
	WarningIcon,
} from "@earendil-works/pi-roam/v1/web";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import {
	KNOWLEDGE_EVIDENCE_MAX,
	KNOWLEDGE_KINDS,
	KNOWLEDGE_TEXT_MAX,
	type KnowledgeEntry,
	type KnowledgeKind,
} from "../../contract.ts";
import { messages } from "../../messages.ts";
import {
	KNOWLEDGE_KIND_ORDER,
	knowledgeAuthor,
	knowledgeCounts,
	knowledgeGroups,
	knowledgeMatchesCount,
} from "../shared/knowledge.ts";
import styles from "../shared/projects.module.css";

/** How many entries of each kind show before Show all. */
const PREVIEW = 3;

/** The message naming each kind; its groups use the plural, an entry's chip the singular. */
const KIND_MESSAGE = {
	decision: "kindDecision",
	fact: "kindFact",
	requirement: "kindRequirement",
	pitfall: "kindPitfall",
	preference: "kindPreference",
} as const satisfies Record<KnowledgeKind, string>;

/** The message naming an entry's own kind, for the kind glyph's label and title. */
const KIND_CHIP = {
	decision: "kindDecisionOne",
	fact: "kindFactOne",
	requirement: "kindRequirementOne",
	pitfall: "kindPitfallOne",
	preference: "kindPreferenceOne",
} as const satisfies Record<KnowledgeKind, string>;

/** The glyph before an entry's statement, one per kind. */
const KIND_ICON = {
	decision: HowToVoteIcon,
	fact: InfoIcon,
	requirement: PolicyIcon,
	pitfall: WarningIcon,
	preference: KeepIcon,
} as const satisfies Record<KnowledgeKind, typeof InfoIcon>;

/** The person-only mutations the editor tick grants; nothing for a viewer. */
export type KnowledgeActions = {
	readonly add: (args: { kind: KnowledgeKind; text: string; evidence?: string }, ctx: Context) => Promise<unknown>;
	readonly correct: (
		args: {
			id: string;
			revision: number;
			kind?: KnowledgeKind;
			text?: string;
			evidence?: string;
		},
		ctx: Context,
	) => Promise<unknown>;
	readonly archive: (args: { id: string; revision: number }, ctx: Context) => Promise<unknown>;
	readonly restore: (args: { id: string; revision: number }, ctx: Context) => Promise<unknown>;
	readonly alwaysInclude: (
		args: { id: string; revision: number; alwaysInclude: boolean },
		ctx: Context,
	) => Promise<unknown>;
};

type Editing = { readonly id: string; readonly revision: number };
type Undo = { readonly id: string; readonly text: string };

export function KnowledgeSection({
	entries,
	actions,
}: {
	readonly entries: readonly KnowledgeEntry[];
	/** Present for an editor; absent for a viewer, who sees only reading controls. */
	readonly actions: KnowledgeActions | undefined;
}) {
	const { t } = useMessages(messages);
	const [query, setQuery] = useState("");
	const [kind, setKind] = useState<KnowledgeKind | "all">("all");
	const [tab, setTab] = useState<"active" | "archived">("active");
	const [adding, setAdding] = useState(false);
	const [expanded, setExpanded] = useState<ReadonlySet<KnowledgeKind>>(new Set());
	const [details, setDetails] = useState<ReadonlySet<string>>(new Set());
	const [editing, setEditing] = useState<Editing | undefined>();
	const [undo, setUndo] = useState<Undo | undefined>();
	const action = useAction();
	const addRef = useRef<HTMLButtonElement>(null);
	const editButtons = useRef(new Map<string, HTMLButtonElement>());
	const lastEditing = useRef<string | undefined>(undefined);

	const counts = knowledgeCounts(entries);
	const groups = knowledgeGroups(entries, { query, kind, archived: tab === "archived" });
	const matched = knowledgeMatchesCount(groups);

	// Restore focus to the row's Edit button when its editor closes, as the trigger stays in place.
	useEffect(() => {
		if (editing !== undefined) {
			lastEditing.current = editing.id;
			return;
		}
		const id = lastEditing.current;
		if (id === undefined) return;
		lastEditing.current = undefined;
		editButtons.current.get(id)?.focus();
	}, [editing]);

	const closeAdd = () => {
		setAdding(false);
		addRef.current?.focus();
	};
	const closeEdit = () => setEditing(undefined);
	const toggleGroup = (group: KnowledgeKind) =>
		setExpanded((before) => {
			const next = new Set(before);
			if (next.has(group)) next.delete(group);
			else next.add(group);
			return next;
		});
	const toggleDetails = (id: string) =>
		setDetails((before) => {
			const next = new Set(before);
			if (next.has(id)) next.delete(id);
			else next.add(id);
			return next;
		});
	const chooseTab = (next: "active" | "archived") => {
		setTab(next);
		setEditing(undefined);
		setAdding(false);
	};

	const undoArchive = async () => {
		if (undo === undefined || actions === undefined) return;
		const entry = entries.find((one) => one.id === undo.id);
		if (entry === undefined) return setUndo(undefined);
		const result = await action.run((ctx) => actions.restore({ id: entry.id, revision: entry.revision }, ctx));
		if (result.kind === "done") setUndo(undefined);
	};

	return (
		<section aria-label={t("knowledge")} className={styles.field} data-projects-knowledge="">
			<div className={styles.sectionHead}>
				<h3 className={styles.fieldTitle}>
					{t("knowledge")}
					<span className={styles.count}> · {counts.active}</span>
				</h3>
			</div>
			<Text className={styles.hint}>{t("knowledgeHelp")}</Text>
			{actions === undefined || !adding ? null : (
				<KnowledgeAddForm actions={actions} onClose={closeAdd} onDone={() => setTab("active")} />
			)}
			{entries.length === 0 && actions === undefined ? null : (
				<div className={styles.filters} data-projects-knowledge-controls="">
					<div className={styles.searchField}>
						<SearchField autoFocus={false} onChange={setQuery} placeholder={t("knowledgeSearch")} value={query} />
					</div>
					<select
						aria-label={t("knowledgeAllKinds")}
						className={styles.select}
						data-projects-knowledge-kind=""
						onChange={(event) => setKind(event.currentTarget.value as KnowledgeKind | "all")}
						value={kind}
					>
						<option value="all">{t("knowledgeAllKinds")}</option>
						{KNOWLEDGE_KIND_ORDER.map((each) => (
							<option key={each} value={each}>
								{t(KIND_MESSAGE[each])}
							</option>
						))}
					</select>
					{actions === undefined ? null : (
						<Button
							className={styles.dimAction}
							density="compact"
							hierarchy="tertiary"
							onClick={() => setAdding(true)}
							ref={addRef}
							{...{ "data-projects-knowledge-add": "" }}
						>
							{t("addKnowledge")}
						</Button>
					)}
				</div>
			)}
			{entries.length === 0 ? null : (
				<div className={styles.knowledgeTabs} data-projects-knowledge-tabs="">
					<div className={styles.segmented}>
						<button
							aria-pressed={tab === "active"}
							className={styles.filterButton}
							data-projects-knowledge-tab="active"
							onClick={() => chooseTab("active")}
							type="button"
						>
							{t("knowledgeActive")} · {counts.active}
						</button>
						<button
							aria-pressed={tab === "archived"}
							className={styles.filterButton}
							data-projects-knowledge-tab="archived"
							onClick={() => chooseTab("archived")}
							type="button"
						>
							{t("knowledgeArchive")} · {counts.archived}
						</button>
					</div>
				</div>
			)}
			{undo === undefined || actions === undefined ? null : (
				<div aria-live="polite" className={styles.noticeLine} data-projects-knowledge-undo-row="">
					<Text className={styles.noticeText}>
						{t("knowledgeArchived")} {undo.text}
					</Text>
					<Button
						density="compact"
						hierarchy="tertiary"
						iconStart={<UndoIcon />}
						onClick={() => void undoArchive()}
						{...{ "data-projects-knowledge-undo": "" }}
					>
						{t("undo")}
					</Button>
					<IconButton
						aria-label={t("cancel")}
						density="compact"
						hierarchy="tertiary"
						onClick={() => setUndo(undefined)}
						title={t("cancel")}
					>
						<CloseSmallIcon />
					</IconButton>
				</div>
			)}
			<ErrorLine text={action.error} />
			{entries.length === 0 ? (
				<div className={styles.emptyBlock} data-projects-knowledge-empty="none">
					<Text className={styles.hint}>{t("knowledgeEmpty")}</Text>
				</div>
			) : tab === "archived" && counts.archived === 0 ? (
				<div className={styles.emptyBlock} data-projects-knowledge-empty="archive">
					<Text className={styles.hint}>{t("knowledgeArchiveEmpty")}</Text>
				</div>
			) : matched === 0 ? (
				<div className={styles.emptyBlock} data-projects-knowledge-empty="match">
					<Text className={styles.hint}>{t("knowledgeNoMatch")}</Text>
				</div>
			) : (
				groups.map((group) => {
					const open = expanded.has(group.kind);
					const shown = open ? group.entries : group.entries.slice(0, PREVIEW);
					return (
						<div className={styles.knowledgeGroup} data-projects-knowledge-group={group.kind} key={group.kind}>
							<h4 className={styles.knowledgeGroupTitle}>
								{t(KIND_MESSAGE[group.kind])}
								<span className={styles.count}> · {group.entries.length}</span>
							</h4>
							<ul className={styles.items}>
								{shown.map((entry) => (
									<KnowledgeRow
										actions={actions}
										archived={tab === "archived"}
										details={details.has(entry.id)}
										editing={editing?.id === entry.id ? editing : undefined}
										entry={entry}
										key={entry.id}
										onArchived={(archivedEntry) =>
											setUndo({ id: archivedEntry.id, text: archivedEntry.text })
										}
										onCloseEdit={closeEdit}
										onEdit={(button) => {
											editButtons.current.set(entry.id, button);
											setEditing({ id: entry.id, revision: entry.revision });
										}}
										onToggleDetails={() => toggleDetails(entry.id)}
									/>
								))}
							</ul>
							{group.entries.length <= PREVIEW ? null : (
								<div className={styles.knowledgeMoreRow}>
									<Button
										aria-expanded={open}
										className={styles.knowledgeMore}
										data-projects-knowledge-more={group.kind}
										density="compact"
										hierarchy="tertiary"
										iconEnd={open ? <ExpandLessIcon /> : <ExpandMoreIcon />}
										onClick={() => toggleGroup(group.kind)}
									>
										{open ? t("showFewer") : t("showAll", group.entries.length)}
									</Button>
								</div>
							)}
						</div>
					);
				})
			)}
		</section>
	);
}

function KnowledgeAddForm({
	actions,
	onClose,
	onDone,
}: {
	readonly actions: KnowledgeActions;
	readonly onClose: () => void;
	readonly onDone: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction();
	const [kind, setKind] = useState<KnowledgeKind>("fact");
	const [text, setText] = useState("");
	const [evidence, setEvidence] = useState("");
	const save = async () => {
		if (action.pending || text.trim() === "") return;
		const clean = text.trim();
		const proof = evidence.trim();
		const result = await action.run((ctx) =>
			actions.add({ kind, text: clean, ...(proof === "" ? {} : { evidence: proof }) }, ctx),
		);
		if (result.kind === "done") {
			onDone();
			onClose();
		}
	};
	return (
		<div className={styles.knowledgeForm} data-projects-knowledge-form="add">
			<div className={styles.formField}>
				<span className={styles.formLabel}>{t("knowledgeKind")}</span>
				<select
					aria-label={t("knowledgeKind")}
					className={styles.select}
					onChange={(event) => setKind(event.currentTarget.value as KnowledgeKind)}
					value={kind}
				>
					{KNOWLEDGE_KINDS.map((each) => (
						<option key={each} value={each}>
							{t(KIND_MESSAGE[each])}
						</option>
					))}
				</select>
			</div>
			<div className={styles.formField}>
				<span className={styles.formLabel}>{t("knowledgeText")}</span>
				<TextArea
					aria-label={t("knowledgeText")}
					autoFocus
					data-projects-knowledge-input="text"
					maxLength={KNOWLEDGE_TEXT_MAX}
					onChange={(event) => setText(event.currentTarget.value)}
					rows={2}
					value={text}
				/>
			</div>
			<div className={styles.formField}>
				<span className={styles.formLabel}>{t("knowledgeEvidence")}</span>
				<Input
					aria-label={t("knowledgeEvidence")}
					data-projects-knowledge-input="evidence"
					maxLength={KNOWLEDGE_EVIDENCE_MAX}
					onChange={(event) => setEvidence(event.currentTarget.value)}
					placeholder={t("knowledgeEvidence")}
					type="text"
					value={evidence}
				/>
			</div>
			<ErrorLine text={action.error} />
			<div className={styles.formActions}>
				<Button
					density="compact"
					disabled={action.pending || text.trim() === ""}
					iconStart={<CheckIcon />}
					onClick={() => void save()}
					{...{ "data-projects-knowledge-save": "add" }}
				>
					{t("save")}
				</Button>
				<Button
					density="compact"
					hierarchy="tertiary"
					iconStart={<CloseSmallIcon />}
					onClick={onClose}
					data-projects-knowledge-cancel=""
				>
					{t("cancel")}
				</Button>
			</div>
		</div>
	);
}

function KnowledgeRow({
	entry,
	archived,
	details,
	editing,
	actions,
	onToggleDetails,
	onEdit,
	onCloseEdit,
	onArchived,
}: {
	readonly entry: KnowledgeEntry;
	readonly archived: boolean;
	readonly details: boolean;
	readonly editing: Editing | undefined;
	readonly actions: KnowledgeActions | undefined;
	readonly onToggleDetails: () => void;
	readonly onEdit: (button: HTMLButtonElement) => void;
	readonly onCloseEdit: () => void;
	readonly onArchived: (entry: KnowledgeEntry) => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction();
	const author = knowledgeAuthor(entry);
	const conversation = entry.source?.conversation ?? entry.from;
	const runArchive = async () => {
		if (actions === undefined) return;
		const result = await action.run((ctx) => actions.archive({ id: entry.id, revision: entry.revision }, ctx));
		if (result.kind === "done") onArchived(entry);
	};
	const runRestore = async () => {
		if (actions === undefined) return;
		await action.run((ctx) => actions.restore({ id: entry.id, revision: entry.revision }, ctx));
	};
	const runPriority = async (on: boolean) => {
		if (actions === undefined) return;
		await action.run((ctx) =>
			actions.alwaysInclude({ id: entry.id, revision: entry.revision, alwaysInclude: on }, ctx),
		);
	};
	const KindIcon = KIND_ICON[entry.kind];
	const [openText, setOpenText] = useState(false);
	const [overflows, setOverflows] = useState(false);
	const textRef = useRef<HTMLParagraphElement>(null);
	const measure = useEffectEvent(() => {
		const node = textRef.current;
		if (node === null || openText) return;
		setOverflows(node.scrollHeight > node.clientHeight + 1);
	});
	// biome-ignore lint/correctness/useExhaustiveDependencies: the entry's text and whether it is open ask for a new measure.
	useLayoutEffect(() => measure(), [entry.text, openText]);
	useEffect(() => {
		const node = textRef.current;
		if (node === null) return;
		const observer = new ResizeObserver(() => measure());
		observer.observe(node);
		return () => observer.disconnect();
	}, []);
	const kindLabel = t(KIND_CHIP[entry.kind]);
	const toggleLabel = t(openText ? "knowledgeCollapse" : "knowledgeExpand");
	return (
		<li
			className={styles.knowledgeItem}
			data-projects-archived={archived ? "" : undefined}
			data-projects-knowledge-entry={entry.id}
		>
			<div className={styles.knowledgeHead}>
				<div className={styles.knowledgeStatement}>
					<p
						className={openText ? styles.knowledgeTextOpen : styles.knowledgeText}
						data-projects-knowledge-text=""
						ref={textRef}
					>
						<span
							aria-label={kindLabel}
							className={styles.knowledgeKind}
							data-projects-knowledge-kind-icon={entry.kind}
							role="img"
							title={kindLabel}
						>
							<KindIcon />
						</span>
						{entry.alwaysInclude === true ? (
							<Chip.Root
								className={styles.knowledgePriority}
								data-projects-knowledge-priority=""
								density="compact"
								variant="soft"
							>
								<Chip.Label>{t("alwaysIncluded")}</Chip.Label>
							</Chip.Root>
						) : null}
						{entry.text}
					</p>
					{overflows ? (
						<button
							aria-expanded={openText}
							aria-label={toggleLabel}
							className={styles.knowledgeToggle}
							data-projects-knowledge-toggle=""
							onClick={() => setOpenText(!openText)}
							title={toggleLabel}
							type="button"
						>
							{openText ? <ExpandLessIcon /> : <ExpandMoreIcon />}
						</button>
					) : null}
				</div>
			</div>
			<div className={styles.knowledgeFoot} data-projects-knowledge-foot="">
				<div className={styles.knowledgeActions}>
					<IconButton
						aria-expanded={details}
						aria-label={details ? t("hideDetails") : t("showDetails")}
						data-projects-knowledge-details=""
						density="compact"
						hierarchy="tertiary"
						onClick={onToggleDetails}
						title={details ? t("hideDetails") : t("showDetails")}
					>
						{details ? <ExpandMoreIcon /> : <ChevronRightIcon />}
					</IconButton>
					{actions === undefined ? null : archived ? (
						<Button
							className={styles.quietAction}
							data-projects-knowledge-restore=""
							density="compact"
							hierarchy="tertiary"
							iconStart={<UnarchiveIcon />}
							onClick={() => void runRestore()}
						>
							{t("restore")}
						</Button>
					) : (
						<>
							<Button
								aria-expanded={editing !== undefined}
								className={styles.quietAction}
								data-projects-knowledge-edit=""
								density="compact"
								hierarchy="tertiary"
								iconStart={<EditIcon />}
								onClick={(event) => onEdit(event.currentTarget)}
							>
								{t("edit")}
							</Button>
							<Button
								aria-pressed={entry.alwaysInclude === true}
								className={styles.quietAction}
								data-projects-knowledge-always=""
								density="compact"
								hierarchy="tertiary"
								iconStart={<KeepIcon />}
								onClick={() => void runPriority(entry.alwaysInclude !== true)}
							>
								{t("alwaysInclude")}
							</Button>
							<Button
								className={styles.quietAction}
								data-projects-knowledge-archive=""
								density="compact"
								hierarchy="tertiary"
								iconStart={<ArchiveIcon />}
								onClick={() => void runArchive()}
							>
								{t("archive")}
							</Button>
						</>
					)}
				</div>
				<div className={styles.knowledgeMeta}>
					<span>{author}</span>
					<TimeAgo at={entry.at} />
					{entry.revision > 1 ? <span>{t("knowledgeEdited")}</span> : null}
				</div>
			</div>
			{details ? (
				<div className={styles.knowledgeDetail} data-projects-knowledge-detail="">
					<span className={styles.detailLabel}>{t("knowledgeBy")}</span>
					<span className={styles.detailValue}>{author}</span>
					<span className={styles.detailLabel}>{t("knowledgeWhen")}</span>
					<span className={styles.detailValue}>
						<TimeAgo at={entry.at} />
					</span>
					{entry.evidence === undefined ? null : (
						<>
							<span className={styles.detailLabel}>{t("knowledgeEvidenceLabel")}</span>
							<span
								className={`${styles.detailValue} ${styles.detailEvidence}`}
								data-projects-knowledge-evidence=""
							>
								{entry.evidence}
							</span>
						</>
					)}
					{conversation === undefined ? null : (
						<>
							<span className={styles.detailLabel}>{t("knowledgeSourceLabel")}</span>
							<span className={styles.detailValue} data-projects-knowledge-source="">
								{t("knowledgeConversation", conversation)}
							</span>
						</>
					)}
					{entry.editedBy === undefined ? null : (
						<>
							<span className={styles.detailLabel}>{t("knowledgeEdited")}</span>
							<span className={styles.detailValue}>
								{entry.editedBy.kind === "person" ? entry.editedBy.name : "Agent"}
							</span>
						</>
					)}
					<span className={styles.detailLabel}>{t("knowledgeIdLabel")}</span>
					<span className={`${styles.detailValue} ${styles.detailMono}`}>{entry.id}</span>
				</div>
			) : null}
			{editing === undefined || actions === undefined ? null : (
				<KnowledgeEditForm actions={actions} entry={entry} expected={editing.revision} onClose={onCloseEdit} />
			)}
			<ErrorLine text={action.error} />
		</li>
	);
}

function KnowledgeEditForm({
	entry,
	actions,
	expected,
	onClose,
}: {
	readonly entry: KnowledgeEntry;
	readonly actions: KnowledgeActions;
	readonly expected: number;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction();
	const [kind, setKind] = useState<KnowledgeKind>(entry.kind);
	const [text, setText] = useState(entry.text);
	const [evidence, setEvidence] = useState(entry.evidence ?? "");
	const save = async () => {
		if (action.pending || text.trim() === "") return;
		const clean = text.trim();
		const proof = evidence.trim();
		const result = await action.run((ctx) =>
			actions.correct(
				{
					id: entry.id,
					revision: expected,
					kind,
					text: clean,
					evidence: proof === "" ? "" : proof,
				},
				ctx,
			),
		);
		if (result.kind === "done") onClose();
	};
	return (
		<div className={styles.knowledgeForm} data-projects-knowledge-form="edit">
			<div className={styles.formField}>
				<span className={styles.formLabel}>{t("knowledgeKind")}</span>
				<select
					aria-label={t("knowledgeKind")}
					className={styles.select}
					onChange={(event) => setKind(event.currentTarget.value as KnowledgeKind)}
					value={kind}
				>
					{KNOWLEDGE_KINDS.map((each) => (
						<option key={each} value={each}>
							{t(KIND_MESSAGE[each])}
						</option>
					))}
				</select>
			</div>
			<div className={styles.formField}>
				<span className={styles.formLabel}>{t("knowledgeText")}</span>
				<TextArea
					aria-label={t("knowledgeText")}
					autoFocus
					data-projects-knowledge-input="text"
					maxLength={KNOWLEDGE_TEXT_MAX}
					onChange={(event) => setText(event.currentTarget.value)}
					rows={2}
					value={text}
				/>
			</div>
			<div className={styles.formField}>
				<span className={styles.formLabel}>{t("knowledgeEvidence")}</span>
				<Input
					aria-label={t("knowledgeEvidence")}
					data-projects-knowledge-input="evidence"
					maxLength={KNOWLEDGE_EVIDENCE_MAX}
					onChange={(event) => setEvidence(event.currentTarget.value)}
					placeholder={t("knowledgeEvidence")}
					type="text"
					value={evidence}
				/>
			</div>
			<ErrorLine text={action.error} />
			<div className={styles.formActions}>
				<Button
					density="compact"
					disabled={action.pending || text.trim() === ""}
					iconStart={<CheckIcon />}
					onClick={() => void save()}
					{...{ "data-projects-knowledge-save": "edit" }}
				>
					{t("save")}
				</Button>
				<Button
					density="compact"
					hierarchy="tertiary"
					iconStart={<CloseSmallIcon />}
					onClick={onClose}
					data-projects-knowledge-cancel=""
				>
					{t("cancel")}
				</Button>
			</div>
		</div>
	);
}
