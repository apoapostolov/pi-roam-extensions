// The plugin's general Settings part: Row actions on by default, Markdown and Project Management off by default. One
// column, desktop and phone alike; each switch writes only that field, and a reader sees it without an edit control.

import { Stack } from "@earendil-works/elanor-react";
import {
	ErrorLine,
	RowList,
	RowNote,
	SwitchRow,
	type ThingSettingsProps,
	useAction,
	useMessages,
	useWatch,
} from "@earendil-works/pi-roam/v1/web";
import type { TodoSettingsKind } from "./contract.ts";
import { messages } from "./messages.ts";

/** The plugin's general Settings part. */
export function TodoSettings({ held, readOnly }: ThingSettingsProps<typeof TodoSettingsKind>) {
	const { t } = useMessages(messages);
	const rowActions = useWatch(held.can.read?.rowActions);
	const markdown = useWatch(held.can.read?.markdown);
	const projectManagement = useWatch(held.can.read?.projectManagement);
	const edit = readOnly ? undefined : held.can.edit;
	const toggle = useAction(held);
	if (rowActions === undefined || markdown === undefined || projectManagement === undefined) return null;
	return (
		<Stack aria-busy={toggle.pending} data-todo-settings="" gap="xxSmall">
			<RowNote>{t("settingsNote")}</RowNote>
			<RowList>
				<SwitchRow
					checked={rowActions}
					data={{ "data-todo-row-actions": "" }}
					description={t("rowActionsDescription")}
					disabled={toggle.pending}
					label={t("rowActionsLabel")}
					onChange={
						edit === undefined || toggle.pending
							? undefined
							: (on) => {
									void toggle.run((ctx) => edit.setRowActions({ enabled: on }, ctx));
								}
					}
				/>
				<SwitchRow
					checked={markdown}
					data={{ "data-todo-markdown": "" }}
					description={t("markdownDescription")}
					disabled={toggle.pending}
					label={t("markdownLabel")}
					onChange={
						edit === undefined || toggle.pending
							? undefined
							: (on) => {
									void toggle.run((ctx) => edit.setMarkdown({ enabled: on }, ctx));
								}
					}
				/>
				<SwitchRow
					checked={projectManagement}
					data={{ "data-todo-project-management": "" }}
					description={t("projectManagementDescription")}
					disabled={toggle.pending}
					label={t("projectManagementLabel")}
					onChange={
						edit === undefined || toggle.pending
							? undefined
							: (on) => {
									void toggle.run((ctx) => edit.setProjectManagement({ enabled: on }, ctx));
								}
					}
				/>
			</RowList>
			{toggle.error === undefined ? null : <ErrorLine text={toggle.error} />}
		</Stack>
	);
}
