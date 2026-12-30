// The Hemmingway settings face: whether the rewrite tool may spend with Hemmingway AI, the API key (typed once, kept
// in Pi's vault, shown back only as its last four characters), the model and thinking level rewriting uses, and what
// rewriting has spent. People only: the kind's ticks grant nothing to an agent.

import { Button, ButtonLink, Stack } from "@earendil-works/elanor-react";
import {
	ActionRow,
	CheckIcon,
	CheckRow,
	ChoiceRow,
	ErrorLine,
	InputRow,
	RowHeading,
	RowList,
	RowNote,
	type ThingSettingsProps,
	useAction,
	useMessages,
	useWatch,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useState } from "react";
import type { HemmingwaySettingsKind } from "./contract.ts";
import { HEMMINGWAY_PORTAL_URL } from "./hemmingway.ts";
import { messages } from "./messages.ts";

/** The thinking levels, in the order the face lists them, with their labels. */
const THINKING = [
	{ value: "off", label: "hemmingwayThinkingOff" },
	{ value: "low", label: "hemmingwayThinkingLow" },
	{ value: "medium", label: "hemmingwayThinkingMedium" },
	{ value: "xhigh", label: "hemmingwayThinkingXhigh" },
] as const;

/** A dollar amount as the face shows it: cents for anything a person spends, six places for fractions of a cent. */
export function money(usd: number): string {
	if (usd === 0) return "$0.00";
	return usd < 0.01 ? `$${usd.toFixed(6)}` : `$${usd.toFixed(4)}`;
}

/** The Hemmingway settings face. */
export function HemmingwaySettings({ held, readOnly }: ThingSettingsProps<typeof HemmingwaySettingsKind>) {
	const { t } = useMessages(messages);
	const enabled = useWatch(held.can.read?.enabled);
	const keySet = useWatch(held.can.read?.keySet);
	const keyHint = useWatch(held.can.read?.keyHint);
	const model = useWatch(held.can.read?.model);
	const thinking = useWatch(held.can.read?.thinking);
	const models = useWatch(held.can.read?.models);
	const spend24h = useWatch(held.can.read?.spend24h);
	const spend30d = useWatch(held.can.read?.spend30d);
	const rewrites24h = useWatch(held.can.read?.rewrites24h);
	const edit = readOnly ? undefined : held.can.edit;
	const save = useAction(held);
	const [keyDraft, setKeyDraft] = useState<string | undefined>(undefined);
	// A key saved before the list was fetched (or a fetch that failed) lists the models once when the face opens.
	const triedAutoList = useRef(false);
	useEffect(() => {
		if (edit === undefined || triedAutoList.current || keySet !== true || models === undefined) return;
		if (models.length > 0 || save.pending) return;
		triedAutoList.current = true;
		void save.run((ctx) => edit.refreshModels({}, ctx));
	}, [edit, keySet, models, save]);
	if (
		enabled === undefined ||
		keySet === undefined ||
		keyHint === undefined ||
		model === undefined ||
		thinking === undefined ||
		models === undefined ||
		spend24h === undefined ||
		spend30d === undefined ||
		rewrites24h === undefined
	) {
		return null;
	}
	const typedKey = keyDraft ?? "";
	const keyDirty = keyDraft !== undefined && typedKey.trim() !== "";
	const commitKey = () => {
		if (edit === undefined || typedKey.trim() === "") return;
		void save
			.run((ctx) => edit.setKey({ key: typedKey.trim() }, ctx))
			.then((result) => {
				if (result.kind === "done") setKeyDraft("");
			});
	};
	const removeKey = () => {
		if (edit === undefined) return;
		void save.run((ctx) => edit.removeKey({}, ctx));
	};
	const refreshModels = () => {
		if (edit === undefined) return;
		void save.run((ctx) => edit.refreshModels({}, ctx));
	};
	return (
		<Stack aria-busy={save.pending} data-hemmingway-settings="" gap="xxSmall">
			<RowNote>{t("hemmingwayNote")}</RowNote>
			<RowList>
				<CheckRow
					checked={enabled}
					data={{ "data-hemmingway-enabled": "" }}
					description={t("hemmingwayEnabledDescription")}
					label={t("hemmingwayEnabledLabel")}
					onChange={
						edit === undefined
							? undefined
							: (on) => {
									void save.run((ctx) => edit.setEnabled({ on }, ctx));
								}
					}
				/>
			</RowList>
			<RowList>
				{edit === undefined ? (
					<ValueRow
						data={{ "data-hemmingway-key": "" }}
						description={t("hemmingwayKeyDescription")}
						label={t("hemmingwayKeyLabel")}
						value={keySet ? t("hemmingwayKeySet", keyHint) : t("hemmingwayKeyNone")}
					/>
				) : keySet ? (
					<ValueRow
						data={{ "data-hemmingway-key": "" }}
						description={t("hemmingwayKeyDescription")}
						label={t("hemmingwayKeyLabel")}
						value={t("hemmingwayKeySet", keyHint)}
					/>
				) : (
					<InputRow
						data={{ "data-hemmingway-key": "" }}
						description={t("hemmingwayKeyDescription")}
						end={
							keyDirty ? (
								<Button
									data-hemmingway-save-key=""
									hierarchy="secondary"
									onClick={commitKey}
									pending={save.pending}
								>
									{t("saveValue")}
								</Button>
							) : undefined
						}
						label={t("hemmingwayKeyLabel")}
						onChange={setKeyDraft}
						onSubmit={commitKey}
						placeholder={t("hemmingwayKeyPlaceholder")}
						secret
						value={typedKey}
					/>
				)}
			</RowList>
			{edit !== undefined && keySet ? (
				<RowList>
					<ActionRow
						danger
						data={{ "data-hemmingway-remove": "" }}
						label={t("hemmingwayKeyRemove")}
						onChoose={removeKey}
					/>
				</RowList>
			) : null}

			<RowHeading>{t("hemmingwayModelLabel")}</RowHeading>
			<RowNote>{t("hemmingwayModelDescription")}</RowNote>
			{models.length === 0 ? (
				<RowNote>{t("hemmingwayModelsEmpty")}</RowNote>
			) : (
				<RowList>
					{models.map((id) => (
						<ChoiceRow
							current={model === id}
							data={{ "data-hemmingway-model": id }}
							disabled={edit === undefined || save.pending}
							end={model === id ? <CheckIcon /> : undefined}
							Icon={undefined}
							key={id}
							name={id}
							onChoose={() => {
								if (edit === undefined || model === id) return;
								void save.run((ctx) => edit.setModel({ model: id }, ctx));
							}}
						/>
					))}
				</RowList>
			)}
			{edit === undefined ? null : (
				<RowList>
					<ActionRow
						data={{ "data-hemmingway-refresh": "" }}
						label={t("hemmingwayRefreshModels")}
						onChoose={refreshModels}
					/>
				</RowList>
			)}

			<RowHeading>{t("hemmingwayThinkingLabel")}</RowHeading>
			<RowNote>{t("hemmingwayThinkingDescription")}</RowNote>
			<RowList>
				{THINKING.map(({ value, label }) => (
					<ChoiceRow
						current={thinking === value}
						data={{ "data-hemmingway-thinking": value }}
						disabled={edit === undefined || save.pending}
						end={thinking === value ? <CheckIcon /> : undefined}
						Icon={undefined}
						key={value}
						name={t(label)}
						onChoose={() => {
							if (edit === undefined || thinking === value) return;
							void save.run((ctx) => edit.setThinking({ thinking: value }, ctx));
						}}
					/>
				))}
			</RowList>

			<RowHeading>{t("hemmingwaySpentLabel")}</RowHeading>
			<RowList>
				<ValueRow
					data={{ "data-hemmingway-spend24": "" }}
					label={t("hemmingwaySpentLabel")}
					value={rewrites24h === 0 ? t("hemmingwaySpentNone") : t("hemmingwaySpent", money(spend24h), rewrites24h)}
				/>
				<ValueRow
					data={{ "data-hemmingway-spend30": "" }}
					label={t("hemmingwaySpent30Label")}
					value={money(spend30d)}
				/>
				<ValueRow
					control={
						<ButtonLink
							density="compact"
							href={HEMMINGWAY_PORTAL_URL}
							hierarchy="secondary"
							rel="noreferrer"
							target="_blank"
						>
							{t("hemmingwayPortal")}
						</ButtonLink>
					}
					data={{ "data-hemmingway-credit": "" }}
					description={t("hemmingwayCreditDescription")}
					label={t("hemmingwayCreditLabel")}
				/>
			</RowList>
			<ErrorLine text={save.error} />
		</Stack>
	);
}
