// The tools kind's Settings part beyond the switches (shown by `switchesPage` as its `more`): the next-steps card's
// settings (`recommended`, `risky`), the reply's Proceed button (`proceed`) and the ask card's (`askOther`,
// `askComments`, `askRephrase`), each a switch row saving one field of the kind's settings value. Read shows them;
// Edit changes them unless the screen writes elsewhere.

import { Stack } from "@earendil-works/elanor-react";
import type { Context, Watchable } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	RowHeading,
	RowList,
	SwitchRow,
	type ThingSettingsProps,
	useAction,
	useMessages,
	useWatch,
} from "@earendil-works/pi-roam/v1/web";
import { ASK_NEXT_SETTING_NAMES, type AskNextSettingName } from "./contract.ts";

/** The five card settings `setSetting` changes; `proceed` has `setProceed`. */
type CardSettingName = Exclude<AskNextSettingName, "proceed">;

import { messages } from "./messages.ts";

/** What this part reads and writes on the kind's thing, as the kind gives them through Read and Edit. */
type SettingsCan = {
	readonly read?: Readonly<Record<AskNextSettingName, Watchable<boolean> | undefined>>;
	readonly edit?: {
		setSetting(args: { readonly name: CardSettingName; readonly on: boolean }, ctx: Context): Promise<unknown>;
		setProceed(args: { readonly on: boolean }, ctx: Context): Promise<boolean>;
	};
};

/** The words a setting row shows: its label and the muted line under it. */
type RowWords =
	| "settingRecommended"
	| "settingRecommendedLine"
	| "settingRisky"
	| "settingRiskyLine"
	| "settingProceed"
	| "settingProceedLine"
	| "settingAskOther"
	| "settingAskOtherLine"
	| "settingAskComments"
	| "settingAskCommentsLine"
	| "settingAskRephrase"
	| "settingAskRephraseLine";

/** A setting the page draws: its field and its words. */
type SettingRow = {
	readonly name: AskNextSettingName;
	readonly label: RowWords;
	readonly line: RowWords;
};

/** The next-steps card's settings, in order. */
const STEPS_ROWS: readonly SettingRow[] = [
	{ name: "recommended", label: "settingRecommended", line: "settingRecommendedLine" },
	{ name: "risky", label: "settingRisky", line: "settingRiskyLine" },
	{ name: "proceed", label: "settingProceed", line: "settingProceedLine" },
];

/** The ask card's settings, in order. */
const ASK_ROWS: readonly SettingRow[] = [
	{ name: "askOther", label: "settingAskOther", line: "settingAskOtherLine" },
	{ name: "askComments", label: "settingAskComments", line: "settingAskCommentsLine" },
	{ name: "askRephrase", label: "settingAskRephrase", line: "settingAskRephraseLine" },
];

/** The settings part: the card settings after the two switches, each row saving on its own. */
export function AskNextToolsSettings({ held, readOnly }: ThingSettingsProps) {
	const { t } = useMessages(messages);
	const can = held.can as SettingsCan;
	const recommended = useWatch(can.read?.recommended);
	const risky = useWatch(can.read?.risky);
	const askOther = useWatch(can.read?.askOther);
	const askComments = useWatch(can.read?.askComments);
	const askRephrase = useWatch(can.read?.askRephrase);
	const proceed = useWatch(can.read?.proceed);
	const action = useAction(held);
	const edit = readOnly ? undefined : can.edit;
	const values: Readonly<Record<AskNextSettingName, boolean | undefined>> = {
		recommended,
		risky,
		askOther,
		askComments,
		askRephrase,
		proceed,
	};
	if (ASK_NEXT_SETTING_NAMES.some((name) => values[name] === undefined)) return null;
	const row = ({ name, label, line }: SettingRow) => (
		<SwitchRow
			key={name}
			checked={values[name] === true}
			data={{ "data-ask-next-setting": name }}
			description={t(line)}
			disabled={action.pending}
			label={t(label)}
			onChange={
				edit === undefined
					? undefined
					: (on) =>
							void action.run((ctx) =>
								name === "proceed" ? edit.setProceed({ on }, ctx) : edit.setSetting({ name, on }, ctx),
							)
			}
		/>
	);
	return (
		<Stack align="stretch" gap="xxSmall" data-ask-next-settings="">
			<RowHeading>{t("settingsHeadSteps")}</RowHeading>
			<RowList data={{ "data-ask-next-settings-group": "steps" }}>{STEPS_ROWS.map(row)}</RowList>
			<RowHeading>{t("settingsHeadAsk")}</RowHeading>
			<RowList data={{ "data-ask-next-settings-group": "ask" }}>{ASK_ROWS.map(row)}</RowList>
			<ErrorLine text={action.error} />
		</Stack>
	);
}
