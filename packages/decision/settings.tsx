// The Decision API Settings part (the seeded Decision API thing): the Provider dropdown and the Classifier model
// dropdown (classifier models only), the request timeout, and the configured providers with an Add provider button
// and a way to open or edit each provider.

import { Button, Stack } from "@earendil-works/elanor-react";
import type { ThingId } from "@earendil-works/pi-roam/v1";
import {
	ActionRow,
	ErrorLine,
	InputRow,
	PickRow,
	RowHeading,
	RowList,
	RowNote,
	type ThingSettingsProps,
	useAction,
	useLinks,
	useMessages,
	useWatch,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import {
	type DecisionSettingsKind,
	MAX_TIMEOUT_MS,
	MIN_TIMEOUT_MS,
	type ModelEntry,
	type ProviderSummary,
} from "./contract.ts";
import "./decision.module.css";
import { messages } from "./messages.ts";
import { inputWord, presetWords } from "./preset-words.ts";
import { DecisionProviderAddSheet, DecisionProviderEditSheet } from "./provider-sheet.tsx";

/** What the part reads: its registration's `read` (`web.tsx`). */
export const SETTINGS_READ = ["provider", "model", "timeoutMs", "providers"] as const;

/** Whether a provider has what it needs to be called (its key, and Cloudflare's account id). */
function ready(provider: ProviderSummary): boolean {
	return provider.keySet && (provider.preset !== "cloudflare" || provider.accountId !== "");
}

/** One model's line: its inputs and price. */
function modelLine(
	model: ModelEntry,
	t: (key: Parameters<typeof messages.message>[0], ...args: never[]) => string,
): string {
	const inputs = model.input.map((input) => t(inputWord(input))).join(", ");
	const price = model.free
		? t("priceFree")
		: model.pricePerMTok > 0
			? t("pricePerMTok", model.pricePerMTok.toFixed(3) as never)
			: t("priceUnknown");
	return `${inputs} · ${price}`;
}

/** Which provider sheet is open: none, adding one, or editing a saved one. */
type OpenSheet = { readonly kind: "add" } | { readonly kind: "edit"; readonly provider: ProviderSummary } | undefined;

/** The Decision API Settings part. */
export function DecisionSettings({
	held,
	readOnly,
	workspace,
}: ThingSettingsProps<typeof DecisionSettingsKind, typeof SETTINGS_READ>) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const can = held.can;
	const provider = useWatch(can.read?.provider) ?? "";
	const model = useWatch(can.read?.model) ?? "";
	const timeoutMs = useWatch(can.read?.timeoutMs) ?? 10000;
	const providers = useWatch(can.read?.providers) ?? [];
	const edit = readOnly ? undefined : can.edit;
	const action = useAction(held);
	const [sheet, setSheet] = useState<OpenSheet>(undefined);
	const [providerDraft, setProviderDraft] = useState<string | undefined>(undefined);
	const [modelDraft, setModelDraft] = useState<string | undefined>(undefined);
	const [timeoutDraft, setTimeoutDraft] = useState<string | undefined>(undefined);
	const [problem, setProblem] = useState<string | undefined>(undefined);

	const open = (thing: ThingId | string) => {
		links.open({ kind: "thing", workspace, thing: thing as unknown as ThingId }, { kind: "settings" });
	};

	// The provider whose models the Classifier model dropdown offers: the picked one, else the selected one, else the first.
	const selectedProvider = providers.find((row) => row.provider === provider);
	const activeProvider = providers.find((row) => row.provider === providerDraft) ?? selectedProvider ?? providers[0];
	const providerOptions = providers.map((row) => ({
		value: row.provider,
		label: ready(row) ? row.name : `${row.name} (${t("selectionUnavailable")})`,
	}));
	const modelOptions = (activeProvider?.models ?? []).map((entry) => ({ value: entry.id, label: entry.name }));
	const currentModel = activeProvider !== undefined && activeProvider.provider === provider ? model : "";
	const modelValue = modelDraft ?? currentModel;
	const canPickModel = edit !== undefined && activeProvider !== undefined && ready(activeProvider);

	const pickProvider = (value: string) => {
		setProblem(undefined);
		setProviderDraft(value);
		setModelDraft(undefined);
	};
	const pickModel = (value: string) => {
		if (edit === undefined || activeProvider === undefined || action.pending) return;
		setProblem(undefined);
		setModelDraft(value);
		void action
			.run((ctx) => edit.select({ provider: activeProvider.provider, model: value }, ctx))
			.then((result) => {
				if (result.kind !== "done") setModelDraft(undefined);
			});
	};
	const timeoutText = timeoutDraft ?? String(timeoutMs);
	const saveTimeout = () => {
		if (edit === undefined || action.pending) return;
		const ms = Number(timeoutText.trim());
		if (!Number.isInteger(ms) || ms < MIN_TIMEOUT_MS || ms > MAX_TIMEOUT_MS) {
			setProblem(t("timeoutInvalid"));
			return;
		}
		setProblem(undefined);
		void action.run((ctx) => edit.setTimeoutMs({ ms }, ctx));
	};
	const selectedModelEntry = activeProvider?.models.find((entry) => entry.id === modelValue);

	return (
		<Stack aria-busy={action.pending} data-decision-settings="" gap="xxSmall">
			<RowNote>{t("settingsNote")}</RowNote>
			<RowHeading>{t("selectionHeading")}</RowHeading>
			<RowNote>{t("selectionNote")}</RowNote>
			{providers.length === 0 ? (
				<RowList>
					<ValueRow
						data={{ "data-decision-model-empty": "" }}
						label={t("selectionModelLabel")}
						value={t("selectionMissing")}
					/>
				</RowList>
			) : (
				<RowList>
					<PickRow
						data={{ "data-decision-provider-pick": activeProvider?.provider ?? "" }}
						description={t("selectionProviderNote")}
						label={t("selectionProviderLabel")}
						onPick={edit === undefined ? undefined : pickProvider}
						options={providerOptions}
						placeholder={t("selectionProviderPlaceholder")}
						presentation="dropdown"
						value={activeProvider?.provider ?? ""}
					/>
					<PickRow
						data={{ "data-decision-model-pick": modelValue }}
						description={selectedModelEntry === undefined ? undefined : modelLine(selectedModelEntry, t as never)}
						label={t("selectionModelLabel")}
						onPick={canPickModel ? pickModel : undefined}
						options={modelOptions}
						placeholder={t("selectionModelPlaceholder")}
						presentation="dropdown"
						value={canPickModel ? modelValue : ""}
					/>
				</RowList>
			)}
			{activeProvider !== undefined && !ready(activeProvider) ? (
				<RowList>
					<ActionRow
						data={{ "data-decision-open-provider": activeProvider.provider }}
						label={t("selectionProviderNeedsKey")}
						onChoose={() => open(activeProvider.provider)}
					/>
				</RowList>
			) : null}
			<RowList>
				<InputRow
					data={{ "data-decision-timeout": "" }}
					end={
						<Button
							disabled={edit === undefined || action.pending}
							hierarchy="secondary"
							onClick={saveTimeout}
							pending={action.pending}
						>
							{t("timeoutSave")}
						</Button>
					}
					label={t("timeoutLabel")}
					onChange={(value) => {
						setTimeoutDraft(value);
						setProblem(undefined);
					}}
					onSubmit={saveTimeout}
					value={timeoutText}
				/>
			</RowList>
			<RowNote>{t("timeoutNote")}</RowNote>
			<RowHeading>{t("providersHeading")}</RowHeading>
			<RowNote>{t("providersNote")}</RowNote>
			<RowList>
				{providers.length === 0 ? (
					<ValueRow
						data={{ "data-decision-provider-empty": "" }}
						label={t("providersHeading")}
						value={t("providersEmpty")}
					/>
				) : (
					providers.map((row) => {
						const words = presetWords(row.preset);
						const state = row.keySet ? t("providerKeySet", row.keyHint) : t("providerKeyMissing");
						const count = t("providerModelCount", row.models.length);
						return (
							<ValueRow
								key={row.provider}
								data={{ "data-decision-provider": row.provider }}
								description={`${t(words[1])} · ${state} · ${count}`}
								label={row.name}
								more={
									edit === undefined
										? undefined
										: { label: t("providerEdit"), onChoose: () => setSheet({ kind: "edit", provider: row }) }
								}
								onChoose={() => open(row.provider)}
								value={t(words[0])}
							/>
						);
					})
				)}
			</RowList>
			{edit !== undefined ? (
				<Button data-decision-add-provider="" hierarchy="secondary" onClick={() => setSheet({ kind: "add" })}>
					{t("providerAdd")}
				</Button>
			) : null}
			{sheet?.kind === "add" ? (
				<DecisionProviderAddSheet
					workspace={workspace}
					onAdded={(thing) => {
						setSheet(undefined);
						open(thing);
					}}
					onClose={() => setSheet(undefined)}
				/>
			) : null}
			{sheet?.kind === "edit" ? (
				<DecisionProviderEditSheet
					workspace={workspace}
					provider={sheet.provider}
					onClose={() => setSheet(undefined)}
					onSaved={() => setSheet(undefined)}
				/>
			) : null}
			<ErrorLine text={problem ?? action.error} />
		</Stack>
	);
}
