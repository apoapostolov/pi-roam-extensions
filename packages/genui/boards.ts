// The board store: boards kept by an id, with their title, canonical blocks, version, live flag and the state the
// person changed on the card (draft, ticks, sliders, tabs). Ported in spirit from core/store.py; a board is a Pi
// thing when persisted, and here a plain record that serialises to JSON as a whole.

import type { Block } from "./blocks.ts";

export type BoardState = Readonly<Record<string, unknown>>;

export type SavedBoard = {
	id: string;
	title: string;
	blocks: Block[];
	version: number;
	live: boolean;
	state: BoardState;
	created: string;
	updated: string;
};

/** What a saved board looks like from outside: no need for the blocks' weight when listing. */
export type BoardSummary = {
	id: string;
	title: string;
	version: number;
	live: boolean;
	updated: string;
	blocks: number;
};

export type BoardStore = { boards: SavedBoard[]; next: number };

export const BOARD_ID = /^b[1-9]\d{0,5}$/;
export const BOARD_STATE_MAX = 200;

export function emptyBoardStore(): BoardStore {
	return { boards: [], next: 1 };
}

/** The state kept on a board: plain JSON values only, keys cut to 40 characters, at most 200 keys; anything else is
 *  dropped, so a state read back from a card can never smuggle in code or cycles. */
export function cleanBoardState(value: unknown): BoardState {
	if (value === null || typeof value !== "object" || Array.isArray(value)) return {};
	const out: Record<string, unknown> = {};
	for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
		if (Object.keys(out).length >= BOARD_STATE_MAX) break;
		const name = key.slice(0, 40);
		if (typeof raw === "string") out[name] = raw.slice(0, 400);
		else if (typeof raw === "number" && Number.isFinite(raw)) out[name] = raw;
		else if (typeof raw === "boolean") out[name] = raw;
	}
	return out;
}

export function summarize(board: SavedBoard): BoardSummary {
	return {
		id: board.id,
		title: board.title,
		version: board.version,
		live: board.live,
		updated: board.updated,
		blocks: board.blocks.length,
	};
}

/** Saves a new board (id b1, b2, ...), or updates the one with the same id when given: blocks replace, state merges,
 *  version climbs by one and updated is stamped. Title trimmed to 120. */
export function saveBoard(
	store: BoardStore,
	input: { id?: string; title?: string; blocks: readonly Block[]; live?: boolean; state?: unknown },
	now = new Date().toISOString(),
): SavedBoard {
	const title = (input.title ?? "").trim().slice(0, 120);
	const state = cleanBoardState(input.state);
	const existing = input.id === undefined ? undefined : store.boards.find((board) => board.id === input.id);
	if (existing !== undefined) {
		existing.title = title === "" ? existing.title : title;
		existing.blocks = [...input.blocks];
		existing.version += 1;
		existing.live = input.live ?? existing.live;
		existing.state = { ...existing.state, ...state };
		existing.updated = now;
		return existing;
	}
	const id = `b${store.next++}`;
	const board: SavedBoard = {
		id,
		title,
		blocks: [...input.blocks],
		version: 1,
		live: input.live ?? false,
		state,
		created: now,
		updated: now,
	};
	store.boards.push(board);
	return board;
}

export function getBoard(store: BoardStore, id: string): SavedBoard | null {
	return store.boards.find((board) => board.id === id) ?? null;
}

export function listBoards(store: BoardStore): BoardSummary[] {
	return store.boards
		.slice()
		.sort((a, b) => (a.updated < b.updated ? 1 : -1))
		.map(summarize);
}

/** Removes a board; true when one was there. */
export function removeBoard(store: BoardStore, id: string): boolean {
	const at = store.boards.findIndex((board) => board.id === id);
	if (at < 0) return false;
	store.boards.splice(at, 1);
	return true;
}

/** The store as JSON text (state included) and back; bad entries are skipped and next is kept above every id. */
export function serializeBoards(store: BoardStore): string {
	return JSON.stringify(store);
}

export function parseBoards(text: string): BoardStore {
	try {
		const raw = JSON.parse(text) as { boards?: unknown; next?: unknown };
		const store = emptyBoardStore();
		if (Array.isArray(raw.boards)) {
			for (const entry of raw.boards) {
				if (entry === null || typeof entry !== "object") continue;
				const row = entry as Record<string, unknown>;
				const id = typeof row.id === "string" && BOARD_ID.test(row.id) ? row.id : "";
				if (id === "" || !Array.isArray(row.blocks)) continue;
				store.boards.push({
					id,
					title: typeof row.title === "string" ? row.title.slice(0, 120) : "",
					blocks: row.blocks as Block[],
					version: typeof row.version === "number" && row.version >= 1 ? Math.floor(row.version) : 1,
					live: row.live === true,
					state: cleanBoardState(row.state),
					created: typeof row.created === "string" ? row.created : "",
					updated: typeof row.updated === "string" ? row.updated : "",
				});
				store.next = Math.max(store.next, Number(id.slice(1)) + 1);
			}
		}
		if (typeof raw.next === "number" && Number.isInteger(raw.next) && raw.next > store.next) store.next = raw.next;
		return store;
	} catch {
		return emptyBoardStore();
	}
}

/** One line for a saved board, as the model reads it when listing. */
export function boardLine(summary: BoardSummary): string {
	return `${summary.id} · ${summary.title === "" ? "(untitled)" : summary.title} · v${summary.version}${summary.live ? " · live" : ""} · ${summary.blocks} block(s) · ${summary.updated}`;
}

export type BoardsArgs = {
	readonly action?: string;
	readonly id?: string;
	readonly title?: string;
	readonly blocks?: readonly Block[];
	readonly live?: boolean;
	readonly state?: unknown;
};

/** One call of the boards tool on a store: list, get, save (new, or the same id updates in place), live, remove.
 *  Answers { ok, text }. */
export function boardsAnswer(
	store: BoardStore,
	args: BoardsArgs,
	now = new Date().toISOString(),
): { ok: boolean; text: string } {
	const action = (args.action ?? "list").trim().toLowerCase();
	if (action === "list") {
		const boards = listBoards(store);
		return { ok: true, text: boards.length === 0 ? "No saved boards." : boards.map(boardLine).join("\n") };
	}
	if (action === "get") {
		const board = getBoard(store, args.id ?? "");
		if (board === null) return { ok: false, text: "No saved board with that id." };
		return {
			ok: true,
			text: `${boardLine(summarize(board))}\n${JSON.stringify({ blocks: board.blocks, state: board.state })}`,
		};
	}
	if (action === "save") {
		if (args.id !== undefined && args.id !== "" && getBoard(store, args.id) === null) {
			return { ok: false, text: "No saved board with that id." };
		}
		if (!Array.isArray(args.blocks)) return { ok: false, text: "save needs blocks" };
		const board = saveBoard(
			store,
			{
				id: args.id === "" ? undefined : args.id,
				title: args.title,
				blocks: args.blocks,
				live: args.live,
				state: args.state,
			},
			now,
		);
		return { ok: true, text: `Saved ${boardLine(summarize(board))}` };
	}
	if (action === "live") {
		const board = getBoard(store, args.id ?? "");
		if (board === null) return { ok: false, text: "No saved board with that id." };
		board.live = args.live === true;
		board.updated = now;
		return { ok: true, text: boardLine(summarize(board)) };
	}
	if (action === "remove") {
		return removeBoard(store, args.id ?? "")
			? { ok: true, text: `Removed ${args.id ?? ""}` }
			: { ok: false, text: "No saved board with that id." };
	}
	return { ok: false, text: "action must be list, get, save, live or remove." };
}

/** A board's blocks with every include replaced by a section holding the saved board's own blocks (resolved in turn).
 *  Missing ids, cycles and nesting deeper than two boards come back as a problem instead. */
export function resolveIncludes(
	store: BoardStore,
	blocks: readonly Block[],
	seen: readonly string[] = [],
): { blocks: Block[] } | { problem: string } {
	const out: Block[] = [];
	for (const block of blocks) {
		if (block.type === "include") {
			const id = block.id;
			if (seen.includes(id)) return { problem: `include: board ${id} includes itself` };
			if (seen.length >= 2) return { problem: "include: boards nest at most two deep" };
			const saved = getBoard(store, id);
			if (saved === null) return { problem: `include: no saved board ${id}` };
			const inner = resolveIncludes(store, saved.blocks, [...seen, id]);
			if ("problem" in inner) return inner;
			out.push({
				type: "section",
				title: saved.title === "" ? id : saved.title,
				collapsed: false,
				children: inner.blocks,
			});
			continue;
		}
		if (block.type === "row" || block.type === "grid" || block.type === "columns" || block.type === "section") {
			const inner = resolveIncludes(store, block.children, seen);
			if ("problem" in inner) return inner;
			out.push({ ...block, children: inner.blocks });
			continue;
		}
		if (block.type === "tabs") {
			const tabs: typeof block.tabs = [];
			for (const tab of block.tabs) {
				const inner = resolveIncludes(store, tab.children, seen);
				if ("problem" in inner) return inner;
				tabs.push({ ...tab, children: inner.blocks });
			}
			out.push({ ...block, tabs });
			continue;
		}
		out.push(block);
	}
	return { blocks: out };
}
