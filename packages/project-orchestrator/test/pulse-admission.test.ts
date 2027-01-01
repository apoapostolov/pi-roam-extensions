import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, type PiRoamPrincipal, Workspace } from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { owner, person, TEST_MODEL_PROVIDER, testHarness, testServer } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText } from "@earendil-works/pi-roam/v1/worker";
import { ProjectKind } from "../contract.ts";
import { admitPulseHandoff } from "../src/pulse/admission.ts";
import { PulseAdmission, PulseDeliveryPermit } from "../src/pulse/admission-contract.ts";
import { resolvePulseHandoffGrant } from "../src/pulse/authority.ts";
import { PulseStore } from "../src/pulse/store.ts";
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

	let open = await h.harness(context);
	const root = await open.durable.root(context);
	const destination = conversationKey(root.id);
	const send = (intent: Parameters<typeof admitPulseHandoff>[1], allowed = true) =>
		admitPulseHandoff(
			open,
			intent,
			() => destination,
			async () => allowed,
			context,
		);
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
	const grant = await grantOf(admin);
	assert.deepEqual(grant, { person: admin.person, destination });
	assert.ok(grant);
	assert.equal(await grantOf(viewer), null);
	const pull = "https://github.com/acme/film/pull/42";
	const lease = await server.host.root(async (ctx) => {
		const store = await ctx.get(PulseStore, {});
		try {
			const now = Date.now();
			const key = { project: scope.project, card: "permit-check" };
			await store.setEnabled({ project: scope.project, enabled: true, now, replacements: [] }, ctx);
			const revision = await store.saveCalendar(
				{
					...key,
					expectedRevision: 0,
					grant,
					now,
					config: {
						workspace: h.workspace,
						name: "Permit check",
						goal: {
							instruction: "Check the release",
							condition: { kind: "pull-state", state: "merged", url: pull },
							review: [],
							completion: [],
						},
					},
					schedule: { kind: "repeat", zone: "UTC", amount: 5, unit: "minute", mode: "standard" },
				},
				ctx,
			);
			assert.ok(revision);
			const armed = await store.armCalendar({ ...key, expectedRevision: revision, now }, ctx);
			assert.ok(armed);
			const requestId = await store.requestCheck({ ...key, revision: armed, now }, ctx);
			assert.ok(requestId);
			const occurrence = { ...key, revision: armed, requestId };
			const token = await store.claim({ key: occurrence, now }, ctx);
			assert.ok(token);
			assert.equal(
				await store.settle(
					{
						key: occurrence,
						token,
						now,
						outcome: "active",
						nextAt: 0,
						evidence: {
							goal: { verdict: "pass", url: pull, observedAt: now, value: "merged" },
							review: [],
							completion: [],
						},
					},
					ctx,
				),
				true,
			);
			return await store.takeDelivery({ now }, ctx);
		} finally {
			store.release();
		}
	}, context);
	assert.ok(lease);
	const { key, token, resultId } = lease;
	const verify = (token: string) =>
		h.host.root(
			async (ctx) => {
				const permit = await ctx.get(PulseDeliveryPermit, { session: h.session });
				try {
					return await permit.verify({ key, token, resultId, destination, pull }, ctx);
				} finally {
					permit.release();
				}
			},
			context,
			{ principal: { kind: "worker", session: h.session } },
		);
	assert.equal(await verify(token), true);
	assert.equal(await verify("wrong-lease"), false);
	await server.host.root(async (ctx) => {
		const store = await ctx.get(PulseStore, {});
		try {
			await store.setEnabled({ project: scope.project, enabled: false, now: Date.now(), replacements: [] }, ctx);
		} finally {
			store.release();
		}
	}, context);
	assert.equal(await verify(token), false);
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
	assert.deepEqual(await send(intent, false), { kind: "unavailable" });
	await assert.rejects(
		h.host.root(
			async (ctx) => {
				const transport = await ctx.get(PulseAdmission, { session: h.session });
				try {
					return await transport.admit(
						{
							...intent,
							key: { project: scope.project, card: "fixture", revision: 1, runId: "fixture" },
							token: "forged",
						},
						ctx,
					);
				} finally {
					transport.release();
				}
			},
			context,
			{ principal: { kind: "worker", session: h.session } },
		),
		{ code: "forbidden" },
	);
	h.respond([fauxAssistantMessage([fauxText("Handling the Pulse result.")])]);
	const receipt = await send(intent);
	assert.equal(receipt.kind, "admitted");
	const submission = await open.durable.submission(receipt.id, context);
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
