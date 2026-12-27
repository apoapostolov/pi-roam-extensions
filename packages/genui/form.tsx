// The registered form: the board wired to the request (its draft, its answer, its decline) and to the conversation.
// A response is submitted as the person's own message through the session's agent conversation (as the composer
// sends it), so the agent reads it with the person's sender block; the request is then answered to settle the card.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import { uuidv7 } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import type { RequestFormProps } from "@earendil-works/pi-roam/v1/web";
import { type Access, type Action, useAction, useHeld, useRequest } from "@earendil-works/pi-roam/v1/web";
import { useMainConversation } from "@earendil-works/pi-roam/v1/web/sessions";
import { useMemo, useState } from "react";
import { type Block, readBoard } from "./blocks.ts";
import { Board } from "./board.tsx";
import type { GenuiAnswer, GenuiInput } from "./contract.ts";

/** A hold reading no member. */
const NO_READ = [] as const;

type FormProps = RequestFormProps<GenuiInput, GenuiAnswer>;
/** Delivers the response to the conversation as the person's own message: whether it was placed. */
type Deliver = (text: string) => Promise<boolean>;

/** The board's request form: \`RequestFormProps\` as the request system hands them to a form. */
export function GenuiForm(props: FormProps) {
	// The request's own read says which session and conversation asked, so the response goes back there.
	const state = useRequest(props.request);
	const session = state.shown?.conversation?.session ?? props.session;
	const asked = state.shown?.conversation?.key as ConversationKey | undefined;
	if (session === undefined) return <GenuiFormBody {...props} deliver={undefined} />;
	return <GenuiConversationForm {...props} asked={asked} session={session} />;
}

/** Holds the asking conversation's agent conversation and delivers the person's response into it. */
function GenuiConversationForm(
	props: FormProps & { readonly session: SessionId; readonly asked: ConversationKey | undefined },
) {
	const main = useMainConversation(props.session);
	const conversation = props.asked ?? (main.kind === "ready" ? main.main : undefined);
	const feed = useHeld(
		AgentConversation,
		conversation === undefined ? undefined : { session: props.session, conversation },
		NO_READ,
	);
	const sender: Access<typeof AgentConversation, "send"> | undefined =
		feed.kind === "ready" ? feed.held.can.send : undefined;
	const action: Action = useAction(sender);
	const deliver = useMemo<Deliver | undefined>(
		() =>
			sender === undefined
				? undefined
				: async (text) => {
						const done = await action.run((ctx) =>
							sender.submit({ parts: [text], whenBusy: "followUp", requestId: uuidv7() }, ctx),
						);
						return done.kind === "done";
					},
		[sender, action],
	);
	return <GenuiFormBody {...props} deliver={deliver} />;
}

/** The board with the request's state: collects the person's response and sends it. */
function GenuiFormBody(props: FormProps & { readonly deliver: Deliver | undefined }) {
	const { input, status, canAnswer, pending, failed, draft, setDraft, answer, decline, mine, deliver } = props;
	const [sending, setSending] = useState(false);
	const [sendFailed, setSendFailed] = useState(false);
	const blocks = useMemo<readonly Block[]>(() => readBoard(input.blocks).blocks, [input.blocks]);

	const send = async (value: GenuiAnswer) => {
		const text = value.text.trim();
		if (deliver === undefined || !canAnswer || pending || sending || text === "") return;
		setSending(true);
		setSendFailed(false);
		try {
			// The response reaches the agent as the person's message (the prompt response)...
			const delivered = await deliver(text);
			if (!delivered) {
				setSendFailed(true);
				return;
			}
			// ...then the card settles: the request holds the person's answer and shows it.
			await answer(value);
		} finally {
			setSending(false);
		}
	};

	return (
		<Board
			active={canAnswer && deliver !== undefined}
			blocks={blocks}
			closed={status !== "open"}
			compact={props.compact}
			draft={draft}
			failed={failed || sendFailed}
			input={input}
			mine={mine}
			onDismiss={() => void decline()}
			onDraft={setDraft}
			onSend={(value) => void send(value)}
			pending={pending || sending}
		/>
	);
}
