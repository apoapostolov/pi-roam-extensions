// The plugin's Settings part: how many hours of runs the line under each routine lists (48 by default). One column,
// desktop and phone alike; each change writes only its own field.

import { Button, Stack } from "@earendil-works/elanor-react";
import {
	ErrorLine,
	InputRow,
	RowList,
	RowNote,
	type ThingSettingsProps,
	useAction,
	useMessages,
	useWatch,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { DEFAULT_RUNS_HOURS, type RoutinesSettingsKind, RUNS_HOURS_MAX, RUNS_HOURS_MIN } from "./contract.ts";
import { messages } from "./messages.ts";

/** A whole number of hours within the range, or undefined. */
export function parseRunsHours(text: string): number | undefined {
	const trimmed = text.trim();
	if (!/^\d+$/.test(trimmed)) return undefined;
	const hours = Number(trimmed);
	return hours >= RUNS_HOURS_MIN && hours <= RUNS_HOURS_MAX ? hours : undefined;
}

/** The plugin's Settings part. */
export function RoutinesSettings({ held, readOnly }: ThingSettingsProps<typeof RoutinesSettingsKind>) {
	const { t } = useMessages(messages);
	const hours = useWatch(held.can.read?.runsHours);
	const edit = readOnly ? undefined : held.can.edit;
	const save = useAction(held);
	const [draft, setDraft] = useState<string | undefined>(undefined);
	if (hours === undefined) return null;
	const shown = draft ?? String(hours);
	const parsed = parseRunsHours(shown);
	const dirty = draft !== undefined && shown.trim() !== String(hours);
	const commit = () => {
		if (edit === undefined || parsed === undefined) return;
		void save
			.run((ctx) => edit.setRunsHours({ hours: parsed }, ctx))
			.then((result) => {
				if (result.kind === "done") setDraft(undefined);
			});
	};
	return (
		<Stack aria-busy={save.pending} data-routines-settings="" gap="xxSmall">
			<RowNote>{t("settingsNote")}</RowNote>
			<RowList>
				{edit === undefined ? (
					<ValueRow
						data={{ "data-routines-runs-hours": "" }}
						description={t("runsHoursDescription")}
						label={t("runsHoursLabel")}
						value={t("hours", hours)}
					/>
				) : (
					<InputRow
						data={{ "data-routines-runs-hours": "" }}
						description={t("runsHoursDescription")}
						end={
							dirty ? (
								<Button
									data-routines-save=""
									disabled={parsed === undefined}
									hierarchy="secondary"
									onClick={commit}
									pending={save.pending}
								>
									{t("saveValue")}
								</Button>
							) : undefined
						}
						label={t("runsHoursLabel")}
						onChange={setDraft}
						onSubmit={commit}
						placeholder={String(DEFAULT_RUNS_HOURS)}
						value={shown}
					/>
				)}
			</RowList>
			<ErrorLine text={dirty && parsed === undefined ? t("runsHoursInvalid") : save.error} />
		</Stack>
	);
}
