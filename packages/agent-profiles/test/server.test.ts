import assert from "node:assert/strict";
import { test } from "node:test";
import {
	BACKGROUND_CONTEXT as ctx,
	LocaleChoice,
	sessionOf,
	until,
	uuidv7,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import {
	AgentConversation,
	AgentKind,
	ConversationChoice,
	ROOT_MAIN,
	SessionWorkspace,
} from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner,
	person,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { type Binding, ProfilesKind, SessionAgentCatalog, SessionBindings } from "../contract.ts";
import { profilesPlugin } from "../plugin.ts";
import { defaultProfiles, type Profile } from "../profile.ts";
import { BindingStore } from "../storage.ts";

async function world() {
	const server = await testServer({ plugins: [".", TEST_MODEL_PROVIDER] }, ctx);
	const by = await owner(server, ctx);
	const things = await thingsStore(server.host, ctx);
	const pi = things.pi;
	const catalog = (await things.placesIn(pi, ctx)).find((r) => r.kind === ProfilesKind.name)!.thing;
	const provider = await testModelProvider(server, { workspace: pi, by, script: ["Done."] }, ctx);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	const session = await server.host.root(async (c) => {
		const held = await c.get(Things, {});
		const made = await makeWorkspace(
			held,
			SessionWorkspace,
			{
				workspace: pi,
				name: "Test session",
				input: { model },
				by: { kind: "person", person: by.person },
			},
			c,
		);
		return sessionOf(made.workspace);
	}, ctx);
	const agentThing = (await things.placesIn(session, ctx)).find((r) => r.kind === AgentKind.name)!.thing;
	return { server, by, things, pi, catalog, session, agentThing, model, provider };
}

test("SessionBindings admits only session readers and lets only people with configure edit", async () => {
	const w = await world();
	try {
		const outsider = await person(w.server, { name: "Outsider" }, ctx);
		const outsideClient = await w.server.client(outsider, ctx);
		await assert.rejects(outsideClient.get(SessionBindings, { session: w.session }, ctx), /no access/);

		await w.things.setRole(
			{
				workspace: w.session,
				thing: w.agentThing,
				party: { kind: "person", person: outsider.person },
				role: "viewer",
				source: { kind: "manual" },
				by: { kind: "plugin", plugin: profilesPlugin.name },
			},
			ctx,
		);
		const viewer = await outsideClient.get(SessionBindings, { session: w.session }, ctx);
		try {
			assert.equal(viewer.bindings.value.length, 0);
			assert.equal(withTicks(viewer, "edit"), undefined);
		} finally {
			viewer.release();
		}

		await w.things.setRole(
			{
				workspace: w.session,
				thing: w.agentThing,
				party: { kind: "person", person: outsider.person },
				role: "editor",
				source: { kind: "manual" },
				by: { kind: "plugin", plugin: profilesPlugin.name },
			},
			ctx,
		);
		const editor = await outsideClient.get(SessionBindings, { session: w.session }, ctx);
		try {
			assert.ok(withTicks(editor, "edit"));
		} finally {
			editor.release();
		}

		const ownWorker = await w.server.client({ kind: "worker", session: w.session }, ctx);
		const own = await ownWorker.get(SessionBindings, { session: w.session }, ctx);
		try {
			assert.equal(own.bindings.value.length, 0);
			assert.equal(withTicks(own, "edit"), undefined);
		} finally {
			own.release();
		}

		const other = await w.server.client({ kind: "worker", session: ids.session("other") }, ctx);
		await assert.rejects(other.get(SessionBindings, { session: w.session }, ctx), /no access/);
		await assert.rejects(w.server.host.get(SessionBindings, { session: w.session }, ctx), /no access/);
		assert.deepEqual(w.server.errors, []);
	} finally {
		await w.server.close(ctx);
	}
});

test("checkProfile requires the caller's nearest read list to equal the agent's nearest use list", async () => {
	const w = await world();
	try {
		const architect = defaultProfiles.find((p) => p.id === "architect")!;
		const client = await w.server.client(w.by, ctx);
		const bindings = await client.get(SessionBindings, { session: w.session }, ctx);
		const edit = withTicks(bindings, "edit");
		assert.ok(edit);
		const agentCatalog = await client.get(SessionAgentCatalog, { session: w.session }, ctx);
		try {
			assert.equal(agentCatalog.thing.value, w.catalog);
			await edit.switchProfile({ conversation: ROOT_MAIN, profile: architect, baseline: null, revision: 0 }, ctx);
			assert.equal(bindings.bindings.value[0]?.revision, 1);

			// A nearer list the person can read but the agent has no `use` on: no offered profile can bind.
			const nearer = await w.things.make(
				{
					kind: ProfilesKind.name,
					name: "Session-only profiles",
					workspace: w.session,
					input: {},
					by: { kind: "person", person: w.by.person },
				},
				ctx,
			);
			await w.things.setRole(
				{
					workspace: w.session,
					thing: nearer,
					party: { kind: "agent", session: w.session },
					role: "none",
					source: { kind: "manual" },
					by: { kind: "plugin", plugin: profilesPlugin.name },
				},
				ctx,
			);
			assert.equal(agentCatalog.thing.value, w.catalog, "the agent still uses the parent list");
			await assert.rejects(
				edit.switchProfile({ conversation: ROOT_MAIN, profile: architect, baseline: null, revision: 1 }, ctx),
				/access to this profile/i,
			);
			assert.equal(bindings.bindings.value[0]?.revision, 1, "the refused switch did not commit");

			// Give the agent `use` on the nearer list: both now agree and its profiles can bind.
			await w.things.setRole(
				{
					workspace: w.session,
					thing: nearer,
					party: { kind: "agent", session: w.session },
					role: "viewer",
					source: { kind: "manual" },
					by: { kind: "plugin", plugin: profilesPlugin.name },
				},
				ctx,
			);
			await until(agentCatalog.thing, (value) => value === nearer, within("the agent's nearer list", ctx));
			const nearerRef = await client.get(ProfilesKind.contract, { workspace: w.session, thing: nearer }, ctx);
			try {
				await edit.switchProfile(
					{ conversation: ROOT_MAIN, profile: nearerRef.profiles!.value[0]!, baseline: null, revision: 1 },
					ctx,
				);
				assert.equal(bindings.bindings.value[0]?.revision, 2);
			} finally {
				nearerRef.release();
			}
		} finally {
			bindings.release();
			agentCatalog.release();
		}
		assert.deepEqual(w.server.errors, []);
	} finally {
		await w.server.close(ctx);
	}
});

test("switching a profile counts its use and the menu order switch persists", async () => {
	const w = await world();
	try {
		const architect = defaultProfiles.find((p) => p.id === "architect")!;
		const developer = defaultProfiles.find((p) => p.id === "developer")!;
		const client = await w.server.client(w.by, ctx);
		const catalog = await client.get(ProfilesKind.contract, { workspace: w.session, thing: w.catalog }, ctx);
		const editCatalog = withTicks(catalog, "edit");
		assert.ok(editCatalog);
		try {
			assert.equal(editCatalog.sortByUsage?.value, false);
			assert.deepEqual(editCatalog.usage?.value, []);
			await editCatalog.setSortByUsage!({ value: true }, ctx);
			assert.equal(editCatalog.sortByUsage?.value, true);
			await editCatalog.setSortByUsage!({ value: false }, ctx);
			assert.equal(editCatalog.sortByUsage?.value, false);

			const bindings = await client.get(SessionBindings, { session: w.session }, ctx);
			const edit = withTicks(bindings, "edit");
			assert.ok(edit);
			try {
				await edit.switchProfile({ conversation: ROOT_MAIN, profile: architect, baseline: null, revision: 0 }, ctx);
				assert.deepEqual(editCatalog.usage?.value, [{ id: architect.id, count: 1 }]);
				await edit.switchProfile({ conversation: ROOT_MAIN, profile: developer, baseline: null, revision: 1 }, ctx);
				await edit.switchProfile({ conversation: ROOT_MAIN, profile: architect, baseline: null, revision: 2 }, ctx);
				assert.deepEqual(editCatalog.usage?.value, [
					{ id: architect.id, count: 2 },
					{ id: developer.id, count: 1 },
				]);
				await edit.switchProfile({ conversation: ROOT_MAIN, profile: null, baseline: null, revision: 3 }, ctx);
				assert.equal(editCatalog.usage?.value.length, 2, "resetting to no profile records no use");
			} finally {
				bindings.release();
			}
			await editCatalog.recordUse!({ id: "missing" }, ctx);
			assert.equal(editCatalog.usage?.value.length, 2, "an unknown profile is not counted");
		} finally {
			catalog.release();
		}
		assert.deepEqual(w.server.errors, []);
	} finally {
		await w.server.close(ctx);
	}
});

test("navigator.locks serializes concurrent switchProfile revisions", async () => {
	const w = await world();
	try {
		const architect = defaultProfiles.find((p) => p.id === "architect")!;
		const developer = defaultProfiles.find((p) => p.id === "developer")!;
		const client = await w.server.client(w.by, ctx);
		const bindings = await client.get(SessionBindings, { session: w.session }, ctx);
		const edit = withTicks(bindings, "edit");
		assert.ok(edit);
		try {
			const first = edit.switchProfile(
				{ conversation: ROOT_MAIN, profile: architect, baseline: null, revision: 0 },
				ctx,
			);
			const second = edit.switchProfile(
				{ conversation: ROOT_MAIN, profile: developer, baseline: null, revision: 0 },
				ctx,
			);
			const outcomes = await Promise.allSettled([first, second]);
			assert.equal(outcomes.filter((o) => o.status === "fulfilled").length, 1);
			const failed = outcomes.find((o) => o.status === "rejected");
			assert.ok(failed && failed.status === "rejected");
			assert.match(String(failed.reason), /profile changed|refresh/i);
			assert.equal(bindings.bindings.value.length, 1);
			assert.equal(bindings.bindings.value[0]?.revision, 1);
		} finally {
			bindings.release();
		}
		assert.deepEqual(w.server.errors, []);
	} finally {
		await w.server.close(ctx);
	}
});

test("gate errors from switchPlan follow the caller's language", async () => {
	const w = await world();
	try {
		const client = await w.server.client(w.by, ctx);
		const choice = await client.get(LocaleChoice, {}, ctx);
		await choice.choose!("zh-Hans", ctx);
		assert.equal(choice.pick.value, "zh-Hans");
		const feed = await client.get(AgentConversation, { session: w.session, conversation: ROOT_MAIN }, ctx);
		try {
			await withTicks(feed, "send")!.submit({ parts: ["Start."], whenBusy: "steer", requestId: uuidv7() }, ctx);
		} finally {
			feed.release();
		}
		const agent = await client.get(AgentKind.contract, { workspace: w.session, thing: w.agentThing }, ctx);
		try {
			await until(
				agent.conversations,
				(value) =>
					value?.rows.some(
						(row) => row.conversation === ROOT_MAIN && row.run.kind === "idle" && row.lastActivityAt > 0,
					) ?? false,
				within("the first turn to finish", ctx),
			);
		} finally {
			agent.release();
		}
		const bindings = await client.get(SessionBindings, { session: w.session }, ctx);
		const edit = withTicks(bindings, "edit");
		assert.ok(edit);
		try {
			const reviewer = defaultProfiles.find((p) => p.id === "reviewer")!;
			await assert.rejects(
				edit.switchProfile({ conversation: ROOT_MAIN, profile: reviewer, baseline: null, revision: 0 }, ctx),
				/此角色推荐新建会话/,
			);
		} finally {
			bindings.release();
			choice.release();
		}
		assert.deepEqual(w.server.errors, []);
	} finally {
		await w.server.close(ctx);
	}
});

test("best-effort model rollback on snapshot-write failure", async () => {
	const w = await world();
	try {
		const client = await w.server.client(w.by, ctx);
		const catalog = await client.get(ProfilesKind.contract, { workspace: w.pi, thing: w.catalog }, ctx);
		const custom: Profile = {
			...defaultProfiles[0]!,
			id: "custom_model",
			name: "Custom model",
			model: { provider: w.provider, model: ids.model("faux-thinking") },
			thinking: "high",
		};
		try {
			await catalog.setProfiles!({ profiles: [custom], defaultId: "" }, ctx);
		} finally {
			catalog.release();
		}
		const choice = await client.get(ConversationChoice, { session: w.session, conversation: ROOT_MAIN }, ctx);
		const original = choice.model.value!;
		const bindings = await client.get(SessionBindings, { session: w.session }, ctx);
		const edit = withTicks(bindings, "edit");
		assert.ok(edit);
		const conflict: Binding = { conversation: ROOT_MAIN, profile: custom, baseline: null, revision: 1, history: [] };
		const storeRef = await w.server.host.get(BindingStore, {}, ctx);
		// Instrument the real Web Lock without faking a server: `exclusive`'s callback runs synchronously past
		// `nextBinding`, so writing a conflicting snapshot immediately after it enters makes `store.write` fail
		// only after `applyChange` has changed the native model.
		const lockName = `${profilesPlugin.id("switch")}:${w.session}`;
		const originalRequest = navigator.locks.request;
		let injected: Promise<unknown> | undefined;
		navigator.locks.request = ((...args: unknown[]) => {
			const callback = args.find((arg) => typeof arg === "function");
			if (args[0] === lockName && typeof callback === "function" && injected === undefined) {
				const wrapped = [...args];
				wrapped[wrapped.length - 1] = (...inner: unknown[]) => {
					const result = (callback as (...a: unknown[]) => unknown)(...inner);
					injected = storeRef.write({ session: w.session, binding: conflict }, ctx).catch(() => {});
					return result;
				};
				return Reflect.apply(originalRequest, navigator.locks, wrapped);
			}
			return Reflect.apply(originalRequest, navigator.locks, args);
		}) as typeof navigator.locks.request;
		try {
			await assert.rejects(
				edit.switchProfile(
					{
						conversation: ROOT_MAIN,
						profile: custom,
						baseline: original,
						model: { provider: w.provider, model: ids.model("faux-thinking"), thinking: "high" },
						revision: 0,
					},
					ctx,
				),
				/profile changed|refresh/i,
			);
			assert.ok(injected, "the conflicting snapshot write was injected");
			await injected!;
			assert.deepEqual(await storeRef.snapshots.get(w.session, ctx), { bindings: [conflict] });
			assert.deepEqual(choice.model.value, original, "the native model was rolled back");
		} finally {
			navigator.locks.request = originalRequest;
			storeRef.release();
			bindings.release();
			choice.release();
		}
		assert.deepEqual(w.server.errors, []);
	} finally {
		await w.server.close(ctx);
	}
});
