// The ask card's forms: a panel of questions (Elanor tabs, one per question plus Review; choices as option rows or the
// person's own words, a comment and a rephrase ask) and a handoff panel (the steps, a note and Done / Unable to
// complete). Not now declines the request, as in the next-steps card.

import { Button, Chip, Input, Tabs, TextArea } from "@earendil-works/elanor-react";
import type { RequestFormProps } from "@earendil-works/pi-roam/v1/web";
import { ErrorLine, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { type EvidenceItem, EvidencePicker } from "./ask-evidence.tsx";
import styles from "./ask-next.module.css";
import {
	allAnswered,
	answerOf,
	EMPTY_PROMPT_STATE,
	handoffAnswer,
	handoffStep,
	isAnswered,
	type PromptState,
	statesFromDraft,
	typedAnswerDisplay,
} from "./ask-rules.ts";
import { AskTypedControl } from "./ask-typed.tsx";
import type { AskAnswer, AskInput, AskNextSettings, AskPrompt } from "./contract.ts";
import { ASK_NEXT_SETTINGS_DEFAULTS } from "./contract.ts";
import { messages } from "./messages.ts";
import { OptionRow, SettledAnswer } from "./ui.tsx";

type Props = RequestFormProps<AskInput, AskAnswer> & {
	/** The cards' settings in effect at the request's place; the defaults when none is given. */
	readonly settings?: AskNextSettings;
};

/** The ask card: questions and handoffs. */
export function AskForm(props: Props) {
	return props.input.handoff ? <HandoffPanel {...props} /> : <QuestionsPanel {...props} />;
}

/** A tab's value: a question's index as text, or the review tab. */
const REVIEW = "review";

function QuestionsPanel({
	workspace,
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
	settings = ASK_NEXT_SETTINGS_DEFAULTS,
}: Props) {
	const { t } = useMessages(messages);
	const prompts = input.prompts;
	const [states, setStates] = useState<PromptState[]>(() => statesFromDraft(prompts, draft));
	const [tab, setTab] = useState(0);
	const [showUnanswered, setShowUnanswered] = useState(false);
	const [evidence, setEvidence] = useState<Record<number, readonly EvidenceItem[]>>({});

	// Settled: the person's own answers stay as the record of what they sent.
	if (status !== "open") {
		if (mine === null || mine === undefined || mine.text === "") return null;
		return <SettledAnswer attrs={{ "data-ask-settled": "" }} label={t("askReviewTitle")} text={mine.text} />;
	}

	const update = (index: number, next: PromptState) => {
		const after = states.map((state, at) => (at === index ? next : state));
		setStates(after);
		setDraft(answerOf(prompts, after));
	};
	const interactive = canAnswer && !pending;
	const toggleChoice = (index: number, prompt: AskPrompt, label: string) => {
		if (!interactive) return;
		const state = states[index] ?? EMPTY_PROMPT_STATE;
		if (prompt.multiple) {
			const selections = state.selections.includes(label)
				? state.selections.filter((one) => one !== label)
				: [...state.selections, label];
			update(index, { ...state, selections, rephrase: false });
		} else {
			update(index, { ...state, selections: [label], other: "", rephrase: false });
		}
	};
	const changeOther = (index: number, prompt: AskPrompt, text: string) => {
		const state = states[index] ?? EMPTY_PROMPT_STATE;
		const selections = !prompt.multiple && text.trim() !== "" ? [] : state.selections;
		update(index, { ...state, other: text, selections, rephrase: text.trim() === "" ? state.rephrase : false });
	};
	const changeComment = (index: number, text: string) => {
		update(index, { ...(states[index] ?? EMPTY_PROMPT_STATE), comment: text });
	};
	const toggleRephrase = (index: number) => {
		if (!interactive) return;
		const state = states[index] ?? EMPTY_PROMPT_STATE;
		update(index, { ...state, rephrase: !state.rephrase, selections: [], other: "" });
	};
	const uploading = Object.values(evidence).some((items) => items.some((item) => item.status === "uploading"));
	const submit = () => {
		if (!interactive || uploading) return;
		if (!allAnswered(prompts, states)) {
			setShowUnanswered(true);
			const first = prompts.findIndex((prompt, index) => !isAnswered(prompt, states[index] ?? EMPTY_PROMPT_STATE));
			setTab(first >= 0 ? first : prompts.length);
			return;
		}
		setShowUnanswered(false);
		const base = answerOf(prompts, states);
		const used = prompts.flatMap((prompt, index) =>
			(evidence[index] ?? [])
				.filter((item) => item.status === "ready" && item.path !== "")
				.map((item) => ({ question: prompt.title, name: item.name, path: item.path })),
		);
		if (used.length === 0) {
			void answer(base);
			return;
		}
		const text = `${base.text}\n\nEvidence:\n${used.map((item) => `- ${item.question}: ${item.name} (${item.path})`).join("\n")}`;
		void answer({ text, evidence: used });
	};
	const review = tab >= prompts.length;
	const reviewOf = (prompt: AskPrompt, one: PromptState): string => {
		if (!isAnswered(prompt, one)) return t("askUnanswered");
		const parts: string[] = [];
		if ((prompt.kind ?? "plain") !== "plain") {
			parts.push(typedAnswerDisplay(prompt, one.other));
		} else {
			if (one.selections.length > 0) parts.push(one.selections.join(", "));
			const written = one.other.trim();
			if (written !== "") parts.push(prompt.choices.length > 0 ? `${t("askYourOwnShort")} ${written}` : written);
		}
		if (one.rephrase && prompt.choices.length > 0 && parts.length === 0) parts.push(t("askRephraseLine"));
		if (one.comment.trim() !== "") parts.push(`${t("askCommentShort")}: ${one.comment.trim()}`);
		return parts.length === 0 ? t("askNoSelection") : parts.join(" · ");
	};
	const current = review ? undefined : prompts[tab];
	const state = review ? EMPTY_PROMPT_STATE : (states[tab] ?? EMPTY_PROMPT_STATE);
	const answeredCount = prompts.filter((prompt, index) =>
		isAnswered(prompt, states[index] ?? EMPTY_PROMPT_STATE),
	).length;
	const tabValue = review ? REVIEW : String(tab);
	return (
		<div className={styles.root} data-ask-form="">
			<Tabs.Root
				className={styles.tabsRoot}
				onValueChange={(next) => {
					if (typeof next !== "string") return;
					setTab(next === REVIEW ? prompts.length : Number(next));
				}}
				value={tabValue}
			>
				<Tabs.List activateOnFocus aria-label={t("askLabel")}>
					{prompts.map((prompt, index) => {
						const answered = isAnswered(prompt, states[index] ?? EMPTY_PROMPT_STATE);
						return (
							<Tabs.Tab
								// biome-ignore lint/suspicious/noArrayIndexKey: the prompts are the request's own order
								key={index}
								aria-label={`${t("askQuestion", index + 1)}: ${prompt.title}${answered ? ` — ${t("askAnswered")}` : ""}`}
								className={styles.askTab}
								data-ask-tab={index}
								value={String(index)}
							>
								<span className={styles.tabNumber} data-missing={showUnanswered && !answered ? "" : undefined}>
									{index + 1}
								</span>
								<span className={styles.tabMark} aria-hidden="true" data-answered={answered ? "" : undefined} />
							</Tabs.Tab>
						);
					})}
					<Tabs.Tab className={styles.askTab} data-ask-tab={REVIEW} value={REVIEW}>
						{t("askReview")}
						<span className={styles.tabCount}>
							{answeredCount}/{prompts.length}
						</span>
					</Tabs.Tab>
					<Tabs.Indicator />
				</Tabs.List>
				{review ? (
					<Tabs.Panel className={styles.panel} value={REVIEW}>
						<p className={styles.reviewHint}>{t("askReviewHint")}</p>
						<div className={styles.reviewRows}>
							{prompts.map((prompt, index) => {
								const one = states[index] ?? EMPTY_PROMPT_STATE;
								const done = isAnswered(prompt, one);
								return (
									<button
										// biome-ignore lint/suspicious/noArrayIndexKey: the prompts are the request's own order
										key={index}
										type="button"
										className={styles.reviewRow}
										data-ask-review-row={index}
										data-unanswered={done ? undefined : ""}
										onClick={() => setTab(index)}
									>
										<span className={styles.reviewTitle}>{prompt.title}</span>
										<span className={styles.reviewAnswer}>{reviewOf(prompt, one)}</span>
									</button>
								);
							})}
						</div>
					</Tabs.Panel>
				) : current !== undefined ? (
					<Tabs.Panel className={styles.panel} data-ask-question={tab} value={String(tab)}>
						<div className={styles.promptHead}>
							<h4 className={styles.promptTitle}>{current.title}</h4>
							{current.body === "" ? null : <p className={styles.promptBody}>{current.body}</p>}
						</div>
						{(current.kind ?? "plain") !== "plain" ? (
							<AskTypedControl
								disabled={!interactive}
								prompt={current}
								value={state.other}
								onChange={(text) => changeOther(tab, current, text)}
							/>
						) : (
							<>
								{current.choices.length > 0 ? (
									<fieldset aria-label={current.title} className={styles.options}>
										{current.choices.map((choice) => (
											<OptionRow
												attrs={{ "data-ask-choice": choice.label }}
												disabled={!interactive}
												key={choice.label}
												label={choice.label}
												meta={choice.description}
												multiple={current.multiple}
												onSelect={() => toggleChoice(tab, current, choice.label)}
												selected={state.selections.includes(choice.label)}
											/>
										))}
									</fieldset>
								) : null}
								{current.choices.length === 0 ? (
									<TextArea
										aria-label={t("askOtherLabel", current.title)}
										className={styles.field}
										data-ask-other=""
										disabled={!canAnswer}
										onValueChange={(text) => changeOther(tab, current, text)}
										placeholder={t("askYourOwn")}
										rows={3}
										value={state.other}
									/>
								) : settings.askOther ? (
									<div className={styles.otherRow}>
										<TextArea
											aria-label={t("askOtherLabel", current.title)}
											className={styles.otherInput}
											data-ask-other=""
											disabled={!canAnswer}
											onValueChange={(text) => changeOther(tab, current, text)}
											placeholder={t("askYourOwn")}
											rows={2}
											value={state.other}
										/>
									</div>
								) : null}
							</>
						)}
						{current.evidence === true ? (
							<EvidencePicker
								disabled={!interactive}
								items={evidence[tab] ?? []}
								workspace={workspace}
								onChange={(items) => setEvidence((before) => ({ ...before, [tab]: items }))}
							/>
						) : null}
					</Tabs.Panel>
				) : null}
			</Tabs.Root>
			{showUnanswered ? (
				<p className={styles.warn} data-ask-unanswered="" role="alert">
					{t("askUnansweredHint")}
				</p>
			) : null}
			{canAnswer ? (
				<div className={styles.actions}>
					{!review && current !== undefined && current.choices.length > 0 && settings.askRephrase ? (
						<Chip.Root
							aria-pressed={state.rephrase}
							data-ask-rephrase=""
							density="compact"
							render={<button type="button" disabled={!interactive} onClick={() => toggleRephrase(tab)} />}
							semantic="neutral"
							variant={state.rephrase ? "soft" : "outline"}
						>
							<Chip.Label>{t("askRephrase")}</Chip.Label>
						</Chip.Root>
					) : null}
					{!review && settings.askComments && current !== undefined ? (
						<Input
							aria-label={t("askCommentLabel", current.title)}
							className={styles.commentField}
							data-ask-comment=""
							disabled={pending}
							onChange={(event) => changeComment(tab, event.target.value)}
							placeholder={t("askComment")}
							value={state.comment}
						/>
					) : null}
					<div className={styles.actionButtons}>
						<Button
							data-ask-dismiss=""
							disabled={pending}
							hierarchy="tertiary"
							onClick={() => void decline()}
							type="button"
						>
							{t("askNotNow")}
						</Button>
						{!review && tab < prompts.length - 1 ? (
							<Button
								data-ask-next=""
								disabled={!interactive}
								hierarchy="tertiary"
								onClick={() => setTab(Math.min(prompts.length - 1, tab + 1))}
								type="button"
							>
								{t("askNext")}
							</Button>
						) : null}
						<Button
							data-ask-submit=""
							disabled={!interactive || uploading}
							onClick={submit}
							pending={pending}
							type="button"
						>
							{t("askSubmit")}
						</Button>
					</div>
				</div>
			) : null}
			{failed ? <ErrorLine text={t("askFailed")} /> : null}
		</div>
	);
}

function HandoffPanel({ input, draft, setDraft, status, canAnswer, pending, failed, answer, mine }: Props) {
	const { t } = useMessages(messages);
	const [note, setNote] = useState(() => draft?.text ?? "");
	if (status !== "open") {
		if (mine === null || mine === undefined || mine.text === "") return null;
		return <SettledAnswer attrs={{ "data-ask-settled": "" }} label={t("askHandoffTitle")} text={mine.text} />;
	}
	const interactive = canAnswer && !pending;
	const steps = input.prompts.filter((prompt) => !(prompt.title === "Human action needed" && prompt.body === ""));
	const changeNote = (text: string) => {
		setNote(text);
		setDraft({ text });
	};
	const send = (done: boolean) => {
		if (!interactive) return;
		void answer(handoffAnswer(done, note, handoffStep(input)));
	};
	return (
		<div className={styles.root} data-ask-form="" data-ask-handoff="">
			{steps.length > 0 ? (
				<ol className={styles.steps}>
					{steps.map((step, index) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: the steps are the request's own order
						<li key={index} className={styles.step}>
							<span className={styles.stepTitle}>{step.title}</span>
							{step.body === "" ? null : <span className={styles.stepBody}>{step.body}</span>}
						</li>
					))}
				</ol>
			) : (
				<p className={styles.promptBody}>{t("askHandoffBody")}</p>
			)}
			<Input
				aria-label={t("askNoteLabel")}
				className={styles.field}
				data-ask-note=""
				disabled={!canAnswer}
				onChange={(event) => changeNote(event.target.value)}
				placeholder={t("askNote")}
				value={note}
			/>
			{canAnswer ? (
				<div className={styles.actions}>
					<Button
						data-ask-unable=""
						disabled={pending}
						hierarchy="secondary"
						onClick={() => send(false)}
						type="button"
					>
						{t("askUnable")}
					</Button>
					<Button data-ask-done="" disabled={pending} onClick={() => send(true)} pending={pending} type="button">
						{t("askDone")}
					</Button>
				</div>
			) : null}
			{failed ? <ErrorLine text={t("askFailed")} /> : null}
		</div>
	);
}
