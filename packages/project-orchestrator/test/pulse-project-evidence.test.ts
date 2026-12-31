import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type SessionId, withTicks } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { type KindServer, kindServer } from "@earendil-works/pi-roam/v1/testing";
import { ProjectKind } from "../contract.ts";
import { projectsPlugin } from "../plugin.ts";
import server from "../server.ts";
import type { PulseGoal } from "../src/pulse/evaluate.ts";
import { evaluateProjectPulse } from "../src/pulse/project-evidence.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const url = "https://github.com/acme/film/pull/42";
const goal: PulseGoal = {
	instruction: "Check the release PR.",
	condition: { kind: "pull-checks-failed", url },
	review: [],
	completion: [],
};
let k: KindServer<typeof ProjectKind>;
beforeEach(async () => {
	k = await kindServer({ name: projectsPlugin.name, root, server }, ProjectKind, context);
});
afterEach(() => k?.close());

it("runs a viewer's check against the live ProjectKind cache without refreshing or returning unrelated facts", async () => {
	const directory = await mkdtemp(join(tmpdir(), "pulse-evidence-"));
	const calls = join(directory, "calls");
	const environment = { PATH: process.env.PATH, PULSE_TEST_GH_LOG: process.env.PULSE_TEST_GH_LOG };
	try {
		// The fixture only primes the existing cache through its ordinary refresh path. Pulse must not call it.
		await writeFile(
			join(directory, "gh"),
			`#!/bin/sh
printf '%s\\n' "$3" >> "$PULSE_TEST_GH_LOG"
printf '%s\\n' '{"state":"OPEN","isDraft":false,"title":"Untrusted PR title","statusCheckRollup":[{"conclusion":"FAILURE"}]}'
`,
			{ mode: 0o700 },
		);
		await writeFile(calls, "");
		process.env.PATH = [directory, environment.PATH].filter(Boolean).join(delimiter);
		process.env.PULSE_TEST_GH_LOG = calls;
		const viewer = await k.person("Pulse viewer");
		const project = await k.thingIn(k.pi);
		const blank = await k.thingIn(k.pi);
		await k.role(k.pi, project, { kind: "person", person: viewer.person }, "viewer");
		await k.role(k.pi, blank, { kind: "person", person: viewer.person }, "viewer");
		const check = (project: typeof blank) =>
			k.host.root((ctx) => evaluateProjectPulse({ workspace: k.pi, project, goal }, ctx), context, {
				principal: viewer,
			});
		await k.host.root(async (ctx) => {
			const ref = await ctx.get(ProjectKind.contract, { workspace: k.pi, thing: project });
			try {
				assert.ok(ref.addPulls);
				await ref.addPulls({ conversation: "7" as ConversationKey, pulls: [url] }, ctx);
			} finally {
				ref.release();
			}
		}, context);
		assert.deepEqual((await check(project)).goal, { verdict: "unknown", reason: "not-observed", url });
		assert.equal(await readFile(calls, "utf8"), "", "a missing cache entry must not trigger gh");
		await k.holding(viewer, k.pi, project, async (ref, ctx) => {
			const allowed = withTicks(ref, "read");
			assert.ok(allowed);
			assert.equal(ref.setGoal, undefined, "the caller really is a viewer");
			await allowed.refreshPulls({}, ctx);
		});
		const result = await check(project);
		assert.equal(result.outcome, "active");
		assert.equal(result.goal.verdict, "pass");
		assert.doesNotMatch(JSON.stringify(result), /Untrusted PR title/);
		assert.deepEqual((await check(blank)).goal, { verdict: "unknown", reason: "not-tracked", url });
		assert.equal(await readFile(calls, "utf8"), `${url}\n`, "only the explicit legacy refresh ran gh");
	} finally {
		for (const [name, before] of Object.entries(environment)) {
			if (before === undefined) delete process.env[name];
			else process.env[name] = before;
		}
		await rm(directory, { recursive: true, force: true });
	}
});

it("refuses a revoked reader and cannot borrow authority from another workspace", async () => {
	const viewer = await k.person("Revoked Pulse viewer");
	const project = await k.thingIn(k.pi);
	const where = await k.workspace(crypto.randomUUID() as SessionId);
	const forged = await k.thingIn(where);
	const party = { kind: "person", person: viewer.person } as const;
	await k.role(k.pi, project, party, "viewer");
	await k.role(where, forged, party, "none");
	const check = (target: typeof project) =>
		k.host.root((ctx) => evaluateProjectPulse({ workspace: k.pi, project: target, goal }, ctx), context, {
			principal: viewer,
		});
	assert.equal((await check(project)).outcome, "needs-input");
	await k.role(k.pi, project, party, "none");
	const refused = { code: "forbidden" };
	await assert.rejects(check(project), refused);
	await assert.rejects(
		check(forged),
		(error: unknown) =>
			typeof error === "object" &&
			error !== null &&
			"code" in error &&
			["forbidden", "unknown"].includes(String(error.code)),
	);
});
