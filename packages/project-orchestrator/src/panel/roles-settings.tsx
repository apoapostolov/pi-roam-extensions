// Pi's Project Orchestrator defaults page: the default model roles projects that use Pi defaults follow, edited with
// the shared roles editor under a real `new`-session model offer at the place the page is shown (no session open).

import { Stack } from "@earendil-works/elanor-react";
import {
	RowHeading,
	RowNote,
	type ThingSettingsProps,
	useAction,
	useMessages,
	useWatch,
} from "@earendil-works/pi-roam/v1/web";
import { useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import type { ProjectSettingsKind } from "../../contract.ts";
import { messages } from "../../messages.ts";
import styles from "../shared/projects.module.css";
import { roleLine, suggestedRoles } from "../shared/roles.ts";
import { RolesEditor } from "./roles-editor.tsx";
import { Tick } from "./tick.tsx";

/** Pi's Project Orchestrator settings part: the default model roles and the classifier-routing default for new projects. */
export function RolesSettings({ held, workspace, readOnly }: ThingSettingsProps<typeof ProjectSettingsKind>) {
	const { t } = useMessages(messages);
	const roles = useWatch(held.can.read?.roles);
	const classifierRouting = useWatch(held.can.read?.classifierRouting);
	const models = useSessionModels(workspace, "new");
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	if (roles === undefined || classifierRouting === undefined) return null;
	const automatic = roles.length === 0;
	const autoRoles = automatic && models.kind === "ready" ? suggestedRoles(models.rows) : [];
	return (
		<Stack aria-busy={action.pending} data-projects-general-settings="" gap="xxSmall">
			<RowHeading>{t("roleSettingsHeading")}</RowHeading>
			<RowNote>{t("roleSettingsNote")}</RowNote>
			{automatic ? (
				<div data-projects-auto-roles-note="">
					<RowNote>{t("roleSettingsAuto")}</RowNote>
				</div>
			) : null}
			<RowNote>{t("roleSettingsWarn")}</RowNote>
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
			/>
			<RowHeading>{t("classifierRoutingSettingsHeading")}</RowHeading>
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
