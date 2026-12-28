// The editor's autosave (editor.tsx): typing queues the newest draft; a pause sends it, one call at a time; View
// sends what is queued and waits for it. Pure besides the timer and the save call it is given, so a test needs no
// page and no server.

/** What a save call answered: kept (`done`), refused (`failed`), or `busy` (a call was still out: try again). */
export type Saved = "done" | "failed" | "busy";

/** How a saver waits between a change and its save (the page's timer; a test's own). */
export type Timers = {
	readonly set: (call: () => void, ms: number) => unknown;
	readonly clear: (handle: unknown) => void;
};

/** A document's autosave (see the file's head). */
export type Saver = {
	/** The draft changed: it is sent once the pause passes and the call out, if one is, is answered. */
	readonly changed: (markdown: string) => void;
	/** Sends what is waiting now; answers whether all of the draft is saved (false: a call refused it). */
	readonly flush: () => Promise<boolean>;
	/** Stops the timer, sending a draft still waiting once (the view left while typing). */
	readonly close: () => void;
};

const PAGE_TIMERS: Timers = {
	set: (call, ms) => setTimeout(call, ms),
	clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** A saver over `save`, starting from `initial` (the text the server has) (see the file's head). */
export function createSaver(options: {
	readonly initial: string;
	readonly save: (markdown: string) => Promise<Saved>;
	readonly delay: number;
	readonly timers?: Timers;
}): Saver {
	const { initial, save, delay } = options;
	const timers = options.timers ?? PAGE_TIMERS;
	let saved = initial;
	let queued: string | null = null;
	let waiting: unknown;
	let out: Promise<boolean> | undefined;

	/** Sends the newest queued draft, the call out answered first; answers whether all of it is saved. */
	const send = (): Promise<boolean> => {
		if (out !== undefined) return out;
		const call = async (): Promise<boolean> => {
			while (queued !== null && queued !== saved) {
				const next = queued;
				const result = await save(next);
				// Refused (or a call was still out): the draft stays queued for the next change, flush or close.
				if (result !== "done") return false;
				saved = next;
				if (queued === next) queued = null;
			}
			return queued === null || queued === saved;
		};
		const running = call().finally(() => {
			if (out === running) out = undefined;
		});
		out = running;
		return running;
	};

	const changed = (markdown: string) => {
		queued = markdown;
		if (waiting !== undefined) timers.clear(waiting);
		waiting = timers.set(() => {
			waiting = undefined;
			void send();
		}, delay);
	};

	const flush = async (): Promise<boolean> => {
		if (waiting !== undefined) {
			timers.clear(waiting);
			waiting = undefined;
		}
		// A call already out finishes first: what was typed since goes after it.
		if (out !== undefined) await out;
		return send();
	};

	const close = () => {
		if (waiting !== undefined) {
			timers.clear(waiting);
			waiting = undefined;
		}
		if (queued !== null && queued !== saved && out === undefined) void send();
	};

	return { changed, flush, close };
}
