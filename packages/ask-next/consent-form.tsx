// The consent card: exact action preview, impact bullets, risk, offered scopes, a typed phrase for high-risk actions
// and allow/deny. The decision goes to the server route, which validates it, records scoped grants and settles the
// request; the value is never a free-form chat approval.

import { Button, Input, TextArea } from "@earendil-works/elanor-react";
import { PAGE_SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import type { RequestFormProps } from "@earendil-works/pi-roam/v1/web";
import { ErrorLine, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import styles from "./ask-next.module.css";
import { CONSENT_STORE_PATH, type ConsentAnswer, type ConsentInput, type ConsentScope } from "./contract.ts";
import { messages } from "./messages.ts";
import { OptionRow, SettledAnswer } from "./ui.tsx";

type Props = RequestFormProps<ConsentInput, ConsentAnswer>;

export function ConsentForm({ request, input, status, canAnswer, pending, failed, mine }: Props) {
	const { t } = useMessages(messages);
	const [scope, setScope] = useState<ConsentScope>(input.scopes[0] ?? "once");
	const [typed, setTyped] = useState("");
	const [reason, setReason] = useState("");
	const [busy, setBusy] = useState<"" | "allow" | "deny">("");
	const [error, setError] = useState("");
	const [done, setDone] = useState(false);

	if (status !== "open") {
		const decision =
			typeof mine === "object" &&
			mine !== null &&
			typeof (mine as { readonly decision?: unknown }).decision === "string"
				? (mine as { readonly decision: string }).decision
				: "";
		if (decision === "allow") {
			return (
				<SettledAnswer
					attrs={{ "data-consent-settled": "" }}
					label={t("consentSettledAllow")}
					text={input.action.summary}
				/>
			);
		}
		if (decision === "deny") {
			return (
				<SettledAnswer
					attrs={{ "data-consent-settled": "" }}
					label={t("consentSettledDeny")}
					text={input.action.summary}
				/>
			);
		}
		return (
			<SettledAnswer attrs={{ "data-consent-settled": "" }} label={t("consentLabel")} text={input.action.summary} />
		);
	}

	const scopeLabel = (one: ConsentScope) =>
		one === "once" ? t("consentScopeOnce") : one === "session" ? t("consentScopeSession") : t("consentScopePlace");
	const riskLabel = (risk: ConsentInput["risk"]) =>
		risk === "low" ? t("consentRiskLow") : risk === "high" ? t("consentRiskHigh") : t("consentRiskMedium");
	const phraseOk = input.risk !== "high" || typed.trim() === input.phrase;
	const disabled = !canAnswer || pending || busy !== "" || done;
	const send = async (decision: "allow" | "deny") => {
		if (disabled) return;
		if (decision === "allow" && !phraseOk) {
			setError(t("consentMismatch"));
			return;
		}
		setBusy(decision);
		setError("");
		try {
			const token = sessionStorage.getItem(PAGE_SIGN_IN_STORAGE);
			const response = await fetch(CONSENT_STORE_PATH, {
				method: "POST",
				credentials: "same-origin",
				headers: {
					"content-type": "application/json",
					...(token === null ? {} : { authorization: `Bearer ${token}` }),
				},
				body: JSON.stringify({
					request,
					decision,
					scope,
					typed,
					reason: decision === "deny" ? reason : "",
				}),
			});
			if (!response.ok) {
				setError(response.status === 400 && !phraseOk ? t("consentMismatch") : t("consentFailed"));
				return;
			}
			setDone(true);
		} catch {
			setError(t("consentFailed"));
		} finally {
			setBusy("");
		}
	};

	return (
		<fieldset className={styles.root} data-consent-form="" aria-label={input.action.summary}>
			<legend className={styles.legend}>{input.action.summary}</legend>
			<div className={styles.consentMeta} data-consent-action="">
				<span className={styles.tag} data-consent-kind={input.action.kind}>
					{input.action.kind}
				</span>
				<span className={styles.tag} data-consent-risk={input.risk}>
					{riskLabel(input.risk)}
				</span>
			</div>
			{input.action.details === "" ? null : (
				<pre className={styles.consentDetails} data-consent-details="">
					{input.action.details}
				</pre>
			)}
			<p className={styles.hint}>{t("consentImpacts")}</p>
			<ul className={styles.consentImpacts} data-consent-impacts="">
				{input.impacts.map((impact) => (
					<li key={impact}>{impact}</li>
				))}
			</ul>
			<p className={styles.hint}>{t("consentScope")}</p>
			<fieldset className={styles.consentScopes} aria-label={t("consentScope")}>
				{input.scopes.map((one) => (
					<OptionRow
						key={one}
						multiple={false}
						selected={scope === one}
						disabled={disabled}
						label={scopeLabel(one)}
						attrs={{ "data-consent-scope": one }}
						onSelect={() => setScope(one)}
					/>
				))}
			</fieldset>
			{input.risk === "high" ? (
				<>
					<label className={styles.secretField} htmlFor="ask-next-consent-phrase">
						<span className={styles.secretFieldLabel}>{t("consentPhraseHint", input.phrase)}</span>
						<Input
							aria-describedby="ask-next-consent-phrase-status"
							autoComplete="off"
							data-consent-phrase=""
							disabled={disabled}
							id="ask-next-consent-phrase"
							onValueChange={(next) => {
								setTyped(next);
								if (error !== "") setError("");
							}}
							placeholder={t("consentTypedPlaceholder")}
							spellCheck={false}
							value={typed}
						/>
					</label>
					<span
						aria-live="polite"
						className={styles.hint}
						data-consent-phrase-status=""
						id="ask-next-consent-phrase-status"
					>
						{typed.trim() === ""
							? t("consentPhraseRequired", input.phrase)
							: phraseOk
								? t("consentPhraseReady")
								: t("consentMismatch")}
					</span>
				</>
			) : null}
			<TextArea
				aria-label={t("consentReason")}
				className={styles.otherInput}
				data-consent-reason=""
				disabled={disabled}
				onValueChange={setReason}
				placeholder={t("consentReasonPlaceholder")}
				rows={2}
				value={reason}
			/>
			{failed || error !== "" ? <ErrorLine text={error !== "" ? error : t("consentFailed")} /> : null}
			<div className={styles.actions}>
				<p className={styles.artifactSummary} />
				<div className={styles.actionButtons}>
					<Button
						data-consent-deny=""
						disabled={disabled}
						hierarchy="tertiary"
						onClick={() => void send("deny")}
						pending={busy === "deny"}
						type="button"
					>
						{t("consentDeny")}
					</Button>
					<Button
						data-consent-allow=""
						disabled={disabled || !phraseOk}
						onClick={() => void send("allow")}
						pending={busy === "allow"}
						type="button"
					>
						{t("consentAllow")}
					</Button>
				</div>
			</div>
		</fieldset>
	);
}
