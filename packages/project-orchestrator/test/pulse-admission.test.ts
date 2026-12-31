import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, type PiRoamPrincipal, Workspace } from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { owner, person, TEST_MODEL_PROVIDER, testHarness, testServer } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText } from "@earendil-works/pi-roam/v1/worker";
import { ProjectKind } from "../contract.ts";
import { PulseAdmission } from "../src/pulse/admission-contract.ts";
import { resolvePulseHandoffGrant } from "../src/pulse/authority.ts";
import { pluginCopy } from "./plugin-copy.ts";

it("does not queue behind a busy orchestrator and replays the same admission after restart", async (test) => {
	const copy = await pluginCopy();
	const server = await testServer({ plugins: [copy.dir, TEST_MODEL_PROVIDER] }, context).catch(
		async (error: unknown) => {
			await copy.remove();
			throw error;
		},
	);
	const h = await testHarness(server, { plugins: [copy.dir], settings: "agent thing" }, context).catch(
		async (error: unknown) => {
			await server.close(context);
			await copy.remove();
			throw error;
		},
	);
	test.after(async () => {
		try {
			await h.close(context);
		} finally {
			try {
				await server.close(context);
			} finally {
				await copy.remove();
			}
		}
	});
	const send = (
		intent: { destination: ReturnType<typeof conversationKey>; resultId: string; pull: string },
		principal: PiRoamPrincipal = { kind: "server" },
	) =>
		h.host.root(
			async (ctx) => {
				const transport = await ctx.get(PulseAdmission, { session: h.session });
				try {
					return await transport.admit(intent, ctx);
				} finally {
					transport.release();
				}
			},
			context,
			{ principal },
		);
	let open = await h.harness(context);
	const root = await open.durable.root(context);
	const destination = conversationKey(root.id);
	const admin = await owner(server, context);
	const viewer = await person(server, { name: "Viewer", in: [h.workspace], role: "viewer" }, context);
	const scope = await server.host.root(
		async (ctx) => {
			const ref = await ctx.get(Workspace, { workspace: h.workspace });
			try {
				assert.ok(ref.makeThing);
				const made = await ref.makeThing({ kind: ProjectKind.name, name: "Release", input: {} }, ctx);
				return { workspace: h.workspace, project: made.thing };
			} finally {
				ref.release();
			}
		},
		context,
		{ principal: admin },
	);
	const grantOf = (principal: PiRoamPrincipal) =>
		server.host.root((ctx) => resolvePulseHandoffGrant(scope, ctx), context, { principal });
	assert.deepEqual(await grantOf(admin), { person: admin.person, destination });
	assert.equal(await grantOf(viewer), null);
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
		assert.deepEqual(await send({ destination, resultId: "busy-result", pull }), { kind: "busy" });
	} finally {
		answer.resolve();
		await busy;
	}
	assert.doesNotMatch(JSON.stringify((await root.context(context)).messages), /Pulse result/);

	const intent = { destination, resultId: "ready-result", pull };
	assert.deepEqual(await send({ ...intent, destination: "4242" as typeof destination }), { kind: "unavailable" });
	await assert.rejects(send(intent, { kind: "worker", session: h.session }), { code: "forbidden" });
	h.respond([fauxAssistantMessage([fauxText("Handling the Pulse result.")])]);
	const receipt = await send(intent);
	assert.equal(receipt.kind, "admitted");
	const submission = await open.durable.submission(
		receipt.id as Parameters<typeof open.durable.submission>[0],
		context,
	);
	assert.ok(submission);
	assert.equal((await submission.wait(context)).status, "done");
	await h.restart(context);
	open = await h.harness(context);
	assert.deepEqual(await send(intent), receipt);
	const restarted = await open.durable.root(context);
	const transcript = JSON.stringify((await restarted.context(context)).messages);
	assert.equal(transcript.match(/Pulse result is Active/g)?.length, 1);
	assert.match(transcript, /Handling the Pulse result/);
});
