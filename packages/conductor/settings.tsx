// The Conductor tools kind's Settings part beyond the switches (`switchesPage` `more`): the place policy — the
// defaults new objectives start from, the caps and guardrails a project cannot exceed, and (Expert) the raw policy
// JSON and reset. Each control saves one field through `setPolicy` (deep-merged and validated on the server); a
// viewer sees the values without edit controls, and a kept thing (`readOnly`) shows them read-only.

import { Button, Stack } from "@earendil-works/elanor-react";
import type { Context, Watchable } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	InputRow,
	PickRow,
	RowHeading,
	RowList,
	RowNote,
	SwitchRow,
	type ThingSettingsProps,
	useAction,
	useMessages,
	useWatch,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { LimitRow } from "@earendil-works/pi-roam/v1/web/harness";
import { useEffect, useState } from "react";
import { messages } from "./messages.ts";
import type { PolicyShape } from "./types.ts";

/** What this part reads and writes on the kind's thing, as the kind gives them through Read and Edit. */
type PolicyCan = {
	readonly read?: { readonly policy?: Watchable<PolicyShape> };
	readonly edit?: {
		setPolicy(args: { readonly patch: Record<string, unknown> }, ctx: Context): Promise<unknown>;
		resetPolicy(args: Record<string, never>, ctx: Context): Promise<unknown>;
	};
};

type Mode = "basic" | "advanced" | "expert";

/** The four model routing slots of the policy defaults. */
const MODEL_SLOTS = ["light", "general", "reasoning", "verification"] as const;

/** A label for a verifier requirement in the pages words. */
function verifierWord(t: (key: never) => string, value: PolicyShape["caps"]["verificationCap"]): string {
	const key = {
		off: "verifierOff",
		optional: "verifierOptional",
		critical: "verifierCritical",
		high: "verifierHigh",
	}[value];
	return (t as unknown as (name: string) => string)(key);
}

/** A model reference row: text edited in place with a Save button, empty meaning the session model (null). */
function ModelRefRow({
	label,
	description,
	value,
	onSave,
	readOnly,
	pending,
	dataKey,
}: {
	readonly label: string;
	readonly description: string;
	readonly value: string | null;
	readonly onSave: (value: string | null) => void;
	readonly readOnly: boolean;
	readonly pending: boolean;
	readonly dataKey: string;
}) {
	const shown = value ?? "";
	const [draft, setDraft] = useState(shown);
	useEffect(() => setDraft(shown), [shown]);
	const dirty = draft.trim() !== shown;
	const commit = (): void => {
		if (readOnly || pending || !dirty) return;
		const next = draft.trim();
		onSave(next === "" ? null : next);
	};
	return (
		<InputRow
			data={{ [`data-policy-model-${dataKey}`]: "" }}
			description={description}
			end={
				dirty && !readOnly ? (
					<Button
						data-policy-save={dataKey}
						disabled={pending}
						hierarchy="secondary"
						onClick={commit}
						pending={pending}
					>
						Save
					</Button>
				) : undefined
			}
			label={label}
			onChange={readOnly ? () => undefined : setDraft}
			onSubmit={commit}
			placeholder="Session model (provider/modelId)"
			value={draft}
		/>
	);
}

/** A comma-separated list edited in place with a Save button. */
function TextListRow({
	label,
	description,
	value,
	onSave,
	readOnly,
	pending,
	dataKey,
	placeholder,
}: {
	readonly label: string;
	readonly description: string;
	readonly value: readonly string[];
	readonly onSave: (value: string[]) => void;
	readonly readOnly: boolean;
	readonly pending: boolean;
	readonly dataKey: string;
	readonly placeholder?: string;
}) {
	const shown = value.join(", ");
	const [draft, setDraft] = useState(shown);
	useEffect(() => setDraft(shown), [shown]);
	const dirty = draft !== shown;
	const commit = (): void => {
		if (readOnly || pending || !dirty) return;
		const next = draft
			.split(",")
			.map((item) => item.trim())
			.filter((item) => item !== "");
		onSave(next);
	};
	return (
		<InputRow
			data={{ [`data-policy-list-${dataKey}`]: "" }}
			description={description}
			end={
				dirty && !readOnly ? (
					<Button
						data-policy-list-save={dataKey}
						disabled={pending}
						hierarchy="secondary"
						onClick={commit}
						pending={pending}
					>
						Save
					</Button>
				) : undefined
			}
			label={label}
			onChange={readOnly ? () => undefined : setDraft}
			onSubmit={commit}
			placeholder={placeholder}
			value={draft}
		/>
	);
}

/** A long text row (compaction instructions) edited in a textarea with a Save button. */
function LongTextRow({
	label,
	description,
	value,
	onSave,
	readOnly,
	pending,
	dataKey,
}: {
	readonly label: string;
	readonly description: string;
	readonly value: string;
	readonly onSave: (value: string) => void;
	readonly readOnly: boolean;
	readonly pending: boolean;
	readonly dataKey: string;
}) {
	const [draft, setDraft] = useState(value);
	useEffect(() => setDraft(value), [value]);
	const dirty = draft !== value;
	const commit = (): void => {
		if (readOnly || pending || !dirty) return;
		onSave(draft);
	};
	return (
		<ValueRow
			data={{ [`data-policy-text-${dataKey}`]: "" }}
			description={description}
			label={label}
			value={
				readOnly ? (
					<span>{value}</span>
				) : (
					<span style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6 }}>
						<textarea
							data-policy-textarea={dataKey}
							onChange={(event) => setDraft(event.target.value)}
							rows={3}
							style={{ width: "min(26rem, 60vw)", font: "inherit" }}
							value={draft}
						/>
						{dirty ? (
							<Button
								data-policy-text-save={dataKey}
								disabled={pending}
								hierarchy="secondary"
								onClick={commit}
								pending={pending}
							>
								Save
							</Button>
						) : null}
					</span>
				)
			}
		/>
	);
}

/** The raw policy JSON editor (Expert): parsed, applied as a deep-merged patch, validated on the server. */
function RawPolicyRow({
	policy,
	onApply,
	readOnly,
	pending,
}: {
	readonly policy: PolicyShape;
	readonly onApply: (patch: Record<string, unknown>, done: () => void) => void;
	readonly readOnly: boolean;
	readonly pending: boolean;
}) {
	const { t } = useMessages(messages);
	const json = JSON.stringify(policy, null, 2);
	const [draft, setDraft] = useState(json);
	const [editing, setEditing] = useState(false);
	const [localError, setLocalError] = useState<string | undefined>(undefined);
	useEffect(() => {
		if (!editing) setDraft(json);
	}, [json, editing]);
	const apply = (): void => {
		if (readOnly || pending) return;
		let parsed: unknown;
		try {
			parsed = JSON.parse(draft);
		} catch {
			setLocalError(t("rawPolicyInvalid"));
			return;
		}
		if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
			setLocalError(t("rawPolicyInvalid"));
			return;
		}
		setLocalError(undefined);
		onApply(parsed as Record<string, unknown>, () => setEditing(false));
	};
	return (
		<ValueRow
			data={{ "data-policy-raw": "" }}
			description={localError ?? t("rawPolicyLine")}
			label={t("rawPolicyLabel")}
			value={
				readOnly ? (
					<span>{t("rawPolicyLabel")}</span>
				) : (
					<span style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6 }}>
						<textarea
							data-policy-raw-textarea=""
							onChange={(event) => {
								setEditing(true);
								setDraft(event.target.value);
							}}
							onFocus={() => setEditing(true)}
							rows={8}
							spellCheck={false}
							style={{ width: "min(26rem, 60vw)", fontFamily: "monospace", fontSize: "0.85em" }}
							value={draft}
						/>
						{editing ? (
							<Button
								data-policy-raw-apply=""
								disabled={pending}
								hierarchy="secondary"
								onClick={apply}
								pending={pending}
							>
								{t("rawPolicyApply")}
							</Button>
						) : null}
					</span>
				)
			}
		/>
	);
}

/** The policy settings component shown after the switches in the Conductor kind's Settings part. */
export function ConductorPolicySettings({ held, readOnly }: ThingSettingsProps) {
	const { t } = useMessages(messages);
	const can = held.can as PolicyCan;
	const policy = useWatch(can.read?.policy);
	const action = useAction(held);
	const edit = readOnly ? undefined : can.edit;
	const [mode, setMode] = useState<Mode>("basic");
	const [confirmReset, setConfirmReset] = useState(false);
	const [rawError, setRawError] = useState<string | undefined>(undefined);
	if (policy === undefined) return null;
	const pending = action.pending;
	const save = (patch: Record<string, unknown>): void => {
		if (edit === undefined || pending) return;
		void action.run((ctx) => edit.setPolicy({ patch }, ctx));
	};
	const defaults = policy.defaults;
	const caps = policy.caps;
	const effectiveBudget = Math.max(0, defaults.targetCeilingTokens - 28_000);
	const verifierOptions = (["off", "optional", "critical", "high"] as const).map((value) => ({
		value,
		label: verifierWord(t as unknown as (key: never) => string, value),
	}));
	return (
		<Stack align="stretch" data-conductor-policy="" gap="xxSmall">
			<RowNote>{t("policyNote")}</RowNote>
			<div style={{ display: "flex", gap: 6 }}>
				{(["basic", "advanced", "expert"] as const).map((level) => (
					<Button
						aria-pressed={mode === level}
						data-policy-mode={level}
						hierarchy={mode === level ? "secondary" : "tertiary"}
						key={level}
						onClick={() => setMode(level)}
					>
						{level === "basic" ? t("modeBasic") : level === "advanced" ? t("modeAdvanced") : t("modeExpert")}
					</Button>
				))}
			</div>
			<RowHeading>{t("settingsHeadDefaults")}</RowHeading>
			<RowList data={{ "data-policy-group": "defaults" }}>
				<PickRow
					data={{ "data-policy-profile": "" }}
					description={t("profileLine")}
					label={t("profileLabel")}
					onPick={edit === undefined || pending ? undefined : (value) => save({ defaults: { profile: value } })}
					options={[
						{ value: "economy", label: t("profileEconomy") },
						{ value: "balanced", label: t("profileBalanced") },
						{ value: "thorough", label: t("profileThorough") },
					]}
					value={defaults.profile}
				/>
				<LimitRow
					data={{ "data-policy-concurrency": "" }}
					description={t("concurrencyLine")}
					format={(value) => t("agentsUnit", value)}
					label={t("concurrencyLabel")}
					onPick={
						edit === undefined || pending
							? undefined
							: (value) => save({ defaults: { maxConcurrentAgents: value } })
					}
					pending={pending}
					presets={[1, 2, 3, 5, 8]}
					value={defaults.maxConcurrentAgents}
				/>
				<LimitRow
					data={{ "data-policy-attempts": "" }}
					description={t("attemptsLine")}
					format={(value) => t("attemptsUnit", value)}
					label={t("attemptsLabel")}
					onPick={
						edit === undefined || pending ? undefined : (value) => save({ defaults: { maxAttempts: value } })
					}
					pending={pending}
					presets={[1, 2, 3, 5]}
					value={defaults.maxAttempts}
				/>
				<LimitRow
					data={{ "data-policy-ceiling": "" }}
					description={t("ceilingLine")}
					format={(value) => t("tokensUnit", value)}
					label={t("ceilingLabel")}
					onPick={
						edit === undefined || pending
							? undefined
							: (value) => save({ defaults: { targetCeilingTokens: value } })
					}
					pending={pending}
					presets={[100_000, 128_000, 250_000, 500_000]}
					value={defaults.targetCeilingTokens}
				/>
				<ValueRow
					data={{ "data-policy-effective-budget": "" }}
					description={t("effectiveBudgetLine")}
					label={t("effectiveBudgetLabel")}
					value={t("tokensUnit", effectiveBudget)}
				/>
				{MODEL_SLOTS.map((slot) => (
					<ModelRefRow
						dataKey={slot}
						description={t(
							slot === "light"
								? "modelLightLine"
								: slot === "general"
									? "modelGeneralLine"
									: slot === "reasoning"
										? "modelReasoningLine"
										: "modelVerificationLine",
						)}
						key={slot}
						label={t(
							slot === "light"
								? "modelLightLabel"
								: slot === "general"
									? "modelGeneralLabel"
									: slot === "reasoning"
										? "modelReasoningLabel"
										: "modelVerificationLabel",
						)}
						onSave={(value) => save({ defaults: { modelRouting: { [slot]: value } } })}
						pending={pending}
						readOnly={edit === undefined}
						value={defaults.modelRouting[slot]}
					/>
				))}
				{mode !== "basic" ? (
					<LongTextRow
						dataKey="instructions"
						description={t("instructionsLine")}
						label={t("instructionsLabel")}
						onSave={(value) => save({ defaults: { compactionInstructions: value } })}
						pending={pending}
						readOnly={edit === undefined}
						value={defaults.compactionInstructions}
					/>
				) : null}
			</RowList>
			{mode !== "basic" ? (
				<>
					<RowHeading>{t("settingsHeadGuardrails")}</RowHeading>
					<RowList data={{ "data-policy-group": "guardrails" }}>
						<PickRow
							data={{ "data-policy-cap-concurrency": "" }}
							description={t("capConcurrencyLine")}
							label={t("capConcurrencyLabel")}
							onPick={
								edit === undefined || pending
									? undefined
									: (value) =>
											save({
												caps: { maxConcurrentAgents: value === "none" ? null : Number(value) },
											})
							}
							options={[
								{ value: "none", label: t("noLimit") },
								{ value: "1", label: t("agentsUnit", 1) },
								{ value: "2", label: t("agentsUnit", 2) },
								{ value: "3", label: t("agentsUnit", 3) },
								{ value: "5", label: t("agentsUnit", 5) },
								{ value: "8", label: t("agentsUnit", 8) },
							]}
							value={caps.maxConcurrentAgents === null ? "none" : String(caps.maxConcurrentAgents)}
						/>
						<PickRow
							data={{ "data-policy-cap-tokens": "" }}
							description={t("capTotalTokensLine")}
							label={t("capTotalTokensLabel")}
							onPick={
								edit === undefined || pending
									? undefined
									: (value) => save({ caps: { maxTotalTokens: value === "none" ? null : Number(value) } })
							}
							options={[
								{ value: "none", label: t("noLimit") },
								{ value: "100000", label: t("tokensUnit", 100_000) },
								{ value: "1000000", label: t("tokensUnit", 1_000_000) },
								{ value: "5000000", label: t("tokensUnit", 5_000_000) },
							]}
							value={caps.maxTotalTokens === null ? "none" : String(caps.maxTotalTokens)}
						/>
						<SwitchRow
							checked={caps.allowDelegation}
							data={{ "data-policy-allow-delegation": "" }}
							description={t("allowDelegationLine")}
							disabled={edit === undefined || pending}
							label={t("allowDelegationLabel")}
							onChange={edit === undefined ? undefined : (on) => save({ caps: { allowDelegation: on } })}
						/>
						<PickRow
							data={{ "data-policy-verifier-cap": "" }}
							description={t("verifierCapLine")}
							label={t("verifierCapLabel")}
							onPick={
								edit === undefined || pending
									? undefined
									: (value) => save({ caps: { verificationCap: value } })
							}
							options={verifierOptions}
							value={caps.verificationCap}
						/>
						<SwitchRow
							checked={caps.allowValidationCommands}
							data={{ "data-policy-validation-commands": "" }}
							description={t("allowValidationCommandsLine")}
							disabled={edit === undefined || pending}
							label={t("allowValidationCommandsLabel")}
							onChange={edit === undefined ? undefined : (on) => save({ caps: { allowValidationCommands: on } })}
						/>
						<SwitchRow
							checked={caps.allowAgentConfig}
							data={{ "data-policy-agent-config": "" }}
							description={t("allowAgentConfigLine")}
							disabled={edit === undefined || pending}
							label={t("allowAgentConfigLabel")}
							onChange={edit === undefined ? undefined : (on) => save({ caps: { allowAgentConfig: on } })}
						/>
						<TextListRow
							dataKey="forbidden-tools"
							description={t("forbiddenToolsLine")}
							label={t("forbiddenToolsLabel")}
							onSave={(list) => save({ caps: { forbiddenSubagentTools: list } })}
							pending={pending}
							placeholder="bash, write"
							readOnly={edit === undefined}
							value={caps.forbiddenSubagentTools}
						/>
						<TextListRow
							dataKey="human-only"
							description={t("humanOnlyPathsLine")}
							label={t("humanOnlyPathsLabel")}
							onSave={(list) => save({ caps: { humanOnlyPaths: list } })}
							pending={pending}
							placeholder="budgets.*, validation.*"
							readOnly={edit === undefined}
							value={caps.humanOnlyPaths}
						/>
					</RowList>
					<RowHeading>{t("settingsHeadAdvanced")}</RowHeading>
					<RowList data={{ "data-policy-group": "advanced" }}>
						<ValueRow
							data={{ "data-policy-presets": "" }}
							description={t("presetsLine")}
							label={t("presetsLabel")}
							value=""
						/>
						{mode === "expert" ? (
							<RawPolicyRow
								onApply={(patch, done) => {
									if (edit === undefined) return;
									setRawError(undefined);
									void action
										.run((ctx) => edit.setPolicy({ patch }, ctx))
										.then((result) => {
											if (result.kind === "failed") {
												setRawError(result.error);
												return;
											}
											if (result.kind === "done") done();
										});
								}}
								pending={pending}
								policy={policy}
								readOnly={edit === undefined}
							/>
						) : null}
						<ValueRow
							data={{ "data-policy-reset": "" }}
							description={confirmReset ? t("resetPolicyConfirmLine") : t("resetPolicyLine")}
							label={confirmReset ? t("resetPolicyConfirm") : t("resetPolicyLabel")}
							value={
								edit === undefined ? (
									<span />
								) : confirmReset ? (
									<span style={{ display: "flex", gap: 6 }}>
										<Button
											data-policy-reset-cancel=""
											hierarchy="tertiary"
											onClick={() => setConfirmReset(false)}
										>
											{t("cancel")}
										</Button>
										<Button
											data-policy-reset-confirm=""
											hierarchy="secondary"
											semantic="negative"
											onClick={() => {
												setConfirmReset(false);
												void action.run((ctx) => edit.resetPolicy({}, ctx));
											}}
											pending={pending}
										>
											{t("resetPolicyConfirm")}
										</Button>
									</span>
								) : (
									<Button
										data-policy-reset-button=""
										hierarchy="secondary"
										onClick={() => setConfirmReset(true)}
									>
										{t("resetPolicyButton")}
									</Button>
								)
							}
						/>
					</RowList>
				</>
			) : null}
			<ErrorLine text={rawError ?? action.error} />
		</Stack>
	);
}
