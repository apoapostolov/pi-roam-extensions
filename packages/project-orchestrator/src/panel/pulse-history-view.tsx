import { BACKGROUND_CONTEXT, type Context, type Reference, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useState } from "react";
import { messages } from "../../messages.ts";
import type { PulseCardList, PulseCards, PulseHistory } from "../pulse/cards-contract.ts";
import type { PulseDecision } from "../pulse/evaluate.ts";
import styles from "./pulse.module.css";

type Read<T> =
	| { readonly kind: "loading" }
	| { readonly kind: "ready"; readonly value: T }
	| { readonly kind: "error"; readonly error: string };
const REFRESH_MS = 4_000;

/** No overlapping reads or polling after the active pane (or selected history card) leaves. */
export function usePulseRead<T>(read: (ctx: Context) => Promise<T>, version: number) {
	const [answer, setAnswer] = useState<{ readonly version: number; readonly data: Read<T> }>({
		version,
		data: { kind: "loading" },
	});
	useEffect(() => {
		const controller = new AbortController();
		const ctx = withAbortSignal(controller.signal, BACKGROUND_CONTEXT);
		let next: ReturnType<typeof setTimeout> | undefined;
		const refresh = async () => {
			try {
				if (document.visibilityState === "hidden") return;
				const result = await read(ctx);
				if (!controller.signal.aborted) setAnswer({ version, data: { kind: "ready", value: result } });
			} catch (error) {
				if (!controller.signal.aborted)
					setAnswer({
						version,
						data: { kind: "error", error: error instanceof Error ? error.message : String(error) },
					});
			} finally {
				if (!controller.signal.aborted)
					next = setTimeout(() => {
						void refresh();
					}, REFRESH_MS);
			}
		};
		void refresh();
		return () => {
			controller.abort();
			clearTimeout(next);
		};
	}, [read, version]);
	return { ...answer.data, refreshing: version !== answer.version };
}

const OUTCOME = {
	active: "pulseOutcomeActive",
	silent: "pulseOutcomeSilent",
	"needs-input": "pulseOutcomeNeedsInput",
	failed: "pulseOutcomeFailed",
	missed: "pulseOutcomeMissed",
} as const;
const DELIVERY = {
	admitted: "pulseDeliveryAdmitted",
	blocked: "pulseDeliveryBlocked",
	pending: "pulseDeliveryPending",
	expired: "pulseDeliveryExpired",
} as const;
const VERDICT = { pass: "pulseEvidencePass", fail: "pulseEvidenceFail", unknown: "pulseEvidenceUnknown" } as const;

export function pulseTime(at: number, timeZone?: string): string {
	return new Intl.DateTimeFormat(undefined, {
		month: "short",
		day: "numeric",
		hour: "numeric",
		minute: "2-digit",
		timeZone,
	}).format(at);
}

type History = Reference<typeof PulseCards>["history"];
export function PulseHistoryView({
	cards,
	history,
	version,
}: {
	readonly cards: PulseCardList["cards"];
	readonly history: History;
	readonly version: number;
}) {
	const { t } = useMessages(messages);
	const [chosen, setChosen] = useState<string>();
	const card = cards.find(({ card }) => card === chosen) ?? cards[0];
	return (
		<section className={styles.history} aria-label={t("pulseHistory")} data-pulse-history="">
			{card === undefined ? (
				<p className={styles.secondary}>{t("pulseHistoryEmpty")}</p>
			) : (
				<>
					<label className={styles.field}>
						{t("pulseHistoryPulse")}
						<select
							className={styles.dateInput}
							value={card.card}
							onChange={(event) => setChosen(event.currentTarget.value)}
						>
							{cards.map(({ card, name }) => (
								<option value={card} key={card}>
									{name}
								</option>
							))}
						</select>
					</label>
					<HistoryRows key={card.card} card={card.card} history={history} version={version} />
				</>
			)}
		</section>
	);
}

function HistoryRows({
	history,
	card,
	version,
}: {
	readonly history: History;
	readonly card: string;
	readonly version: number;
}) {
	const { t } = useMessages(messages);
	const read = useCallback((ctx: Context) => history({ card }, ctx), [history, card]);
	const result = usePulseRead(read, version);
	if (result.kind === "error") return <ErrorLine text={result.error} />;
	if (result.kind === "loading") return <output className={styles.secondary}>{t("pulseLoading")}</output>;
	return result.value.length === 0 ? (
		<p className={styles.secondary}>{t("pulseHistoryEmpty")}</p>
	) : (
		<ul className={styles.rows}>
			{result.value.map((row) => (
				<HistoryRow key={`${row.revision}:${"slotAt" in row ? row.slotAt : row.requestId}`} row={row} />
			))}
		</ul>
	);
}

function HistoryRow({ row }: { readonly row: PulseHistory[number] }) {
	const { t } = useMessages(messages);
	const at = new Date(row.finishedAt);
	return (
		<li className={styles.historyRow} data-pulse-outcome={row.outcome}>
			<details>
				<summary>
					<time dateTime={at.toISOString()}>{pulseTime(row.finishedAt)}</time> · {t(OUTCOME[row.outcome])}
					{row.preview ? ` · ${t("pulseHistoryPreview")}` : ""}
					{row.delivery ? ` · ${t(DELIVERY[row.delivery])}` : ""}
				</summary>
				{row.evidence ? (
					<dl className={styles.evidence}>
						<Decision label={t("pulseGoal")} decision={row.evidence.goal} />
						{row.evidence.review.map((decision, at) => (
							<Decision
								key={`review-${at + 1}`}
								label={`${t("pulseReviewGate")} ${at + 1}`}
								decision={decision}
							/>
						))}
						{row.evidence.completion.map((decision, at) => (
							<Decision
								key={`completion-${at + 1}`}
								label={`${t("pulseCompletionGate")} ${at + 1}`}
								decision={decision}
							/>
						))}
					</dl>
				) : null}
			</details>
		</li>
	);
}

function Decision({ label, decision }: { readonly label: string; readonly decision: PulseDecision }) {
	const { t } = useMessages(messages);
	const explain =
		decision.verdict !== "unknown"
			? undefined
			: decision.reason === "not-tracked"
				? "pulseEvidenceNotTracked"
				: decision.reason === "stale"
					? "pulseEvidenceStale"
					: decision.reason === "checks-inconclusive"
						? "pulseEvidenceChecks"
						: undefined;
	return (
		<>
			<dt>{label}</dt>
			<dd>
				{t(VERDICT[decision.verdict])}
				{explain ? `: ${t(explain)}` : ""} ·{" "}
				<a href={decision.url} target="_blank" rel="noreferrer">
					{decision.url}
				</a>
			</dd>
		</>
	);
}
