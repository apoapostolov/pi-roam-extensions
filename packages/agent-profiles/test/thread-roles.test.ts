// Agent Profiles and Project Orchestrator are independent plugins: this checks that Agent Profiles' local declaration
// of Project Orchestrator's `ThreadRoles` remote reads the roles its worker records for spawned threads.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { ProjectKind } from "@apoapostolov/pi-roam-project-orchestrator/contract";
import { BACKGROUND_CONTEXT as ctx, until, Workspace, withTicks } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import {
	builtInPlugin,
	owner,
	TEST_MODEL_PROVIDER,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { ThreadRoles } from "../thread-roles-contract.ts";

/** The sibling Project Orchestrator plugin, through the monorepo's hoisted node_modules. */
function projectOrchestrator(): string {
	let at = dirname(fileURLToPath(import.meta.url));
	for (;;) {
		const candidate = join(at, "node_modules", "@apoapostolov", "pi-roam-project-orchestrator");
		if (existsSync(join(candidate, "plugin.json"))) return candidate;
		const parent = dirname(at);
		if (parent === at) throw new Error("project-orchestrator is not installed");
		at = parent;
	}
}

test("reads the thread roles the project orchestrator records, through the local contract", async () => {
	const t = await testServer({ plugins: [".", projectOrchestrator(), TEST_MODEL_PROVIDER] }, ctx);
	try {
		const h = await testHarness(
			t,
			{ plugins: [".", projectOrchestrator(), builtInPlugin("subagents")], settings: "agent thing" },
			ctx,
		);
		try {
			const by = await owner(t, ctx);
			const project = await t.host.root(
				async (c) => {
					const here = await c.get(Workspace, { workspace: h.workspace });
					return (await here.makeThing!({ kind: ProjectKind.name, name: "Films", input: {} }, c)).thing;
				},
				ctx,
				{ principal: by },
			);
			const offered = await t.host.get(SessionModels, { workspace: h.workspace, agents: "own" }, ctx);
			await until(offered.complete, (now) => now === true, within("the offered models", ctx));
			const rows = offered.list === undefined ? [] : await offered.list({}, ctx);
			const row = rows.find((one) => one.models.some((info) => info.model === "faux-thinking"));
			assert.ok(row, "the faux provider offers faux-thinking");
			const model: ModelChoice = {
				provider: row.provider,
				model: "faux-thinking" as ModelChoice["model"],
				thinking: "high",
			};
			await t.host.root(
				async (c) => {
					const ref = await c.get(ProjectKind.contract, { workspace: h.workspace, thing: project as never });
					try {
						await withTicks(ref, "edit")!.setRoles(
							{
								roles: [{ name: "coding", description: "Write code", model, default: true }],
							},
							c,
						);
					} finally {
						ref.release();
					}
				},
				ctx,
				{ principal: by },
			);
			await h.held(
				project as never,
				({ ref }) => ((ref as { roles?: { value: readonly unknown[] } }).roles?.value?.length ?? 0) === 1,
				ctx,
			);
			h.respond([
				fauxAssistantMessage(
					[
						fauxToolCall("codemode", {
							code: 'return await tools.pi__subagents__tools__spawn({ name: "Coder", task: "Write it." });',
						}),
					],
					{ stopReason: "toolUse" },
				),
				fauxAssistantMessage([fauxText("Subagent done.")]),
				fauxAssistantMessage([fauxText("Done.")]),
			]);
			assert.equal((await h.ask("Start a coder.", ctx)).status, "done");
			const result = JSON.parse(h.results().at(-1)!.text.split("Output:\n").at(-1)!) as {
				readonly conversation: string;
			};
			await t.host.root(
				async (c) => {
					const held = await c.get(ThreadRoles, { session: h.session });
					try {
						assert.ok(held.roles, "the read tick gives the roles");
						const roles = await until(
							held.roles,
							(all) => all[result.conversation] === "coding",
							within("the recorded role", c),
						);
						assert.equal(roles[result.conversation], "coding");
					} finally {
						held.release();
					}
				},
				ctx,
				{ principal: by },
			);
		} finally {
			await h.close(ctx);
		}
	} finally {
		await t.close(ctx);
	}
});
