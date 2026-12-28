// The editor's autosave (`autosave.ts`), pure: a pause sends the newest draft, one call at a time; a change while a
// call is out waits for it; a refusal keeps the draft for the next try; View's flush sends now and answers whether
// it is all saved; leaving sends what is still waiting.

import assert from "node:assert/strict";
import { it } from "node:test";
import { createSaver, type Saved, type Timers } from "../autosave.ts";

const DELAY = 300;

/** Timers the test runs by hand: `advance` fires what is due. */
function manual() {
	let now = 0;
	let next = 1;
	const waiting = new Map<number, { at: number; call: () => void }>();
	const timers: Timers = {
		set: (call, ms) => {
			const id = next++;
			waiting.set(id, { at: now + ms, call });
			return id;
		},
		clear: (handle) => {
			waiting.delete(handle as number);
		},
	};
	return {
		timers,
		get pending() {
			return waiting.size;
		},
		advance(ms: number) {
			now += ms;
			for (const [id, one] of [...waiting]) {
				if (one.at <= now) {
					waiting.delete(id);
					one.call();
				}
			}
		},
	};
}

/** A save that answers when the test says so: `calls` are the texts sent, `settle` answers the first still out. */
function held() {
	const calls: string[] = [];
	const answers: ((value: Saved) => void)[] = [];
	const save = (markdown: string) => {
		calls.push(markdown);
		return new Promise<Saved>((resolve) => answers.push(resolve));
	};
	const settle = async (value: Saved) => {
		answers.shift()?.(value);
		// The saver's loop runs on microtasks: let them all finish.
		await new Promise((resolve) => setImmediate(resolve));
	};
	return { calls, save, settle };
}

it("waits for the pause before sending, then sends the newest draft", async () => {
	const clock = manual();
	const { calls, save, settle } = held();
	const saver = createSaver({ initial: "", save, delay: DELAY, timers: clock.timers });
	saver.changed("a");
	saver.changed("ab");
	assert.deepEqual(calls, [], "nothing sent while typing");
	assert.equal(clock.pending, 1, "one timer for the pause");
	clock.advance(DELAY);
	assert.deepEqual(calls, ["ab"], "the newest draft, once");
	await settle("done");
	assert.equal(await saver.flush(), true);
	assert.deepEqual(calls, ["ab"], "nothing more to send");
});

it("keeps one call out: a draft typed while one is out goes after it", async () => {
	const clock = manual();
	const { calls, save, settle } = held();
	const saver = createSaver({ initial: "", save, delay: DELAY, timers: clock.timers });
	saver.changed("a");
	clock.advance(DELAY);
	assert.deepEqual(calls, ["a"]);
	saver.changed("ab");
	clock.advance(DELAY);
	assert.deepEqual(calls, ["a"], "still the first call out");
	await settle("done");
	assert.deepEqual(calls, ["a", "ab"], "the draft typed meanwhile follows");
	await settle("done");
	assert.equal(await saver.flush(), true);
	assert.deepEqual(calls, ["a", "ab"]);
});

it("flushes now, without the pause, and answers whether it was saved", async () => {
	const clock = manual();
	const { calls, save, settle } = held();
	const saver = createSaver({ initial: "", save, delay: DELAY, timers: clock.timers });
	saver.changed("now");
	assert.equal(clock.pending, 1);
	const flushing = saver.flush();
	assert.equal(clock.pending, 0, "the pause cleared");
	assert.deepEqual(calls, ["now"], "sent at once");
	await settle("done");
	assert.equal(await flushing, true);
});

it("keeps a refused draft and sends it again on the next flush", async () => {
	const clock = manual();
	const { calls, save, settle } = held();
	const saver = createSaver({ initial: "", save, delay: DELAY, timers: clock.timers });
	saver.changed("too much");
	clock.advance(DELAY);
	assert.deepEqual(calls, ["too much"]);
	await settle("failed");
	assert.deepEqual(calls, ["too much"], "nothing retried on its own");
	const flushing = saver.flush();
	assert.deepEqual(calls, ["too much", "too much"], "the flush tries it again");
	await settle("done");
	assert.equal(await flushing, true);
});

it("sends a draft still waiting when the editor goes, and stops the timer", async () => {
	const clock = manual();
	const { calls, save, settle } = held();
	const saver = createSaver({ initial: "", save, delay: DELAY, timers: clock.timers });
	saver.changed("by the way");
	assert.equal(clock.pending, 1);
	saver.close();
	assert.equal(clock.pending, 0, "the pause cleared");
	assert.deepEqual(calls, ["by the way"], "sent once as it closed");
	await settle("done");
	saver.close();
	assert.deepEqual(calls, ["by the way"], "nothing left to send");
});
