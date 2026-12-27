// The next-steps card's form: the offered options as selectable rows (one or several, recommended ones starting
// picked, alternates blocking one another), an optional free-text row, and a Send/Confirm row. A single pick sends its
// label as it is; several become one message with a line each. The option row is the ask card's (`ui.tsx`).

import { Button, Chip, TextArea } from "@earendil-works/elanor-react";
import type { RequestFormProps } from "@earendil-works/pi-roam/v1/web";
import { ErrorLine, useMessages, WarningIcon } from "@earendil-works/pi-roam/v1/web";
import { type KeyboardEvent, useState } from "react";
import styles from "./ask-next.module.css";
import {
	ASK_NEXT_SETTINGS_DEFAULTS,
	type AskNextSettings,
	type NextStepsAnswer,
	type NextStepsInput,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { answerOf, composeAnswerText, explainPrompt, isBlocked, pickIndex, selectionFromText } from "./steps.ts";
import { OptionRow, SettledAnswer } from "./ui.tsx";

/** The recommended pill's star (Elanor's grade glyph, drawn here: the host exports no star icon). */
function StarGlyph() {
	return (
		<svg
			xmlns="http://www.w3.org/2000/svg"
			viewBox="0 -960 960 960"
			fill="currentColor"
			aria-hidden="true"
			focusable="false"
		>
			<path d="m352-293 128-76 129 76-34-144 111-95-147-13-59-137-59 137-147 13 112 95-34 144ZM243-144l63-266L96-589l276-24 108-251 108 252 276 23-210 179 63 266-237-141-237 141Zm237-333Z" />
		</svg>
	);
}

type Props = RequestFormProps<NextStepsInput, NextStepsAnswer> & {
	/** The cards' settings in effect at the request's place; the defaults when none is given. */
	readonly settings?: AskNextSettings;
};

/**
 * The picks and other text a form starts with: the draft's text when it has one, else the recommended options while
 * the settings mark them (and nothing while they don't).
 */
export function initialState(
	input: NextStepsInput,
	draft: NextStepsAnswer | undefined,
	recommendedShown = true,
): { picked: number[]; other: string } {
	if (draft !== undefined && draft.text !== "") return selectionFromText(input, draft.text);
	if (!recommendedShown) return { picked: [], other: "" };
	const recommended = input.options.flatMap((option, index) => (option.recommended ? [index] : []));
	return { picked: input.multi ? recommended : recommended.slice(0, 1), other: "" };
}

export function NextStepsForm({
	input,
	draft,
	setDraft,
	status,
	canAnswer,
	pending,
	failed,
	answer,
	decline,
	mine,
	compact,
	settings = ASK_NEXT_SETTINGS_DEFAULTS,
}: Props) {
	const { t } = useMessages(messages);
	const [start] = useState(() => initialState(input, draft, settings.recommended));
	const [picked, setPicked] = useState<number[]>(start.picked);
	const [other, setOther] = useState(start.other);

	// Settled: the person's own pick stays as the record of what they sent.
	if (status !== "open") {
		if (mine === null || mine === undefined || mine.text === "") return null;
		return <SettledAnswer attrs={{ "data-next-steps-settled": "" }} label={t("stepsYourChoice")} text={mine.text} />;
	}

	const count = picked.length + (other.trim() === "" ? 0 : 1);
	const send = () => {
		if (!canAnswer || pending || count === 0) return;
		void answer(answerOf(input, picked, other));
	};
	const toggle = (index: number) => {
		if (!canAnswer || pending || isBlocked(input, picked, index)) return;
		const next = pickIndex(input, picked, index);
		setPicked(next);
		setDraft({ text: composeAnswerText(input, next, other) });
	};
	const changeOther = (text: string) => {
		setOther(text);
		setDraft({ text: composeAnswerText(input, picked, text) });
	};
	const explain = () => {
		if (!canAnswer || pending) return;
		void answer({ text: explainPrompt(input) });
	};
	const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
		if (!canAnswer || pending || event.metaKey || event.ctrlKey || event.altKey) return;
		const target = event.target as HTMLElement | null;
		const tag = target?.tagName;
		if (tag === "INPUT" || tag === "TEXTAREA" || target?.isContentEditable === true) {
			if (event.key === "Enter" && tag === "INPUT") {
				event.preventDefault();
				send();
			}
			return;
		}
		if (/^[1-9]$/.test(event.key)) {
			const index = Number(event.key) - 1;
			if (index < input.options.length) {
				event.preventDefault();
				toggle(index);
			}
			return;
		}
		if (event.key === "Enter" && tag !== "BUTTON" && tag !== "A") {
			event.preventDefault();
			send();
		}
	};
	const single = !input.multi;
	const action = single ? t("stepsConfirm") : count > 1 ? t("stepsSendCount", count) : t("stepsSend");
	return (
		<fieldset
			className={styles.root}
			data-next-steps-form=""
			onKeyDown={onKeyDown}
			aria-label={input.title === "" ? t("stepsLabel") : input.title}
		>
			<legend className={styles.legend}>{input.title === "" ? t("stepsLabel") : input.title}</legend>
			<div className={styles.options}>
				{input.options.map((option, index) => {
					const recommended = settings.recommended && option.recommended;
					const risky = settings.risky && option.risky;
					return (
						<OptionRow
							attrs={{ "data-next-steps-option": String(index) }}
							ariaLabel={t("stepsOptionLabel", option.label, recommended, risky)}
							blocked={isBlocked(input, picked, index)}
							disabled={!canAnswer || pending}
							key={option.label}
							label={option.label}
							meta={option.subtitle}
							multiple={input.multi}
							number={index + 1}
							onSelect={() => toggle(index)}
							pills={
								recommended || risky ? (
									<>
										{recommended ? (
											<Chip.Root density="compact" semantic="positive" variant="soft">
												<Chip.Icon>
													<StarGlyph />
												</Chip.Icon>
												<Chip.Label>{t("stepsRecommended")}</Chip.Label>
											</Chip.Root>
										) : null}
										{risky ? (
											<Chip.Root density="compact" semantic="warning" variant="soft">
												<Chip.Icon>
													<WarningIcon />
												</Chip.Icon>
												<Chip.Label>{t("stepsRisky")}</Chip.Label>
											</Chip.Root>
										) : null}
									</>
								) : undefined
							}
							selected={picked.includes(index)}
							tag={option.tag}
						/>
					);
				})}
			</div>
			{canAnswer && input.other ? (
				<div className={styles.otherRow}>
					<TextArea
						aria-label={t("stepsOtherLabel")}
						className={styles.otherInput}
						data-next-steps-other=""
						disabled={pending}
						onValueChange={changeOther}
						placeholder={t("stepsOther")}
						rows={2}
						value={other}
					/>
				</div>
			) : null}
			{canAnswer ? (
				<div className={styles.actions}>
					<Button
						data-next-steps-explain=""
						disabled={pending}
						hierarchy="secondary"
						onClick={explain}
						semantic="neutral"
						type="button"
					>
						{t("stepsExplain")}
					</Button>
					<div className={styles.actionButtons}>
						<Button
							data-next-steps-dismiss=""
							disabled={pending}
							hierarchy="tertiary"
							onClick={() => void decline()}
						>
							{t("stepsNotNow")}
						</Button>
						<Button data-next-steps-send="" disabled={count === 0} onClick={send} pending={pending} type="button">
							{action}
						</Button>
					</div>
				</div>
			) : null}
			{failed ? <ErrorLine text={t("stepsFailed")} /> : null}
			{canAnswer && !compact ? <p className={styles.hint}>{t("stepsHint")}</p> : null}
		</fieldset>
	);
}
