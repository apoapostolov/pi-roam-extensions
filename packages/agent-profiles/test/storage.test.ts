import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
	arr,
	BACKGROUND_CONTEXT,
	bool,
	createHost,
	defineFacet,
	type Facet,
	type Host,
	int,
	method,
	nul,
	obj,
	oneOf,
	openStore,
	opt,
	type PiRoamPrincipal,
	Server,
	SessionId,
	sqliteBackend,
	str,
	union,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey, ModelChoice, ThinkingLevel } from "@earendil-works/pi-roam/v1/harness";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { ids, kindServer, ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import { HISTORY_LIMIT, ProfilesKind } from "../contract.ts";
import { profilesPlugin } from "../plugin.ts";
import { defaultProfiles } from "../profile.ts";
import server from "../server.ts";
import { BindingStore, migrateCatalog, nextBinding, serveStorage } from "../storage.ts";

// kindServer includes Things, not Sessions. Only its cleanup registry is needed to serve a catalog.
const sessions = {
	name: "pi.sessions",
	facet: defineFacet((host) => {
		host.serve(SessionRemoved, { compose: (rows) => rows.map(({ value }) => value) });
	}),
};

test("profile settings validate writes, survive reload, and reject stale or unauthorized edits", async () => {
	const root = fileURLToPath(new URL("../", import.meta.url));
	const k = await kindServer({ root, server, name: profilesPlugin.name }, ProfilesKind, BACKGROUND_CONTEXT, [
		sessions,
	]);
	try {
		const session = ids.session("catalog-test");
		const place = await k.workspace(session);
		const person = await k.person("Editor", place);
		const profile = { ...defaultProfiles[0]!, id: "custom_1", name: "自定义", tools: [] };
		await assert.rejects(k.thingIn(place, "Bad", { profiles: [profile, profile] }));
		const thing = await k.thingIn(place);
		await k.holding(person, place, thing, async (ref, ctx) => {
			const edit = withTicks(ref, "edit");
			assert.ok(edit);
			assert.deepEqual(edit.profiles.value, defaultProfiles);
			assert.equal(edit.defaultId.value, "");
			await edit.setProfiles({ profiles: defaultProfiles, defaultId: "developer", expectedDefaultId: "" }, ctx);
			assert.equal(edit.defaultId.value, "developer");
			await assert.rejects(
				edit.setProfiles({ profiles: defaultProfiles, defaultId: "architect", expectedDefaultId: "" }, ctx),
			);
			await edit.setProfiles(
				{ profiles: defaultProfiles.map((p) => (p.id === "developer" ? { ...p, enabled: false } : p)) },
				ctx,
			);
			assert.equal(edit.defaultId.value, "");
			await edit.setProfiles({ profiles: defaultProfiles }, ctx);
			assert.equal(edit.defaultId.value, "");
			for (const invalid of [{ rolePrompt: " " }, { tools: ["read", "read"] }, { main: false, subagent: false }]) {
				await assert.rejects(edit.setProfiles({ profiles: [{ ...profile, ...invalid }] }, ctx));
			}
			await edit.setProfiles({ profiles: [profile], expected: defaultProfiles, defaultId: profile.id }, ctx);
			await assert.rejects(edit.setProfiles({ profiles: [], expected: defaultProfiles }, ctx));
			assert.deepEqual(edit.profiles.value, [profile]);
		});
		await k.reload();
		await k.holding(person, place, thing, async (ref, ctx) => {
			assert.deepEqual(ref.profiles?.value, [profile]);
			assert.equal(ref.defaultId?.value, profile.id);
			await ref.setProfiles!({ profiles: [], expected: [profile] }, ctx);
			assert.deepEqual(ref.profiles?.value, []);
			assert.equal(ref.defaultId?.value, "");
		});
		await k.role(place, thing, { kind: "person", person: person.person }, "viewer");
		await k.holding(person, place, thing, async (ref) => {
			assert.ok(withTicks(ref, "read"));
			assert.equal(ref.setProfiles, undefined);
		});
		await k.holding({ kind: "worker", session }, place, thing, async (ref) => {
			assert.ok(withTicks(ref, "use"));
			assert.equal(ref.setProfiles, undefined);
		});
		assert.deepEqual(k.world.errors, []);
	} finally {
		await k.close();
	}
});

test("catalog migration accepts version 1 seeds and version 2 lists and keeps profile fields", () => {
	const seed = defaultProfiles.find((p) => p.id === "developer")!;
	const old = {
		...seed,
		description: "实现功能并执行验证，说明代码改动和剩余风险。",
		rolePrompt:
			"你是开发工程师。阅读相关代码并遵循项目约定，按需求完成最小且完整的改动，补充测试并实际执行验证，说明影响范围、测试结果和剩余风险。",
	};
	assert.deepEqual(migrateCatalog({ profiles: [old], defaultId: "developer" }, 1), {
		profiles: [seed],
		defaultId: "developer",
		sortByUsage: false,
		usage: [],
	});
	const custom = {
		...seed,
		name: "Custom",
		description: "edited",
		fallbackModel: { provider: "p", model: "m" },
		tools: ["read"],
	};
	assert.deepEqual(migrateCatalog({ profiles: [custom], defaultId: "developer" }, 2), {
		profiles: [custom],
		defaultId: "developer",
		sortByUsage: false,
		usage: [],
	});
	assert.deepEqual(migrateCatalog({ profiles: [custom], defaultId: "developer" }, 3), {
		profiles: [custom],
		defaultId: "developer",
		sortByUsage: false,
		usage: [],
	});
	assert.deepEqual(migrateCatalog({ profiles: [], defaultId: "" }, 2), {
		profiles: [],
		defaultId: "",
		sortByUsage: false,
		usage: [],
	});
	assert.throws(() => migrateCatalog({ profiles: [], defaultId: "" }, 0), /Unsupported profile catalog version 0/);
	assert.throws(() => migrateCatalog({ profiles: [], defaultId: "" }, 4), /Unsupported profile catalog version 4/);
});

/** The snapshots document of version 1: its bindings' profiles had no `fallbackModel`. */
const OldProfile = obj({
	id: str({ max: 64, pattern: "^[a-z][a-z0-9_-]{0,63}$" }),
	name: str({ min: 1, max: 80 }),
	description: str({ max: 500 }),
	rolePrompt: str({ min: 1, max: 24000 }),
	model: opt(obj({ provider: str({ min: 1, max: 200 }), model: str({ min: 1, max: 200 }) })),
	thinking: opt(ThinkingLevel),
	main: bool(),
	subagent: bool(),
	context: oneOf("fresh", "fork"),
	tools: opt(arr(str({ min: 1, max: 128 }), { max: 128 })),
	policy: oneOf("allow-switch", "prefer-fresh", "fresh-only"),
	enabled: bool(),
});
const OldBinding = obj({
	conversation: ConversationKey,
	profile: union([OldProfile, nul()]),
	baseline: union([ModelChoice, nul()]),
	revision: int({ min: 0 }),
	history: arr(obj({ at: int({ min: 0 }), name: str({ max: 80 }) }), { max: HISTORY_LIMIT }),
});
const OldSnapshots = profilesPlugin.document("snapshots", {
	version: 1,
	schema: obj({ bindings: arr(OldBinding) }),
	keyed: true,
	persist: true,
	initial: () => ({ bindings: [] }),
	checkpointWhen: () => true,
});
const OldStore = profilesPlugin.local("binding-store", {
	version: 1,
	params: {},
	members: { write: method(obj({ session: SessionId, binding: OldBinding })) },
});
const oldFacet = defineFacet((host) => {
	host.serve(OldStore, (_params, self) => {
		const snapshots = self.document(OldSnapshots);
		return {
			write: ({ session, binding }, ctx) =>
				self.tx(async (tx) => {
					const { bindings } = await tx.draft(snapshots, session);
					bindings.push(binding);
					return null;
				}, ctx),
		};
	});
});

/** A host on the store file at `path` with `facet` loaded, for `work`; closed after it. */
async function on(path: string, facet: Facet<PiRoamPrincipal>, work: (host: Host<PiRoamPrincipal>) => Promise<void>) {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), BACKGROUND_CONTEXT);
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (error) => assert.fail(error.kind),
	});
	try {
		await host.load([{ name: "agent-profiles", facet }], BACKGROUND_CONTEXT);
		await work(host);
	} finally {
		await host.close(BACKGROUND_CONTEXT);
		await store.close(BACKGROUND_CONTEXT);
	}
}

test("reads the version 1 snapshots document and carries its bindings into version 2", async () => {
	const folder = await mkdtemp(join(tmpdir(), "profiles-store-"));
	try {
		const path = join(folder, "store.db");
		const session = ids.session("snapshot-test") as SessionId;
		const { fallbackModel: _fallback, ...oldProfile } = defaultProfiles[0]!;
		const binding = {
			conversation: ROOT_CONVERSATION,
			profile: oldProfile,
			baseline: null,
			revision: 1,
			history: [],
		};
		await on(path, oldFacet, async (host) => {
			await (await host.get(OldStore, {}, BACKGROUND_CONTEXT)).write({ session, binding }, BACKGROUND_CONTEXT);
		});
		await on(
			path,
			defineFacet((host) => serveStorage(host)),
			async (host) => {
				const store = await host.get(BindingStore, {}, BACKGROUND_CONTEXT);
				assert.deepEqual(await store.snapshots.get(session, BACKGROUND_CONTEXT), { bindings: [binding] });
				store.release();
			},
		);
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});

test("binding preserves even a null baseline until reset and keeps only the newest changes in order", () => {
	const profile = defaultProfiles[0]!;
	const baseline = {
		provider: ids.thing("test-provider") as ProviderId,
		model: ids.model("example"),
		thinking: "off",
	} as const;
	const start = { conversation: ROOT_CONVERSATION, revision: 0, profile, baseline: null };
	let row = nextBinding(undefined, start);
	assert.throws(() => nextBinding(row, start));
	for (let i = 1; i <= HISTORY_LIMIT; i++) {
		row = nextBinding(row, { ...start, revision: i, profile: { ...profile, name: String(i) }, baseline });
	}
	assert.equal(row.baseline, null);
	assert.equal(row.history.length, HISTORY_LIMIT);
	assert.equal(row.history[0]?.name, "1");
	assert.equal(row.history.at(-1)?.name, String(HISTORY_LIMIT));
	const reset = nextBinding(row, { ...start, revision: row.revision, profile: null });
	const rebound = nextBinding(reset, { ...start, revision: reset.revision, baseline });
	assert.deepEqual(rebound.baseline, baseline);
});
