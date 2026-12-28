// The provider kind's Settings part: the endpoint (and Cloudflare's account id), the API key (write-only, kept in
// Pi's vault), the classifier model catalog (refresh, test). Only classifier models appear.

import { Button, Stack } from "@earendil-works/elanor-react";
import {
	ErrorLine,
	InputRow,
	PickRow,
	RowHeading,
	RowList,
	RowNote,
	type ThingSettingsProps,
	useAction,
	useMessages,
	useWatch,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import type { DecisionProviderKind, ModelEntry } from "./contract.ts";
import styles from "./decision.module.css";
import { messages } from "./messages.ts";
import { inputWord, presetWords } from "./preset-words.ts";

/** What the part reads: its registration's `read` (`web.tsx`). */
export const PROVIDER_READ = [
	"label",
	"preset",
	"protocol",
	"baseUrl",
	"accountId",
	"keySet",
	"keyHint",
	"models",
	"modelsAt",
	"lastError",
] as const;

/** How short a provider key may be. */
const MIN_KEY = 8;

/** What testing one model answered: success with its speed, or the failure line. */
type TestState = { readonly ok: true; readonly latencyMs: number } | { readonly ok: false; readonly message: string };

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

/** The provider kind's Settings part. */
export function DecisionProviderSettings({
	held,
	readOnly,
}: ThingSettingsProps<typeof DecisionProviderKind, typeof PROVIDER_READ>) {
	const { t } = useMessages(messages);
	const can = held.can;
	const label = useWatch(can.read?.label) ?? "";
	const preset = useWatch(can.read?.preset) ?? "";
	const baseUrl = useWatch(can.read?.baseUrl) ?? "";
	const accountId = useWatch(can.read?.accountId) ?? "";
	const keySet = useWatch(can.read?.keySet) ?? false;
	const keyHint = useWatch(can.read?.keyHint) ?? "";
	const models = useWatch(can.read?.models) ?? [];
	const lastError = useWatch(can.read?.lastError) ?? "";
	const connect = readOnly ? undefined : can.connect;
	const manage = readOnly ? undefined : can.manage;
	const action = useAction(held);
	const [address, setAddress] = useState<string | undefined>(undefined);
	const [account, setAccount] = useState<string | undefined>(undefined);
	const [key, setKey] = useState("");
	const [testModel, setTestModel] = useState<string | undefined>(undefined);
	const [testState, setTestState] = useState<TestState | undefined>(undefined);
	const [problem, setProblem] = useState<string | undefined>(undefined);
	const words = presetWords(preset);
	useEffect(() => {
		setAddress(undefined);
		setAccount(undefined);
	}, []);
	const shownAddress = address ?? baseUrl;
	const shownAccount = account ?? accountId;
	const selectedModel = testModel ?? models[0]?.id ?? "";

	const saveEndpoint = () => {
		if (connect === undefined || action.pending) return;
		setProblem(undefined);
		void action.run((ctx) =>
			connect.setEndpoint({ baseUrl: shownAddress.trim(), accountId: shownAccount.trim() }, ctx),
		);
	};
	const saveKey = () => {
		if (connect === undefined || action.pending) return;
		const clean = key.trim();
		if (clean.length < MIN_KEY) {
			setProblem(t("keyTooShort"));
			return;
		}
		setProblem(undefined);
		void action
			.run((ctx) => connect.setKey({ key: clean }, ctx))
			.then((result) => {
				if (result.kind === "done") setKey("");
			});
	};
	const removeKey = () => {
		if (connect === undefined || action.pending) return;
		setProblem(undefined);
		void action.run((ctx) => connect.removeKey({}, ctx));
	};
	const refresh = () => {
		if (manage === undefined || action.pending) return;
		setProblem(undefined);
		void action.run((ctx) => manage.refreshModels({}, ctx));
	};
	const runTest = () => {
		if (manage === undefined || action.pending || selectedModel === "") return;
		setProblem(undefined);
		setTestState(undefined);
		void action.run(async (ctx) => {
			const result = await manage.test({ model: selectedModel }, ctx);
			setTestState(
				result.ok
					? { ok: true, latencyMs: result.latencyMs }
					: {
							ok: false,
							message: t("modelTestFailed", (result.errorMessage ?? result.errorKind ?? "") as never),
						},
			);
			return result;
		});
	};
	const testSucceeded = testState?.ok === true;

	return (
		<Stack aria-busy={action.pending} data-decision-provider-settings="" gap="xxSmall">
			<RowNote>{t("providerNote")}</RowNote>
			<RowHeading>{t("connectionHeading")}</RowHeading>
			<RowList>
				<ValueRow
					data={{ "data-decision-provider-preset": preset }}
					description={t(words[1])}
					label={t("makePresetLabel")}
					value={`${t(words[0])} · ${label}`}
				/>
				<InputRow
					data={{ "data-decision-provider-address": "" }}
					description={t("connectionClearsKey")}
					label={t("connectionAddressLabel")}
					onChange={(value) => {
						setAddress(value);
						setProblem(undefined);
					}}
					onSubmit={saveEndpoint}
					value={shownAddress}
				/>
				{preset === "cloudflare" ? (
					<InputRow
						data={{ "data-decision-provider-account": "" }}
						label={t("connectionAccountLabel")}
						onChange={(value) => {
							setAccount(value);
							setProblem(undefined);
						}}
						onSubmit={saveEndpoint}
						value={shownAccount}
					/>
				) : null}
			</RowList>
			{connect !== undefined ? (
				<div className={styles.end}>
					<Button disabled={action.pending} hierarchy="secondary" onClick={saveEndpoint} pending={action.pending}>
						{t("connectionSave")}
					</Button>
				</div>
			) : null}
			<RowHeading>{t("keyHeading")}</RowHeading>
			<RowList>
				<ValueRow
					data={{ "data-decision-provider-key-state": keySet ? "set" : "unset" }}
					description={t("keyDescription")}
					label={t("keyLabel")}
					more={keySet && connect !== undefined ? { label: t("keyRemove"), onChoose: removeKey } : undefined}
					value={keySet ? t("providerKeySet", keyHint) : t("providerKeyMissing")}
				/>
				{connect !== undefined ? (
					<InputRow
						data={{ "data-decision-provider-key": "" }}
						end={
							<Button disabled={action.pending} hierarchy="secondary" onClick={saveKey} pending={action.pending}>
								{t("keySave")}
							</Button>
						}
						label={t("keyLabel")}
						onChange={(value) => {
							setKey(value);
							setProblem(undefined);
						}}
						onSubmit={saveKey}
						placeholder={t("keyPlaceholder")}
						secret
						value={key}
					/>
				) : null}
			</RowList>
			<div className={styles.modelsHead} data-decision-models-head="">
				<div className={styles.modelsText}>
					<RowHeading>{t("modelsHeading")}</RowHeading>
					<RowNote>{t("modelsNote")}</RowNote>
				</div>
				{manage !== undefined ? (
					<Button
						data-decision-provider-refresh=""
						density="compact"
						disabled={action.pending}
						hierarchy="secondary"
						onClick={refresh}
						pending={action.pending}
					>
						{t("modelsRefresh")}
					</Button>
				) : null}
			</div>
			<RowList>
				{models.length === 0 ? (
					<ValueRow
						data={{ "data-decision-provider-models-empty": "" }}
						label={t("modelsHeading")}
						value={t("modelsEmpty")}
					/>
				) : (
					models.map((model) => (
						<ValueRow
							key={model.id}
							data={{ "data-decision-provider-model": model.id }}
							description={modelLine(model, t as never)}
							label={model.name}
							value={model.id}
						/>
					))
				)}
			</RowList>
			{manage !== undefined && models.length > 0 ? (
				<RowList>
					<PickRow
						data={{ "data-decision-provider-test-model": selectedModel }}
						label={t("modelTestPick")}
						onPick={(value) => {
							setTestModel(value);
							setTestState(undefined);
						}}
						presentation="dropdown"
						options={models.map((model) => ({ value: model.id, label: model.name }))}
						value={selectedModel}
					/>
					<Button
						data-decision-provider-test=""
						disabled={action.pending}
						hierarchy="secondary"
						onClick={runTest}
						pending={action.pending}
						semantic={testSucceeded ? "positive" : "neutral"}
					>
						{testSucceeded ? t("modelTestSuccess", testState.latencyMs) : t("modelTest")}
					</Button>
				</RowList>
			) : null}
			{lastError !== "" ? <ErrorLine text={`${t("lastError")}: ${lastError}`} /> : null}
			<ErrorLine text={problem ?? (testState?.ok === false ? testState.message : undefined) ?? action.error} />
		</Stack>
	);
}
