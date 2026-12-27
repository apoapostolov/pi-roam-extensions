// Shared real-session helpers for the harness tests: a test server with the plugin and the test model provider, a
// session below Pi working with a scripted faux model, and the owner's view of its conversation, card and request.

import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type PiRoamPrincipal,
	Request as RequestContract,
	type RequestId,
	type RequestView,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner as ownerOf,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView, EntryRecord } from "@earendil-works/pi-roam/v1/web";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** One test's world: the server, the owner, the session running the script, and the owner's helpers. */
export type World = {
	readonly t: TestServer;
	readonly own: PagePerson;
	readonly session: SessionId;
	readonly pi: WorkspaceId;
	/** Sends the owner's input to the session's main conversation. */
	send(text: string): Promise<void>;
	/** The request of the card placed in the session's main conversation: waits for it. */
	card(): Promise<RequestId>;
	/** The request as the owner reads it. */
	read(request: RequestId): Promise<RequestView>;
	/** The owner answers `request` with the message `text`. */
	answer(request: RequestId, text: string): Promise<void>;
	/** The session's main conversation once `done` says so. */
	finalDone(done: (view: ConversationView | null) => boolean): Promise<ConversationView>;
	close(): Promise<void>;
};

/** Starts a server with the plugin and the test model provider, a session below Pi, and the owner. */
export async function startWorld(script: readonly string[]): Promise<World> {
	const t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	const own = await ownerOf(t, context);
	const pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const provider = await testModelProvider(
		t,
		{ workspace: pi, by: { kind: "person", person: own.person, name: own.name }, script },
		context,
	);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	const made = await t.host.root(
		async (ctx) =>
			makeWorkspace(
				await ctx.get(Things, {}),
				SessionWorkspace,
				{
					workspace: pi,
					name: "Ask & next steps",
					input: { model },
					by: { kind: "person", person: own.person },
				},
				ctx,
			),
		context,
	);
	const session = sessionOf(made.workspace);

	const as = async <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> =>
		(await t.client(own, context)).root(fn, context);
	const mainOf = async (ctx: Ctx<PiRoamPrincipal>) => {
		const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
		const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent's row", ctx))).rows;
		const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
		const main = (await until(agent.main, (key) => key !== null, within("the main conversation", ctx)))!;
		return ctx.get(AgentConversation, { session, conversation: main });
	};
	return {
		t,
		own,
		session,
		pi,
		send: async (text) => {
			await as(async (ctx) => {
				const feed = await mainOf(ctx);
				await withTicks(feed, "send")!.submit({ parts: [text], whenBusy: "steer", requestId: uuidv7() }, ctx);
			});
		},
		card: () =>
			as(async (ctx) => {
				const read = withTicks(await mainOf(ctx), "read")!;
				const cardEntry = (view: unknown) =>
					(view as ConversationView | null)?.entries.find((entry) => entry.kind === "pi.things.request");
				const view = await until(
					read.view,
					(now) => cardEntry(now) !== undefined,
					within("the request's card", ctx),
				);
				return (cardEntry(view)?.data as { request: RequestId }).request;
			}),
		read: (request) =>
			as(async (ctx) => {
				const read = (await ctx.get(RequestContract, { request })).read;
				assert.ok(read !== undefined, "the owner reads the request");
				return read({}, ctx);
			}),
		answer: async (request, text) => {
			await as(async (ctx) => {
				const answerIt = (await ctx.get(RequestContract, { request })).answer;
				assert.ok(answerIt !== undefined, "the owner answers the request");
				await answerIt({ answer: { text } }, ctx);
			});
		},
		finalDone: (done) =>
			as(async (ctx) => {
				const read = withTicks(await mainOf(ctx), "read")!;
				return (await until(
					read.view,
					(now) => done(now as ConversationView | null),
					within("the agent's answer", ctx),
				)) as ConversationView;
			}),
		close: () => t.close(context),
	};
}

/** The text of an assistant entry's model message, if it is one. */
export function textOf(entry: EntryRecord): string | undefined {
	const message = entry.model?.[0];
	if (message?.role !== "assistant") return undefined;
	return message.content.map((part) => (part.type === "text" ? part.text : "")).join("");
}

/** Whether `view` holds the assistant's final message `text`. */
export function said(view: ConversationView | null, text: string): boolean {
	return view?.entries.some((entry) => entry.kind === "pi.assistant" && textOf(entry) === text) ?? false;
}

/** The text of the conversation's last tool result. */
export function lastToolResult(view: ConversationView): string {
	const results = view.entries.filter((entry) => entry.kind === "pi.tool-result");
	const message = (results.at(-1) as EntryRecord | undefined)?.model?.[0];
	if (message?.role !== "toolResult") return "";
	return message.content.map((part) => (part.type === "text" ? part.text : "")).join("");
}

/** The JSON value a tool's result text carries, from the first `{`. */
export function resultValue(text: string): unknown {
	const at = text.indexOf("{");
	assert.ok(at >= 0, text);
	return JSON.parse(text.slice(at));
}
