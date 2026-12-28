// The composer's /todo command: offers /todo, /todo clear and /todo remove in the "/" completion list, and intercepts
// Enter for "build" (empty /todo or /todo build), which sends the session agent a request to build the remaining plan
// as todos, "clear", which removes completed tasks, and "remove", which clears every task.

import { uuidv7 } from "@earendil-works/pi-roam/v1";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useMainConversation } from "@earendil-works/pi-roam/v1/web/sessions";
import type { ComposerButtonProps, TextSourceProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect } from "react";
import { TODO_BUILD_PROMPT, todoCommandOf } from "./command.ts";
import { TodoBoard } from "./contract.ts";
import { messages } from "./messages.ts";

/** What the board hold reads: only the list, so the page sees the board's edit grant. */
const READ = ["items"] as const;

/** What the conversation hold reads: nothing, only its Send grant. */
const NO_READ = [] as const;

/** The "/" completion list's /todo entries. */
export function TodoCommandSource({ query, report }: TextSourceProps) {
	const { t } = useMessages(messages);
	const buildHint = t("todoCommandHint");
	const clearHint = t("todoClearHint");
	const removeHint = t("todoRemoveHint");
	useEffect(() => {
		const entries = [
			{ key: "todo", label: "todo", hint: buildHint, insert: "/todo" },
			{ key: "todo-clear", label: "todo clear", hint: clearHint, insert: "/todo clear" },
			{ key: "todo-remove", label: "todo remove", hint: removeHint, insert: "/todo remove" },
		];
		const items = entries
			.map((entry) => ({ ...entry, score: rankLabel(query, entry.label) }))
			.filter((entry) => entry.score > 0)
			.sort((a, b) => b.score - a.score);
		report({ query, items, done: true });
	}, [query, report, buildHint, clearHint, removeHint]);
	return null;
}

/** The composer part that handles typed /todo, /todo build and /todo clear while its composer is mounted. */
export function TodoCommand(props: ComposerButtonProps) {
	const session = props.where.session;
	if (session === undefined) return null;
	return <SessionTodoCommand where={props.where} session={session} />;
}

function SessionTodoCommand({
	where,
	session,
}: {
	readonly where: ComposerButtonProps["where"];
	readonly session: NonNullable<ComposerButtonProps["where"]["session"]>;
}) {
	const board = useHeld(TodoBoard, { session }, READ);
	const edit = board.kind === "ready" ? board.held.can.edit : undefined;
	const clear = useAction(board.kind === "ready" ? board.held : undefined);
	const main = useMainConversation(session);
	const conversation = where.conversation ?? (main.kind === "ready" ? main.main : undefined);
	const feed = useHeld(AgentConversation, conversation === undefined ? undefined : { session, conversation }, NO_READ);
	const sender = feed.kind === "ready" ? feed.held.can.send : undefined;
	const deliver = useAction(feed.kind === "ready" ? feed.held : undefined);
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (event.key !== "Enter" || event.isComposing) return;
			if (event.shiftKey || event.metaKey || event.ctrlKey) return;
			const field = editableOf(document.activeElement);
			if (field === null) return;
			const asked = todoCommandOf(fieldText(field));
			if (asked === undefined) return;
			if (asked.kind === "build") {
				const canSend = sender;
				if (canSend === undefined) return;
				event.preventDefault();
				event.stopImmediatePropagation();
				clearField(field);
				void deliver.run((ctx) =>
					canSend.submit({ parts: [TODO_BUILD_PROMPT], whenBusy: "steer", requestId: uuidv7() }, ctx),
				);
			} else {
				const canEdit = edit;
				if (canEdit === undefined) return;
				event.preventDefault();
				event.stopImmediatePropagation();
				clearField(field);
				if (asked.kind === "clear") {
					void clear.run((ctx) => canEdit.cleanup({ statuses: ["completed"] }, ctx));
				} else {
					void clear.run((ctx) => canEdit.clear({}, ctx));
				}
			}
		};
		document.addEventListener("keydown", onKey, true);
		return () => document.removeEventListener("keydown", onKey, true);
	}, [edit, sender, deliver, clear]);
	return null;
}

/** The composer's editable field around active, or null. */
function editableOf(active: Element | null): HTMLTextAreaElement | HTMLInputElement | HTMLElement | null {
	if (!(active instanceof HTMLElement)) return null;
	if (active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement) return active;
	const editable = active.closest('[contenteditable="true"], [contenteditable=""]');
	return editable instanceof HTMLElement ? editable : null;
}

/** The text of the composer's field. */
function fieldText(field: HTMLTextAreaElement | HTMLInputElement | HTMLElement): string {
	if (field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement) return field.value;
	return field.innerText ?? field.textContent ?? "";
}

/** Empties the composer's field through its own input events, as a person selecting all and deleting would. */
function clearField(field: HTMLTextAreaElement | HTMLInputElement | HTMLElement): void {
	field.focus();
	if (field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement) {
		const proto = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
		const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
		setter?.call(field, "");
		field.dispatchEvent(new Event("input", { bubbles: true }));
		return;
	}
	try {
		const range = document.createRange();
		range.selectNodeContents(field);
		const selection = window.getSelection();
		selection?.removeAllRanges();
		selection?.addRange(range);
		document.execCommand("delete");
		field.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "deleteContentBackward" }));
	} catch {
		field.textContent = "";
		field.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "deleteContentBackward" }));
	}
}
