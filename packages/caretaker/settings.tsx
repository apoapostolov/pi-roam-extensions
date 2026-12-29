// Caretaker's Settings part (the seeded Caretaker configuration thing in Pi, shown in Global Settings → Things): the
// switch that deletes archived sessions automatically (off by default) and the dropdown of the age it deletes after
// (30 days by default). One column; each control writes only its own field, and a reader sees it without an edit
// control.

import { Stack } from "@earendil-works/elanor-react";
import {
	ErrorLine,
	PickRow,
	RowList,
	RowNote,
	SwitchRow,
	type ThingSettingsProps,
	useAction,
	useMessages,
	useWatch,
} from "@earendil-works/pi-roam/v1/web";
import { type CaretakerSettingsKind, CLEANUP_DAYS } from "./contract.ts";
import { messages } from "./messages.ts";

/** The plugin's Settings part. */
export function CaretakerSettings({ held, readOnly }: ThingSettingsProps<typeof CaretakerSettingsKind>) {
	const { t } = useMessages(messages);
	const enabled = useWatch(held.can.read?.enabled);
	const days = useWatch(held.can.read?.days);
	const edit = readOnly ? undefined : held.can.edit;
	const toggle = useAction(held);
	const pick = useAction(held);
	if (enabled === undefined || days === undefined) return null;
	const options = CLEANUP_DAYS.map((value) => ({ value: String(value), label: t("days", value) }));
	return (
		<Stack aria-busy={toggle.pending || pick.pending} data-caretaker-settings="" gap="xxSmall">
			<RowNote>{t("settingsNote")}</RowNote>
			<RowList>
				<SwitchRow
					checked={enabled}
					data={{ "data-caretaker-cleanup": "" }}
					description={t("cleanupDescription")}
					disabled={toggle.pending}
					label={t("cleanupLabel")}
					onChange={
						edit === undefined || toggle.pending
							? undefined
							: (on) => {
									void toggle.run((ctx) => edit.setEnabled({ enabled: on }, ctx));
								}
					}
				/>
				<PickRow
					data={{ "data-caretaker-days": String(days) }}
					description={t("daysDescription")}
					label={t("daysLabel")}
					onPick={
						edit === undefined || pick.pending
							? undefined
							: (value) => {
									const picked = CLEANUP_DAYS.find((each) => String(each) === value);
									if (picked === undefined) return;
									void pick.run((ctx) => edit.setDays({ days: picked }, ctx));
								}
					}
					options={options}
					presentation="dropdown"
					value={String(days)}
				/>
			</RowList>
			<ErrorLine text={toggle.error ?? pick.error} />
		</Stack>
	);
}
