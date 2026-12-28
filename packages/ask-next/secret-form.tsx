// The secret card: a masked field whose value goes straight to the server route and Pi's vault, never into the
// request, draft, transcript or model. The card only receives a reference and a short hint back.

import { Button, Input } from "@earendil-works/elanor-react";
import { PAGE_SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import type { RequestFormProps } from "@earendil-works/pi-roam/v1/web";
import { ErrorLine, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import styles from "./ask-next.module.css";
import { SECRET_STORE_PATH, type SecretAnswer, type SecretInput } from "./contract.ts";
import { messages } from "./messages.ts";
import { SettledAnswer } from "./ui.tsx";

type Props = RequestFormProps<SecretInput, SecretAnswer>;

/** Reads a response body as a small record, whatever it holds. */
async function bodyOf(response: Response): Promise<Record<string, unknown>> {
	const parsed: unknown = await response.json().catch(() => null);
	return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
		? (parsed as Record<string, unknown>)
		: {};
}

export function SecretForm({ request, input, status, canAnswer, pending, failed, answer, decline, mine }: Props) {
	const { t } = useMessages(messages);
	const [value, setValue] = useState("");
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");

	if (status !== "open") {
		const text =
			typeof mine === "object" && mine !== null && typeof (mine as { readonly text?: unknown }).text === "string"
				? (mine as { readonly text: string }).text
				: t("secretSettled");
		return <SettledAnswer attrs={{ "data-secret-settled": "" }} label={t("secretSettled")} text={text} />;
	}

	const save = async () => {
		if (value === "" || busy || !canAnswer || pending) return;
		setBusy(true);
		setError("");
		try {
			const token = sessionStorage.getItem(PAGE_SIGN_IN_STORAGE);
			const response = await fetch(SECRET_STORE_PATH, {
				method: "POST",
				credentials: "same-origin",
				headers: {
					"content-type": "application/json",
					...(token === null ? {} : { authorization: `Bearer ${token}` }),
				},
				body: JSON.stringify({
					request,
					name: input.name,
					description: input.description,
					value,
					replace: input.replace,
				}),
			});
			const body = await bodyOf(response);
			if (response.status === 409 && body.error === "exists") {
				setError(t("secretExists"));
				return;
			}
			if (!response.ok || typeof body.ref !== "string") {
				setError(t("secretFailed"));
				return;
			}
			const hint = typeof body.hint === "string" ? body.hint : "••••";
			setValue("");
			await answer({ text: t("secretAnswer", input.name, body.ref, hint) });
		} catch {
			setError(t("secretFailed"));
		} finally {
			setBusy(false);
		}
	};

	const disabled = !canAnswer || pending || busy;

	return (
		<fieldset className={styles.root} data-secret-form="" aria-label={input.name}>
			<legend className={styles.legend}>{input.name}</legend>
			{input.description === "" ? null : <p className={styles.hint}>{input.description}</p>}
			{input.replace ? (
				<p className={styles.hint} data-secret-replace="">
					{t("secretReplaceNote")}
				</p>
			) : null}
			<label className={styles.secretField} htmlFor="ask-next-secret-input">
				<span className={styles.secretFieldLabel}>{t("secretField")}</span>
				<Input
					autoComplete="off"
					data-secret-input=""
					disabled={disabled}
					id="ask-next-secret-input"
					onValueChange={(next) => setValue(next)}
					placeholder={t("secretPlaceholder")}
					spellCheck={false}
					type="password"
					value={value}
				/>
			</label>
			<p className={styles.hint} data-secret-note="">
				{t("secretNoDraft")}
			</p>
			{failed || error !== "" ? <ErrorLine text={error !== "" ? error : t("secretFailed")} /> : null}
			<div className={styles.actions}>
				<p className={styles.artifactSummary} />
				<div className={styles.actionButtons}>
					<Button
						data-secret-dismiss=""
						disabled={disabled}
						hierarchy="tertiary"
						onClick={() => void decline()}
						type="button"
					>
						{t("secretLater")}
					</Button>
					<Button
						pending={busy}
						data-secret-submit=""
						disabled={disabled || value === ""}
						onClick={() => void save()}
						type="button"
					>
						{busy ? t("secretSaving") : t("secretSave")}
					</Button>
				</div>
			</div>
		</fieldset>
	);
}
