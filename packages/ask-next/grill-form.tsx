// The grill card: a question rail with segmented progress and sections, frontier visibility, recommendations with a
// pinned Use recommendation button, typed/evidence answers, Back/Next, Ask later, Not sure, a map/search, kept hidden
// answers, coverage, alignment and synthesis review.

import { Button, Chip, Input, TextArea } from "@earendil-works/elanor-react";
import type { RequestFormProps } from "@earendil-works/pi-roam/v1/web";
import { ErrorLine, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useMemo, useRef, useState } from "react";
import { type EvidenceItem, EvidencePicker } from "./ask-evidence.tsx";
import styles from "./ask-next.module.css";
import { AskTypedControl } from "./ask-typed.tsx";
import type { AskPrompt, GrillAnswer, GrillAnswerItem, GrillInput, GrillQuestion } from "./contract.ts";
import {
	answerDisplay,
	availabilityOf,
	conditionsOf,
	grillCoverage,
	grillRoundCount,
	grillSummaryText,
	questionKind,
	questionRound,
	recommendationOf,
} from "./grill.ts";
import { messages } from "./messages.ts";
import { OptionRow, SettledAnswer } from "./ui.tsx";

type Props = RequestFormProps<GrillInput, GrillAnswer>;
type RailFilter = "all" | "unanswered" | "open" | "critical";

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

function visibleIds(input: GrillInput, next: Readonly<Record<string, GrillAnswerItem>>): string[] {
	const byId = new Map(Object.entries(next));
	return input.questions.filter((question) => availabilityOf(question, byId) === "visible").map((q) => q.id);
}

function initialAnswers(input: GrillInput, draft: GrillAnswer | undefined): Record<string, GrillAnswerItem> {
	const map: Record<string, GrillAnswerItem> = {};
	for (const item of draft?.answers ?? []) {
		if (input.questions.some((question) => question.id === item.id)) map[item.id] = item;
	}
	return map;
}

function initialCurrent(input: GrillInput, answers: Readonly<Record<string, GrillAnswerItem>>): string {
	const visible = visibleIds(input, answers);
	return visible.find((id) => answers[id] === undefined) ?? visible[0] ?? input.questions[0]?.id ?? "";
}

export function GrillForm({
	workspace,
	input,
	draft,
	setDraft,
	status,
	canAnswer,
	pending,
	failed,
	answer,
	mine,
}: Props) {
	const { t } = useMessages(messages);
	const [answers, setAnswers] = useState<Record<string, GrillAnswerItem>>(() => initialAnswers(input, draft));
	const [currentId, setCurrentId] = useState(() => initialCurrent(input, initialAnswers(input, draft)));
	const [reviewing, setReviewing] = useState(false);
	const [attempted, setAttempted] = useState(false);
	const [aligned, setAligned] = useState(draft?.aligned ?? true);
	const [mapOpen, setMapOpen] = useState(false);
	const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
	const [search, setSearch] = useState("");
	const [filter, setFilter] = useState<RailFilter>("all");
	const [evidenceItems, setEvidenceItems] = useState<Record<string, readonly EvidenceItem[]>>({});
	const [error, setError] = useState("");
	const advanceTimer = useRef<number | null>(null);

	const byId = useMemo(() => new Map(Object.entries(answers)), [answers]);
	const visible = useMemo(
		() => input.questions.filter((question) => availabilityOf(question, byId) === "visible"),
		[input.questions, byId],
	);
	const keptQuestions = useMemo(
		() =>
			input.questions.filter(
				(question) => availabilityOf(question, byId) !== "visible" && answers[question.id] !== undefined,
			),
		[input.questions, byId, answers],
	);
	const roundCount = useMemo(() => grillRoundCount(input), [input]);
	const current =
		visible.find((question) => question.id === currentId) ??
		visible.find((question) => !answers[question.id]) ??
		visible[0];
	const currentIndex = current === undefined ? -1 : visible.indexOf(current);
	const settled = (question: GrillQuestion) => answers[question.id] !== undefined;
	const resolvedCount = visible.filter(settled).length;
	const missingVisible = visible.filter((question) => !settled(question));
	const uploading = Object.values(evidenceItems).some((items) => items.some((item) => item.status === "uploading"));
	const disabled = !canAnswer || pending;

	useEffect(
		() => () => {
			if (advanceTimer.current !== null) window.clearTimeout(advanceTimer.current);
		},
		[],
	);

	// J/K move between the currently visible questions (and into/out of Review), skipping text fields.
	useEffect(() => {
		if (status !== "open") return;
		const onKey = (event: KeyboardEvent) => {
			if (event.metaKey || event.ctrlKey || event.altKey) return;
			const target = event.target as HTMLElement | null;
			if (
				target !== null &&
				(target.tagName === "INPUT" ||
					target.tagName === "TEXTAREA" ||
					target.tagName === "SELECT" ||
					target.isContentEditable)
			) {
				return;
			}
			const key = event.key.toLowerCase();
			if (key !== "j" && key !== "k") return;
			event.preventDefault();
			if (reviewing) {
				if (key === "k") {
					setReviewing(false);
					const last = visible.at(-1);
					if (last !== undefined) setCurrentId(last.id);
				}
				return;
			}
			const at = current === undefined ? -1 : visible.findIndex((question) => question.id === current.id);
			const nextAt = key === "j" ? at + 1 : at - 1;
			if (nextAt >= 0 && nextAt < visible.length) {
				const next = visible[nextAt];
				if (next !== undefined) setCurrentId(next.id);
			} else if (key === "j" && at === visible.length - 1) {
				setReviewing(true);
			}
		};
		document.addEventListener("keydown", onKey);
		return () => document.removeEventListener("keydown", onKey);
	}, [status, reviewing, current, visible]);

	const groups = useMemo(() => {
		const out: { name: string; rows: { question: GrillQuestion; index: number }[] }[] = [];
		input.questions.forEach((question, index) => {
			const name = question.section ?? "";
			let group = out.find((one) => one.name === name);
			if (group === undefined) {
				group = { name, rows: [] };
				out.push(group);
			}
			group.rows.push({ question, index });
		});
		return out;
	}, [input.questions]);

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

	const cancelAdvance = () => {
		if (advanceTimer.current !== null) {
			window.clearTimeout(advanceTimer.current);
			advanceTimer.current = null;
		}
	};
	const saveDraft = (next: Record<string, GrillAnswerItem>, nextAligned = aligned) => {
		const list = Object.values(next).map((item) => ({ ...item }));
		if (setDraft && list.length > 0) setDraft({ answers: list, aligned: nextAligned });
	};
	const updateAnswer = (item: GrillAnswerItem) => {
		cancelAdvance();
		const next = { ...answers, [item.id]: item };
		setAnswers(next);
		saveDraft(next);
		setError("");
	};
	const removeAnswer = (id: string) => {
		cancelAdvance();
		const next = { ...answers };
		delete next[id];
		setAnswers(next);
		saveDraft(next);
	};
	const goTo = (id: string) => {
		cancelAdvance();
		setCurrentId(id);
		setReviewing(false);
		setMapOpen(false);
		setError("");
	};
	const advance = (next: Record<string, GrillAnswerItem>, fromId: string) => {
		const nextVisible = visibleIds(input, next);
		const at = nextVisible.indexOf(fromId);
		const nextId = nextVisible[at + 1];
		if (nextId === undefined) setReviewing(true);
		else setCurrentId(nextId);
	};
	const goNext = () => {
		if (current === undefined) return;
		cancelAdvance();
		// Next is navigation only: it moves on even when this question is unanswered.
		advance(answers, current.id);
	};
	const goBack = () => {
		cancelAdvance();
		if (reviewing) {
			setReviewing(false);
			const last = visible.at(-1);
			if (last !== undefined) setCurrentId(last.id);
			return;
		}
		const previous = visible[currentIndex - 1];
		if (previous !== undefined) setCurrentId(previous.id);
	};
	const skip = () => {
		if (current === undefined) return;
		cancelAdvance();
		const next = { ...answers, [current.id]: { id: current.id, kind: "skipped" as const, values: [], text: "" } };
		setAnswers(next);
		saveDraft(next);
		advance(next, current.id);
	};
	const applyRecommendation = (question: GrillQuestion, value: string) => {
		const kind = questionKind(question);
		let item: GrillAnswerItem;
		if (kind === "choice") {
			item = { id: question.id, kind: "choice", values: [value], text: "" };
		} else if (kind === "evidence") {
			return;
		} else if (kind === "text") {
			item = { id: question.id, kind: "text", values: [], text: value };
		} else {
			item = { id: question.id, kind, values: [], text: value };
		}
		cancelAdvance();
		const next = { ...answers, [question.id]: item };
		setAnswers(next);
		saveDraft(next);
		setError("");
		// Let the chosen recommendation show for a beat, then advance automatically.
		advanceTimer.current = window.setTimeout(() => {
			advanceTimer.current = null;
			advance(next, question.id);
		}, 450);
	};
	const handleEvidence = (question: GrillQuestion, items: readonly EvidenceItem[]) => {
		setEvidenceItems((before) => ({ ...before, [question.id]: items }));
		const ready = items.filter((item) => item.status === "ready" && item.path !== "");
		if (ready.length === 0) {
			if (answers[question.id] !== undefined) removeAnswer(question.id);
			return;
		}
		updateAnswer({
			id: question.id,
			kind: "evidence",
			values: ready.map((item) => item.path),
			text: ready.map((item) => `${item.name} (${item.path})`).join(", "),
		});
	};
	const submit = () => {
		if (!canAnswer || pending) return;
		cancelAdvance();
		if (missingVisible.length > 0) {
			setAttempted(true);
			goTo(missingVisible[0]!.id);
			return;
		}
		setAttempted(false);
		setError("");
		const list = input.questions.flatMap((question) => {
			const item = answers[question.id];
			if (item === undefined) return [];
			const availability = availabilityOf(question, byId);
			return availability === "visible" ? [item] : [{ ...item, kept: true }];
		});
		void Promise.resolve(answer({ answers: list, aligned })).catch(() => setError(t("grillFailed")));
	};

	const stateOf = (question: GrillQuestion): string => {
		const availability = availabilityOf(question, byId);
		const item = answers[question.id];
		if (availability === "hidden") return item !== undefined ? "kept" : "hidden";
		if (availability === "locked") return item !== undefined ? "kept" : "locked";
		if (current?.id === question.id) {
			if (item === undefined) return attempted ? "current-missing" : "current";
			if (item.kind === "skipped") return "current-skipped";
			if (item.kind === "unsure") return "current-unsure";
			return "current-answered";
		}
		if (item !== undefined) {
			if (item.kind === "skipped") return "skipped";
			if (item.kind === "unsure") return "unsure";
			return "answered";
		}
		return attempted ? "missing" : "unanswered";
	};
	const stateLabel = (question: GrillQuestion): string => {
		const state = stateOf(question);
		if (state === "missing") return "!";
		if (state.includes("answered")) return "✓";
		if (state.includes("skipped")) return "…";
		if (state.includes("unsure")) return "?";
		if (state === "locked" || state === "hidden") return "🔒";
		if (state === "kept") return "↺";
		return "";
	};
	const questionNumber = (id: string): number => input.questions.findIndex((question) => question.id === id) + 1;
	const missingNumbers = missingVisible.map((question) => questionNumber(question.id)).join(", ");
	const keptCount = keptQuestions.length;

	const filteredMap = input.questions
		.map((question, index) => ({
			question,
			index,
			availability: availabilityOf(question, byId),
			item: answers[question.id],
		}))
		.filter(({ question, availability, item }) => {
			if (
				search.trim() !== "" &&
				!`${question.title} ${question.body}`.toLowerCase().includes(search.trim().toLowerCase())
			) {
				return false;
			}
			if (filter === "unanswered") return availability === "visible" && item === undefined;
			if (filter === "open")
				return availability === "visible" && (item?.kind === "unsure" || item?.kind === "skipped");
			if (filter === "critical") {
				return (
					question.critical === true &&
					availability === "visible" &&
					(item === undefined || item.kind === "unsure" || item.kind === "skipped")
				);
			}
			return true;
		});

	const coverage = grillCoverage(input, Object.values(answers));
	const mapGroups: { name: string; rows: typeof filteredMap }[] = [];
	for (const row of filteredMap) {
		const name = row.question.section ?? "";
		let group = mapGroups.find((one) => one.name === name);
		if (group === undefined) {
			group = { name, rows: [] };
			mapGroups.push(group);
		}
		group.rows.push(row);
	}
	const sectionResolved = (name: string): boolean => {
		const questions = input.questions.filter((question) => (question.section ?? "") === name);
		const shown = questions.filter((question) => availabilityOf(question, byId) === "visible");
		return shown.length > 0 && shown.every((question) => answers[question.id] !== undefined);
	};

	return (
		<fieldset className={styles.root} data-grill-form="" aria-label={input.title}>
			<legend className={styles.legend}>{input.title}</legend>
			{input.intro === "" ? null : <p className={styles.hint}>{input.intro}</p>}

			<div className={styles.grillRailWrap}>
				<div className={styles.grillRailTop}>
					<span data-grill-progress="">
						{t("grillProgress", current === undefined ? 0 : questionNumber(current.id), input.questions.length)}
					</span>
					<span data-grill-visible-progress="">
						{`${t("grillVisibleProgress", resolvedCount, visible.length)}${keptCount > 0 ? ` · ${keptCount} ${t("grillKeptStatus").toLowerCase()}` : ""}`}
					</span>
					<span data-grill-round="">
						{current === undefined
							? t("grillRound", roundCount, roundCount)
							: t("grillRound", questionRound(input, current), roundCount)}
					</span>
					<span data-grill-keys="">{t("grillKeys")}</span>
					<Button
						data-grill-map-toggle=""
						disabled={!canAnswer || pending}
						hierarchy="tertiary"
						onClick={() => setMapOpen((open) => !open)}
						type="button"
					>
						{mapOpen ? t("grillHideMap") : t("grillMap")}
					</Button>
				</div>
				<nav className={styles.grillRail} aria-label={input.title}>
					{groups.map((group) => (
						<div key={group.name} className={styles.grillRailGroup}>
							{group.name === "" ? null : <span className={styles.grillRailLabel}>{group.name}</span>}
							<div className={styles.grillRailCells}>
								{group.rows.map(({ question, index }) => {
									const state = stateOf(question);
									const disabledRail = ["hidden", "locked", "kept"].includes(state);
									return (
										<button
											key={question.id}
											type="button"
											aria-label={`${t("askQuestion", index + 1)}: ${question.title}`}
											className={styles.grillQdot}
											data-grill-rail={question.id}
											data-state={state}
											disabled={disabledRail}
											onClick={() => goTo(question.id)}
											title={
												state === "kept"
													? t("grillKeptStatus")
													: state === "locked" || state === "hidden"
														? t("grillLockedStatus")
														: question.title
											}
										>
											{index + 1}
											<span className={styles.grillQdotSub} aria-hidden="true">
												{stateLabel(question)}
											</span>
										</button>
									);
								})}
							</div>
						</div>
					))}
				</nav>
				<div className={styles.grillProgress} aria-hidden="true">
					{input.questions.map((question) => {
						const state = stateOf(question);
						const className = state.includes("answered")
							? styles.grillSegDone
							: state === "missing"
								? styles.grillSegMissing
								: state.includes("unsure") || state.includes("skipped")
									? styles.grillSegOpen
									: styles.grillSegHollow;
						return <span key={question.id} className={`${styles.grillSeg} ${className}`} />;
					})}
				</div>
			</div>

			{mapOpen ? (
				<div className={styles.grillMap} data-grill-map="">
					<Input
						aria-label={t("grillSearch")}
						data-grill-search=""
						disabled={!canAnswer}
						onChange={(event) => setSearch(event.target.value)}
						placeholder={t("grillSearch")}
						spellCheck={false}
						value={search}
					/>
					<div className={styles.grillMapFilters}>
						{(
							[
								["all", t("grillFilterAll")],
								["unanswered", t("grillFilterUnanswered")],
								["open", t("grillFilterOpen")],
								["critical", t("grillFilterCritical")],
							] as const
						).map(([value, label]) => (
							<Button
								key={value}
								data-grill-filter={value}
								disabled={!canAnswer}
								hierarchy={filter === value ? "secondary" : "tertiary"}
								onClick={() => setFilter(value)}
								type="button"
							>
								{label}
							</Button>
						))}
					</div>
					<div className={styles.grillMapList}>
						{mapGroups.map((group) => {
							const canCollapse = sectionResolved(group.name);
							const isCollapsed = canCollapse && collapsed[group.name] === true;
							return (
								<div key={group.name} className={styles.grillMapGroup} data-grill-map-group={group.name}>
									{group.name === "" && !canCollapse ? null : (
										<div className={styles.grillMapGroupHead}>
											<span className={styles.sectionLabel}>
												{group.name === "" ? t("grillLabel") : group.name}
											</span>
											{canCollapse ? (
												<Button
													data-grill-collapse={group.name}
													disabled={!canAnswer || pending}
													hierarchy="tertiary"
													onClick={() =>
														setCollapsed((before) => ({ ...before, [group.name]: !isCollapsed }))
													}
													type="button"
												>
													{isCollapsed ? t("grillExpand") : t("grillCollapse")}
												</Button>
											) : null}
										</div>
									)}
									{isCollapsed
										? null
										: group.rows.map(({ question, index, availability, item }) => {
												const state = stateOf(question);
												const disabledRail = ["hidden", "locked", "kept"].includes(state);
												const label =
													item !== undefined
														? answerDisplay(question, item)
														: availability === "hidden"
															? t("grillKeptStatus")
															: availability === "locked"
																? t("grillLockedStatus")
																: t("grillUnanswered");
												return (
													<button
														key={question.id}
														type="button"
														className={styles.grillMapRow}
														data-grill-map-row={question.id}
														data-state={state}
														disabled={disabledRail}
														onClick={() => goTo(question.id)}
														style={{
															marginInlineStart: conditionsOf(question.showIf).length > 0 ? "14px" : "0",
														}}
													>
														<span className={styles.grillMapNumber}>{index + 1}</span>
														<span className={styles.grillMapBody}>
															<span className={styles.grillMapTitle}>{question.title}</span>
															<span className={styles.grillMapMeta}>{label}</span>
														</span>
														{question.critical ? (
															<span className={styles.grillBadge}>{t("grillFilterCritical")}</span>
														) : null}
													</button>
												);
											})}
								</div>
							);
						})}
					</div>
				</div>
			) : null}

			{reviewing ? (
				<div className={styles.grillReview} data-grill-review="">
					<p className={styles.sectionLabel}>{t("grillReview")}</p>
					{attempted && missingVisible.length > 0 ? (
						<p className={styles.grillMissing} data-grill-missing="">
							{t("grillMissingHint", missingNumbers)}
						</p>
					) : null}
					<ol className={styles.grillReviewList}>
						{visible.map((question) => {
							const item = answers[question.id];
							return (
								<li key={question.id} data-grill-review-item={question.id}>
									<span className={styles.grillReviewTitle}>{question.title}</span>
									<span className={styles.grillReviewAnswer}>
										{item === undefined ? t("grillUnanswered") : answerDisplay(question, item)}
									</span>
									<Button
										data-grill-edit={question.id}
										disabled={!canAnswer || pending}
										hierarchy="tertiary"
										onClick={() => goTo(question.id)}
										type="button"
									>
										{t("grillEdit")}
									</Button>
								</li>
							);
						})}
					</ol>
					{keptQuestions.length > 0 ? (
						<div className={styles.grillKept} data-grill-kept="">
							<p className={styles.sectionLabel}>{t("grillKeptTitle")}</p>
							<ul className={styles.cleanList}>
								{keptQuestions.map((question) => (
									<li key={question.id}>
										<span>{question.title}</span>
										<span className={styles.grillReviewAnswer}>
											{t("grillKeptAnswer", answerDisplay(question, answers[question.id]!))}
										</span>
									</li>
								))}
							</ul>
						</div>
					) : null}
					{coverage.length > 0 ? (
						<div className={styles.grillCoverage} data-grill-coverage="">
							<p className={styles.sectionLabel}>{t("grillCoverageTitle")}</p>
							<div className={styles.grillCoverageChips}>
								{coverage.map((one) => (
									<span
										key={one.area}
										className={styles.grillCoverageChip}
										data-grill-coverage-area={one.area}
										data-status={one.status}
										data-critical={one.critical ? "" : undefined}
									>
										{t("grillCoverageStatus", one.area, one.status, one.critical)}
									</span>
								))}
							</div>
						</div>
					) : null}
					<div className={styles.grillAlignment} data-grill-alignment="">
						<p className={styles.sectionLabel}>{t("grillAlignment")}</p>
						<OptionRow
							multiple={false}
							selected={aligned}
							disabled={!canAnswer || pending}
							label={t("grillAligned")}
							attrs={{ "data-grill-aligned": "true" }}
							onSelect={() => {
								setAligned(true);
								saveDraft(answers, true);
							}}
						/>
						<OptionRow
							multiple={false}
							selected={!aligned}
							disabled={!canAnswer || pending}
							label={t("grillNotAligned")}
							attrs={{ "data-grill-aligned": "false" }}
							onSelect={() => {
								setAligned(false);
								saveDraft(answers, false);
							}}
						/>
					</div>
				</div>
			) : current !== undefined ? (
				<div className={styles.grillStep} data-grill-question={current.id}>
					<div className={styles.grillStepTop}>
						<span className={styles.grillKicker}>
							{`${t("askQuestion", questionNumber(current.id))}${
								current.section === undefined ? "" : ` · ${current.section}`
							}`}
						</span>
						<span className={styles.grillBadges}>
							{current.critical ? (
								<Chip.Root density="compact" semantic="negative" variant="soft">
									<Chip.Label>{t("grillFilterCritical")}</Chip.Label>
								</Chip.Root>
							) : null}
							{current.probe === undefined ? null : (
								<Chip.Root density="compact" semantic="warning" variant="soft">
									<Chip.Label>{t("grillProbe", current.probe)}</Chip.Label>
								</Chip.Root>
							)}
						</span>
					</div>
					<h3 className={styles.grillTitle}>{current.title}</h3>
					{current.body === "" ? null : <p className={styles.hint}>{current.body}</p>}
					{current.context === undefined ? null : (
						<details className={styles.grillContext}>
							<summary>{t("grillFactsChecked")}</summary>
							<p className={styles.hint}>{current.context}</p>
						</details>
					)}
					{(() => {
						const rec = recommendationOf(current);
						const kind = questionKind(current);
						if (rec === undefined) return null;
						return (
							<div className={styles.rec}>
								<div className={styles.recHead}>
									<div className={styles.recLine}>
										{`★ ${t("grillRecommendedAnswer")}: `}
										<span className={styles.recValue}>{rec.value}</span>
									</div>
									{kind !== "evidence" ? (
										<Button
											className={styles.recUse}
											data-grill-use-rec=""
											disabled={!canAnswer || pending}
											hierarchy="secondary"
											onClick={() => applyRecommendation(current, rec.value)}
											type="button"
										>
											{t("grillUseRecommendation")}
										</Button>
									) : null}
								</div>
								{rec.why === "" ? null : <p className={styles.recWhy}>{t("grillWhy", rec.why)}</p>}
							</div>
						);
					})()}
					{(() => {
						const kind = questionKind(current);
						const currentAnswer = answers[current.id];
						if (kind === "choice") {
							const rec = recommendationOf(current);
							return (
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
													choice.recommended || rec?.value === choice.label ? (
														<Chip.Root density="compact" semantic="positive" variant="soft">
															<Chip.Icon>
																<StarGlyph />
															</Chip.Icon>
															<Chip.Label>{t("grillRecommended")}</Chip.Label>
														</Chip.Root>
													) : undefined
												}
												onSelect={() =>
													updateAnswer({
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
							);
						}
						if (kind === "text") {
							return (
								<TextArea
									aria-label={current.title}
									className={styles.field}
									data-grill-text=""
									disabled={disabled}
									onValueChange={(text) => updateAnswer({ id: current.id, kind: "text", values: [], text })}
									placeholder={t("grillTextPlaceholder")}
									rows={4}
									value={currentAnswer?.kind === "text" ? currentAnswer.text : ""}
								/>
							);
						}
						if (kind === "evidence") {
							return (
								<EvidencePicker
									disabled={disabled}
									items={evidenceItems[current.id] ?? []}
									workspace={workspace}
									onChange={(items) => handleEvidence(current, items)}
								/>
							);
						}
						return (
							<AskTypedControl
								disabled={disabled}
								prompt={{ ...current, multiple: false, kind } as unknown as AskPrompt}
								value={currentAnswer?.text ?? ""}
								onChange={(text) => updateAnswer({ id: current.id, kind, values: [], text })}
							/>
						);
					})()}
					<div className={styles.grillQuestionActions}>
						<Button
							data-grill-unsure=""
							disabled={disabled}
							hierarchy={answers[current.id]?.kind === "unsure" ? "secondary" : "tertiary"}
							onClick={() => updateAnswer({ id: current.id, kind: "unsure", values: [], text: "" })}
							type="button"
						>
							{t("grillNotSure")}
						</Button>
						<Button data-grill-skip="" disabled={disabled} hierarchy="tertiary" onClick={skip} type="button">
							{t("grillSkip")}
						</Button>
					</div>
				</div>
			) : null}

			{failed || error !== "" ? <ErrorLine text={error !== "" ? error : t("grillFailed")} /> : null}
			<div className={`${styles.actions} ${styles.grillActions}`}>
				<p className={styles.artifactSummary}>
					{attempted && missingVisible.length > 0 ? t("grillMissingHint", missingNumbers) : ""}
				</p>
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
							disabled={disabled || uploading}
							onClick={submit}
							pending={pending}
							type="button"
						>
							{t("grillSubmit")}
						</Button>
					) : (
						<Button data-grill-next="" disabled={disabled} onClick={goNext} type="button">
							{currentIndex === visible.length - 1 ? t("grillReview") : t("grillNext")}
						</Button>
					)}
				</div>
			</div>
		</fieldset>
	);
}
