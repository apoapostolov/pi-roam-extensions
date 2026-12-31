// The shared model roles editor: a draft of roles, each a name, what it is for, its model and backups, playbook, tools
// and exact skill names, with its default tick. A project's Settings and Pi's Project Orchestrator defaults page both
// render it; the caller owns the held values, the models offer and the save action. Never writes on its own: a draft is
// staged from suggested roles only when a person asks, and an external change to a dirty draft is surfaced before it
// replaces anything typed.

import { Button, IconButton, Input, Stack, Text, TextArea } from "@earendil-works/elanor-react";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import {
	AddIcon,
	ArrowDownwardIcon,
	ArrowUpwardIcon,
	CloseIcon,
	DeleteIcon,
	ErrorLine,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { firstOffered, ModelPicker, type SessionModelsHold } from "@earendil-works/pi-roam/v1/web/providers";
import {
	type KeyboardEvent as ReactKeyboardEvent,
	useEffect,
	useId,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import {
	type Complexity,
	MODEL_ROLES_KEPT,
	type ModelRole,
	ROLE_FALLBACKS_MAX,
	ROLE_PROMPT_MAX,
	ROLE_SKILLS_MAX,
	type UnavailableDefault,
} from "../../contract.ts";
import { messages } from "../../messages.ts";
import { defaultHealth, roleIdentifier, roleLevel, roleProblem, suggestedRoles } from "../shared/roles.ts";
import styles from "./roles-editor.module.css";
import { Tick } from "./tick.tsx";

/** One backup model as the form edits it: its model may still be unchosen; `id` is the row's key while edited. */
type DraftBackup = {
	readonly id: number;
	readonly model: ModelChoice | null;
};

/** One role as the form edits it: its model may still be unchosen; `id` is the row's key while it is edited. */
type DraftRole = {
	readonly id: number;
	readonly name: string;
	readonly description: string;
	readonly model: ModelChoice | null;
	readonly level: Complexity;
	readonly isDefault: boolean;
	/** Its playbook, as typed. */
	readonly prompt: string;
	/** Its tools, comma-separated, as typed: blank is inherit all. */
	readonly tools: string;
	/** Its exact skill names, in order, as chips. */
	readonly skills: readonly string[];
	/** Its backup models, in the order they are tried. */
	readonly fallbacks: readonly DraftBackup[];
};

/** One available skill suggested for a role's exact skill list. */
export type SkillSuggestion = {
	/** The exact Pi skill name. */
	readonly name: string;
	/** Its description, when known. */
	readonly description?: string;
};

/** How long a hover-only suggestion popup stays open after the pointer leaves, so crossing to it can cancel the close. */
const HOVER_CLOSE_MS = 140;

/** The next draft row's key. */
let drafts = 0;

/** The order complexity levels are listed and sorted in. */
const LEVEL_ORDER: readonly Complexity[] = ["minimal", "standard", "high"];

const toDraft = (role: ModelRole, previous?: DraftRole): DraftRole => ({
	id: previous?.id ?? ++drafts,
	name: role.name,
	description: role.description,
	model: role.model,
	level: roleLevel(role),
	isDefault: role.default === true,
	prompt: role.prompt ?? "",
	tools: (role.tools ?? []).join(", "),
	skills: [...(role.skills ?? [])],
	// A re-sync after a save keeps each backup row's key too, so the inputs aren't remounted.
	fallbacks: (role.fallbacks ?? []).map((model, at) => ({ id: previous?.fallbacks[at]?.id ?? ++drafts, model })),
});

/** The tools a role draft names: comma-separated, trimmed, blank ones left out. */
const draftTools = (tools: string): string[] =>
	tools
		.split(",")
		.map((tool) => tool.trim())
		.filter((tool) => tool !== "");

/**
 * The role a draft stands for as saved: trimmed names and descriptions, blank playbooks and empty lists left out. A
 * skill name is trimmed but never dropped here, so a blank one reaches `roleProblem` and is shown as an error. Its
 * model is null while unchosen; the draft is never saved then (the model problem blocks it).
 */
const roleOfDraft = (role: DraftRole): ModelRole => {
	const prompt = role.prompt.trim();
	const tools = draftTools(role.tools);
	const skills = role.skills.map((skill) => skill.trim());
	const fallbacks = role.fallbacks.flatMap((one) => (one.model === null ? [] : [one.model]));
	return {
		name: role.name.trim(),
		description: role.description.trim(),
		model: role.model as ModelChoice,
		level: role.level,
		...(role.isDefault ? { default: true } : {}),
		...(prompt === "" ? {} : { prompt }),
		...(tools.length === 0 ? {} : { tools }),
		...(fallbacks.length === 0 ? {} : { fallbacks }),
		...(skills.length === 0 ? {} : { skills }),
	};
};

/** A saved role in the same normalised shape `roleOfDraft` produces, so a missing level compares as standard. */
const savedRoleOf = (role: ModelRole): ModelRole => {
	const prompt = role.prompt?.trim() ?? "";
	const tools = (role.tools ?? []).map((tool) => tool.trim()).filter((tool) => tool !== "");
	const skills = (role.skills ?? []).map((skill) => skill.trim());
	const fallbacks = role.fallbacks ?? [];
	return {
		name: role.name.trim(),
		description: role.description.trim(),
		model: role.model,
		level: roleLevel(role),
		...(role.default === true ? { default: true } : {}),
		...(prompt === "" ? {} : { prompt }),
		...(tools.length === 0 ? {} : { tools }),
		...(fallbacks.length === 0 ? {} : { fallbacks }),
		...(skills.length === 0 ? {} : { skills }),
	};
};

/** What the editor's caller gives it: the saved roles, the models offer, who may edit and the save action. */
export type RolesEditorProps = {
	/** The saved roles the draft starts from and follows (a project's own list, or the inherited effective list). */
	readonly roles: readonly ModelRole[];
	/** The models some agents may use here, as `useSessionModels` holds them. */
	readonly models: SessionModelsHold;
	/** Whether a person may change the roles now (Edit). */
	readonly canEdit: boolean;
	/** Whether a save is out. */
	readonly pending: boolean;
	/** The save failure, shown beside the actions; the draft stays as typed. */
	readonly error?: string;
	/** What a thread does when the default role has no offered model (project Settings); none on Pi's page. */
	readonly unavailableDefault?: UnavailableDefault;
	/** Whether the default role's health line is drawn; off on Pi's defaults page. */
	readonly showDefaultHealth?: boolean;
	/** Available skills suggested in the skill entry, by exact name; omitted: exact manual entry only. */
	readonly skillSuggestions?: readonly SkillSuggestion[];
	/** The skill limit note under the entry; omitted: the shared long note. */
	readonly skillNote?: string;
	/** Saves `roles`: the caller writes them (the project copy, or Pi's defaults). */
	readonly onSave: (roles: readonly ModelRole[]) => void;
	/**
	 * Whether Save is offered for the draft exactly as it stands without an edit: a project copy may be saved unchanged
	 * (pinning Pi's defaults as the project's own list, or selecting an empty project list while Pi has no defaults).
	 */
	readonly allowUnchangedSave?: boolean;
};

/**
 * The model roles editor: it edits the saved `roles` as one draft, shows validation and the default role's health,
 * keeps the draft on a failed save, and asks before an external change replaces a dirty draft. Read-only without Edit.
 */
export function RolesEditor({
	roles,
	models,
	canEdit,
	pending,
	error,
	unavailableDefault,
	showDefaultHealth = true,
	skillSuggestions,
	skillNote,
	onSave,
	allowUnchangedSave = false,
}: RolesEditorProps) {
	const { t } = useMessages(messages);
	const rows = models.kind === "ready" ? models.rows : undefined;
	const [draft, setDraft] = useState<readonly DraftRole[]>(() => roles.map((role) => toDraft(role)));
	const savedKey = JSON.stringify(roles.map(savedRoleOf));
	const baseRef = useRef(savedKey);
	const rolesRef = useRef(roles);
	rolesRef.current = roles;
	const draftRef = useRef(draft);
	draftRef.current = draft;
	const [conflict, setConflict] = useState(false);
	const [confirmResetSuggest, setConfirmResetSuggest] = useState(false);

	// Follow the saved roles: our own save re-keys the rows in place; a change made elsewhere replaces an untouched
	// draft, and surfaces a conflict (never silently discarding) when the draft has typed changes.
	useEffect(() => {
		const previous = baseRef.current;
		if (savedKey === previous) return;
		const currentKey = JSON.stringify(draftRef.current.map(roleOfDraft));
		if (savedKey === currentKey) {
			setDraft((before) => rolesRef.current.map((role, at) => toDraft(role, before[at])));
			baseRef.current = savedKey;
			setConflict(false);
			return;
		}
		if (currentKey !== previous) {
			setConflict(true);
			return;
		}
		setDraft((before) => rolesRef.current.map((role, at) => toDraft(role, before[at])));
		baseRef.current = savedKey;
		setConflict(false);
	}, [savedKey]);

	const draftKey = JSON.stringify(draft.map(roleOfDraft));
	const dirty = draftKey !== savedKey;
	const problem = useMemo(() => {
		if (draft.some((role) => role.model === null)) return t("roleModelNeeded");
		if (draft.some((role) => role.fallbacks.some((one) => one.model === null))) return t("roleBackupNeeded");
		return roleProblem(draft.map(roleOfDraft));
	}, [draft, t]);
	const health = defaultHealth(roles, rows);
	const defaultRoleName = health.state === "none" ? undefined : roleIdentifier(health.role);
	const healthLine =
		health.state === "healthy"
			? t("roleHealthHealthy", defaultRoleName ?? "")
			: health.state === "backup"
				? t("roleHealthBackup", defaultRoleName ?? "", health.backup + 1)
				: health.state === "broken"
					? unavailableDefault === undefined
						? t("roleHealthBrokenPi", defaultRoleName ?? "", health.backups)
						: unavailableDefault === "refuse"
							? t("roleHealthBrokenRefuse", defaultRoleName ?? "", health.backups)
							: t("roleHealthBrokenContinue", defaultRoleName ?? "", health.backups)
					: undefined;
	const suggested = useMemo(() => (rows === undefined ? [] : suggestedRoles(rows)), [rows]);
	const canPick = canEdit && rows !== undefined && rows.length > 0;
	const canSuggest = canEdit && suggested.length > 0;

	const change = (index: number, patch: Partial<DraftRole>) =>
		setDraft((before) => before.map((role, at) => (at === index ? { ...role, ...patch } : role)));
	const chooseDefault = (index: number, on: boolean) =>
		setDraft((before) =>
			before.map((role, at) => (at === index ? { ...role, isDefault: on } : { ...role, isDefault: false })),
		);
	const addBackup = (index: number) =>
		change(index, {
			fallbacks: [
				...draft[index]!.fallbacks,
				{ id: ++drafts, model: rows === undefined ? null : firstOffered(rows) },
			].slice(0, ROLE_FALLBACKS_MAX),
		});
	const setBackup = (index: number, at: number, model: ModelChoice) =>
		change(index, {
			fallbacks: draft[index]!.fallbacks.map((one, which) => (which === at ? { ...one, model } : one)),
		});
	const dropBackup = (index: number, at: number) =>
		change(index, { fallbacks: draft[index]!.fallbacks.filter((_, which) => which !== at) });
	const moveBackup = (index: number, at: number, by: -1 | 1) => {
		const fallbacks = [...draft[index]!.fallbacks];
		const to = at + by;
		if (to < 0 || to >= fallbacks.length) return;
		const moved = fallbacks[at]!;
		fallbacks[at] = fallbacks[to]!;
		fallbacks[to] = moved;
		change(index, { fallbacks });
	};
	const addSkill = (index: number, raw: string) => {
		const name = raw.trim();
		if (name === "") return;
		const skills = draft[index]!.skills;
		if (skills.length >= ROLE_SKILLS_MAX) return;
		if (skillSuggestions !== undefined && skills.some((skill) => skill.trim() === name)) return;
		change(index, { skills: [...skills, name] });
	};
	const dropSkill = (index: number, at: number) =>
		change(index, { skills: draft[index]!.skills.filter((_, which) => which !== at) });
	const addRole = () =>
		setDraft((before) => [
			...before,
			{
				id: ++drafts,
				name: "",
				description: "",
				model: rows === undefined ? null : firstOffered(rows),
				level: "standard",
				isDefault: false,
				prompt: "",
				tools: "",
				skills: [],
				fallbacks: [],
			},
		]);
	/** Adds another level for the same base role name, copying the draft's profile with the next unused level. */
	const addLevel = (index: number) => {
		const source = draft[index];
		if (source === undefined || source.name.trim() === "" || draft.length >= MODEL_ROLES_KEPT) return;
		const used = new Set(
			draft
				.filter((one) => one.name.trim().toLowerCase() === source.name.trim().toLowerCase())
				.map((one) => one.level),
		);
		const next = LEVEL_ORDER.find((level) => !used.has(level));
		if (next === undefined) return;
		setDraft((before) => [
			...before,
			{
				...source,
				id: ++drafts,
				level: next,
				isDefault: false,
				fallbacks: source.fallbacks.map((one) => ({ id: ++drafts, model: one.model })),
			},
		]);
	};
	const nextLevelFor = (index: number): Complexity | undefined => {
		const source = draft[index];
		if (source === undefined || source.name.trim() === "") return undefined;
		const used = new Set(
			draft
				.filter((one) => one.name.trim().toLowerCase() === source.name.trim().toLowerCase())
				.map((one) => one.level),
		);
		return LEVEL_ORDER.find((level) => !used.has(level));
	};
	// Grouped by role family then sorted by level, while edits still address the draft's own order.
	const ordered = useMemo(
		() =>
			draft
				.map((role, index) => ({ role, index }))
				.sort((a, b) => {
					const an = a.role.name.trim().toLowerCase();
					const bn = b.role.name.trim().toLowerCase();
					if (an !== bn) return an < bn ? -1 : 1;
					return LEVEL_ORDER.indexOf(a.role.level) - LEVEL_ORDER.indexOf(b.role.level);
				}),
		[draft],
	);
	const stageSuggested = () => {
		setDraft(suggested.map((role) => toDraft(role)));
		setConfirmResetSuggest(false);
	};
	const canSave = dirty || allowUnchangedSave;
	const save = () => {
		if (!canEdit || problem !== undefined || !canSave) return;
		onSave(draft.map(roleOfDraft));
	};

	return (
		<div className={styles.editor} data-roles-editor="">
			{showDefaultHealth && healthLine !== undefined ? (
				<Text className={styles.roleHealth} data-projects-default-health={health.state}>
					{healthLine}
				</Text>
			) : null}
			{models.kind === "loading" ? (
				<Text className={styles.note} data-roles-models="loading">
					{t("rolesModelsLoading")}
				</Text>
			) : models.kind === "failed" ? (
				<Text className={styles.problem} data-roles-models="failed">
					{t("rolesModelsFailed", models.error)}
				</Text>
			) : models.kind === "unavailable" ? (
				<Text className={styles.problem} data-roles-models="unavailable">
					{t("rolesModelsUnavailable", models.why)}
				</Text>
			) : rows !== undefined && rows.length === 0 ? (
				<Text className={styles.note} data-roles-models="empty">
					{t("rolesNoModelsOffered")}
				</Text>
			) : null}
			{conflict ? (
				<div className={styles.confirm} data-roles-conflict="">
					<Text className={styles.problem}>{t("rolesConflict")}</Text>
					<Button
						data-projects-roles-reload=""
						disabled={pending}
						hierarchy="secondary"
						onClick={() => {
							setDraft((before) => rolesRef.current.map((role, at) => toDraft(role, before[at])));
							baseRef.current = savedKey;
							setConflict(false);
						}}
					>
						{t("rolesReload")}
					</Button>
					<Button
						disabled={pending}
						hierarchy="tertiary"
						onClick={() => {
							baseRef.current = savedKey;
							setConflict(false);
						}}
					>
						{t("rolesKeepMine")}
					</Button>
				</div>
			) : null}
			{draft.length === 0 ? <Text className={styles.note}>{t("roleEmpty")}</Text> : null}
			{ordered.map(({ role, index }) => (
				<div
					className={styles.roleRow}
					data-projects-role={role.name}
					data-projects-role-level={role.level}
					key={role.id}
				>
					<div className={styles.roleTop}>
						<Input
							aria-label={t("roleName")}
							className={styles.roleName}
							disabled={!canEdit}
							maxLength={30}
							onChange={(event) => change(index, { name: event.currentTarget.value })}
							placeholder={t("roleName")}
							value={role.name}
						/>
						<select
							aria-label={t("roleLevel")}
							className={styles.roleLevel}
							data-projects-role-level-picker=""
							disabled={!canEdit}
							onChange={(event) => change(index, { level: event.currentTarget.value as Complexity })}
							value={role.level}
						>
							<option value="minimal">{t("roleLevelMinimal")}</option>
							<option value="standard">{t("roleLevelStandard")}</option>
							<option value="high">{t("roleLevelHigh")}</option>
						</select>
						<Tick
							checked={role.isDefault}
							className={styles.tickFix}
							disabled={!canEdit}
							hideLabel
							hint={t("roleDefaultHint")}
							label={t("roleDefault")}
							onChange={(on) => chooseDefault(index, on)}
						/>
						{canEdit ? (
							<>
								<IconButton
									aria-label={t("roleAddLevel")}
									data-projects-role-add-level=""
									density="compact"
									disabled={nextLevelFor(index) === undefined || draft.length >= MODEL_ROLES_KEPT}
									hierarchy="tertiary"
									onClick={() => addLevel(index)}
								>
									<AddIcon />
								</IconButton>
								<IconButton
									aria-label={t("roleRemove")}
									density="compact"
									hierarchy="tertiary"
									onClick={() => setDraft((before) => before.filter((_, at) => at !== index))}
								>
									<DeleteIcon />
								</IconButton>
							</>
						) : null}
					</div>
					<Input
						aria-label={t("roleDescription")}
						disabled={!canEdit}
						maxLength={200}
						onChange={(event) => change(index, { description: event.currentTarget.value })}
						placeholder={t("roleDescription")}
						value={role.description}
					/>
					<div className={styles.roleModel}>
						<ModelPicker
							models={rows}
							onChange={canPick ? (model) => change(index, { model }) : undefined}
							value={role.model}
							variant="field"
						/>
						{canEdit ? (
							<IconButton
								aria-label={t("roleBackupAdd")}
								className={styles.roleBackupAdd}
								data-projects-role-add-backup=""
								density="compact"
								disabled={!canPick || role.fallbacks.length >= ROLE_FALLBACKS_MAX}
								hierarchy="tertiary"
								onClick={() => addBackup(index)}
							>
								<AddIcon />
							</IconButton>
						) : null}
					</div>
					{role.fallbacks.length === 0 ? null : (
						<div className={styles.roleFallbacks} data-projects-role-backups="">
							{role.fallbacks.map((backup, at) => (
								<div className={styles.roleFallback} key={backup.id}>
									<ModelPicker
										models={rows}
										onChange={canPick ? (model) => setBackup(index, at, model) : undefined}
										value={backup.model}
										variant="field"
									/>
									{canEdit ? (
										<>
											<IconButton
												aria-label={t("roleBackupUp")}
												density="compact"
												disabled={at === 0}
												hierarchy="tertiary"
												onClick={() => moveBackup(index, at, -1)}
											>
												<ArrowUpwardIcon />
											</IconButton>
											<IconButton
												aria-label={t("roleBackupDown")}
												density="compact"
												disabled={at === role.fallbacks.length - 1}
												hierarchy="tertiary"
												onClick={() => moveBackup(index, at, 1)}
											>
												<ArrowDownwardIcon />
											</IconButton>
											<IconButton
												aria-label={t("roleBackupRemove")}
												density="compact"
												hierarchy="tertiary"
												onClick={() => dropBackup(index, at)}
											>
												<DeleteIcon />
											</IconButton>
										</>
									) : null}
								</div>
							))}
						</div>
					)}
					<TextArea
						aria-label={t("rolePlaybook")}
						className={styles.rolePlaybook}
						maxLength={ROLE_PROMPT_MAX}
						onChange={(event) => change(index, { prompt: event.currentTarget.value })}
						placeholder={t("rolePlaybookPlaceholder")}
						readOnly={!canEdit}
						rows={2}
						value={role.prompt}
					/>
					<Input
						aria-label={t("roleTools")}
						disabled={!canEdit}
						onChange={(event) => change(index, { tools: event.currentTarget.value })}
						placeholder={t("roleToolsPlaceholder")}
						value={role.tools}
					/>
					<div className={styles.skills} data-projects-role-skills="">
						{role.skills.length === 0 ? null : (
							<ul className={styles.skillChips}>
								{role.skills.map((skill, at) => (
									// biome-ignore lint/suspicious/noArrayIndexKey: duplicate skill names are shown as separate chips in their order.
									<li className={styles.skillChip} data-projects-role-skill={skill} key={`${skill}:${at}`}>
										<span className={styles.skillName}>{skill}</span>
										{canEdit ? (
											<IconButton
												aria-label={t("roleSkillRemove", skill)}
												density="compact"
												hierarchy="tertiary"
												onClick={() => dropSkill(index, at)}
											>
												<CloseIcon />
											</IconButton>
										) : null}
									</li>
								))}
							</ul>
						)}
						{canEdit ? (
							<SkillEntry
								addLabel={t("roleSkillAdd")}
								disabled={role.skills.length >= ROLE_SKILLS_MAX}
								existing={role.skills}
								label={t("roleSkillsEntry", role.skills.length, ROLE_SKILLS_MAX)}
								placeholder={t("roleSkillsPlaceholder")}
								suggestions={skillSuggestions}
								onAdd={(name) => addSkill(index, name)}
							/>
						) : null}
						<Text className={styles.note}>{skillNote ?? t("roleSkillsNote")}</Text>
					</div>
				</div>
			))}
			{canEdit ? (
				<>
					{confirmResetSuggest ? (
						<div className={styles.confirm} data-roles-suggest-confirm="">
							<Text className={styles.note}>{t("roleSuggestReplace")}</Text>
							<Button data-projects-roles-suggest-confirm="" hierarchy="secondary" onClick={stageSuggested}>
								{t("roleSuggestConfirm")}
							</Button>
							<Button hierarchy="tertiary" onClick={() => setConfirmResetSuggest(false)}>
								{t("cancel")}
							</Button>
						</div>
					) : null}
					<Stack align="center" className={styles.actions} direction="row" gap="small">
						<Button
							data-projects-roles-add=""
							disabled={!canPick || draft.length >= MODEL_ROLES_KEPT}
							hierarchy="tertiary"
							onClick={addRole}
						>
							{t("roleAdd")}
						</Button>
						<Button
							data-projects-roles-suggest=""
							disabled={!canSuggest}
							hierarchy="tertiary"
							onClick={() => {
								if (draft.length === 0) stageSuggested();
								else setConfirmResetSuggest(true);
							}}
						>
							{t("roleSuggest")}
						</Button>
						<Button
							data-projects-roles-save=""
							disabled={problem !== undefined || !canSave}
							hierarchy="secondary"
							onClick={save}
							pending={pending}
						>
							{t("roleSave")}
						</Button>
					</Stack>
					{rows !== undefined && rows.length > 0 && suggested.length === 0 ? (
						<Text className={styles.note} data-roles-suggest-none="">
							{t("roleSuggestNone")}
						</Text>
					) : null}
					{problem === undefined || draft.length === 0 ? null : (
						<Text className={styles.problem} data-roles-problem="">
							{problem}
						</Text>
					)}
				</>
			) : (
				<Text className={styles.note} data-projects-roles-readonly="">
					{t("roleReadOnly")}
				</Text>
			)}
			{error === undefined ? null : <ErrorLine text={error} />}
		</div>
	);
}

/** One exact skill name entry: an accessible autocomplete when suggestions are offered, Enter or the add button adds. */
function SkillEntry({
	label,
	placeholder,
	addLabel,
	disabled,
	existing,
	suggestions,
	onAdd,
}: {
	readonly label: string;
	readonly placeholder: string;
	readonly addLabel: string;
	readonly disabled: boolean;
	readonly existing: readonly string[];
	/** Available skills to suggest; omitted: a plain exact-name entry with no autocomplete. */
	readonly suggestions?: readonly SkillSuggestion[];
	readonly onAdd: (name: string) => void;
}) {
	const { t } = useMessages(messages);
	const id = useId();
	const listId = `${id}-skills`;
	const inputRef = useRef<HTMLInputElement>(null);
	const panelRef = useRef<HTMLDivElement>(null);
	const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const pointerInside = useRef(false);
	const [value, setValue] = useState("");
	const [focused, setFocused] = useState(false);
	const [hovered, setHovered] = useState(false);
	const [dismissed, setDismissed] = useState(false);
	const [activeIndex, setActiveIndex] = useState(-1);
	const autocomplete = suggestions !== undefined;

	// Deduplicate the inventory by exact name, then leave out what this role already has.
	const inventory = useMemo(() => {
		if (suggestions === undefined) return [];
		const seen = new Set<string>();
		const out: SkillSuggestion[] = [];
		for (const suggestion of suggestions) {
			const name = suggestion.name.trim();
			if (name === "" || seen.has(name)) continue;
			seen.add(name);
			out.push({ ...suggestion, name });
		}
		return out;
	}, [suggestions]);
	const available = useMemo(() => {
		if (inventory.length === 0) return [];
		const taken = new Set(existing.map((skill) => skill.trim()));
		return inventory.filter((suggestion) => !taken.has(suggestion.name));
	}, [inventory, existing]);

	// Prefix matches come first, then alphabetically: stable, so the first visible match is predictable for Tab.
	const query = value.trim().toLowerCase();
	const matches = useMemo(() => {
		if (available.length === 0) return [];
		const filtered =
			query === ""
				? [...available]
				: available.filter((suggestion) => suggestion.name.toLowerCase().includes(query));
		filtered.sort((a, b) => {
			const an = a.name.toLowerCase();
			const bn = b.name.toLowerCase();
			const ap = query !== "" && an.startsWith(query);
			const bp = query !== "" && bn.startsWith(query);
			if (ap !== bp) return ap ? -1 : 1;
			return an < bn ? -1 : an > bn ? 1 : 0;
		});
		return filtered;
	}, [available, query]);

	const wants = focused || hovered;
	const showList = autocomplete && !disabled && inventory.length > 0 && wants && !dismissed;
	const listboxOpen = showList && matches.length > 0;
	const noMatchOpen = showList && query !== "" && matches.length === 0;
	const popupOpen = listboxOpen || noMatchOpen;
	const active = listboxOpen && activeIndex >= 0 ? matches[activeIndex] : undefined;

	useEffect(() => {
		setActiveIndex((at) => (at >= matches.length ? -1 : at));
	}, [matches.length]);

	// Losing hover alone never clears a keyboard highlight while the field still has focus.
	useEffect(() => {
		if (!focused && !hovered) setActiveIndex(-1);
	}, [focused, hovered]);

	useEffect(
		() => () => {
			if (closeTimer.current !== undefined) clearTimeout(closeTimer.current);
		},
		[],
	);

	// Keep the active option visible inside the capped panel without scrolling the document.
	useLayoutEffect(() => {
		if (!listboxOpen || activeIndex < 0) return;
		const panel = panelRef.current;
		const option = panel?.querySelectorAll<HTMLElement>("[data-projects-role-skill-option]")[activeIndex];
		if (panel === null || panel === undefined || option === undefined) return;
		const panelRect = panel.getBoundingClientRect();
		const optionRect = option.getBoundingClientRect();
		if (optionRect.top < panelRect.top) panel.scrollTop -= panelRect.top - optionRect.top;
		else if (optionRect.bottom > panelRect.bottom) panel.scrollTop += optionRect.bottom - panelRect.bottom;
	}, [listboxOpen, activeIndex]);

	const cancelClose = () => {
		if (closeTimer.current === undefined) return;
		clearTimeout(closeTimer.current);
		closeTimer.current = undefined;
	};
	const enterHover = () => {
		pointerInside.current = true;
		cancelClose();
		if (disabled) return;
		setHovered(true);
	};
	const leaveHover = () => {
		pointerInside.current = false;
		cancelClose();
		closeTimer.current = setTimeout(() => {
			closeTimer.current = undefined;
			setHovered(false);
		}, HOVER_CLOSE_MS);
	};
	const reset = () => {
		cancelClose();
		setActiveIndex(-1);
		setDismissed(false);
	};
	const taken = (name: string) => autocomplete && existing.some((skill) => skill.trim() === name.trim());
	const pick = (raw: string) => {
		if (disabled) return;
		const name = raw.trim();
		if (name === "" || taken(name)) return;
		onAdd(name);
		setValue("");
		reset();
		inputRef.current?.focus();
	};
	const addTyped = () => {
		if (disabled) return;
		const name = value.trim();
		if (name === "" || taken(name)) return;
		onAdd(name);
		setValue("");
		reset();
	};
	const duplicate = value.trim() !== "" && taken(value.trim());

	const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
		if (disabled) return;
		if (event.key === "Escape") {
			if (!popupOpen) return;
			event.preventDefault();
			event.stopPropagation();
			cancelClose();
			setDismissed(true);
			setActiveIndex(-1);
			return;
		}
		if (event.key === "ArrowDown" || event.key === "ArrowUp") {
			if (!autocomplete || matches.length === 0) return;
			event.preventDefault();
			if (!listboxOpen) {
				setDismissed(false);
				setActiveIndex(event.key === "ArrowDown" ? 0 : matches.length - 1);
				return;
			}
			setDismissed(false);
			setActiveIndex((at) => {
				if (event.key === "ArrowDown") return at < 0 || at >= matches.length - 1 ? 0 : at + 1;
				return at <= 0 ? matches.length - 1 : at - 1;
			});
			return;
		}
		if (event.key === "Tab" && !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey && listboxOpen) {
			const first = matches[0]!;
			const raw = value.trim();
			// Complete only when there is something to complete to; the next Tab keeps its normal navigation.
			if (raw !== "" && first.name !== raw && first.name !== value) {
				event.preventDefault();
				setValue(first.name);
				setActiveIndex(-1);
				setDismissed(false);
			}
			return;
		}
		if (event.key !== "Enter") return;
		if (event.nativeEvent.isComposing) return;
		event.preventDefault();
		if (active !== undefined) {
			pick(active.name);
			return;
		}
		addTyped();
	};

	return (
		<div className={styles.skillEntry}>
			<div
				className={styles.skillCombo}
				data-projects-role-skill-field=""
				onPointerEnter={enterHover}
				onPointerLeave={leaveHover}
			>
				<Input
					ref={inputRef}
					aria-activedescendant={listboxOpen && active !== undefined ? `${id}-option-${activeIndex}` : undefined}
					aria-autocomplete={autocomplete ? "list" : undefined}
					aria-controls={listboxOpen ? listId : undefined}
					aria-expanded={autocomplete ? listboxOpen : undefined}
					aria-haspopup={autocomplete ? "listbox" : undefined}
					aria-label={label}
					data-projects-role-skill-entry=""
					disabled={disabled}
					onBlur={() => {
						cancelClose();
						setHovered(pointerInside.current);
						setFocused(false);
						setActiveIndex(-1);
						setDismissed(false);
					}}
					onChange={(event) => {
						setValue(event.currentTarget.value);
						setActiveIndex(-1);
						setDismissed(false);
					}}
					onClick={() => {
						if (!disabled) setDismissed(false);
					}}
					onFocus={() => {
						cancelClose();
						setFocused(true);
						setDismissed(false);
					}}
					onKeyDown={onKeyDown}
					placeholder={placeholder}
					role={autocomplete ? "combobox" : undefined}
					value={value}
				/>
				{popupOpen ? (
					<div className={styles.skillPopup} data-projects-role-skill-suggestions="" onPointerEnter={enterHover}>
						<div className={styles.skillPopupPanel} data-projects-role-skill-panel="" ref={panelRef}>
							{listboxOpen ? (
								<div
									aria-label={t("roleSkillSuggestions")}
									className={styles.skillList}
									id={listId}
									role="listbox"
								>
									{matches.map((suggestion, at) => (
										<button
											aria-selected={activeIndex === at}
											className={styles.skillOption}
											data-active={activeIndex === at ? "" : undefined}
											data-projects-role-skill-option={suggestion.name}
											id={`${id}-option-${at}`}
											key={suggestion.name}
											onClick={() => pick(suggestion.name)}
											onMouseDown={(event) => event.preventDefault()}
											onMouseEnter={() => setActiveIndex(at)}
											role="option"
											tabIndex={-1}
											type="button"
										>
											<span className={styles.skillOptionName}>{suggestion.name}</span>
											{suggestion.description === undefined || suggestion.description === "" ? null : (
												<span className={styles.skillOptionDescription}>{suggestion.description}</span>
											)}
										</button>
									))}
								</div>
							) : (
								<output className={styles.skillNoMatch} data-projects-role-skill-no-match="">
									{t("roleSkillNoMatch")}
								</output>
							)}
						</div>
					</div>
				) : null}
			</div>
			<IconButton
				aria-label={addLabel}
				density="compact"
				disabled={disabled || value.trim() === "" || duplicate}
				hierarchy="tertiary"
				onClick={addTyped}
			>
				<AddIcon />
			</IconButton>
		</div>
	);
}
