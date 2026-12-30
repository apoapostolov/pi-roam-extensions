// The plugin's Settings part: the register the checks read prose in, whether every prose em dash is flagged, the
// owner's own words to watch for, the families switched off here and the file exceptions. One column, desktop and
// phone alike; each change writes only its own field.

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

/** The family names in a comma or newline separated list, trimmed, lower-cased, without blanks or repeats. */
export function parseFamilies(text: string): string[] {
	return [
		...new Set(
			text
				.split(/[,\n]/)
				.map((name) => name.trim().toLowerCase())
				.filter((name) => name !== ""),
		),
	];
}

/** One file exception as the settings store it. */
export type ExceptionDraft = { rule: string; globs: string[] };

/** The exception rows in a text of `rule: glob, glob` entries, separated by semicolons or newlines. */
export function parseExceptions(text: string): ExceptionDraft[] {
	const rows: ExceptionDraft[] = [];
	for (const part of text.split(/[;\n]/)) {
		const at = part.indexOf(":");
		if (at <= 0) continue;
		const rule = part.slice(0, at).trim().toLowerCase();
		const globs = part
			.slice(at + 1)
			.split(",")
			.map((glob) => glob.trim().toLowerCase())
			.filter((glob) => glob !== "");
		if (rule !== "" && globs.length > 0) rows.push({ rule, globs });
	}
	return rows;
}

/** The exception rows as the field shows them: `rule: glob, glob` entries joined by semicolons. */
export function exceptionsText(rows: readonly ExceptionDraft[]): string {
	return rows.map((row) => `${row.rule}: ${row.globs.join(", ")}`).join("; ");
}

/** The plugin's Settings part. */
export function HumanizerSettings({ held, readOnly }: ThingSettingsProps<typeof HumanizerSettingsKind>) {
	const { t } = useMessages(messages);
	const context = useWatch(held.can.read?.context);
	const proseEmDash = useWatch(held.can.read?.proseEmDash);
	const bannedWords = useWatch(held.can.read?.bannedWords);
	const off = useWatch(held.can.read?.off);
	const exceptions = useWatch(held.can.read?.exceptions);
	const edit = readOnly ? undefined : held.can.edit;
	const save = useAction(held);
	const [wordsDraft, setWordsDraft] = useState<string | undefined>(undefined);
	const [offDraft, setOffDraft] = useState<string | undefined>(undefined);
	const [exceptionsDraft, setExceptionsDraft] = useState<string | undefined>(undefined);
	if (
		context === undefined ||
		proseEmDash === undefined ||
		bannedWords === undefined ||
		off === undefined ||
		exceptions === undefined
	) {
		return null;
	}
	const savedWords = bannedWords.join(", ");
	const shownWords = wordsDraft ?? savedWords;
	const parsedWords = parseBannedWords(shownWords);
	const wordsDirty = wordsDraft !== undefined && parsedWords.join(",") !== bannedWords.join(",");

	const savedOff = off.join(", ");
	const shownOff = offDraft ?? savedOff;
	const parsedOff = parseFamilies(shownOff);
	const offDirty = offDraft !== undefined && parsedOff.join(",") !== off.join(",");

	const savedExceptions = exceptionsText(exceptions.map((row) => ({ rule: row.rule, globs: [...row.globs] })));
	const shownExceptions = exceptionsDraft ?? savedExceptions;
	const parsedExceptions = parseExceptions(shownExceptions);
	const exceptionsDirty =
		exceptionsDraft !== undefined && exceptionsText(parsedExceptions) !== exceptionsText(exceptions);

	const commitWords = () => {
		if (edit === undefined) return;
		void save
			.run((ctx) => edit.setBannedWords({ words: parsedWords }, ctx))
			.then((result) => {
				if (result.kind === "done") setWordsDraft(undefined);
			});
	};
	const commitOff = () => {
		if (edit === undefined) return;
		void save
			.run((ctx) => edit.setOff({ rules: parsedOff }, ctx))
			.then((result) => {
				if (result.kind === "done") setOffDraft(undefined);
			});
	};
	const commitExceptions = () => {
		if (edit === undefined) return;
		void save
			.run((ctx) => edit.setExceptions({ rows: parsedExceptions }, ctx))
			.then((result) => {
				if (result.kind === "done") setExceptionsDraft(undefined);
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
									data-humanizer-save-words=""
									hierarchy="secondary"
									onClick={commitWords}
									pending={save.pending}
								>
									{t("saveValue")}
								</Button>
							) : undefined
						}
						label={t("bannedWordsLabel")}
						onChange={setWordsDraft}
						onSubmit={commitWords}
						placeholder={t("bannedWordsPlaceholder")}
						value={shownWords}
					/>
				)}
			</RowList>
			<RowList>
				{edit === undefined ? (
					<ValueRow
						data={{ "data-humanizer-off": "" }}
						description={t("offDescription")}
						label={t("offLabel")}
						value={savedOff === "" ? t("offNone") : savedOff}
					/>
				) : (
					<InputRow
						data={{ "data-humanizer-off": "" }}
						description={t("offDescription")}
						end={
							offDirty ? (
								<Button
									data-humanizer-save-off=""
									hierarchy="secondary"
									onClick={commitOff}
									pending={save.pending}
								>
									{t("saveValue")}
								</Button>
							) : undefined
						}
						label={t("offLabel")}
						onChange={setOffDraft}
						onSubmit={commitOff}
						placeholder={t("offPlaceholder")}
						value={shownOff}
					/>
				)}
			</RowList>
			<RowList>
				{edit === undefined ? (
					<ValueRow
						data={{ "data-humanizer-exceptions": "" }}
						description={t("exceptionsDescription")}
						label={t("exceptionsLabel")}
						value={savedExceptions === "" ? t("exceptionsNone") : savedExceptions}
					/>
				) : (
					<InputRow
						data={{ "data-humanizer-exceptions": "" }}
						description={t("exceptionsDescription")}
						end={
							exceptionsDirty ? (
								<Button
									data-humanizer-save-exceptions=""
									hierarchy="secondary"
									onClick={commitExceptions}
									pending={save.pending}
								>
									{t("saveValue")}
								</Button>
							) : undefined
						}
						label={t("exceptionsLabel")}
						onChange={setExceptionsDraft}
						onSubmit={commitExceptions}
						placeholder={t("exceptionsPlaceholder")}
						value={shownExceptions}
					/>
				)}
			</RowList>
			<ErrorLine text={save.error} />
		</Stack>
	);
}
