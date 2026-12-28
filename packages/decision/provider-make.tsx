// The provider kind's make form (the built-in Make sheet): pick a built-in preset, paste its API key, then confirm or
// change its endpoint (and Cloudflare's account id). There is no name field: the sheet's title is the provider's name
// (the preset's title, or the prefill's). The key goes straight into Pi's vault on the server, never into state.

import { Stack } from "@earendil-works/elanor-react";
import {
	InputRow,
	type MakeProps,
	PickRow,
	RowList,
	RowNote,
	useMakeState,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { ProviderInput } from "./contract.ts";
import { messages } from "./messages.ts";
import { presetWords } from "./preset-words.ts";
import { PRESETS, presetOf } from "./protocols/presets.ts";

/** What the make form submits. */
type Props = MakeProps<ProviderInput>;

/** The provider kind's make form. */
export function DecisionProviderMake({ onState, blocked, prefill }: Props) {
	const { t } = useMessages(messages);
	const [key, setKey] = useState<string>(prefill?.key ?? "");
	const [presetId, setPresetId] = useState<string>(prefill?.preset ?? "typesafe");
	const [address, setAddress] = useState<string>(prefill?.baseUrl ?? "");
	const [account, setAccount] = useState<string>(prefill?.accountId ?? "");
	const preset = presetOf(presetId) ?? PRESETS[0]!;
	const words = presetWords(preset.id);
	const effectiveAddress = address.trim() === "" ? preset.baseUrl : address.trim();
	const name = prefill?.name?.trim() || t(words[0]);
	const cleanKey = key.trim();
	useMakeState(onState, () => {
		if (cleanKey !== "" && cleanKey.length < 8) return { kind: "missing", line: t("keyTooShort") };
		if (preset.requiresKey && cleanKey === "") return { kind: "missing", line: t("makeKeyRequired") };
		if (effectiveAddress === "") return { kind: "missing", line: t("makeAddressRequired") };
		if (preset.needsAccountId && account.trim() === "") {
			return { kind: "missing", line: t("makeAccountRequired") };
		}
		return {
			kind: "ready",
			input: {
				name,
				preset: preset.id,
				baseUrl: address.trim(),
				accountId: account.trim(),
				key: cleanKey,
			},
			name,
		};
	}, [name, cleanKey, preset.id, preset.requiresKey, preset.needsAccountId, address, account, effectiveAddress, t]);
	return (
		<Stack data-decision-provider-make={blocked ? "blocked" : ""} gap="xxSmall" inert={blocked ? true : undefined}>
			<RowNote>{t("makeNote")}</RowNote>
			<RowList>
				<PickRow
					data={{ "data-decision-make-preset": preset.id }}
					label={t("makePresetLabel")}
					onPick={setPresetId}
					presentation="dropdown"
					options={PRESETS.map((entry) => ({ value: entry.id, label: t(presetWords(entry.id)[0]) }))}
					value={preset.id}
				/>
				<InputRow
					data={{ "data-decision-make-key": "" }}
					label={t("makeKeyLabel")}
					onChange={setKey}
					placeholder={t("makeKeyPlaceholder")}
					secret
					value={key}
				/>
				<InputRow
					data={{ "data-decision-make-address": "" }}
					label={t("makeAddressLabel")}
					onChange={setAddress}
					placeholder={preset.baseUrl}
					value={address}
				/>
				{preset.needsAccountId ? (
					<InputRow
						data={{ "data-decision-make-account": "" }}
						label={t("makeAccountLabel")}
						onChange={setAccount}
						value={account}
					/>
				) : null}
			</RowList>
			<RowNote>{t(words[1])}</RowNote>
		</Stack>
	);
}
