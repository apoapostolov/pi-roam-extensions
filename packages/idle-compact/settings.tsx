// The plugin's Settings part: automatic idle compaction on/off and the percentage of the model's context window at
// which it runs (default 60%). One column, desktop and phone alike; each change writes only its own field.

import { Button, Stack } from "@earendil-works/elanor-react";
import {
	ErrorLine,
	InputRow,
	RowList,
	RowNote,
	SwitchRow,
	type ThingSettingsProps,
	useAction,
	useMessages,
	useWatch,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { DEFAULT_AUTO_COMPACT_PERCENT, type IdleSettingsKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { parseAutoCompactPercent } from "./ui-status.ts";

/** The plugin's Settings part. */
export function IdleCompactSettings({ held, readOnly }: ThingSettingsProps<typeof IdleSettingsKind>) {
	const { t } = useMessages(messages);
	const enabled = useWatch(held.can.read?.enabled);
	const percent = useWatch(held.can.read?.autoCompactPercent);
	const edit = readOnly ? undefined : held.can.edit;
	const toggle = useAction(held);
	const save = useAction(held);
	const [draft, setDraft] = useState<string | undefined>(undefined);
	if (enabled === undefined || percent === undefined) return null;
	const shown = draft ?? String(percent);
	const parsed = parseAutoCompactPercent(shown);
	const dirty = draft !== undefined && shown.trim() !== String(percent);
	const commit = () => {
		if (edit === undefined || parsed === undefined) return;
		void save
			.run((ctx) => edit.setAutoCompactPercent({ percent: parsed }, ctx))
			.then((result) => {
				if (result.kind === "done") setDraft(undefined);
			});
	};
	return (
		<Stack aria-busy={toggle.pending || save.pending} data-idle-compact-settings="" gap="xxSmall">
			<RowNote>{t("settingsNote")}</RowNote>
			<RowList>
				<SwitchRow
					checked={enabled}
					data={{ "data-idle-compact-enabled": "" }}
					description={t("autoCompactDescription")}
					label={t("autoCompactLabel")}
					onChange={
						edit === undefined || toggle.pending
							? undefined
							: (on) => {
									void toggle.run((ctx) => edit.setEnabled({ enabled: on }, ctx));
								}
					}
				/>
				{toggle.error === undefined ? null : (
					<li>
						<ErrorLine text={toggle.error} />
					</li>
				)}
				{edit === undefined ? (
					<ValueRow
						data={{ "data-idle-compact-percent": "" }}
						description={t("thresholdDescription")}
						label={t("thresholdLabel")}
						value={`${percent}%`}
					/>
				) : (
					<InputRow
						data={{ "data-idle-compact-percent": "" }}
						description={t("thresholdDescription")}
						end={
							dirty ? (
								<Button
									data-idle-compact-save=""
									disabled={parsed === undefined}
									hierarchy="secondary"
									onClick={commit}
									pending={save.pending}
								>
									{t("save")}
								</Button>
							) : undefined
						}
						label={t("thresholdLabel")}
						onChange={setDraft}
						onSubmit={commit}
						placeholder={String(DEFAULT_AUTO_COMPACT_PERCENT)}
						value={shown}
					/>
				)}
			</RowList>
			<ErrorLine text={dirty && parsed === undefined ? t("thresholdInvalid") : save.error} />
		</Stack>
	);
}
