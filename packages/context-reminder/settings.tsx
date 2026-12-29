// The screen tied to Pi: a reminder's settings, the form of a new one, and the line a reminder leaves in the chat.

import { Marker } from "@earendil-works/elanor-react";
import {
	type MakeProps,
	type ThingSettingsProps,
	useAction,
	useMakeState,
	useMe,
	useMessages,
	useWatch,
} from "@earendil-works/pi-roam/v1/web";
import type { EntryRendererProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useState } from "react";
import { DEFAULTS, type ReminderKind, type Settings, type SomeSettings } from "./contract.ts";
import { messages } from "./messages.ts";
import type { ReminderData } from "./reminder.ts";
import { ReminderScreen, type ReminderTexts } from "./screen.tsx";
import { reminderText } from "./text.ts";

function useTexts(): ReminderTexts {
	const { t } = useMessages(messages);
	return {
		note: t("note"),
		on: t("on"),
		when: t("when"),
		early: t("early"),
		balanced: t("balanced"),
		late: t("late"),
		large: t("large"),
		small: t("small"),
		first: t("first"),
		step: t("step"),
		handoff: t("handoff"),
		self: t("self"),
		ask: t("ask"),
		handoffNote: t("handoffNote"),
		ownerOnly: t("ownerOnly"),
		reads: t("reads"),
		window: (tokens) => t("window", tokens),
		firstValue: (tokens) => t("firstValue", tokens),
		stepValue: (tokens) => t("stepValue", tokens),
		tokens: (tokens) => t("tokens", tokens),
		compacts: (tokens) => t("compacts", tokens),
		rule: (first, step) => t("rule", first, step),
		count: (reminders) => t("count", reminders),
		message: (tokens, handoff) => reminderText(tokens, true, handoff),
	};
}

/** Whether the reader is an owner of this Pi; the server asks again. */
function useOwner(): boolean {
	const me = useMe();
	return me?.kind === "person" && me.owner;
}

export function ReminderSettings({
	held,
	readOnly,
}: Pick<ThingSettingsProps<typeof ReminderKind>, "held" | "readOnly">) {
	const texts = useTexts();
	const settings = useWatch(held.can.read?.settings);
	const owner = useOwner();
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	if (settings === undefined) return null;
	return (
		<ReminderScreen
			busy={action.pending}
			data={settings}
			error={action.error}
			owner={owner}
			onChange={edit === undefined ? undefined : (change) => action.run((ctx) => edit.set(change, ctx))}
			texts={texts}
		/>
	);
}

/** A nearer one made: it starts from the defaults, and applies instead of the one above. */
export function ReminderMake({ blocked, onState, prefill }: MakeProps<SomeSettings>) {
	const texts = useTexts();
	const owner = useOwner();
	const [settings, setSettings] = useState<Settings>({ ...DEFAULTS, ...prefill });
	// Made by anyone but an owner it permits nothing, and names no choice.
	useMakeState(onState, () => {
		const { handoff, ...rest } = settings;
		return { kind: "ready", input: owner ? { ...rest, handoff } : rest };
	}, [settings, owner]);
	return (
		<ReminderScreen
			busy={blocked}
			owner={owner}
			data={owner ? settings : { ...settings, handoff: "ask" }}
			onChange={(change) => setSettings({ ...settings, ...change })}
			texts={texts}
		/>
	);
}

/** One quiet line where the reminder came, instead of a message by someone. */
export function ReminderLine({ entry }: Pick<EntryRendererProps<ReminderData>, "entry">) {
	const { t } = useMessages(messages);
	return (
		<Marker.Root data-reminder-said={entry.data.mark} placement="center">
			<Marker.Label>{t("said", entry.data.tokens)}</Marker.Label>
		</Marker.Root>
	);
}
