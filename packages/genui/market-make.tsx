import { InputRow, type MakeProps, RowList, RowNote, useMakeState, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { MARKET_CHART_URL } from "./connection-contract.ts";
import { isSymbol } from "./market.ts";
import { messages } from "./messages.ts";

/** A connection is bound permanently to exactly one validated ticker. */
export function MarketConnectionMake({ blocked, onState, prefill }: MakeProps<{ symbol: string }>) {
	const { t } = useMessages(messages);
	const [input, setInput] = useState(prefill?.symbol ?? "");
	const symbol = input.trim().toUpperCase();
	useMakeState(
		onState,
		() =>
			isSymbol(symbol)
				? { kind: "ready", input: { symbol }, name: `${t("connectionMarketTitle")} · ${symbol}` }
				: { kind: "missing", line: t("connectionMarketInvalid") },
		[symbol, t],
	);
	return (
		<div inert={blocked ? true : undefined}>
			<RowNote>{t("connectionMarketNote")}</RowNote>
			<RowList>
				<InputRow
					label={t("connectionMarketSymbol")}
					value={input}
					onChange={setInput}
					data={{ "data-genui-market-symbol": "" }}
				/>
			</RowList>
			{isSymbol(symbol) ? <RowNote>{MARKET_CHART_URL + encodeURIComponent(symbol)}</RowNote> : null}
		</div>
	);
}
