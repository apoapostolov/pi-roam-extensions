// The prioritize card: rank items, compare pairs, allocate points or a budget, or set 0–10 weights. Shows live
// remaining totals and share bars, keeps an optional note, and sends the structured answer for the pure rules.

import { Button, TextArea } from "@earendil-works/elanor-react";
import type { RequestFormProps } from "@earendil-works/pi-roam/v1/web";
import { ErrorLine, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type KeyboardEvent, useState } from "react";
import styles from "./ask-next.module.css";
import type { PrioritizeAnswer, PrioritizeInput, PrioritizeItem } from "./contract.ts";
import { messages } from "./messages.ts";
import { prioritizeSummaryText, smartAllocation } from "./prioritize.ts";
import { SettledAnswer } from "./ui.tsx";

type Props = RequestFormProps<PrioritizeInput, PrioritizeAnswer>;
type PairChoice = "a" | "b" | "tie";

function num(raw: string): number | undefined {
	if (raw.trim() === "") return undefined;
	const value = Number(raw);
	return Number.isFinite(value) ? value : undefined;
}

function fmt(value: number): string {
	const rounded = Math.round(value * 100) / 100;
	return String(rounded);
}

function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}

function boundsOf(input: PrioritizeInput, item: PrioritizeItem): { readonly min: number; readonly max: number } {
	if (input.mode === "weights") return { min: item.min ?? 0, max: item.max ?? 10 };
	if (input.mode === "points" || input.mode === "budget") {
		return { min: item.min ?? 0, max: item.max ?? input.total };
	}
	return { min: item.min ?? 0, max: item.max ?? input.total };
}

function initialValues(input: PrioritizeInput, draft: PrioritizeAnswer | undefined): Record<string, string> {
	const fromDraft = new Map((draft?.scores ?? []).map((score) => [score.id, score.value]));
	const out: Record<string, string> = {};
	for (const item of input.items) {
		const bounds = boundsOf(input, item);
		const drafted = fromDraft.get(item.id);
		if (drafted !== undefined) out[item.id] = fmt(drafted);
		else if (input.mode === "weights") out[item.id] = fmt(clamp(5, bounds.min, bounds.max));
		else if (input.mode === "budget") out[item.id] = fmt(bounds.min);
		else out[item.id] = "0";
	}
	return out;
}

function initialOrder(input: PrioritizeInput, draft: PrioritizeAnswer | undefined): string[] {
	const ids = input.items.map((item) => item.id);
	const drafted = draft?.order ?? [];
	if (
		drafted.length === ids.length &&
		new Set(drafted).size === ids.length &&
		drafted.every((id) => ids.includes(id))
	) {
		return [...drafted];
	}
	return ids;
}

function initialPicks(draft: PrioritizeAnswer | undefined): Record<number, PairChoice> {
	const out: Record<number, PairChoice> = {};
	for (const pick of draft?.picks ?? []) out[pick.index] = pick.choice;
	return out;
}

function modeLabel(input: PrioritizeInput): string {
	return input.mode;
}

export function PrioritizeForm({ input, draft, setDraft, status, canAnswer, pending, failed, answer, mine }: Props) {
	const { t } = useMessages(messages);
	const [order, setOrder] = useState<string[]>(() => initialOrder(input, draft));
	const [values, setValues] = useState<Record<string, string>>(() => initialValues(input, draft));
	const [picks, setPicks] = useState<Record<number, PairChoice>>(() => initialPicks(draft));
	const [pairIndex, setPairIndex] = useState(0);
	const [notes, setNotes] = useState(() => draft?.notes ?? "");
	const [error, setError] = useState("");

	if (status !== "open") {
		let text = "";
		if (typeof mine === "object" && mine !== null && !Array.isArray(mine)) {
			try {
				text = prioritizeSummaryText(input, mine as PrioritizeAnswer);
			} catch {
				text = "";
			}
		}
		return <SettledAnswer attrs={{ "data-prioritize-settled": "" }} label={t("prioritizeSettled")} text={text} />;
	}

	const disabled = !canAnswer || pending;
	const itemById = new Map(input.items.map((item) => [item.id, item]));
	const pair = input.pairs[pairIndex] ?? input.pairs[0];

	const answerOf = (): PrioritizeAnswer => {
		if (input.mode === "rank") {
			return { order: [...order], scores: [], picks: [], notes };
		}
		if (input.mode === "pairwise") {
			return {
				order: [],
				scores: [],
				picks: input.pairs.flatMap((_, index) => {
					const choice = picks[index];
					return choice === undefined ? [] : [{ index, choice }];
				}),
				notes,
			};
		}
		return {
			order: [],
			scores: input.items.map((item) => ({ id: item.id, value: num(values[item.id] ?? "") ?? 0 })),
			picks: [],
			notes,
		};
	};

	const saveDraft = (next: PrioritizeAnswer) => {
		if (setDraft) setDraft(next);
	};

	const parsedValues = input.items.map((item) => ({ item, value: num(values[item.id] ?? "") }));
	const invalidValue = parsedValues.some(({ item, value }) => {
		if (value === undefined) return true;
		const bounds = boundsOf(input, item);
		return value < bounds.min - 1e-9 || value > bounds.max + 1e-9;
	});
	const sumValues = parsedValues.reduce((sum, entry) => sum + (entry.value ?? 0), 0);
	const remaining = input.total - sumValues;
	const exactTotal = Math.abs(remaining) <= 0.01;
	const complete =
		input.mode === "rank"
			? order.length === input.items.length
			: input.mode === "pairwise"
				? input.pairs.every((_, index) => picks[index] !== undefined)
				: input.mode === "weights"
					? !invalidValue
					: !invalidValue && exactTotal;
	const movingValue = (value: number): number => {
		const sum = parsedValues.reduce((total, entry) => total + (entry.value ?? 0), 0);
		return sum <= 0 ? 0 : Math.round((value / sum) * 1000) / 10;
	};
	const setValue = (id: string, raw: string) => {
		let nextValues: Record<string, string>;
		if (input.mode === "points" || input.mode === "budget") {
			const requested = num(raw);
			if (requested === undefined) {
				nextValues = { ...values, [id]: raw };
			} else {
				const currentNumbers: Record<string, number> = {};
				for (const item of input.items) {
					currentNumbers[item.id] = num(values[item.id] ?? "") ?? boundsOf(input, item).min;
				}
				const allocated = smartAllocation(input, currentNumbers, id, requested);
				nextValues = { ...values };
				for (const item of input.items) nextValues[item.id] = fmt(allocated[item.id] ?? 0);
			}
		} else {
			nextValues = { ...values, [id]: raw };
		}
		setValues(nextValues);
		if (input.mode !== "pairwise" && input.mode !== "rank") {
			setDraft({
				order: [],
				scores: input.items.map((item) => ({ id: item.id, value: num(nextValues[item.id] ?? "") ?? 0 })),
				picks: [],
				notes,
			});
		}
		setError("");
	};
	const move = (index: number, delta: number) => {
		const nextAt = index + delta;
		if (nextAt < 0 || nextAt >= order.length) return;
		const next = [...order];
		const [moved] = next.splice(index, 1);
		if (moved === undefined) return;
		next.splice(nextAt, 0, moved);
		setOrder(next);
		saveDraft({ order: next, scores: [], picks: [], notes });
		setError("");
	};
	const pick = (choice: PairChoice) => {
		const next = { ...picks, [pairIndex]: choice };
		setPicks(next);
		saveDraft({
			order: [],
			scores: [],
			picks: input.pairs.flatMap((_, index) => {
				const chosen = next[index];
				return chosen === undefined ? [] : [{ index, choice: chosen }];
			}),
			notes,
		});
		setError("");
	};
	const reset = () => {
		if (input.mode === "rank") {
			const next = input.items.map((item) => item.id);
			setOrder(next);
			saveDraft({ order: next, scores: [], picks: [], notes });
		} else if (input.mode === "pairwise") {
			setPicks({});
			setPairIndex(0);
			saveDraft({ order: [], scores: [], picks: [], notes });
		} else {
			const next = initialValues({ ...input }, undefined);
			setValues(next);
			setDraft({
				order: [],
				scores: input.items.map((item) => ({ id: item.id, value: num(next[item.id] ?? "") ?? 0 })),
				picks: [],
				notes,
			});
		}
		setError("");
	};
	const submit = () => {
		if (disabled) return;
		if (input.mode === "pairwise" && !input.pairs.every((_, index) => picks[index] !== undefined)) {
			setError(t("prioritizePairMissing"));
			return;
		}
		if (input.mode === "weights" && invalidValue) {
			setError(t("prioritizeInvalidValue"));
			return;
		}
		if (input.mode === "points" || input.mode === "budget") {
			if (invalidValue) {
				setError(t("prioritizeInvalidValue"));
				return;
			}
			if (remaining > 0.01) {
				setError(t("prioritizeMissingTotal", Math.round(remaining * 100) / 100, input.total));
				return;
			}
			if (remaining < -0.01) {
				setError(t("prioritizeOverTotal", Math.round(Math.abs(remaining) * 100) / 100, input.total));
				return;
			}
		}
		if (!complete) return;
		const value = answerOf();
		void Promise.resolve(answer(value)).catch(() => setError(t("prioritizeFailed")));
	};

	const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
		if (input.mode !== "pairwise") return;
		const target = event.target as HTMLElement | null;
		if (target !== null && (target.tagName === "TEXTAREA" || target.tagName === "INPUT")) return;
		if (event.key === "1") pick("a");
		else if (event.key === "2") pick("b");
		else if (event.key === "3" && input.allowTies) pick("tie");
	};

	const itemName = (id: string) => itemById.get(id)?.label ?? id;
	const renderRank = () => (
		<ol className={styles.prioritizeRank} data-prioritize-rank="">
			{order.map((id, index) => {
				const item = itemById.get(id);
				if (item === undefined) return null;
				return (
					<li key={id} className={styles.prioritizeRankRow} data-prioritize-row={id}>
						<span className={styles.prioritizeRankNumber}>{index + 1}</span>
						<span className={styles.prioritizeRankBody}>
							<span className={styles.prioritizeLabel}>{item.label}</span>
							{item.description === "" ? null : (
								<span className={styles.prioritizeDescription}>{item.description}</span>
							)}
						</span>
						<span className={styles.prioritizeRankButtons}>
							<Button
								aria-label={t("prioritizeUpAria", item.label)}
								data-prioritize-up={id}
								disabled={disabled || index === 0}
								hierarchy="tertiary"
								onClick={() => move(index, -1)}
								type="button"
							>
								{t("prioritizeUp")}
							</Button>
							<Button
								aria-label={t("prioritizeDownAria", item.label)}
								data-prioritize-down={id}
								disabled={disabled || index === order.length - 1}
								hierarchy="tertiary"
								onClick={() => move(index, 1)}
								type="button"
							>
								{t("prioritizeDown")}
							</Button>
						</span>
					</li>
				);
			})}
		</ol>
	);

	const renderPairwise = () => {
		if (pair === undefined) return null;
		const choice = picks[pairIndex];
		const side = (id: string, key: "a" | "b") => {
			const item = itemById.get(id);
			if (item === undefined) return null;
			return (
				<div className={styles.preferCard} data-prioritize-pair-item={key}>
					<span className={styles.preferLabel}>{item.label}</span>
					{item.description === "" ? null : <span className={styles.preferDescription}>{item.description}</span>}
				</div>
			);
		};
		return (
			<div className={styles.prioritizePairwise} data-prioritize-pair={pairIndex}>
				<span className={styles.artifactsStatusLine}>
					{t("prioritizePairProgress", pairIndex + 1, input.pairs.length)}
				</span>
				<div className={styles.preferCards}>
					{side(pair.a, "a")}
					{side(pair.b, "b")}
				</div>
				<fieldset className={styles.preferChoices} aria-label={input.title}>
					<Button
						data-prioritize-choice="a"
						disabled={disabled}
						hierarchy={choice === "a" ? "secondary" : "tertiary"}
						onClick={() => pick("a")}
						type="button"
					>
						{`1 · ${itemName(pair.a)}`}
					</Button>
					<Button
						data-prioritize-choice="b"
						disabled={disabled}
						hierarchy={choice === "b" ? "secondary" : "tertiary"}
						onClick={() => pick("b")}
						type="button"
					>
						{`2 · ${itemName(pair.b)}`}
					</Button>
					{input.allowTies ? (
						<Button
							data-prioritize-choice="tie"
							disabled={disabled}
							hierarchy={choice === "tie" ? "secondary" : "tertiary"}
							onClick={() => pick("tie")}
							type="button"
						>
							{`3 · ${t("prioritizeTie")}`}
						</Button>
					) : null}
				</fieldset>
				<div className={styles.actionButtons}>
					<Button
						data-prioritize-pair-back=""
						disabled={disabled || pairIndex === 0}
						hierarchy="tertiary"
						onClick={() => setPairIndex((at) => Math.max(0, at - 1))}
						type="button"
					>
						{t("prioritizeBack")}
					</Button>
					{pairIndex < input.pairs.length - 1 ? (
						<Button
							data-prioritize-pair-next=""
							disabled={disabled || choice === undefined}
							onClick={() => setPairIndex((at) => Math.min(input.pairs.length - 1, at + 1))}
							type="button"
						>
							{t("prioritizeNext")}
						</Button>
					) : null}
				</div>
			</div>
		);
	};

	const renderAllocation = () => {
		const weighted = input.mode === "weights";
		return (
			<div className={styles.prioritizeList} data-prioritize-list="">
				{input.items.map((item) => {
					const bounds = boundsOf(input, item);
					const raw = values[item.id] ?? "";
					const parsed = num(raw);
					const sliderValue = clamp(parsed ?? bounds.min, bounds.min, bounds.max);
					const share = parsed === undefined ? 0 : movingValue(parsed);
					const step = bounds.max - bounds.min <= 20 ? 0.5 : 1;
					return (
						<div key={item.id} className={styles.prioritizeItem} data-prioritize-item={item.id}>
							<div className={styles.prioritizeItemHead}>
								<span className={styles.prioritizeLabel}>{item.label}</span>
								{weighted ? null : (
									<span className={styles.prioritizeShare} data-prioritize-share={item.id}>
										{t("prioritizeShare", share)}
									</span>
								)}
							</div>
							{item.description === "" ? null : (
								<span className={styles.prioritizeDescription}>{item.description}</span>
							)}
							<input
								aria-label={t("prioritizeValueLabel", item.label)}
								className={styles.rangeSlider}
								data-prioritize-slider={item.id}
								disabled={disabled}
								max={bounds.max}
								min={bounds.min}
								onChange={(event) => setValue(item.id, event.target.value)}
								step={step}
								type="range"
								value={sliderValue}
							/>
							<div className={styles.prioritizeValueRow}>
								<input
									aria-label={t("prioritizeValueLabel", item.label)}
									className={styles.typedInput}
									data-prioritize-value={item.id}
									disabled={disabled}
									max={bounds.max}
									min={bounds.min}
									onChange={(event) => setValue(item.id, event.target.value)}
									step="any"
									type="number"
									value={raw}
								/>
								{item.unit === "" ? null : <span className={styles.unit}>{item.unit}</span>}
								<span className={styles.prioritizeBar} aria-hidden="true">
									<span
										className={styles.prioritizeBarFill}
										style={{ inlineSize: `${Math.min(100, Math.max(0, share))}%` }}
									/>
								</span>
							</div>
						</div>
					);
				})}
			</div>
		);
	};

	const statusLine =
		input.mode === "pairwise" || input.mode === "rank"
			? ""
			: input.mode === "weights"
				? t("prioritizeTotal", Math.round(sumValues * 100) / 100)
				: remaining < -0.01
					? t("prioritizeOverBy", Math.round(Math.abs(remaining) * 100) / 100)
					: t("prioritizeRemaining", Math.round(Math.max(0, remaining) * 100) / 100, input.total);

	return (
		<fieldset
			className={styles.root}
			data-prioritize-form=""
			aria-label={input.title}
			onKeyDown={onKeyDown}
			tabIndex={-1}
		>
			<legend className={styles.legend}>{input.title}</legend>
			{input.body === "" ? null : <p className={styles.hint}>{input.body}</p>}
			<span className={styles.artifactsStatusLine} data-prioritize-mode={modeLabel(input)}>
				{input.mode === "rank"
					? t("prioritizeModeRank")
					: input.mode === "pairwise"
						? t("prioritizeModePairwise")
						: input.mode === "points"
							? t("prioritizeModePoints")
							: input.mode === "budget"
								? t("prioritizeModeBudget")
								: t("prioritizeModeWeights")}
			</span>
			<p className={styles.hint}>
				{input.mode === "rank"
					? t("prioritizeHintRank")
					: input.mode === "pairwise"
						? t("prioritizeHintPairwise")
						: t("prioritizeHintArray")}
			</p>
			{input.mode === "rank" ? renderRank() : input.mode === "pairwise" ? renderPairwise() : renderAllocation()}
			{statusLine === "" ? null : (
				<p className={styles.prioritizeStatus} data-prioritize-status="">
					{statusLine}
				</p>
			)}
			<TextArea
				aria-label={t("prioritizeNotes")}
				className={styles.otherInput}
				data-prioritize-notes=""
				disabled={disabled}
				onValueChange={(text) => {
					setNotes(text);
					setDraft({ ...answerOf(), notes: text });
				}}
				placeholder={t("prioritizeNotesPlaceholder")}
				rows={2}
				value={notes}
			/>
			{failed || error !== "" ? <ErrorLine text={error !== "" ? error : t("prioritizeFailed")} /> : null}
			<div className={styles.actions}>
				<p className={styles.artifactSummary}>{statusLine}</p>
				<div className={styles.actionButtons}>
					<Button data-prioritize-reset="" disabled={disabled} hierarchy="tertiary" onClick={reset} type="button">
						{t("prioritizeReset")}
					</Button>
					<Button
						data-prioritize-submit=""
						data-ready={complete ? "" : undefined}
						disabled={disabled}
						onClick={submit}
						type="button"
					>
						{t("prioritizeSubmit")}
					</Button>
				</div>
			</div>
		</fieldset>
	);
}
