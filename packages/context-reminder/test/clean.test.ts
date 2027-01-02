// What the model is sent: below the marks the same as without the plugin, at a mark one message more, and none left of
// a context that is gone.

import assert from "node:assert/strict";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { TEST_MODEL_PROVIDER, testHarness, testServer } from "@earendil-works/pi-roam/v1/testing";
import { type AssistantMessage, fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
// The built-in `handoff`, loaded into the test's worker too.
const PI = "/@earendil-works/pi-roam/";
const entry = fileURLToPath(import.meta.resolve("@earendil-works/pi-roam/v1"));
const CONTEXT_TOOLS = `${entry.slice(0, entry.lastIndexOf(PI) + PI.length)}plugins/context`;
const say = (text: string) => fauxAssistantMessage(text);
const call = (name: string, args: Record<string, string>) =>
	fauxAssistantMessage([fauxToolCall(name, args)], { stopReason: "toolUse" });
/** A step that fills the context by so many tokens. */
const grow = (tokens: number) => call("codemode", { code: `return 1; // ${"p".repeat(tokens * 4)}` });

/** Every request of a new session's agent that takes these steps: its system prompt, tools and messages. */
async function sent(plugins: string[], runs: AssistantMessage[][]): Promise<Record<string, unknown>[]> {
	const t = await testServer({ plugins: [...plugins, TEST_MODEL_PROVIDER] }, context);
	try {
		const h = await testHarness(t, { plugins: [...plugins, CONTEXT_TOOLS], settings: "agent thing" }, context);
		try {
			// The settings reach the agents a moment after the session opens.
			await new Promise((done) => setTimeout(done, 1000));
			const seen: Record<string, unknown>[] = [];
			for (const steps of runs) {
				h.respond(
					steps.map((step) => (request) => {
						seen.push(JSON.parse(JSON.stringify(request)));
						return step;
					}),
				);
				assert.equal((await h.ask("go", context)).status, "done");
			}
			return seen;
		} finally {
			await h.close(context);
		}
	} finally {
		await t.close(context);
	}
}

/** A request without what differs between any two sessions: ids, times and folders. */
const bare = (request: unknown): unknown =>
	JSON.parse(
		JSON.stringify(request, (key, value) =>
			/^(timestamp|id|toolCallId|api|durationMs)$/.test(key) ? undefined : value,
		)
			.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "ID")
			.replace(/\/[^\s"\\]*\/(T|tmp|pi-[^/\s"\\]*)\/[^\s"\\]*/g, "/FOLDER")
			.replace(/Wall time [\d.]+/g, "Wall time"),
	);
const told = (request: unknown) => JSON.stringify(request).split("Automatic reminder").length - 1;

it("adds nothing to a request below the marks: no tool, no section, no message", async () => {
	const runs = () => [[grow(30_000), grow(20_000), say("ok")], [say("ok")]];
	const [without, having] = [await sent([], runs()), await sent([ROOT], runs())];
	assert.equal(having.length, 4);
	// The system prompt with its sections, and the tools, stand in the first message.
	const [system] = having[0]!.messages as Record<string, unknown>[];
	assert.ok(system!.role === "system" && "sections" in system! && "toolsAdded" in system!);
	assert.deepEqual(having.map(bare), without.map(bare));
});

it("adds one message at a mark, and takes it out with its context", async () => {
	const requests = await sent(
		[ROOT],
		[[grow(71_000), say("ok")], [grow(100), call("handoff", { text: "carry on" }), say("ok")], [say("ok")]],
	);
	assert.deepEqual(requests.map(told), [0, 1, 1, 1, 0, 0]);
});
