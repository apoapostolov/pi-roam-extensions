import { InputRow, type MakeProps, RowList, RowNote, useMakeState, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { messages } from "./messages.ts";
import { videoTarget } from "./videos.ts";

export function VideoTargetMake({ blocked, onState, prefill }: MakeProps<{ target: string }>) {
	const { t } = useMessages(messages);
	const [input, setInput] = useState(prefill?.target ?? "");
	const target = videoTarget(input)?.target;
	useMakeState(
		onState,
		() =>
			target === undefined
				? { kind: "missing", line: t("connectionVideoTargetInvalid") }
				: { kind: "ready", input: { target }, name: `${t("connectionVideoTargetTitle")} · ${target}` },
		[target, t],
	);
	return (
		<div inert={blocked ? true : undefined}>
			<RowNote>{t("connectionVideoTargetNote")}</RowNote>
			<RowList>
				<InputRow label={t("connectionVideoTargetLabel")} value={input} onChange={setInput} />
			</RowList>
			{target === undefined ? null : <RowNote>{target}</RowNote>}
		</div>
	);
}
