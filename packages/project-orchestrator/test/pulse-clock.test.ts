import assert from "node:assert/strict";
import { it } from "node:test";
import { setImmediate } from "node:timers/promises";
import { createPulseClock } from "../src/pulse/clock.ts";

it("coalesces requests and remains asleep when the store has no eligible work or no capacity", async (t) => {
	t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
	let passes = 0;
	const clock = createPulseClock({
		async step() {
			passes++;
			return undefined;
		},
		onError(error) {
			assert.fail(String(error));
		},
	});
	t.after(clock.close);
	clock.request();
	clock.request();
	clock.request();
	t.mock.timers.tick(1);
	await setImmediate();
	assert.equal(passes, 1);
	t.mock.timers.tick(60_000);
	await setImmediate();
	assert.equal(passes, 1);
	clock.request();
	t.mock.timers.tick(1);
	await setImmediate();
	assert.equal(passes, 2);
});

it("serializes a held pass and coalesces changes that arrive while it is in flight", async (t) => {
	t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
	const held = Promise.withResolvers<undefined>();
	let passes = 0;
	const clock = createPulseClock({
		async step() {
			passes++;
			return passes === 1 ? held.promise : undefined;
		},
		onError(error) {
			assert.fail(String(error));
		},
	});
	t.after(clock.close);
	clock.request();
	t.mock.timers.tick(1);
	await setImmediate();
	clock.request();
	clock.request();
	t.mock.timers.tick(60_000);
	assert.equal(passes, 1);
	held.resolve(undefined);
	await setImmediate();
	t.mock.timers.tick(1);
	await setImmediate();
	assert.equal(passes, 2);
});

it("backs off after a store error even when more requests arrive", async (t) => {
	t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
	let passes = 0;
	const errors: unknown[] = [];
	const clock = createPulseClock({
		async step() {
			passes++;
			if (passes < 3) throw new Error("transient store failure");
			return undefined;
		},
		onError(error) {
			errors.push(error);
		},
	});
	t.after(clock.close);
	clock.request();
	t.mock.timers.tick(1);
	await setImmediate();
	clock.request();
	t.mock.timers.tick(100);
	await setImmediate();
	assert.equal(passes, 1);
	t.mock.timers.tick(200);
	await setImmediate();
	assert.equal(passes, 2);
	clock.request();
	t.mock.timers.tick(300);
	await setImmediate();
	assert.equal(passes, 2);
	t.mock.timers.tick(250);
	await setImmediate();
	assert.equal(passes, 3);
	assert.equal(errors.length, 2);
});

it("yields between due batches instead of immediately polling an unchanged due time", async (t) => {
	t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
	let passes = 0;
	const clock = createPulseClock({
		async step() {
			passes++;
			return passes === 1 ? Date.now() : undefined;
		},
		onError(error) {
			assert.fail(String(error));
		},
	});
	t.after(clock.close);
	clock.request();
	t.mock.timers.tick(1);
	await setImmediate();
	t.mock.timers.tick(10);
	await setImmediate();
	assert.equal(passes, 1);
	t.mock.timers.tick(100);
	await setImmediate();
	assert.equal(passes, 2);
});

it("waits for the next due time and aborts a running pass on close without rearming", async (t) => {
	t.mock.timers.enable({ apis: ["Date", "setTimeout"] });
	let passes = 0;
	let passSignal: AbortSignal | undefined;
	const held = Promise.withResolvers<number>();
	const clock = createPulseClock({
		async step(signal) {
			passes++;
			passSignal = signal;
			return passes === 1 ? Date.now() + 10_000 : held.promise;
		},
		onError(error) {
			assert.fail(String(error));
		},
	});
	t.after(clock.close);
	clock.request();
	t.mock.timers.tick(1);
	await setImmediate();
	t.mock.timers.tick(9_000);
	await setImmediate();
	assert.equal(passes, 1);
	t.mock.timers.tick(1_000);
	await setImmediate();
	assert.equal(passes, 2);
	clock.close();
	assert.equal(passSignal?.aborted, true);
	held.resolve(Date.now() + 1);
	await setImmediate();
	clock.request();
	t.mock.timers.tick(1_000);
	assert.equal(passes, 2);
});
