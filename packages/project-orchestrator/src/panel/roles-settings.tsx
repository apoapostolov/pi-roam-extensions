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
import { RolesEditor } from "./roles-editor.tsx";

/** Pi's Project Orchestrator settings part: the default model roles. */
export function RolesSettings({ held, workspace, readOnly }: ThingSettingsProps<typeof ProjectSettingsKind>) {
	const { t } = useMessages(messages);
	const roles = useWatch(held.can.read?.roles);
	const models = useSessionModels(workspace, "new");
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	if (roles === undefined) return null;
	return (
		<Stack aria-busy={action.pending} data-projects-general-settings="" gap="xxSmall">
			<RowHeading>{t("roleSettingsHeading")}</RowHeading>
			<RowNote>{t("roleSettingsNote")}</RowNote>
			<RowNote>{t("roleSettingsWarn")}</RowNote>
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
		</Stack>
	);
}
