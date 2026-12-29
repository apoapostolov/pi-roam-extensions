// Sends one notice to the orchestrator once: its id is claimed before it is sent, so a replay or a retry of the same
// call (the same run's id) never delivers it twice, and the project then remembers it for the panel.

import type { ConversationKey, InputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { type NoticeKind, noticeText } from "../shared/notices.ts";

/** One notice to send the orchestrator: its id, kind, text and author. */
export type OutgoingNotice = {
	readonly id: string;
	readonly kind: NoticeKind;
	readonly conversation?: ConversationKey;
	/** The message as sent; the project keeps its first `NOTICE_MAX` characters. */
	readonly text: string;
	readonly author: InputAuthor;
	readonly whenBusy: "steer" | "followUp";
};

/** What a notice's project keeps of it. */
export type RememberedNotice = {
	readonly id: string;
	readonly kind: NoticeKind;
	readonly conversation?: ConversationKey;
	readonly text: string;
};

/** What sending a notice needs: claiming its id, sending the message, remembering it on the project. */
export type TellSteps = {
	/** Whether this is the first claim of `id` on the project. */
	readonly claim: (id: string) => Promise<boolean>;
	/** Sends the message to the orchestrator's conversation; `requestId` is `projects:<id>`. */
	readonly send: (message: {
		readonly text: string;
		readonly author: InputAuthor;
		readonly whenBusy: "steer" | "followUp";
		readonly requestId: string;
	}) => Promise<void>;
	/** Remembers the notice on the project. */
	readonly remember: (notice: RememberedNotice) => Promise<void>;
};

/** Sends `notice` once: `false` when its id was already claimed (nothing is sent or remembered again). */
export async function sendNotice(steps: TellSteps, notice: OutgoingNotice): Promise<boolean> {
	if (!(await steps.claim(notice.id))) return false;
	await steps.send({
		text: notice.text,
		author: notice.author,
		whenBusy: notice.whenBusy,
		requestId: `projects:${notice.id}`,
	});
	await steps.remember({
		id: notice.id,
		kind: notice.kind,
		...(notice.conversation === undefined ? {} : { conversation: notice.conversation }),
		text: noticeText(notice.text),
	});
	return true;
}
