// Caretaker's Settings part (the seeded Caretaker configuration thing in Pi, shown in Global Settings → Things): the
// switch that deletes archived sessions automatically (off by default), the dropdown of the age it deletes after (30
// days by default) and the dropdown of which roles Enter and Option/Alt+Enter play in a composer (Pi Roam's own: Enter
// steers, Option/Alt+Enter queues; or swapped: Enter queues, Option/Alt+Enter steers). One column; each control writes
// only its own field, and a reader sees it without an edit control.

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
import { type CaretakerSettingsKind, CLEANUP_DAYS, SEND_KEYS } from "./contract.ts";
import { messages } from "./messages.ts";

/** The plugin's Settings part. */
export function CaretakerSettings({ held, readOnly }: ThingSettingsProps<typeof CaretakerSettingsKind>) {
	const { t } = useMessages(messages);
	const enabled = useWatch(held.can.read?.enabled);
	const days = useWatch(held.can.read?.days);
	const sendKeys = useWatch(held.can.read?.sendKeys);
	const edit = readOnly ? undefined : held.can.edit;
	const toggle = useAction(held);
	const pickDays = useAction(held);
	const pickKeys = useAction(held);
	if (enabled === undefined || days === undefined || sendKeys === undefined) return null;
	const dayOptions = CLEANUP_DAYS.map((value) => ({ value: String(value), label: t("days", value) }));
	const keyOptions = SEND_KEYS.map((value) => ({
		value,
		label: t(value === "swapped" ? "sendKeysSwapped" : "sendKeysDefault"),
	}));
	return (
		<Stack
			aria-busy={toggle.pending || pickDays.pending || pickKeys.pending}
			data-caretaker-settings=""
			gap="xxSmall"
		>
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
						edit === undefined
							? undefined
							: (value) => {
									const picked = CLEANUP_DAYS.find((each) => String(each) === value);
									if (picked === undefined) return;
									void pickDays.run((ctx) => edit.setDays({ days: picked }, ctx));
								}
					}
					options={dayOptions}
					pending={pickDays.pending}
					presentation="dropdown"
					value={String(days)}
				/>
				<PickRow
					data={{ "data-caretaker-send-keys": sendKeys }}
					description={t("sendKeysDescription")}
					label={t("sendKeysLabel")}
					onPick={
						edit === undefined
							? undefined
							: (value) => {
									const picked = SEND_KEYS.find((each) => each === value);
									if (picked === undefined) return;
									void pickKeys.run((ctx) => edit.setSendKeys({ sendKeys: picked }, ctx));
								}
					}
					options={keyOptions}
					pending={pickKeys.pending}
					presentation="dropdown"
					value={sendKeys}
				/>
			</RowList>
			<ErrorLine text={toggle.error ?? pickDays.error ?? pickKeys.error} />
		</Stack>
	);
}
