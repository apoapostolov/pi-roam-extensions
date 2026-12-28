// The plugin's general Settings part: Markdown management, off by default. One column, desktop and phone alike; the
// switch writes only that field, and a reader sees it without an edit control.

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
	const markdown = useWatch(held.can.read?.markdown);
	const edit = readOnly ? undefined : held.can.edit;
	const toggle = useAction(held);
	if (markdown === undefined) return null;
	return (
		<Stack aria-busy={toggle.pending} data-todo-settings="" gap="xxSmall">
			<RowNote>{t("settingsNote")}</RowNote>
			<RowList>
				<SwitchRow
					checked={markdown}
					data={{ "data-todo-markdown": "" }}
					description={t("markdownDescription")}
					label={t("markdownLabel")}
					onChange={
						edit === undefined || toggle.pending
							? undefined
							: (on) => {
									void toggle.run((ctx) => edit.setMarkdown({ enabled: on }, ctx));
								}
					}
				/>
			</RowList>
			{toggle.error === undefined ? null : <ErrorLine text={toggle.error} />}
		</Stack>
	);
}
