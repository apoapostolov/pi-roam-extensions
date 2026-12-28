// The vote card: a question with choices whose counts are live and whose options reorder from most selected to least
// selected as ballots arrive. One ballot per person, changeable while open; anonymous counts unless `showVoters`.

import { Button } from "@earendil-works/elanor-react";
import type { RequestFormProps } from "@earendil-works/pi-roam/v1/web";
import { ErrorLine, useMessages, useRequest } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useMemo, useState } from "react";
import styles from "./ask-next.module.css";
import type { VoteAnswer, VoteInput } from "./contract.ts";
import { messages } from "./messages.ts";
import { SettledAnswer } from "./ui.tsx";
import { ballotsOf, tallyVotes } from "./vote.ts";

type Props = RequestFormProps<VoteInput, VoteAnswer>;

/** The picks in a stored vote answer or draft, when readable. */
function picksOf(value: unknown): string[] {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return [];
	const picks = (value as { readonly picks?: unknown }).picks;
	return Array.isArray(picks) ? picks.filter((pick): pick is string => typeof pick === "string") : [];
}

/** Milliseconds as `m:ss`. */
function clock(ms: number): string {
	const total = Math.max(0, Math.ceil(ms / 1000));
	const minutes = Math.floor(total / 60);
	const seconds = total % 60;
	return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

/** The result text of a settled vote request, from its custom result. */
function settledText(result: unknown): string {
	if (typeof result === "object" && result !== null && !Array.isArray(result)) {
		const text = (result as { readonly text?: unknown }).text;
		if (typeof text === "string") return text;
	}
	return "";
}

export function VoteForm({
	request,
	input,
	draft,
	setDraft,
	status,
	canAnswer,
	pending,
	failed,
	answer,
	decline,
}: Props) {
	const { t } = useMessages(messages);
	const { view: live } = useRequest(request);
	const answers = live?.answers ?? [];
	const ballots = useMemo(
		() =>
			ballotsOf(
				answers.map((entry) => ({
					kind: "answer" as const,
					answer: entry.answer as VoteAnswer | null | undefined,
					person: entry.person,
				})),
			),
		[answers],
	);
	const liveTally = tallyVotes(input, ballots);
	const mine = picksOf(live?.yourAnswer);
	const [picked, setPicked] = useState<string[]>(() => {
		const fromDraft = picksOf(draft);
		return fromDraft.length > 0 ? fromDraft : mine;
	});
	useEffect(() => {
		const fromDraft = picksOf(draft);
		if (fromDraft.length > 0) setPicked(fromDraft);
	}, [draft]);
	useEffect(() => {
		if (mine.length > 0 && picked.length === 0) setPicked(mine);
	}, [mine, picked.length]);
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		if (status !== "open") return;
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, [status]);

	if (status !== "open") {
		const outcome = live?.outcome;
		const result = settledText(
			outcome !== null && outcome !== undefined && "result" in outcome ? outcome.result : undefined,
		);
		const text = result !== "" ? result : t("voteNoVotes");
		return <SettledAnswer attrs={{ "data-vote-settled": "" }} label={t("voteFinal")} text={text} />;
	}

	const keyOf = (list: readonly string[]) => [...list].sort().join("\u0000");
	const previewing = picked.length > 0 && keyOf(picked) !== keyOf(mine);
	let displayBallots = ballots;
	if (previewing) {
		const withoutMine = [...ballots];
		if (mine.length > 0) {
			const mineKey = keyOf(mine);
			const at = withoutMine.findIndex((one) => keyOf(one) === mineKey);
			if (at >= 0) withoutMine.splice(at, 1);
		}
		displayBallots = [...withoutMine, picked];
	}
	const tally = tallyVotes(input, displayBallots);
	const ranked = tally.order;
	const descOf = new Map(input.choices.map((choice) => [choice.label, choice.description]));
	const votersOf = (label: string): string[] => {
		if (!input.showVoters) return [];
		const names: string[] = [];
		for (const entry of answers) {
			const picks = picksOf(entry.answer);
			if (picks.includes(label)) names.push(entry.name ?? String(entry.person));
		}
		return names;
	};
	const canPick = canAnswer && !pending;
	const toggle = (label: string) => {
		if (!canPick) return;
		let next: string[];
		if (!input.multiple) next = [label];
		else if (picked.includes(label)) next = picked.filter((one) => one !== label);
		else next = [...picked, label];
		setPicked(next);
		setDraft({ picks: next });
	};
	const send = () => {
		if (!canPick || picked.length === 0) return;
		void answer({ picks: picked });
	};
	const countdown = live?.expiresAt === undefined ? "" : t("voteClosesIn", clock(live.expiresAt - now));
	const statusText = `${t("voteVotedCount", live?.answered ?? 0, live?.eligible ?? 0)}${countdown === "" ? "" : ` · ${countdown}`}${previewing ? ` · ${t("votePreview")}` : ""}`;
	const summary = `${t("voteBallots", liveTally.ballots)} · ${picked.length > 0 ? t("voteYourVote", picked.join(", ")) : t("voteNoVote")}`;
	const actionLabel = live?.youAnswered === true ? t("voteUpdate") : t("voteSubmit");

	return (
		<fieldset className={styles.root} data-vote-form="" aria-label={input.title}>
			<legend className={styles.legend}>{input.title}</legend>
			<span className={styles.artifactsStatusLine} data-vote-status="">
				{statusText}
			</span>
			{input.body === "" ? null : <p className={styles.hint}>{input.body}</p>}
			<p className={styles.hint}>{input.multiple ? t("voteHintMulti") : t("voteHintOne")}</p>
			<fieldset className={styles.voteList} aria-label={input.title}>
				{input.choices.map((choice, index) => {
					const votesByLabel = new Map(ranked.map((one) => [one.label, one.votes]));
					const entry = { label: choice.label, votes: votesByLabel.get(choice.label) ?? 0 };
					const selected = picked.includes(entry.label);
					const percent = tally.ballots === 0 ? 0 : Math.round((entry.votes / tally.ballots) * 100);
					const voters = votersOf(entry.label);
					return (
						// biome-ignore lint/a11y/useAriaPropsSupportedByRole: a radio or checkbox button; role and aria-checked are set together
						<button
							key={entry.label}
							type="button"
							role={input.multiple ? "checkbox" : "radio"}
							aria-checked={selected}
							aria-label={input.multiple ? undefined : `${entry.label} — ${t("voteVoteCount", entry.votes)}`}
							className={styles.voteRow}
							data-selected={selected ? "" : undefined}
							data-vote-option={entry.label}
							data-vote-order={index}
							data-vote-preview={previewing ? "" : undefined}
							disabled={!canPick}
							onClick={() => toggle(entry.label)}
						>
							<span className={styles.voteRank} aria-hidden="true">
								{index + 1}
							</span>
							<span className={styles.check} aria-hidden="true" data-on={selected ? "" : undefined}>
								{selected ? "✓" : null}
							</span>
							<span className={styles.voteBody}>
								<span className={styles.voteLabel}>{entry.label}</span>
								{(descOf.get(entry.label) ?? "") === "" ? null : (
									<span className={styles.voteDesc}>{descOf.get(entry.label)}</span>
								)}
								{voters.length === 0 ? null : (
									<span className={styles.voteVoters} data-vote-voters="">
										{voters.join(", ")}
									</span>
								)}
							</span>
							<span className={styles.voteCount}>
								<span className={styles.voteCountNumber}>{t("voteVoteCount", entry.votes)}</span>
								<span className={styles.votePercent}>{tally.ballots === 0 ? "0%" : `${percent}%`}</span>
							</span>
							<span className={styles.voteBar} aria-hidden="true" style={{ inlineSize: `${percent}%` }} />
						</button>
					);
				})}
			</fieldset>
			{input.quorum > 0 ? (
				<span className={styles.hint} data-vote-quorum="">
					{`${tally.ballots}/${input.quorum}`}
				</span>
			) : null}
			{failed ? <ErrorLine text={t("voteFailed")} /> : null}
			<div className={styles.actions}>
				<p className={styles.artifactSummary} data-vote-summary="">
					{summary}
				</p>
				<div className={styles.actionButtons}>
					<Button
						data-vote-dismiss=""
						disabled={pending}
						hierarchy="tertiary"
						onClick={() => void decline()}
						type="button"
					>
						{t("voteAbstain")}
					</Button>
					<Button
						data-vote-submit=""
						disabled={!canPick || picked.length === 0}
						onClick={send}
						pending={pending}
						type="button"
					>
						{actionLabel}
					</Button>
				</div>
			</div>
		</fieldset>
	);
}
