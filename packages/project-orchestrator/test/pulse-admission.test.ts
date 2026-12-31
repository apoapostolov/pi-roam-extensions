import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { TEST_MODEL_PROVIDER, testHarness, testServer } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText } from "@earendil-works/pi-roam/v1/worker";
import { admitPulseHandoff } from "../src/pulse/admission.ts";

it("does not queue behind a busy orchestrator and replays the same admission after restart", async (test) => {
	const server = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
	const h = await testHarness(server, { plugins: [] }, context).catch(async (error: unknown) => {
		await server.close(context);
		throw error;
	});
	test.after(async () => {
		try {
			await h.close(context);
		} finally {
			await server.close(context);
		}
	});
	let open = await h.harness(context);
	const root = await open.durable.root(context);
	const destination = conversationKey(root.id);
	const currentDestination = () => destination;
	const pull = "https://github.com/acme/film/pull/42";
	const entered = Promise.withResolvers<void>();
	const answer = Promise.withResolvers<void>();
	h.respond([
		async () => {
			entered.resolve();
			await answer.promise;
			return fauxAssistantMessage([fauxText("Finished human work.")]);
		},
	]);
	const busy = h.ask("Work from a person", context);
	await entered.promise;
	try {
		assert.deepEqual(
			await admitPulseHandoff(open, { destination, resultId: "busy-result", pull }, currentDestination, context),
			{ kind: "busy" },
		);
	} finally {
		answer.resolve();
		await busy;
	}
	assert.doesNotMatch(JSON.stringify((await root.context(context)).messages), /Pulse result/);

	const intent = { destination, resultId: "ready-result", pull };
	assert.deepEqual(await admitPulseHandoff(open, intent, () => undefined, context), { kind: "unavailable" });
	await assert.rejects(
		admitPulseHandoff(open, { ...intent, pull: `${pull}\n` }, currentDestination, context),
		/canonical/,
	);
	h.respond([fauxAssistantMessage([fauxText("Handling the Pulse result.")])]);
	const receipt = await admitPulseHandoff(open, intent, currentDestination, context);
	assert.equal(receipt.kind, "admitted");
	const submission = await open.durable.submission(receipt.id, context);
	assert.ok(submission);
	assert.equal((await submission.wait(context)).status, "done");
	await h.restart(context);
	open = await h.harness(context);
	assert.deepEqual(await admitPulseHandoff(open, intent, currentDestination, context), receipt);
	const restarted = await open.durable.root(context);
	const transcript = JSON.stringify((await restarted.context(context)).messages);
	assert.equal(transcript.match(/Pulse result is Active/g)?.length, 1);
	assert.match(transcript, /Handling the Pulse result/);
});
