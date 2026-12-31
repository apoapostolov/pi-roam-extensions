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
import { useEffect, useMemo, useRef, useState } from "react";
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
			{healthLine === undefined ? null : (
				<Text className={styles.roleHealth} data-projects-default-health={health.state}>
					{healthLine}
				</Text>
			)}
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
								label={t("roleSkillsEntry", role.skills.length, ROLE_SKILLS_MAX)}
								placeholder={t("roleSkillsPlaceholder")}
								onAdd={(name) => addSkill(index, name)}
							/>
						) : null}
						<Text className={styles.note}>{t("roleSkillsNote")}</Text>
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

/** The name entry for one role's skills: Enter or the add button adds the trimmed name as a chip. */
function SkillEntry({
	label,
	placeholder,
	addLabel,
	disabled,
	onAdd,
}: {
	readonly label: string;
	readonly placeholder: string;
	readonly addLabel: string;
	readonly disabled: boolean;
	readonly onAdd: (name: string) => void;
}) {
	const [value, setValue] = useState("");
	const add = () => {
		if (disabled) return;
		const name = value.trim();
		if (name === "") return;
		onAdd(name);
		setValue("");
	};
	return (
		<div className={styles.skillEntry}>
			<Input
				aria-label={label}
				data-projects-role-skill-entry=""
				disabled={disabled}
				onChange={(event) => setValue(event.currentTarget.value)}
				onKeyDown={(event) => {
					if (event.key !== "Enter") return;
					event.preventDefault();
					add();
				}}
				placeholder={placeholder}
				value={value}
			/>
			<IconButton
				aria-label={addLabel}
				density="compact"
				disabled={disabled || value.trim() === ""}
				hierarchy="tertiary"
				onClick={add}
			>
				<AddIcon />
			</IconButton>
		</div>
	);
}
