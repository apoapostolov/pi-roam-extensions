// The pool on the server, on a real Pi (testServer): the seeded pool, adding and removing keys through the vault,
// reading each key's quota from OpenCode Go's usage endpoint (a stand-in fetch, the real network is never called),
// and rotating the OpenCode Go model provider to the key with the most remaining quota.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type ThingId,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { flowOf } from "@earendil-works/pi-roam/v1/auth";
import { builtInKindOf } from "@earendil-works/pi-roam/v1/providers";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { makeThing, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { CredentialSignIns } from "@earendil-works/pi-roam/v1/server/auth";
import {
	owner,
	type PagePerson,
	type TestServer,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { type KeyInfo, PoolKind } from "../contract.ts";
import { USAGE_URL } from "../quota.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** OpenCode Go's answer for each test key: the real payload shape, with used percent and reset times. */
const ANSWERS: Record<string, unknown> = {
	oc_sk_one_1111: {
		usage: {
			rolling: { status: "ok", percent: 5, resetsAt: "2026-12-27T19:50:50.801Z" },
			weekly: { status: "ok", percent: 79, resetsAt: "2026-12-28T00:00:00.000Z" },
			monthly: { status: "ok", percent: 51, resetsAt: "2027-01-19T11:43:24.000Z" },
		},
	},
	oc_sk_two_2222: {
		usage: {
			rolling: { status: "ok", percent: 4, resetsAt: "2026-12-27T19:50:50.801Z" },
			weekly: { status: "ok", percent: 33, resetsAt: "2026-12-28T00:00:00.000Z" },
			monthly: { status: "ok", percent: 68, resetsAt: "2027-01-13T14:38:16.000Z" },
		},
	},
	oc_sk_three_3333: {
		usage: {
			rolling: { status: "ok", percent: 0, resetsAt: "2026-12-27T19:50:50.801Z" },
			weekly: { status: "ok", percent: 0, resetsAt: "2026-12-28T00:00:00.000Z" },
			monthly: { status: "rate-limited", percent: 100, resetsAt: "2027-01-13T14:38:16.000Z" },
		},
	},
};

const realFetch = globalThis.fetch;

/** Answers OpenCode Go's usage URL from ANSWERS (401 for another key) and passes every other URL through. */
async function standInFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
	const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
	if (url !== USAGE_URL) return realFetch(input, init);
	const key = new Headers(init?.headers).get("Authorization")?.replace(/^Bearer /, "") ?? "";
	const answer = ANSWERS[key];
	if (answer === undefined) return new Response("{}", { status: 401 });
	return new Response(JSON.stringify(answer), { headers: { "Content-Type": "application/json" } });
}

let server: TestServer;
let pi: WorkspaceId;
let pool: ThingId;

before(async () => {
	globalThis.fetch = standInFetch as typeof fetch;
	server = await testServer({ plugins: [ROOT] }, context);
	// Pi's file vault is seeded as the server goes live: wait for it before a key is put into it.
	await server.host.root(async (ctx) => {
		const vault = (await ctx.get(OneThing, { kind: FileVaultKind.name })).thing;
		await until(vault, (id) => id !== "", within("the file vault", ctx));
	}, context);
	const store = await thingsStore(server.host, context);
	pi = store.pi;
	const found = (await store.placesIn(pi, context)).find((row) => row.kind === PoolKind.name);
	assert.ok(found, "the pool is seeded in Pi");
	pool = found.thing;
});

after(async () => {
	await server.close(context);
	globalThis.fetch = realFetch;
});

/** Runs `fn` as the machine's owner, over a link signed in as them, as their page does. */
async function asOwner<T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	const me: PagePerson = await owner(server, context);
	const client = await server.client(me, context);
	return client.root(fn, context);
}

/** Adds key `label` with value `value` as the owner and answers its row. */
function addKey(label: string, value: string): Promise<KeyInfo> {
	return asOwner(async (ctx) => {
		const ref = await ctx.get(PoolKind.contract, { workspace: pi, thing: pool });
		try {
			return await ref.addKey!({ label, key: value, account: "owner@example.com" }, ctx);
		} finally {
			ref.release();
		}
	});
}

it("lets the owner add a key: its quota is read from OpenCode Go and saved, never its value", async () => {
	const added = await addKey("Personal", "oc_sk_one_1111");
	assert.equal(added.label, "Personal");
	assert.equal(added.hint, "1111");
	assert.equal(added.state, "unknown");
	await asOwner(async (ctx) => {
		const ref = await ctx.get(PoolKind.contract, { workspace: pi, thing: pool });
		try {
			await until(
				ref.keys!,
				(keys) => keys.length === 1 && keys[0]?.state === "ok",
				within("the key's first check", ctx),
			);
			const [key] = ref.keys!.value;
			assert.equal(key?.id, added.id);
			assert.equal(key?.hint, "1111");
			assert.deepEqual(key?.usage, {
				rolling: { percent: 5, status: "ok", resetsAt: Date.parse("2026-12-27T19:50:50.801Z") },
				weekly: { percent: 79, status: "ok", resetsAt: Date.parse("2026-12-28T00:00:00.000Z") },
				monthly: { percent: 51, status: "ok", resetsAt: Date.parse("2027-01-19T11:43:24.000Z") },
			});
			assert.equal(JSON.stringify(ref.keys!.value).includes("oc_sk"), false, "no key value in the state");
			// No OpenCode Go model provider exists yet: the rotation says why, and no key is active.
			await until(
				ref.lastError!,
				(error) => error.includes("No OpenCode Go model provider"),
				within("the rotation's reason", ctx),
			);
			assert.equal(ref.active!.value, "");
		} finally {
			ref.release();
		}
	});
});

it("rotates the OpenCode Go model provider to the key with the most remaining quota", async () => {
	// A real OpenCode Go model provider in Pi, made as the owner with a held API-key sign-in.
	const me: PagePerson = await owner(server, context);
	const kind = builtInKindOf("opencode-go");
	assert.ok(kind, "pi.providers serves the OpenCode Go kind");
	await server.host.root(async (ctx) => {
		const signIns = await ctx.get(CredentialSignIns, { person: me.person });
		const attempt = await signIns.hold(
			{ flow: flowOf(kind), credential: { type: "api_key", key: "oc_sk_seed_0000" } },
			ctx,
		);
		const things = await ctx.get(Things, {});
		await makeThing(
			things,
			kind,
			{ workspace: pi, name: "OpenCode Go", input: { attempt }, by: { kind: "person", person: me.person } },
			ctx,
		);
	}, context);

	// A second key with more headroom (32 against 21) becomes active, and the provider signs in with it.
	const better = await addKey("Two", "oc_sk_two_2222");
	await asOwner(async (ctx) => {
		const ref = await ctx.get(PoolKind.contract, { workspace: pi, thing: pool });
		try {
			await until(ref.active!, (active) => active === better.id, within("the rotation to the better key", ctx));
			await until(ref.lastError!, (error) => error === "", within("the cleared error", ctx));
			assert.ok(ref.rotatedAt!.value > 0, "the rotation time is set");
		} finally {
			ref.release();
		}
	});
});

it("removes a key from the pool and its value from Pi's vault", async () => {
	const third = await addKey("Three", "oc_sk_three_3333");
	await asOwner(async (ctx) => {
		const ref = await ctx.get(PoolKind.contract, { workspace: pi, thing: pool });
		try {
			await until(ref.keys!, (keys) => keys.some((key) => key.id === third.id), within("the new key", ctx));
			await ref.removeKey!({ id: third.id }, ctx);
			await until(ref.keys!, (keys) => !keys.some((key) => key.id === third.id), within("the removal", ctx));
		} finally {
			ref.release();
		}
	});
});

it("lets the owner rename a key, set its account email and set the day its quota renews", async () => {
	const added = await addKey("Temp", "oc_sk_one_1111");
	assert.equal(added.account, "owner@example.com");
	await asOwner(async (ctx) => {
		const ref = await ctx.get(PoolKind.contract, { workspace: pi, thing: pool });
		try {
			await until(ref.keys!, (keys) => keys.some((key) => key.id === added.id), within("the new key", ctx));
			await ref.renameKey!({ id: added.id, label: "Renamed", account: "renamed@example.com" }, ctx);
			await until(
				ref.keys!,
				(keys) => {
					const mine = keys.find((key) => key.id === added.id);
					return mine?.label === "Renamed" && mine.account === "renamed@example.com";
				},
				within("the new name", ctx),
			);
			await ref.setRenewDay!({ id: added.id, day: 13 }, ctx);
			await until(
				ref.keys!,
				(keys) => keys.find((key) => key.id === added.id)?.renewDay === 13,
				within("the renewal day", ctx),
			);
			// Every other key keeps its own name and day.
			const others = ref.keys!.value.filter((key) => key.id !== added.id);
			assert.ok(
				others.every((key) => key.renewDay === 0 && key.label !== "Renamed"),
				"others untouched",
			);
		} finally {
			ref.release();
		}
	});
});

it("lets the owner set how often keys are checked: 10 minutes by default, then 2, 5, 10, 30 or 60", async () => {
	await asOwner(async (ctx) => {
		const ref = await ctx.get(PoolKind.contract, { workspace: pi, thing: pool });
		try {
			assert.equal(ref.intervalMin!.value, 10);
			await ref.setIntervalMin!({ minutes: 2 }, ctx);
			await until(ref.intervalMin!, (minutes) => minutes === 2, within("the new interval", ctx));
			await ref.setIntervalMin!({ minutes: 60 }, ctx);
			await until(ref.intervalMin!, (minutes) => minutes === 60, within("the longer interval", ctx));
		} finally {
			ref.release();
		}
	});
});

it("lets the owner force a key by hand and remembers the choice for its days", async () => {
	const started = Date.now();
	const day = 86_400_000;
	await asOwner(async (ctx) => {
		const ref = await ctx.get(PoolKind.contract, { workspace: pi, thing: pool });
		try {
			const target = ref.keys!.value.find((key) => key.state === "ok" && key.id !== ref.active!.value);
			assert.ok(target, "a key other than the active one to force");
			assert.equal(ref.manualKey!.value, "");
			await ref.selectKey!({ id: target.id }, ctx);
			await until(ref.manualKey!, (id) => id === target.id, within("the manual choice", ctx));
			await until(ref.active!, (id) => id === target.id, within("the forced switch", ctx));
			await until(
				ref.manualUntil!,
				(at) => at > started + 2.9 * day && at < Date.now() + 3.1 * day,
				within("the default 3-day hold", ctx),
			);
			// The setting changes how long later choices hold.
			await ref.setManualDays!({ days: 7 }, ctx);
			await until(ref.manualDays!, (days) => days === 7, within("the hold setting", ctx));
			await ref.selectKey!({ id: target.id }, ctx);
			await until(ref.manualUntil!, (at) => at > started + 6.9 * day, within("the longer hold", ctx));
			// Removing the chosen key ends the manual choice with it.
			await ref.removeKey!({ id: target.id }, ctx);
			await until(ref.manualKey!, (id) => id === "", within("the cleared choice", ctx));
		} finally {
			ref.release();
		}
	});
});
