// The proceed card: one natural next action for approval, with Proceed (check glyph) and the quieter Propose
// alternative beside it; sending the choice resolves the request for the agent.

import { Button } from "@earendil-works/elanor-react";
import type { RequestFormProps } from "@earendil-works/pi-roam/v1/web";
import { CheckIcon, ErrorLine, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import styles from "./ask-next.module.css";
import type { ProceedAnswer, ProceedInput } from "./contract.ts";
import { messages } from "./messages.ts";
import { SettledAnswer } from "./ui.tsx";

type Props = RequestFormProps<ProceedInput, ProceedAnswer>;
export type ProceedChoice = "proceed" | "alternative";

/**
 * The two choices a proceed card offers: go ahead, or ask for a different solution. Once chosen, the row shows the
 * disabled Approved or Alternative proposed state.
 */
export function ProceedActions({
	choice,
	error,
	disabled = false,
	onChoose,
}: {
	readonly choice: ProceedChoice | null;
	readonly error?: string | undefined;
	readonly disabled?: boolean;
	readonly onChoose: (choice: ProceedChoice) => void;
}) {
	const { t } = useMessages(messages);
	if (choice !== null) {
		const label = choice === "alternative" ? t("proceedAlternativeProposed") : t("proceedApproved");
		const alternative = choice === "alternative";
		return (
			<div className={styles.proceed} data-proceed="">
				<Button
					aria-label={label}
					className={alternative ? `${styles.proceedButton} ${styles.proceedAlternative}` : styles.proceedButton}
					data-proceed-button=""
					data-proceed-choice={choice}
					disabled
					hierarchy={alternative ? "tertiary" : "secondary"}
					iconStart={alternative ? undefined : <CheckIcon />}
					semantic="neutral"
					title={label}
					type="button"
				>
					{label}
				</Button>
				{error === undefined ? null : <ErrorLine text={error} />}
			</div>
		);
	}
	return (
		<div className={styles.proceed} data-proceed="">
			<Button
				aria-label={t("proceedAria")}
				className={styles.proceedButton}
				data-proceed-button=""
				disabled={disabled}
				hierarchy="secondary"
				iconStart={<CheckIcon />}
				onClick={() => onChoose("proceed")}
				title={t("proceedAria")}
				type="button"
			>
				{t("proceed")}
			</Button>
			<Button
				aria-label={t("proceedAlternativeAria")}
				className={`${styles.proceedButton} ${styles.proceedAlternative}`}
				data-propose-alternative=""
				disabled={disabled}
				hierarchy="tertiary"
				onClick={() => onChoose("alternative")}
				semantic="neutral"
				title={t("proceedAlternativeAria")}
				type="button"
			>
				{t("proceedAlternative")}
			</Button>
			{error === undefined ? null : <ErrorLine text={error} />}
		</div>
	);
}

export function ProceedForm({ input, status, canAnswer, pending, failed, answer, mine }: Props) {
	const { t } = useMessages(messages);
	const [choice, setChoice] = useState<ProceedChoice | null>(null);
	const [error, setError] = useState("");

	if (status !== "open") {
		const selected =
			typeof mine === "object" && mine !== null && !Array.isArray(mine) ? (mine as ProceedAnswer).choice : undefined;
		const text =
			selected === "proceed"
				? t("proceedSettledProceed", input.action)
				: selected === "alternative"
					? t("proceedSettledAlternative", input.action)
					: "";
		return <SettledAnswer attrs={{ "data-proceed-settled": "" }} label={t("proceedSettled")} text={text} />;
	}

	const disabled = !canAnswer || pending;
	const choose = (chosen: ProceedChoice) => {
		if (disabled || choice !== null) return;
		setChoice(chosen);
		setError("");
		void Promise.resolve(answer({ choice: chosen })).catch(() => {
			setChoice(null);
			setError(t("proceedFailed"));
		});
	};

	return (
		<fieldset className={styles.root} data-proceed-form="" aria-label={input.action} tabIndex={-1}>
			<legend className={styles.legend}>{input.action}</legend>
			{input.detail === "" ? null : <p className={styles.hint}>{input.detail}</p>}
			<ProceedActions
				choice={choice}
				disabled={disabled}
				error={error !== "" ? error : failed ? t("proceedFailed") : undefined}
				onChoose={choose}
			/>
		</fieldset>
	);
}
