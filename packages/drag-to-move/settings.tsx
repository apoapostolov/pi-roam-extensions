// Drag to Move's Settings part (the seeded Drag to Move configuration thing in Pi, shown in Global Settings → Things):
// the switch that moves without the what-if confirmation (off by default). One column; a reader sees it without an
// edit control.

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
import type { DragToMoveSettingsKind } from "./contract.ts";
import { messages } from "./messages.ts";

/** The plugin's Settings part. */
export function DragToMoveSettings({ held, readOnly }: ThingSettingsProps<typeof DragToMoveSettingsKind>) {
	const { t } = useMessages(messages);
	const skipConfirm = useWatch(held.can.read?.skipConfirm);
	const edit = readOnly ? undefined : held.can.edit;
	const toggle = useAction(held);
	if (skipConfirm === undefined) return null;
	return (
		<Stack aria-busy={toggle.pending} data-drag-to-move-settings="" gap="xxSmall">
			<RowNote>{t("settingsNote")}</RowNote>
			<RowList>
				<SwitchRow
					checked={skipConfirm}
					data={{ "data-drag-to-move-skip-confirm": "" }}
					description={t("skipConfirmDescription")}
					disabled={toggle.pending}
					label={t("skipConfirmLabel")}
					onChange={
						edit === undefined || toggle.pending
							? undefined
							: (on) => {
									void toggle.run((ctx) => edit.setSkipConfirm({ skipConfirm: on }, ctx));
								}
					}
				/>
			</RowList>
			<ErrorLine text={toggle.error} />
		</Stack>
	);
}
