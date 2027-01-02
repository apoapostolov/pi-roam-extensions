import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	arr,
	BACKGROUND_CONTEXT as context,
	obj,
	Request,
	schemaFingerprint,
	str,
	unknown,
} from "@earendil-works/pi-roam/v1";
import { raiseAsServer, Things } from "@earendil-works/pi-roam/v1/server";
import { owner, testServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { GenuiAnswer, GenuiFollowUp, GenuiInput, GenuiRequest } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const oldInput = obj({
	title: str({ max: 120 }),
	blocks: arr(unknown(), { min: 1, max: 40 }),
	follow_ups: arr(GenuiFollowUp, { max: 4 }),
});

for (const aligned of [false, true]) {
	it(`opens a version 1 board store ${aligned ? "with" : "without"} alignment`, async () => {
		assert.equal(schemaFingerprint(oldInput, "apo.genui.board input"), "cdb6f220fb00ea7d");
		assert.equal(schemaFingerprint(GenuiInput, "apo.genui.board input"), "a928b75eb0ad724d");
		assert.equal(schemaFingerprint(GenuiAnswer, "apo.genui.board answer"), "851bb665626dad92");
		const fixture = await mkdtemp(join(tmpdir(), "genui-request-v1-"));
		let server: Awaited<ReturnType<typeof testServer>> | undefined;
		try {
			await writeFile(
				join(fixture, "plugin.json"),
				JSON.stringify({
					name: "apo.genui",
					version: "1.0.0",
					title: "GenUI",
					description: "Historical request fixture",
				}),
			);
			await writeFile(
				join(fixture, "server.ts"),
				`
import { arr, defineFacet, obj, oneOf, opt, participant, plugin, str, unknown } from "@earendil-works/pi-roam/v1";
import { serveRequestTypes } from "@earendil-works/pi-roam/v1/server";
const input = obj({ title: str({ max: 120 }), blocks: arr(unknown(), { min: 1, max: 40 }), follow_ups: arr(obj({ label: str({ min: 1, max: 60 }), run: str({ min: 1, max: 1000 }) }), { max: 4 }), ${aligned ? 'align: opt(oneOf("left", "center", "right")), text_align: opt(oneOf("left", "center", "right")),' : ""} });
const answer = obj({ text: str({ min: 1, max: 24000 }), state: opt(unknown()) });
const board = plugin("apo.genui").request("board", { version: 1, input, answer, answeredBy: { atLeast: participant }, notice: false });
export default defineFacet((_host, self) => serveRequestTypes(self, [board]));
`,
			);
			server = await testServer({ plugins: [fixture] }, context);
			const pi = (await thingsStore(server.host, context)).pi;
			const input = {
				title: "Plan",
				blocks: [{ type: "text", text: "hello" }],
				follow_ups: [],
				...(aligned ? { align: "center" as const, text_align: "right" as const } : {}),
			};
			const answer = { text: "Done", state: { checked: ["a"] } };
			const [receipt, pending] = await server.host.root(async (ctx) => {
				const things = await ctx.get(Things, {});
				const args = {
					workspace: pi,
					input,
					why: "Review",
					by: { kind: "plugin" as const, plugin: "apo.genui" as never },
				};
				return [
					await raiseAsServer(things, GenuiRequest, args, ctx),
					await raiseAsServer(things, GenuiRequest, args, ctx),
				];
			}, context);
			const principal = await owner(server, context);
			await server.host.root(
				async (ctx) => {
					const ref = await ctx.get(Request, { request: receipt.request });
					assert.ok(ref.answer);
					await ref.answer({ answer }, ctx);
				},
				context,
				{ principal },
			);
			const dataDir = server.dataDir;
			await server.stop(context);
			server = await testServer({ plugins: [ROOT], dataDir }, context);
			const newPrincipal = await owner(server, context);
			const view = await server.host.root(
				async (ctx) => {
					const ref = await ctx.get(Request, { request: receipt.request });
					assert.ok(ref.read);
					return ref.read({}, ctx);
				},
				context,
				{ principal: newPrincipal },
			);
			const open = await server.host.root(
				async (ctx) => {
					const ref = await ctx.get(Request, { request: pending.request });
					assert.ok(ref.read);
					return ref.read({}, ctx);
				},
				context,
				{ principal: newPrincipal },
			);
			assert.deepEqual(open.input, input);
			assert.equal(open.outcome, null);
			assert.deepEqual(view.input, input);
			assert.deepEqual(view.yourAnswer, answer);
			assert.equal(view.outcome?.kind, "resolved");
			if (view.outcome?.kind === "resolved") {
				assert.deepEqual(view.outcome.result, answer);
				assert.deepEqual(view.outcome.answers?.[0]?.answer, answer);
			}
		} finally {
			await server?.close(context);
			await rm(fixture, { recursive: true, force: true });
		}
	});
}
