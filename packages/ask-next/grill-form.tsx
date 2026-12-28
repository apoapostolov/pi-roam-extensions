// The grill card: a one-question-at-a-time branching interview with Back/Next, Skip/Ask later, Not sure, a
// Recommended pill that never auto-selects, a Review step and one summary answer.

import { Button, Chip, TextArea } from "@earendil-works/elanor-react";
import type { RequestFormProps } from "@earendil-works/pi-roam/v1/web";
import { ErrorLine, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useMemo, useState } from "react";
import styles from "./ask-next.module.css";
import type { GrillAnswer, GrillAnswerItem, GrillInput, GrillQuestion } from "./contract.ts";
import { grillSummaryText, isQuestionVisible } from "./grill.ts";
import { messages } from "./messages.ts";
import { OptionRow, SettledAnswer } from "./ui.tsx";

type Props = RequestFormProps<GrillInput, GrillAnswer>;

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

export function GrillForm({ input, status, canAnswer, pending, failed, answer, mine }: Props) {
	const { t } = useMessages(messages);
	const [answers, setAnswers] = useState<Record<string, GrillAnswerItem>>({});
	const [currentId, setCurrentId] = useState(input.questions[0]?.id ?? "");
	const [reviewing, setReviewing] = useState(false);
	const [error, setError] = useState("");

	const visible = useMemo(() => {
		const byId = new Map(Object.entries(answers));
		return input.questions.filter((question) => isQuestionVisible(question, byId));
	}, [answers, input.questions]);
	const current = visible.find((question) => question.id === currentId) ?? visible[0];
	const currentIndex = current === undefined ? -1 : visible.indexOf(current);
	const currentAnswer = current === undefined ? undefined : answers[current.id];

	if (status !== "open") {
		let text = "";
		if (typeof mine === "object" && mine !== null && Array.isArray((mine as GrillAnswer).answers)) {
			try {
				text = grillSummaryText(input, mine as GrillAnswer);
			} catch {
				text = "";
			}
		}
		return <SettledAnswer attrs={{ "data-grill-settled": "" }} label={t("grillSettled")} text={text} />;
	}

	const setAnswer = (item: GrillAnswerItem) => {
		setAnswers((currentAnswers) => ({ ...currentAnswers, [item.id]: item }));
	};
	const answered = (question: GrillQuestion): boolean => {
		const item = answers[question.id];
		if (item === undefined) return false;
		if (item.kind === "text") return item.text.trim() !== "";
		if (item.kind === "choice") return item.values.length === 1;
		return item.kind === "unsure" || item.kind === "skipped";
	};
	const visibleAfter = (nextAnswers: Record<string, GrillAnswerItem>): GrillQuestion[] => {
		const byId = new Map(Object.entries(nextAnswers));
		return input.questions.filter((question) => isQuestionVisible(question, byId));
	};
	const advance = (nextAnswers: Record<string, GrillAnswerItem>) => {
		const nextVisible = visibleAfter(nextAnswers);
		const at = nextVisible.findIndex((question) => question.id === currentId);
		const nextQuestion = nextVisible[at + 1];
		if (nextQuestion === undefined) {
			setReviewing(true);
			return;
		}
		setCurrentId(nextQuestion.id);
	};
	const goNext = () => {
		if (current === undefined || !answered(current)) return;
		advance(answers);
	};
	const skip = () => {
		if (current === undefined) return;
		const nextAnswers: Record<string, GrillAnswerItem> = {
			...answers,
			[current.id]: { id: current.id, kind: "skipped", values: [], text: "" },
		};
		setAnswers(nextAnswers);
		advance(nextAnswers);
	};
	const goBack = () => {
		if (reviewing) {
			setReviewing(false);
			const last = visible.at(-1);
			if (last !== undefined) setCurrentId(last.id);
			return;
		}
		const previous = visible[currentIndex - 1];
		if (previous !== undefined) setCurrentId(previous.id);
	};
	const allVisibleAnswered = visible.every((question) => answered(question));
	const disabled = !canAnswer || pending;
	const submit = () => {
		if (disabled || !allVisibleAnswered) return;
		setError("");
		const list = visible.flatMap((question) => {
			const item = answers[question.id];
			return item === undefined ? [] : [item];
		});
		void Promise.resolve(answer({ answers: list })).catch(() => setError(t("grillFailed")));
	};
	const answerLabel = (item: GrillAnswerItem | undefined): string => {
		if (item === undefined) return t("grillUnanswered");
		if (item.kind === "choice") return item.values.join(", ");
		if (item.kind === "text") return item.text.trim() === "" ? t("grillUnanswered") : item.text.trim();
		if (item.kind === "unsure") return t("grillNotSure");
		return t("grillSkipped");
	};

	return (
		<fieldset className={styles.root} data-grill-form="" aria-label={input.title}>
			<legend className={styles.legend}>{input.title}</legend>
			{input.intro === "" ? null : <p className={styles.hint}>{input.intro}</p>}
			{reviewing ? (
				<div className={styles.grillReview} data-grill-review="">
					<p className={styles.sectionLabel}>{t("grillReview")}</p>
					<ol className={styles.grillReviewList}>
						{visible.map((question) => (
							<li key={question.id} data-grill-review-item={question.id}>
								<span className={styles.grillReviewTitle}>{question.title}</span>
								<span className={styles.grillReviewAnswer}>{answerLabel(answers[question.id])}</span>
								<Button
									data-grill-edit={question.id}
									disabled={disabled}
									hierarchy="tertiary"
									onClick={() => {
										setCurrentId(question.id);
										setReviewing(false);
									}}
									type="button"
								>
									{t("grillEdit")}
								</Button>
							</li>
						))}
					</ol>
				</div>
			) : current !== undefined ? (
				<div className={styles.grillStep} data-grill-question={current.id}>
					<span className={styles.artifactsStatusLine} data-grill-progress="">
						{t("grillProgress", currentIndex + 1, input.questions.length)}
					</span>
					<h3 className={styles.grillTitle}>{current.title}</h3>
					{current.body === "" ? null : <p className={styles.hint}>{current.body}</p>}
					{current.choices.length === 0 ? (
						<TextArea
							aria-label={current.title}
							className={styles.field}
							data-grill-text=""
							disabled={disabled}
							onValueChange={(text) =>
								setAnswer({
									id: current.id,
									kind: "text",
									values: [],
									text,
								})
							}
							placeholder={t("grillTextPlaceholder")}
							rows={4}
							value={currentAnswer?.kind === "text" ? currentAnswer.text : ""}
						/>
					) : (
						<fieldset className={styles.optionList} aria-label={current.title}>
							{current.choices.map((choice) => {
								const selected =
									currentAnswer?.kind === "choice" && currentAnswer.values.includes(choice.label);
								return (
									<OptionRow
										key={choice.label}
										multiple={false}
										selected={selected}
										disabled={disabled}
										label={choice.label}
										meta={choice.description}
										attrs={{ "data-grill-choice": choice.label }}
										pills={
											choice.recommended ? (
												<Chip.Root density="compact" semantic="positive" variant="soft">
													<Chip.Icon>
														<StarGlyph />
													</Chip.Icon>
													<Chip.Label>{t("grillRecommended")}</Chip.Label>
												</Chip.Root>
											) : undefined
										}
										onSelect={() =>
											setAnswer({
												id: current.id,
												kind: "choice",
												values: [choice.label],
												text: "",
											})
										}
									/>
								);
							})}
						</fieldset>
					)}
					<div className={styles.grillQuestionActions}>
						{current.choices.length > 0 ? (
							<Button
								data-grill-unsure=""
								disabled={disabled}
								hierarchy={currentAnswer?.kind === "unsure" ? "secondary" : "tertiary"}
								onClick={() =>
									setAnswer({
										id: current.id,
										kind: "unsure",
										values: [],
										text: "",
									})
								}
								type="button"
							>
								{t("grillNotSure")}
							</Button>
						) : null}
						<Button data-grill-skip="" disabled={disabled} hierarchy="tertiary" onClick={skip} type="button">
							{t("grillSkip")}
						</Button>
					</div>
				</div>
			) : null}
			{failed || error !== "" ? <ErrorLine text={error !== "" ? error : t("grillFailed")} /> : null}
			<div className={styles.actions}>
				<p className={styles.artifactSummary} />
				<div className={styles.actionButtons}>
					<Button
						data-grill-back=""
						disabled={disabled || (!reviewing && currentIndex <= 0)}
						hierarchy="tertiary"
						onClick={goBack}
						type="button"
					>
						{t("grillBack")}
					</Button>
					{reviewing ? (
						<Button
							data-grill-submit=""
							disabled={disabled || !allVisibleAnswered}
							onClick={submit}
							pending={pending}
							type="button"
						>
							{t("grillSubmit")}
						</Button>
					) : (
						<Button
							data-grill-next=""
							disabled={disabled || current === undefined || !answered(current)}
							onClick={goNext}
							type="button"
						>
							{currentIndex === visible.length - 1 ? t("grillReview") : t("grillNext")}
						</Button>
					)}
				</div>
			</div>
		</fieldset>
	);
}
