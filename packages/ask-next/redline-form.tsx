// The redline review card: each markdown section or diff hunk is accepted, rejected or edited with an optional
// comment; all blocks must be decided; the verdict is inferred or overridden before sending.

import { Button, TextArea } from "@earendil-works/elanor-react";
import type { RequestFormProps } from "@earendil-works/pi-roam/v1/web";
import { ErrorLine, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useMemo, useState } from "react";
import styles from "./ask-next.module.css";
import type { RedlineAnswer, RedlineBlockDecision, RedlineInput } from "./contract.ts";
import { messages } from "./messages.ts";
import { buildRedlineResult, inferRedlineVerdict, redlineComplete } from "./redline.ts";
import { OptionRow, SettledAnswer } from "./ui.tsx";

type Props = RequestFormProps<RedlineInput, RedlineAnswer>;
type Choice = "" | "accept" | "reject" | "edit";
type BlockState = { decision: Choice; edited: string; comment: string };

export function RedlineForm({ input, status, canAnswer, pending, failed, answer, mine }: Props) {
	const { t } = useMessages(messages);
	const initial = useMemo<BlockState[]>(
		() => input.blocks.map((block) => ({ decision: "", edited: block.body, comment: "" })),
		[input.blocks],
	);
	const [states, setStates] = useState<BlockState[]>(initial);
	const [override, setOverride] = useState<"" | "approve" | "changes">("");
	const [error, setError] = useState("");

	const decided = states.filter((state) => state.decision !== "").length;
	const partial: RedlineBlockDecision[] = states.flatMap((state, index) =>
		state.decision === ""
			? []
			: [
					{
						index,
						decision: state.decision,
						edited: state.decision === "edit" ? state.edited : "",
						comment: state.comment,
					},
				],
	);
	const inferred = inferRedlineVerdict(partial);
	const verdict = override === "" ? inferred : override;
	const complete = redlineComplete(partial, input.blocks.length);

	if (status !== "open") {
		let text = "";
		let label = t("redlineSettledApprove");
		if (typeof mine === "object" && mine !== null && Array.isArray((mine as RedlineAnswer).blocks)) {
			try {
				const result = buildRedlineResult(input, mine as RedlineAnswer);
				text = result.text;
				label = result.verdict === "approve" ? t("redlineSettledApprove") : t("redlineSettledChanges");
			} catch {
				text = "";
			}
		}
		return <SettledAnswer attrs={{ "data-redline-settled": "" }} label={label} text={text} />;
	}

	const update = (index: number, patch: Partial<BlockState>) => {
		setStates((current) => current.map((state, at) => (at === index ? { ...state, ...patch } : state)));
	};
	const submit = () => {
		if (!canAnswer || pending || !complete) return;
		setError("");
		void Promise.resolve(
			answer({
				verdict,
				blocks: partial.map((block) => ({
					index: block.index,
					decision: block.decision,
					edited: block.edited,
					comment: block.comment.trim(),
				})),
			}),
		).catch(() => setError(t("redlineFailed")));
	};

	return (
		<fieldset className={styles.root} data-redline-form="" aria-label={input.title}>
			<legend className={styles.legend}>{input.title}</legend>
			{input.intro === "" ? null : <p className={styles.hint}>{input.intro}</p>}
			<p className={styles.hint}>{t("redlineIntro")}</p>
			<span className={styles.artifactsStatusLine} data-redline-progress="">
				{t("redlineProgress", decided, input.blocks.length)}
			</span>
			<div className={styles.redlineBlocks}>
				{input.blocks.map((block, index) => {
					const state = states[index] ?? { decision: "", edited: block.body, comment: "" };
					const selected = state.decision === "edit";
					return (
						<section
							key={`${index}-${block.title}`}
							className={styles.redlineBlock}
							data-redline-block={index}
							data-redline-decision={state.decision === "" ? undefined : state.decision}
						>
							<h3 className={styles.redlineBlockTitle}>
								{block.title === "" ? `${t("redlineBlock")} ${index + 1}` : `${index + 1}. ${block.title}`}
							</h3>
							{selected ? (
								<TextArea
									aria-label={t("redlineEdited")}
									className={styles.field}
									data-redline-edit={index}
									disabled={!canAnswer || pending}
									onValueChange={(text) => update(index, { edited: text })}
									rows={Math.min(12, Math.max(3, block.body.split("\n").length + 1))}
									value={state.edited}
								/>
							) : (
								<pre className={styles.consentDetails} data-redline-body={index}>
									{block.body}
								</pre>
							)}
							<div className={styles.redlineActions}>
								<Button
									data-redline-accept={index}
									disabled={!canAnswer || pending}
									hierarchy={state.decision === "accept" ? "secondary" : "tertiary"}
									onClick={() => update(index, { decision: "accept" })}
									type="button"
								>
									{t("redlineAccept")}
								</Button>
								<Button
									data-redline-reject={index}
									disabled={!canAnswer || pending}
									hierarchy={state.decision === "reject" ? "secondary" : "tertiary"}
									onClick={() => update(index, { decision: "reject" })}
									type="button"
								>
									{t("redlineReject")}
								</Button>
								<Button
									data-redline-edit-button={index}
									disabled={!canAnswer || pending}
									hierarchy={selected ? "secondary" : "tertiary"}
									onClick={() => update(index, { decision: "edit" })}
									type="button"
								>
									{t("redlineEdit")}
								</Button>
							</div>
							<TextArea
								aria-label={t("redlineComment")}
								className={styles.otherInput}
								data-redline-comment={index}
								disabled={!canAnswer || pending}
								onValueChange={(text) => update(index, { comment: text })}
								placeholder={t("redlineCommentPlaceholder")}
								rows={2}
								value={state.comment}
							/>
						</section>
					);
				})}
			</div>
			<fieldset className={styles.optionList} aria-label={t("redlineVerdict")}>
				<legend className={styles.sectionLabel}>{t("redlineVerdict")}</legend>
				<OptionRow
					multiple={false}
					selected={verdict === "approve"}
					disabled={!canAnswer || pending}
					label={t("redlineApprove")}
					meta={override === "" ? t("redlineInferred") : undefined}
					attrs={{ "data-redline-verdict": "approve" }}
					onSelect={() => setOverride("approve")}
				/>
				<OptionRow
					multiple={false}
					selected={verdict === "changes"}
					disabled={!canAnswer || pending}
					label={t("redlineRequestChanges")}
					meta={override === "" ? t("redlineInferred") : undefined}
					attrs={{ "data-redline-verdict": "changes" }}
					onSelect={() => setOverride("changes")}
				/>
			</fieldset>
			{failed || error !== "" ? <ErrorLine text={error !== "" ? error : t("redlineFailed")} /> : null}
			<div className={styles.actions}>
				<p className={styles.artifactSummary}>{t("redlineProgress", decided, input.blocks.length)}</p>
				<div className={styles.actionButtons}>
					<Button
						data-redline-submit=""
						disabled={!canAnswer || pending || !complete}
						onClick={submit}
						pending={pending}
						type="button"
					>
						{t("redlineSubmit")}
					</Button>
				</div>
			</div>
		</fieldset>
	);
}
