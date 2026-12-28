// The personal-assistant loop: a small store of waiting things (orders, bills, renewals, events, replies, alerts,
// personal), their states, ideas recorded for them, and the lines the Today feed reads. Ported from
// core/assistant/memory.py with the same words (piles, statuses, verbs, four ideas at most).

export const PILES = ["orders", "bills", "renewals", "events", "replies", "alerts", "personal"] as const;
export type Pile = (typeof PILES)[number];
export const STATUSES = ["suggested", "pending", "done", "dismissed"] as const;
export type ItemStatus = (typeof STATUSES)[number];
export const VERBS = ["Paid", "Delivered", "Renewed", "Replied", "Cancelled", "Done"] as const;
export const IDEAS_MAX = 4;

export type AssistantItem = {
	id: string;
	pile: Pile;
	title: string;
	who: string;
	due: string;
	amount: string;
	note: string;
	status: ItemStatus;
	ideas: string[];
	closedVerb: string;
	closedWhy: string;
	closedAt: string;
};

export type AssistantStore = { items: AssistantItem[]; next: number };

/** A fresh empty store. */
export function emptyStore(): AssistantStore {
	return { items: [], next: 1 };
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: control and bidi characters are exactly what cleanText strips
const CONTROL = /[\x00-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g;

/** Text made safe for the store: control characters dropped, spaces collapsed, trimmed, cut to `limit`. */
export function cleanText(value: unknown, limit: number): string {
	if (typeof value !== "string") return "";
	return value.replace(CONTROL, " ").replace(/\s+/g, " ").trim().slice(0, limit);
}

/** One line per item for the Today feed: pending first, then suggested; done and dismissed leave it. */
export function briefingLines(items: readonly AssistantItem[]): string[] {
	const open = items.filter((item) => item.status === "pending" || item.status === "suggested");
	const order = (item: AssistantItem) => (item.status === "pending" ? 0 : 1);
	return open
		.slice()
		.sort((a, b) => order(a) - order(b))
		.map((item) => {
			const head = `${item.pile.toUpperCase()}: ${item.title}`;
			const bits = [item.who, item.due, item.amount].filter((part) => part !== "");
			return `${head + (bits.length === 0 ? "" : ` — ${bits.join(" · ")}`)} [${item.status}]`;
		});
}

export type AddInput = {
	readonly pile?: string;
	readonly title?: string;
	readonly who?: string;
	readonly due?: string;
	readonly amount?: string;
	readonly note?: string;
};

/** Adds one waiting item; its pile defaults to personal and its state to suggested. Returns the item or the reason
 *  it was refused. */
export function addItem(store: AssistantStore, input: AddInput): AssistantItem | string {
	const title = cleanText(input.title, 120);
	if (title === "") return "an item needs a title";
	const pile = (input.pile ?? "personal").trim().toLowerCase();
	if (!(PILES as readonly string[]).includes(pile)) return `pile must be one of ${PILES.join(", ")}`;
	const item: AssistantItem = {
		id: String(store.next++),
		pile: pile as Pile,
		title,
		who: cleanText(input.who, 60),
		due: cleanText(input.due, 40),
		amount: cleanText(input.amount, 40),
		note: cleanText(input.note, 300),
		status: "suggested",
		ideas: [],
		closedVerb: "",
		closedWhy: "",
		closedAt: "",
	};
	store.items.push(item);
	return item;
}

/** Moves an item to a state. done and dismissed record the verb and the reason; the others clear them. Returns the
 *  item, or null when there is no such id, or a sentence when the status is not one of the four. */
export function setStatus(
	store: AssistantStore,
	id: string,
	status: string,
	at: string,
	why = "",
): AssistantItem | string | null {
	const item = store.items.find((one) => one.id === id);
	if (item === undefined) return null;
	if (!(STATUSES as readonly string[]).includes(status)) return `status must be one of ${STATUSES.join(", ")}`;
	item.status = status as ItemStatus;
	if (status === "done" || status === "dismissed") {
		item.closedVerb = status === "done" ? cleanText(why, 20) || "Done" : "";
		item.closedWhy = status === "dismissed" ? cleanText(why, 120) : "";
		item.closedAt = at;
	} else {
		item.closedVerb = "";
		item.closedWhy = "";
		item.closedAt = "";
	}
	return item;
}

/** Puts a closed item back to pending, clearing what closed it. Null when there is no such id. */
export function reopenItem(store: AssistantStore, id: string): AssistantItem | null {
	const item = store.items.find((one) => one.id === id);
	if (item === undefined) return null;
	item.status = "pending";
	item.closedVerb = "";
	item.closedWhy = "";
	item.closedAt = "";
	return item;
}

/** Records up to four ideas for one item (trimmed, blank ones dropped). Returns the item, null when there is no such
 *  id, or the reason it was refused. */
export function recordIdeas(
	store: AssistantStore,
	id: string,
	ideas: readonly string[],
): AssistantItem | string | null {
	const item = store.items.find((one) => one.id === id);
	if (item === undefined) return null;
	const kept: string[] = [];
	for (const idea of ideas) {
		const text = cleanText(idea, 200);
		if (text !== "" && !kept.includes(text)) kept.push(text);
		if (kept.length === IDEAS_MAX) break;
	}
	if (kept.length === 0) return "give at least one idea";
	item.ideas = kept;
	return item;
}

/** The store as plain JSON text, and back, each item checked (unknown piles and statuses fall back, text trimmed). */
export function serializeStore(store: AssistantStore): string {
	return JSON.stringify(store);
}

export function parseStore(text: string): AssistantStore {
	try {
		const raw = JSON.parse(text) as { items?: unknown; next?: unknown };
		const store = emptyStore();
		if (Array.isArray(raw.items)) {
			for (const entry of raw.items) {
				if (entry === null || typeof entry !== "object") continue;
				const row = entry as Record<string, unknown>;
				const pile =
					typeof row.pile === "string" && (PILES as readonly string[]).includes(row.pile) ? row.pile : "personal";
				const status =
					typeof row.status === "string" && (STATUSES as readonly string[]).includes(row.status)
						? row.status
						: "suggested";
				const title = cleanText(row.title, 120);
				if (title === "") continue;
				const id = typeof row.id === "string" && /^\d+$/.test(row.id) ? row.id : String(store.next);
				store.next = Math.max(store.next, Number(id) + 1);
				store.items.push({
					id,
					pile: pile as Pile,
					title,
					who: cleanText(row.who, 60),
					due: cleanText(row.due, 40),
					amount: cleanText(row.amount, 40),
					note: cleanText(row.note, 300),
					status: status as ItemStatus,
					ideas: Array.isArray(row.ideas)
						? row.ideas
								.map((one) => cleanText(one, 200))
								.filter((one) => one !== "")
								.slice(0, IDEAS_MAX)
						: [],
					closedVerb: cleanText(row.closedVerb, 20),
					closedWhy: cleanText(row.closedWhy, 120),
					closedAt: cleanText(row.closedAt, 40),
				});
			}
		}
		if (typeof raw.next === "number" && Number.isInteger(raw.next) && raw.next > store.next) store.next = raw.next;
		return store;
	} catch {
		return emptyStore();
	}
}

/** One item as one line, for answers to the model. */
export function itemLine(item: AssistantItem): string {
	const bits = [item.pile, item.status, item.who, item.due, item.amount].filter((part) => part !== "");
	return `#${item.id} ${item.title} (${bits.join(", ")})${item.ideas.length === 0 ? "" : ` ideas: ${item.ideas.join(" / ")}`}`;
}

export type AssistantArgs = {
	readonly action?: string;
	readonly id?: string;
	readonly pile?: string;
	readonly title?: string;
	readonly who?: string;
	readonly due?: string;
	readonly amount?: string;
	readonly note?: string;
	readonly status?: string;
	readonly why?: string;
	readonly ideas?: readonly string[];
};

/** One call of the assistant tool on a store: list, add, set, reopen or ideas. Answers { ok, text }. */
export function assistantAnswer(store: AssistantStore, args: AssistantArgs, now = ""): { ok: boolean; text: string } {
	const action = (args.action ?? "").trim().toLowerCase();
	if (action === "list") {
		const lines = briefingLines(store.items);
		const all = store.items.filter((item) => item.status === "done" || item.status === "dismissed").map(itemLine);
		const text = [
			lines.length === 0 ? "Nothing waiting." : lines.join("\n"),
			all.length === 0 ? "" : `Closed:\n${all.join("\n")}`,
		]
			.filter((p) => p !== "")
			.join("\n");
		return { ok: true, text };
	}
	if (action === "add") {
		const added = addItem(store, args);
		if (typeof added === "string") return { ok: false, text: `Not added: ${added}` };
		return { ok: true, text: `Added ${itemLine(added)}` };
	}
	if (action === "set") {
		if ((args.id ?? "") === "" || (args.status ?? "") === "")
			return { ok: false, text: "set needs an id and a status" };
		const result = setStatus(
			store,
			args.id as string,
			(args.status as string).trim().toLowerCase(),
			now === "" ? new Date().toISOString().slice(0, 10) : now,
			args.why ?? "",
		);
		if (result === null) return { ok: false, text: "No item with that id." };
		if (typeof result === "string") return { ok: false, text: `Not changed: ${result}` };
		return { ok: true, text: `Now ${itemLine(result)}` };
	}
	if (action === "reopen") {
		const opened = reopenItem(store, args.id ?? "");
		return opened === null
			? { ok: false, text: "No item with that id." }
			: { ok: true, text: `Reopened ${itemLine(opened)}` };
	}
	if (action === "ideas") {
		const result = recordIdeas(store, args.id ?? "", args.ideas ?? []);
		if (result === null) return { ok: false, text: "No item with that id." };
		if (typeof result === "string") return { ok: false, text: `No ideas recorded: ${result}` };
		return { ok: true, text: `Recorded ${result.ideas.length} idea(s) on ${itemLine(result)}` };
	}
	return { ok: false, text: "action must be list, add, set, reopen or ideas." };
}
