// The project's settings: whether threads follow up on their pull requests, whether a classifier picks a thread's
// role on spawn, and the model roles a thread is given on spawn (a role names a kind of work and the model its
// threads run on; its delegation profile adds a playbook, the tools it reaches for and backup models).

import { Button, IconButton, Input, Stack, Text, TextArea } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { AddIcon, DeleteIcon, ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { firstOffered, ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useEffect, useMemo, useState } from "react";
import { type ModelRole, ROLE_FALLBACKS_MAX, ROLE_PROMPT_MAX } from "../../contract.ts";
import { messages } from "../../messages.ts";
import { useProject } from "../shared/project-hold.ts";
import styles from "../shared/projects.module.css";
import { defaultHealth, roleProblem, suggestedRoles } from "../shared/roles.ts";
import { NotProject } from "./not-project.tsx";
import { Tick } from "./tick.tsx";

const READ = [
	"reacts",
	"classifierRouting",
	"unavailableDefault",
	"roles",
	"maxThreads",
	"maxExecuting",
	"admissions",
] as const;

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
	readonly isDefault: boolean;
	/** Its playbook, as typed. */
	readonly prompt: string;
	/** Its tools, comma-separated, as typed: blank is inherit all. */
	readonly tools: string;
	/** Its backup models, in the order they are tried. */
	readonly fallbacks: readonly DraftBackup[];
};

/** The next draft row's key. */
let drafts = 0;

const toDraft = (role: ModelRole, previous?: DraftRole): DraftRole => ({
	id: previous?.id ?? ++drafts,
	name: role.name,
	description: role.description,
	model: role.model,
	isDefault: role.default === true,
	prompt: role.prompt ?? "",
	tools: (role.tools ?? []).join(", "),
	// A re-sync after a save keeps each backup row's key too, so the inputs aren't remounted.
	fallbacks: (role.fallbacks ?? []).map((model, at) => ({ id: previous?.fallbacks[at]?.id ?? ++drafts, model })),
});

/** The tools a role draft names: comma-separated, trimmed, blank ones left out. */
const draftTools = (tools: string): string[] =>
	tools
		.split(",")
		.map((tool) => tool.trim())
		.filter((tool) => tool !== "");

/** The role a draft stands for as saved (its model given, its blank profile parts left out). */
const fromDraft = (role: DraftRole, model: ModelChoice): ModelRole => {
	const prompt = role.prompt.trim();
	const tools = draftTools(role.tools);
	const fallbacks = role.fallbacks.flatMap((one) => (one.model === null ? [] : [one.model]));
	return {
		name: role.name.trim(),
		description: role.description.trim(),
		model,
		...(role.isDefault ? { default: true } : {}),
		...(prompt === "" ? {} : { prompt }),
		...(tools.length === 0 ? {} : { tools }),
		...(fallbacks.length === 0 ? {} : { fallbacks }),
	};
};

export function SettingsView({ session }: { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const project = useProject(session, READ);
	const held = project.kind === "ready" ? project.held : undefined;
	const action = useAction(held);
	const offered = useSessionModels(session, "own");
	const models = offered.kind === "ready" ? offered.rows : undefined;
	const { reacts, classifierRouting, unavailableDefault, roles, maxThreads, maxExecuting, admissions } =
		held?.data ?? {
			reacts: true,
			classifierRouting: false,
			unavailableDefault: "continue" as const,
			roles: [],
			maxThreads: 0,
			maxExecuting: 0,
			admissions: { reservations: [], queue: [] },
		};
	const executingCount = admissions.reservations.filter(
		(one) => one.state === "reserved" || one.state === "attached",
	).length;
	const waitingCount = admissions.queue.filter((one) => one.state === "waiting").length;
	const failedCount = admissions.queue.filter((one) => one.state === "failed").length;
	const [draft, setDraft] = useState<readonly DraftRole[]>(() => roles.map((role) => toDraft(role)));
	// The stored roles as one key: the drafts follow them when they change (a save, another reader). Each row keeps the
	// key it had, so a save re-renders the same inputs in place instead of remounting them (no redraw, no scroll jump).
	const stored = JSON.stringify(roles);
	// biome-ignore lint/correctness/useExhaustiveDependencies: re-sync the drafts only when the stored roles change.
	useEffect(() => setDraft((before) => roles.map((role, at) => toDraft(role, before[at]))), [stored]);
	const suggested = useMemo(() => (models === undefined ? [] : suggestedRoles(models)), [models]);
	// How the stored default role stands against the models the session offers now (unknown inventory: no warning).
	const health = defaultHealth(roles, models);
	const healthLine =
		health.state === "healthy"
			? t("roleHealthHealthy", health.role.name)
			: health.state === "backup"
				? t("roleHealthBackup", health.role.name, health.backup + 1)
				: health.state === "broken"
					? unavailableDefault === "refuse"
						? t("roleHealthBrokenRefuse", health.role.name, health.backups)
						: t("roleHealthBrokenContinue", health.role.name, health.backups)
					: undefined;
	const problem = useMemo(() => {
		if (draft.some((role) => role.model === null)) return t("roleModelNeeded");
		if (draft.some((role) => role.fallbacks.some((one) => one.model === null))) return t("roleBackupNeeded");
		return roleProblem(draft.map((role) => fromDraft(role, role.model!)));
	}, [draft, t]);
	if (project.kind === "none")
		return (
			<div className={styles.context}>
				<NotProject session={session} />
			</div>
		);
	if (project.kind === "failed") return <ErrorLine text={project.error} />;
	if (held === undefined) return null;
	const edit = held.can.edit;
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
				{ id: ++drafts, model: models === undefined ? null : firstOffered(models) },
			].slice(0, ROLE_FALLBACKS_MAX),
		});
	const setBackup = (index: number, at: number, model: ModelChoice) =>
		change(index, {
			fallbacks: draft[index]!.fallbacks.map((one, which) => (which === at ? { ...one, model } : one)),
		});
	const dropBackup = (index: number, at: number) =>
		change(index, { fallbacks: draft[index]!.fallbacks.filter((_, which) => which !== at) });
	const save = () => {
		if (edit === undefined || problem !== undefined) return;
		const clean: ModelRole[] = draft.map((role) => fromDraft(role, role.model!));
		void action.overlap((ctx) => edit.setRoles({ roles: clean }, ctx));
	};
	return (
		<div className={styles.context} data-projects-settings="">
			<div data-projects-reacts="">
				<div className={styles.machineLine}>
					<Tick
						checked={reacts}
						disabled={edit === undefined}
						label={t("reacts")}
						onChange={(on) => {
							if (edit !== undefined) void action.overlap((ctx) => edit.setReacts({ reacts: on }, ctx));
						}}
					/>
				</div>
				<Text className={styles.hint}>{t("reactsHint")}</Text>
			</div>
			<div data-projects-classifier="">
				<div className={styles.machineLine}>
					<Tick
						checked={classifierRouting}
						disabled={edit === undefined}
						label={t("classifierRouting")}
						onChange={(on) => {
							if (edit !== undefined)
								void action.overlap((ctx) => edit.setClassifierRouting({ classifierRouting: on }, ctx));
						}}
					/>
				</div>
				<Text className={styles.hint}>{t("classifierRoutingHint")}</Text>
			</div>
			<div className={styles.roles} data-projects-roles="">
				<Text className={styles.rolesTitle}>{t("modelRoles")}</Text>
				<Text className={styles.hint}>{t("modelRolesHint")}</Text>
				{healthLine === undefined ? null : (
					<Text className={styles.roleHealth} data-projects-default-health={health.state}>
						{healthLine}
					</Text>
				)}
				{draft.length === 0 ? <Text className={styles.hint}>{t("roleEmpty")}</Text> : null}
				{draft.map((role, index) => (
					<div className={styles.roleRow} data-projects-role={role.name} key={role.id}>
						<div className={styles.roleTop}>
							<Input
								aria-label={t("roleName")}
								className={styles.roleName}
								disabled={edit === undefined}
								maxLength={30}
								onChange={(event) => change(index, { name: event.currentTarget.value })}
								placeholder={t("roleName")}
								value={role.name}
							/>
							<Tick
								checked={role.isDefault}
								disabled={edit === undefined}
								hideLabel
								hint={t("roleDefaultHint")}
								label={t("roleDefault")}
								onChange={(on) => chooseDefault(index, on)}
							/>
							<IconButton
								aria-label={t("roleRemove")}
								density="compact"
								disabled={edit === undefined}
								hierarchy="tertiary"
								onClick={() => setDraft((before) => before.filter((_, at) => at !== index))}
							>
								<DeleteIcon />
							</IconButton>
						</div>
						<Input
							aria-label={t("roleDescription")}
							disabled={edit === undefined}
							maxLength={200}
							onChange={(event) => change(index, { description: event.currentTarget.value })}
							placeholder={t("roleDescription")}
							value={role.description}
						/>
						<div className={styles.roleModel}>
							<ModelPicker
								models={models}
								onChange={edit === undefined ? undefined : (model) => change(index, { model })}
								value={role.model}
								variant="field"
							/>
							<IconButton
								aria-label={t("roleBackupAdd")}
								className={styles.roleBackupAdd}
								data-projects-role-add-backup=""
								density="compact"
								disabled={edit === undefined || role.fallbacks.length >= ROLE_FALLBACKS_MAX}
								hierarchy="tertiary"
								onClick={() => addBackup(index)}
							>
								<AddIcon />
							</IconButton>
						</div>
						{role.fallbacks.length === 0 ? null : (
							<div className={styles.roleFallbacks} data-projects-role-backups="">
								{role.fallbacks.map((backup, at) => (
									<div className={styles.roleFallback} key={backup.id}>
										<ModelPicker
											models={models}
											onChange={edit === undefined ? undefined : (model) => setBackup(index, at, model)}
											value={backup.model}
											variant="field"
										/>
										<IconButton
											aria-label={t("roleBackupRemove")}
											density="compact"
											disabled={edit === undefined}
											hierarchy="tertiary"
											onClick={() => dropBackup(index, at)}
										>
											<DeleteIcon />
										</IconButton>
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
							readOnly={edit === undefined}
							rows={2}
							value={role.prompt}
						/>
						<Input
							aria-label={t("roleTools")}
							disabled={edit === undefined}
							onChange={(event) => change(index, { tools: event.currentTarget.value })}
							placeholder={t("roleToolsPlaceholder")}
							value={role.tools}
						/>
					</div>
				))}
				<Stack align="center" className={styles.roleActions} direction="row" gap="small">
					<Button
						disabled={edit === undefined || draft.length >= 12}
						hierarchy="tertiary"
						onClick={() =>
							setDraft((before) => [
								...before,
								{
									id: ++drafts,
									name: "",
									description: "",
									model: models === undefined ? null : firstOffered(models),
									isDefault: false,
									prompt: "",
									tools: "",
									fallbacks: [],
								},
							])
						}
					>
						{t("roleAdd")}
					</Button>
					<Button
						disabled={edit === undefined || suggested.length === 0}
						hierarchy="tertiary"
						onClick={() => setDraft(suggested.map((role) => toDraft(role)))}
					>
						{t("roleSuggest")}
					</Button>
					<Button
						disabled={edit === undefined || problem !== undefined}
						hierarchy="secondary"
						onClick={save}
						pending={action.pending}
					>
						{t("roleSave")}
					</Button>
				</Stack>
				{problem === undefined || draft.length === 0 ? null : <Text className={styles.hint}>{problem}</Text>}
				<div className={styles.unavailableDefault} data-projects-unavailable-default="">
					<div className={styles.machineLine}>
						<Tick
							checked={unavailableDefault === "refuse"}
							disabled={edit === undefined}
							label={t("unavailableDefault")}
							onChange={(on) => {
								if (edit !== undefined)
									void action.overlap((ctx) =>
										edit.setUnavailableDefault({ unavailableDefault: on ? "refuse" : "continue" }, ctx),
									);
							}}
						/>
					</div>
					<Text className={styles.hint}>{t("unavailableDefaultHint")}</Text>
				</div>
			</div>
			<div className={styles.limit} data-projects-limit="">
				<Text className={styles.sectionTitle}>{t("concurrency")}</Text>
				<div className={styles.limitRow}>
					<Text>{t("threadLimit")}</Text>
					<Input
						aria-label={t("threadLimit")}
						className={styles.limitInput}
						data-projects-open-threads=""
						disabled={edit === undefined}
						inputMode="numeric"
						onChange={(event) => {
							if (edit === undefined) return;
							const digits = event.currentTarget.value.replace(/[^0-9]/g, "");
							const value = Math.max(0, Math.min(50, Number(digits) || 0));
							if (value !== maxThreads) void action.overlap((ctx) => edit.setThreadLimit({ limit: value }, ctx));
						}}
						value={String(maxThreads)}
					/>
				</div>
				<Text className={styles.hint}>{t("threadLimitHint")}</Text>
				<div className={styles.limitRow}>
					<Text>{t("executingLimit")}</Text>
					<Input
						aria-label={t("executingLimit")}
						className={styles.limitInput}
						data-projects-executing-threads=""
						disabled={edit === undefined}
						inputMode="numeric"
						onChange={(event) => {
							if (edit === undefined) return;
							const digits = event.currentTarget.value.replace(/[^0-9]/g, "");
							const value = Math.max(0, Math.min(50, Number(digits) || 0));
							if (value !== maxExecuting)
								void action.overlap((ctx) => edit.setExecutingLimit({ limit: value }, ctx));
						}}
						value={String(maxExecuting)}
					/>
				</div>
				<Text className={styles.hint}>{t("executingLimitHint")}</Text>
				<div
					className={styles.limitCounts}
					data-projects-admission-counts={[executingCount, waitingCount, failedCount].join(":")}
				>
					<span data-projects-admission-executing="">{t("admissionExecutingCount", executingCount)}</span>
					<span data-projects-admission-waiting="">{t("admissionWaitingCount", waitingCount)}</span>
					<span data-projects-admission-failed="">{t("admissionFailedCount", failedCount)}</span>
				</div>
				<Text className={styles.hint}>{t("admissionCountsHint")}</Text>
			</div>
			<ErrorLine text={action.error} />
		</div>
	);
}
