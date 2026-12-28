// The server side of routines end to end: the routines page is for the owners of the Pi only, a session's own
// routines are served to its worker only, and a suggestion the agent saves is put in the workspace's Inbox as a
// Suggestion request once; answering yes starts the routine and a no declines it and hides it from the page.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	Request,
	type RequestId,
	RequestInbox,
	sessionOf,
	until,
} from "@earendil-works/pi-roam/v1";
import {
	owner,
	person,
	refused,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { OwnRoutines, type Routine, RoutinesPage, Suggestion } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let h: TestHarness;
let own: PiRoamPrincipal;
let worker: PiRoamPrincipal;

beforeEach(async () => {
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [ROOT] }, context);
	own = await owner(t, context);
	worker = { kind: "worker", session: sessionOf(h.workspace) };
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

/** Saves a routine through the session's own worker, as the agent does. */
async function saveAsWorker(name: string, suggest = ""): Promise<void> {
	await t.host.root(
		async (ctx) => {
			const own = await ctx.get(OwnRoutines, {});
			await own.save(
				{
					name,
					schedule: "every 30m",
					zone: "UTC",
					script: "return {}",
					memory: "{}",
					tool: "codemode",
					conversation: 0,
					prompt: "",
					inChat: false,
					why: suggest,
				},
				ctx,
			);
			return null;
		},
		context,
		{ principal: worker },
	);
}

/** The routines the routines page shows the owner. */
const pageRoutines = (): Promise<readonly Routine[]> =>
	t.host.root(
		async (ctx) => {
			const page = await ctx.get(RoutinesPage, {});
			return until(page.routines, (list: readonly Routine[]) => list.length >= 0, within("the routines", ctx));
		},
		context,
		{ principal: own },
	);

/** The Suggestion request open in the workspace's Inbox, once it is raised. */
const suggestionInInbox = (): Promise<RequestId> =>
	t.host.root(
		async (ctx) => {
			const inbox = await ctx.get(RequestInbox, {});
			for (;;) {
				const page = await inbox.page({ limit: 10, closed: false }, ctx);
				const row = page.rows.find((one) => one.type === Suggestion.name);
				if (row) return row.request;
				await new Promise((resolve) => setTimeout(resolve, 10));
			}
		},
		context,
		{ principal: own },
	);

it("serves the routines page to the owner and refuses an outsider", async () => {
	await saveAsWorker("News");
	assert.deepEqual(
		(await pageRoutines()).map((routine) => [routine.name, routine.state]),
		[["News", "on"]],
	);
	const out = await person(t, { name: "Out" }, context);
	await refused(
		t.host.root(
			async (ctx) => {
				await ctx.get(RoutinesPage, {});
				return null;
			},
			context,
			{ principal: out },
		),
		"forbidden",
	);
});

it("serves a session's own routines to its worker and refuses a person", async () => {
	const listed = await t.host.root(
		async (ctx) => {
			const ownRoutines = await ctx.get(OwnRoutines, {});
			return ownRoutines.list({}, ctx);
		},
		context,
		{ principal: worker },
	);
	assert.deepEqual(listed, [], "a new session has no routines");
	await refused(
		t.host.root(
			async (ctx) => {
				await ctx.get(OwnRoutines, {});
				return null;
			},
			context,
			{ principal: own },
		),
		"forbidden",
	);
});

it("puts a suggestion in the Inbox once and starts the routine when the owner says yes", async () => {
	await saveAsWorker("Watch", "You keep asking about this");
	const request = await suggestionInInbox();
	const answered = await t.host.root(
		async (ctx) => {
			const one = await ctx.get(Request, { request });
			assert.ok(one.answer !== undefined, "the owner answers the request");
			return one.answer({ answer: {} }, ctx);
		},
		context,
		{ principal: own },
	);
	assert.equal(answered?.kind, "resolved");
	const started = await t.host.root(
		async (ctx) => {
			const page = await ctx.get(RoutinesPage, {});
			return until(
				page.routines,
				(list: readonly Routine[]) => list[0]?.state === "on",
				within("the started routine", ctx),
			);
		},
		context,
		{ principal: own },
	);
	assert.equal(started[0]?.paused, false);
	assert.ok((started[0]?.nextAt ?? 0) > 0, "the approved routine is on the clock");
});

it("declines a suggestion the owner says no to and hides it from the page", async () => {
	await saveAsWorker("Watch", "Not for me");
	const request = await suggestionInInbox();
	await t.host.root(
		async (ctx) => {
			const one = await ctx.get(Request, { request });
			assert.ok(one.decline !== undefined, "the owner declines the request");
			await one.decline({}, ctx);
			return null;
		},
		context,
		{ principal: own },
	);
	// The declined routine stays in the store (so it isn't suggested again) and is hidden from the page.
	const listed = await t.host.root(
		async (ctx) => {
			const ownRoutines = await ctx.get(OwnRoutines, {});
			for (;;) {
				const routines = await ownRoutines.list({}, ctx);
				if (routines[0]?.state === "declined") return routines;
				await new Promise((resolve) => setTimeout(resolve, 10));
			}
		},
		context,
		{ principal: worker },
	);
	assert.equal(listed[0]?.state, "declined");
	assert.deepEqual(await pageRoutines(), []);
});
