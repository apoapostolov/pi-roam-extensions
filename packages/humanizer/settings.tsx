// The plugin's Settings part: the register the checks read prose in, whether every prose em dash is flagged, and the
// owner's own words to watch for. One column, desktop and phone alike; each change writes only its own field.

import { Button, Stack } from "@earendil-works/elanor-react";
import {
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
import { useState } from "react";
import { CONTEXTS, type ContextChoice, type HumanizerSettingsKind } from "./contract.ts";
import { messages } from "./messages.ts";

const CONTEXT_LABELS = {
	auto: "contextAuto",
	docs: "contextDocs",
	"technical-blog": "contextTechnicalBlog",
	blog: "contextBlog",
	casual: "contextCasual",
	linkedin: "contextLinkedin",
	"investor-email": "contextInvestorEmail",
} as const satisfies Record<ContextChoice, string>;

/** The words in a comma or newline separated list, trimmed and without blanks. */
export function parseBannedWords(text: string): string[] {
	return text
		.split(/[,\n]/)
		.map((word) => word.trim())
		.filter((word) => word !== "");
}

/** The plugin's Settings part. */
export function HumanizerSettings({ held, readOnly }: ThingSettingsProps<typeof HumanizerSettingsKind>) {
	const { t } = useMessages(messages);
	const context = useWatch(held.can.read?.context);
	const proseEmDash = useWatch(held.can.read?.proseEmDash);
	const bannedWords = useWatch(held.can.read?.bannedWords);
	const edit = readOnly ? undefined : held.can.edit;
	const save = useAction(held);
	const [draft, setDraft] = useState<string | undefined>(undefined);
	if (context === undefined || proseEmDash === undefined || bannedWords === undefined) return null;
	const savedWords = bannedWords.join(", ");
	const shownWords = draft ?? savedWords;
	const parsed = parseBannedWords(shownWords);
	const wordsDirty = draft !== undefined && parsed.join(",") !== bannedWords.join(",");
	const commitWords = () => {
		if (edit === undefined) return;
		void save
			.run((ctx) => edit.setBannedWords({ words: parsed }, ctx))
			.then((result) => {
				if (result.kind === "done") setDraft(undefined);
			});
	};
	return (
		<Stack aria-busy={save.pending} data-humanizer-settings="" gap="xxSmall">
			<RowNote>{t("settingsNote")}</RowNote>
			<RowHeading>{t("contextLabel")}</RowHeading>
			<RowNote>{t("contextDescription")}</RowNote>
			<RowList>
				{CONTEXTS.map((value) => (
					<ChoiceRow
						current={context === value}
						data={{ "data-humanizer-context": value }}
						disabled={edit === undefined || save.pending}
						end={context === value ? <CheckIcon /> : undefined}
						Icon={undefined}
						key={value}
						name={t(CONTEXT_LABELS[value])}
						onChoose={() => {
							if (edit === undefined || context === value) return;
							void save.run((ctx) => edit.setContext({ context: value }, ctx));
						}}
					/>
				))}
			</RowList>
			<RowList>
				<CheckRow
					checked={proseEmDash}
					data={{ "data-humanizer-em-dash": "" }}
					description={t("proseEmDashDescription")}
					label={t("proseEmDashLabel")}
					onChange={
						edit === undefined
							? undefined
							: (on) => {
									void save.run((ctx) => edit.setProseEmDash({ on }, ctx));
								}
					}
				/>
			</RowList>
			<RowList>
				{edit === undefined ? (
					<ValueRow
						data={{ "data-humanizer-banned-words": "" }}
						description={t("bannedWordsDescription")}
						label={t("bannedWordsLabel")}
						value={savedWords === "" ? t("bannedWordsNone") : savedWords}
					/>
				) : (
					<InputRow
						data={{ "data-humanizer-banned-words": "" }}
						description={t("bannedWordsDescription")}
						end={
							wordsDirty ? (
								<Button
									data-humanizer-save=""
									hierarchy="secondary"
									onClick={commitWords}
									pending={save.pending}
								>
									{t("saveValue")}
								</Button>
							) : undefined
						}
						label={t("bannedWordsLabel")}
						onChange={setDraft}
						onSubmit={commitWords}
						placeholder={t("bannedWordsPlaceholder")}
						value={shownWords}
					/>
				)}
			</RowList>
			<ErrorLine text={save.error} />
		</Stack>
	);
}
