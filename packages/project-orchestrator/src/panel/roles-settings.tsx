// Pi's Project Orchestrator defaults page: the default model roles projects that use Pi defaults follow, edited with
// the shared roles editor under a real `new`-session model offer at the place the page is shown (no session open).

import { Heading, Stack } from "@earendil-works/elanor-react";
import { idOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { SkillsKind } from "@earendil-works/pi-roam/v1/prompt";
import {
	inEffectOf,
	RowNote,
	type ThingSettingsProps,
	useAction,
	useHeld,
	useMessages,
	useThing,
	useThings,
	useWatch,
} from "@earendil-works/pi-roam/v1/web";
import { useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import { useMemo } from "react";
import type { ProjectSettingsKind } from "../../contract.ts";
import { messages } from "../../messages.ts";
import styles from "../shared/projects.module.css";
import { SkillsList } from "../shared/prompt-skills-contract.ts";
import { roleLine, suggestedRoles } from "../shared/roles.ts";
import { RolesEditor, type SkillSuggestion } from "./roles-editor.tsx";
import { Tick } from "./tick.tsx";

/** The new-session location at a place: the machine and folder a session made here would work at now. */
type NewSessionAt = { readonly machine: MachineId; readonly folder: string };

/** Where new sessions at `workspace` start, as Pi's own skills settings resolves it (nearest defaults, else home). */
function useNewSessionAt(workspace: WorkspaceId): NewSessionAt | undefined {
	const nearest = useNearestDefaults(workspace);
	const devices = useThings(workspace, { kind: ThisDevice });
	const home = useMemo((): NewSessionAt | undefined => {
		if (devices.kind !== "ready") return undefined;
		const machine = devices.rows[0]?.thing as MachineId | undefined;
		return machine === undefined ? undefined : { machine, folder: "" };
	}, [devices]);
	return useMemo(() => {
		if (nearest.kind !== "ready") return undefined;
		const choice = nearest.defaults?.location;
		if (choice === undefined || choice === null) return home;
		if (choice.kind === "folder")
			return { machine: choice.location.machine as MachineId, folder: choice.location.folder };
		return { machine: choice.machine, folder: "" };
	}, [nearest, home]);
}

/** The skills switches in effect at `workspace` as the reader sees them; undefined while unknown or absent. */
function useSkillVisibility(workspace: WorkspaceId): { readonly user: boolean; readonly project: boolean } | undefined {
	const list = useThings(workspace, { kind: SkillsKind });
	const row = list.kind === "ready" ? inEffectOf(list.rows, SkillsKind.name) : undefined;
	const thing = row === undefined ? undefined : idOf(SkillsKind, row);
	const hold = useThing(SkillsKind, workspace, thing, SKILL_SWITCHES);
	return useMemo(() => {
		if (row === undefined || hold.kind !== "ready") return undefined;
		const { user, project } = hold.held.data;
		return user === undefined || project === undefined ? undefined : { user, project };
	}, [row, hold]);
}

const SKILL_SWITCHES = ["user", "project"] as const;
const LOOKED = ["looked"] as const;
const NO_SUGGESTIONS: readonly SkillSuggestion[] = [];

/**
 * Pi's visible skills for new sessions at `workspace`: the list Pi Prompt finds at the new-session location, kept by
 * the switches of the skills thing in effect there (so skills hidden in Pi Settings never show as suggestions).
 */
function useSkillSuggestions(workspace: WorkspaceId): readonly SkillSuggestion[] {
	const at = useNewSessionAt(workspace);
	const switches = useSkillVisibility(workspace);
	const params = useMemo(
		() =>
			at === undefined || switches === undefined ? undefined : { workspace, machine: at.machine, folder: at.folder },
		[workspace, at, switches],
	);
	const hold = useHeld(SkillsList, params, LOOKED);
	return useMemo((): readonly SkillSuggestion[] => {
		if (switches === undefined || hold.kind !== "ready") return NO_SUGGESTIONS;
		const looked = hold.held.data.looked;
		if (looked.kind !== "found") return NO_SUGGESTIONS;
		const seen = new Set<string>();
		const out: SkillSuggestion[] = [];
		for (const skill of looked.skills) {
			if (!switches[skill.source]) continue;
			const name = skill.name.trim();
			if (name === "" || seen.has(name)) continue;
			seen.add(name);
			out.push({ name, description: skill.description });
		}
		return out.length === 0 ? NO_SUGGESTIONS : out;
	}, [switches, hold]);
}

/** Pi's Project Orchestrator settings part: the default model roles and the classifier-routing default for new projects. */
export function RolesSettings({ held, workspace, readOnly }: ThingSettingsProps<typeof ProjectSettingsKind>) {
	const { t } = useMessages(messages);
	const roles = useWatch(held.can.read?.roles);
	const classifierRouting = useWatch(held.can.read?.classifierRouting);
	const models = useSessionModels(workspace, "new");
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	const skillSuggestions = useSkillSuggestions(workspace);
	if (roles === undefined || classifierRouting === undefined) return null;
	const automatic = roles.length === 0;
	const autoRoles = automatic && models.kind === "ready" ? suggestedRoles(models.rows) : [];
	return (
		<Stack
			aria-busy={action.pending}
			className={styles.rolesSettings}
			data-projects-general-settings=""
			gap="xxSmall"
		>
			<Heading className={styles.rolesSettingsHeading} level={2} size={5}>
				{t("roleSettingsHeading")}
			</Heading>
			<RowNote>{t("roleSettingsNote")}</RowNote>
			{automatic ? (
				<div data-projects-auto-roles-note="">
					<RowNote>{t("roleSettingsAuto")}</RowNote>
				</div>
			) : null}
			{automatic ? (
				<div
					data-projects-auto-roles-preview={
						models.kind === "ready" ? (autoRoles.length === 0 ? "empty" : "ready") : models.kind
					}
				>
					{models.kind === "loading" ? (
						<RowNote>{t("rolesAutoModelsLoading")}</RowNote>
					) : models.kind === "failed" ? (
						<RowNote>{t("rolesAutoModelsFailed", models.error)}</RowNote>
					) : models.kind === "unavailable" ? (
						<RowNote>{t("rolesAutoModelsUnavailable", models.why)}</RowNote>
					) : autoRoles.length === 0 ? (
						<RowNote>{t("rolesAutoNone")}</RowNote>
					) : (
						<>
							<RowNote>{t("rolesAutoPreviewLabel")}</RowNote>
							<ul className={styles.rolePreview}>
								{autoRoles.map((role) => (
									<li className={styles.rolePreviewRow} key={`${role.name}:${role.level ?? "standard"}`}>
										{roleLine(role)}
									</li>
								))}
							</ul>
						</>
					)}
				</div>
			) : null}
			<RolesEditor
				canEdit={edit !== undefined}
				error={action.error}
				models={models}
				onSave={(next) => {
					if (edit !== undefined) void action.run((ctx) => edit.setRoles({ roles: [...next] }, ctx));
				}}
				pending={action.pending}
				roles={roles}
				showDefaultHealth={false}
				skillNote={t("roleSkillsNoteShort")}
				skillSuggestions={skillSuggestions}
			/>
			<Heading className={styles.rolesSettingsHeading} level={2} size={5}>
				{t("classifierRoutingSettingsHeading")}
			</Heading>
			<div className={styles.machineLine}>
				<Tick
					checked={classifierRouting}
					disabled={edit === undefined}
					label={t("classifierRoutingSettings")}
					onChange={(on) => {
						if (edit !== undefined)
							void action.run((ctx) => edit.setClassifierRouting({ classifierRouting: on }, ctx));
					}}
				/>
			</div>
			<RowNote>{t("classifierRoutingSettingsHint")}</RowNote>
		</Stack>
	);
}
