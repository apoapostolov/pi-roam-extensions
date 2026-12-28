// The Add and Edit provider sheets (our own, not the built-in Make sheet), so the primary button reads Add when the
// provider is new and Edit when it is an existing saved one. The sheet title is the provider's name; there is no
// separate name field. The API key goes straight into Pi's vault on the server, never into the thing's state.

import { Button, Stack } from "@earendil-works/elanor-react";
import type { ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	InputRow,
	KeyIcon,
	PickRow,
	RowList,
	RowNote,
	RowSheet,
	useAction,
	useMakeIn,
	useMessages,
	useThing,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { type DecisionProviderId, DecisionProviderKind, type ProviderSummary } from "./contract.ts";
import { messages } from "./messages.ts";
import { type MessageKey, presetWords } from "./preset-words.ts";
import { PRESETS, presetOf } from "./protocols/presets.ts";

/** How short a provider key may be. */
export const MIN_PROVIDER_KEY = 8;

/** What is wrong with an Add provider form's fields (the message key), or undefined when it may be added. */
export function providerAddProblem(
	presetId: string,
	key: string,
	address: string,
	account: string,
): MessageKey | undefined {
	const preset = presetOf(presetId);
	if (preset === undefined) return "makeAddressRequired";
	const cleanKey = key.trim();
	if (cleanKey !== "" && cleanKey.length < MIN_PROVIDER_KEY) return "keyTooShort";
	if (preset.requiresKey && cleanKey === "") return "makeKeyRequired";
	const baseUrl = address.trim() === "" ? preset.baseUrl : address.trim();
	if (baseUrl === "") return "makeAddressRequired";
	if (preset.needsAccountId && account.trim() === "") return "makeAccountRequired";
	return undefined;
}

/** What is wrong with an Edit provider form's fields (the message key), or undefined when it may be saved. */
export function providerEditProblem(
	presetId: string,
	key: string,
	address: string,
	account: string,
): MessageKey | undefined {
	const cleanKey = key.trim();
	if (cleanKey !== "" && cleanKey.length < MIN_PROVIDER_KEY) return "keyTooShort";
	if (address.trim() === "") return "makeAddressRequired";
	const preset = presetOf(presetId);
	if (preset?.needsAccountId === true && account.trim() === "") return "makeAccountRequired";
	return undefined;
}

/** The Add provider sheet: preset, API key, endpoint and Cloudflare's account id; the title is the preset's name. */
export function DecisionProviderAddSheet({
	workspace,
	onClose,
	onAdded,
}: {
	readonly workspace: WorkspaceId;
	readonly onClose: () => void;
	readonly onAdded: (thing: ThingId) => void;
}) {
	const { t } = useMessages(messages);
	const makeIn = useMakeIn();
	const action = useAction();
	const [presetId, setPresetId] = useState<string>("typesafe");
	const [key, setKey] = useState("");
	const [address, setAddress] = useState("");
	const [account, setAccount] = useState("");
	const [problem, setProblem] = useState<string | undefined>(undefined);
	const preset = presetOf(presetId) ?? PRESETS[0]!;
	const words = presetWords(preset.id);
	const shownName = t(words[0]);
	const cleanKey = key.trim();
	const missing = providerAddProblem(preset.id, key, address, account);
	const missingLine = missing === undefined ? undefined : t(missing);
	const submit = () => {
		if (missing !== undefined || action.pending) return;
		setProblem(undefined);
		void action.run(async (ctx) => {
			const made = await makeIn(
				workspace,
				DecisionProviderKind,
				{
					name: shownName,
					input: {
						name: shownName,
						preset: preset.id,
						baseUrl: address.trim(),
						accountId: account.trim(),
						key: cleanKey,
					},
				},
				ctx,
			);
			onAdded(made.thing);
		});
	};
	return (
		<RowSheet
			Icon={KeyIcon}
			data={{ "data-decision-provider-sheet": "add" }}
			line={t(words[1])}
			onClose={onClose}
			title={shownName}
		>
			{() => (
				<Stack gap="xxSmall">
					<RowNote>{t("makeNote")}</RowNote>
					<RowList>
						<PickRow
							data={{ "data-decision-sheet-preset": preset.id }}
							label={t("makePresetLabel")}
							onPick={(value) => {
								setPresetId(value);
								setProblem(undefined);
							}}
							presentation="dropdown"
							options={PRESETS.map((entry) => ({ value: entry.id, label: t(presetWords(entry.id)[0]) }))}
							value={preset.id}
						/>
						<InputRow
							data={{ "data-decision-sheet-key": "" }}
							label={t("makeKeyLabel")}
							onChange={(value) => {
								setKey(value);
								setProblem(undefined);
							}}
							placeholder={t("makeKeyPlaceholder")}
							secret
							value={key}
						/>
						<InputRow
							data={{ "data-decision-sheet-address": "" }}
							label={t("makeAddressLabel")}
							onChange={(value) => {
								setAddress(value);
								setProblem(undefined);
							}}
							placeholder={preset.baseUrl}
							value={address}
						/>
						{preset.needsAccountId ? (
							<InputRow
								data={{ "data-decision-sheet-account": "" }}
								label={t("makeAccountLabel")}
								onChange={(value) => {
									setAccount(value);
									setProblem(undefined);
								}}
								value={account}
							/>
						) : null}
					</RowList>
					<ErrorLine text={problem ?? missingLine ?? action.error} />
					<Button disabled={missing !== undefined || action.pending} onClick={submit} pending={action.pending}>
						{t("providerSheetAdd")}
					</Button>
				</Stack>
			)}
		</RowSheet>
	);
}

/** What the Edit provider sheet reads about the saved provider: its connection and key state. */
const EDIT_READ = ["label", "preset", "baseUrl", "accountId", "keySet", "keyHint"] as const;

/** The Edit provider sheet: change a saved provider's endpoint (and account id) and optionally its API key. */
export function DecisionProviderEditSheet({
	workspace,
	provider,
	onClose,
	onSaved,
}: {
	readonly workspace: WorkspaceId;
	readonly provider: ProviderSummary;
	readonly onClose: () => void;
	readonly onSaved: () => void;
}) {
	const { t } = useMessages(messages);
	const hold = useThing(
		DecisionProviderKind,
		workspace,
		provider.provider as unknown as DecisionProviderId,
		EDIT_READ,
	);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const connect = held?.can.connect;
	const action = useAction(held);
	const [address, setAddress] = useState(provider.baseUrl);
	const [account, setAccount] = useState(provider.accountId);
	const [key, setKey] = useState("");
	const [problem, setProblem] = useState<string | undefined>(undefined);
	const preset = presetOf(provider.preset);
	const words = presetWords(provider.preset);
	const cleanAddress = address.trim();
	const cleanAccount = account.trim();
	const cleanKey = key.trim();
	const missing = providerEditProblem(provider.preset, key, address, account);
	const missingLine = missing === undefined ? undefined : t(missing);
	const dirty = cleanAddress !== provider.baseUrl || cleanAccount !== provider.accountId || cleanKey !== "";
	const endpointChanged = cleanAddress !== provider.baseUrl || cleanAccount !== provider.accountId;
	const submit = () => {
		if (connect === undefined || missing !== undefined || !dirty || action.pending) return;
		setProblem(undefined);
		void action
			.run(async (ctx) => {
				if (endpointChanged) {
					await connect.setEndpoint({ baseUrl: cleanAddress, accountId: cleanAccount }, ctx);
				}
				if (cleanKey !== "") await connect.setKey({ key: cleanKey }, ctx);
			})
			.then((result) => {
				if (result.kind === "done") onSaved();
			});
	};
	return (
		<RowSheet
			Icon={KeyIcon}
			data={{ "data-decision-provider-sheet": "edit" }}
			line={t(words[1])}
			onClose={onClose}
			title={provider.name}
		>
			{() => (
				<Stack gap="xxSmall">
					<RowList>
						<InputRow
							data={{ "data-decision-sheet-key": "" }}
							description={t("keyDescription")}
							label={t("keyLabel")}
							onChange={(value) => {
								setKey(value);
								setProblem(undefined);
							}}
							placeholder={provider.keySet ? t("keyPlaceholderKeep") : t("keyPlaceholder")}
							secret
							value={key}
						/>
						<InputRow
							data={{ "data-decision-sheet-address": "" }}
							description={t("connectionClearsKey")}
							label={t("connectionAddressLabel")}
							onChange={(value) => {
								setAddress(value);
								setProblem(undefined);
							}}
							placeholder={preset?.baseUrl ?? ""}
							value={address}
						/>
						{preset?.needsAccountId === true ? (
							<InputRow
								data={{ "data-decision-sheet-account": "" }}
								label={t("connectionAccountLabel")}
								onChange={(value) => {
									setAccount(value);
									setProblem(undefined);
								}}
								value={account}
							/>
						) : null}
					</RowList>
					<RowNote>{provider.keySet ? t("providerKeySet", provider.keyHint) : t("providerKeyMissing")}</RowNote>
					<ErrorLine text={problem ?? missingLine ?? action.error} />
					<Button
						disabled={connect === undefined || missing !== undefined || !dirty || action.pending}
						onClick={submit}
						pending={action.pending}
					>
						{t("providerSheetEdit")}
					</Button>
				</Stack>
			)}
		</RowSheet>
	);
}
