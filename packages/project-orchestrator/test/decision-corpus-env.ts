// A real worker environment with the decision plugin for the behavioral regression corpus' classifier scenarios: the
// real Decision plugin, its classifier provider answered by a scripted fetch stand-in (confident answer, provider
// error 500, or a hang that exercises the real classifier deadline), the real subagents plugin and a faux model
// provider. No network: the provider fetch never leaves this process.

import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DecisionProviderKind, DecisionSettingsKind } from "@apoapostolov/pi-roam-decision/contract";
import {
	BACKGROUND_CONTEXT as context,
	type ThingId,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { type ProviderRows, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { makeThing, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { type ModelRole, ProjectKind } from "../contract.ts";
import { CLASSIFY_COMPLEXITY_QUESTION, CLASSIFY_QUESTION } from "../src/shared/roles.ts";
import type { TraceLedger } from "../src/shared/trace.ts";
import { installed, pluginCopy } from "./plugin-copy.ts";

const DECISION = fileURLToPath(new URL("../../decision/", import.meta.url));
const SUBAGENTS = join(installed("@earendil-works/pi-roam"), "plugins", "subagents");

const script = (code: string) => fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" });
const said = (text: string) => fauxAssistantMessage([fauxText(text)]);

export type ClassifierEnv = {
	readonly t: TestServer;
	readonly h: TestHarness;
	readonly project: ThingId;
	readonly turn: (responses: readonly ReturnType<typeof fauxAssistantMessage>[], prompt?: string) => Promise<void>;
	readonly traceOf: () => Promise<TraceLedger>;
	readonly waitTrace: (done: (ledger: TraceLedger) => boolean, ms?: number) => Promise<TraceLedger>;
	/** The provider answers the role question with `choice` at `confidence` over `probabilities`. */
	readonly answer: (choice: string, confidence: number, probabilities: Record<string, number>) => void;
	/** The provider rejects the request with HTTP 500. */
	readonly failProvider: () => void;
	/** True: the provider never answers (the request aborts only at the classifier deadline). */
	readonly hangProvider: (hang: boolean) => void;
	/** Clears the Decision classifier selection, so the remote refuses before any request. */
	readonly clearSelection: () => Promise<void>;
};

/** The default two-role project and the scripted fetch controls for one classifier scenario. */
export async function withClassifierEnv<V>(work: (env: ClassifierEnv) => Promise<V>): Promise<V> {
	const copy = await pluginCopy();
	const base = await realpath(await mkdtemp(join(tmpdir(), "pi-projects-classifier-corpus-")));
	const realFetch = globalThis.fetch;
	let reply: (body: Record<string, unknown>) => Response = () => new Response("no reply", { status: 500 });
	let hang = false;
	const standIn = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
		const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
		const body = init?.body === undefined ? undefined : (JSON.parse(String(init.body)) as Record<string, unknown>);
		if (url !== "https://api.openai.com/v1/decisions") return new Response("not found", { status: 404 });
		if (hang)
			return await new Promise<Response>((_, reject) => {
				const abort = () => reject(new Error("aborted"));
				if (init?.signal?.aborted) abort();
				else init?.signal?.addEventListener("abort", abort, { once: true });
			});
		return reply(body ?? {});
	};
	globalThis.fetch = standIn as typeof fetch;
	const t = await testServer({ plugins: [copy.dir, DECISION, TEST_MODEL_PROVIDER] }, context);
	const h = await testHarness(t, { plugins: [copy.dir, SUBAGENTS], settings: "agent thing" }, context);
	let project: ThingId | undefined;
	try {
		const by = await owner(t, context);
		const asOwner = async <R>(
			fn: (ctx: Parameters<Parameters<typeof t.host.root<R>>[0]>[0]) => Promise<R>,
		): Promise<R> => t.host.root(fn, context, { principal: by });
		// The Decision plugin: its vault, an OpenAI-preset provider with a key, and its classifier model selected.
		await t.host.root(async (ctx) => {
			const vault = (await ctx.get(OneThing, { kind: FileVaultKind.name })).thing;
			await until(vault, (id) => id !== "", within("the file vault", ctx));
		}, context);
		const store = await thingsStore(t.host, context);
		const pi: WorkspaceId = store.pi;
		const seeded = (await store.placesIn(pi, context)).find((row) => row.kind === DecisionSettingsKind.name);
		if (seeded === undefined) throw new Error("the Decision API settings thing is not seeded in Pi");
		const decisionSettings = seeded.thing;
		const made = await t.host.root(
			async (ctx) => {
				const things = await ctx.get(Things, {});
				return await makeThing(
					things,
					DecisionProviderKind,
					{
						workspace: pi,
						name: "OpenAI",
						input: { name: "OpenAI", preset: "openai", baseUrl: "", accountId: "", key: "" },
						by: { kind: "person", person: by.person },
					},
					ctx,
				);
			},
			context,
			{ principal: by },
		);
		const decisionProvider = made.thing as unknown as ThingId;
		await t.host.root(
			async (ctx) => {
				const ref = await ctx.get(DecisionProviderKind.contract, { workspace: pi, thing: decisionProvider });
				try {
					await ref.setKey!({ key: "oa-corpus-key-1234" }, ctx);
					await until(ref.keySet!, (on) => on === true, within("the key saved", ctx));
				} finally {
					ref.release();
				}
				const settings = await ctx.get(DecisionSettingsKind.contract, { workspace: pi, thing: decisionSettings });
				try {
					await settings.select!({ provider: String(decisionProvider), model: "gpt-6-luna" }, ctx);
				} finally {
					settings.release();
				}
			},
			context,
			{ principal: by },
		);
		project = await t.host.root(
			async (ctx) => {
				const here = await ctx.get(Workspace, { workspace: h.workspace });
				return (await here.makeThing!({ kind: ProjectKind.name, name: "Films", input: {} }, ctx)).thing;
			},
			context,
			{ principal: by },
		);
		const thing = project;
		await h.held(thing, () => true, context);
		// Two offered roles: coding is the default, research the classifier's usual pick.
		const held = await t.host.get(SessionModels, { workspace: h.workspace, agents: "own" }, context);
		await until(held.complete, (now) => now === true, within("the models", context));
		const rows: readonly ProviderRows[] = held.list === undefined ? [] : await held.list({}, context);
		const pick = (id: string): ModelChoice => {
			for (const row of rows)
				for (const info of row.models)
					if (info.model === id)
						return {
							provider: row.provider,
							model: info.model,
							thinking: info.thinkingLevels[1] ?? info.thinkingLevels[0] ?? "off",
						};
			throw new Error(`no offered model ${id}`);
		};
		const strong = pick("faux-thinking");
		const plain = pick("faux-1");
		const roles: ModelRole[] = [
			{ name: "coding", description: "Write code", model: strong, default: true },
			{ name: "research", description: "Read docs", model: plain },
		];
		await asOwner(async (ctx) => {
			const ref = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing });
			try {
				await withTicks(ref, "edit")!.setRoles({ roles }, ctx);
				await withTicks(ref, "edit")!.setClassifierRouting!({ classifierRouting: true }, ctx);
			} finally {
				ref.release();
			}
		});
		await h.held(
			thing,
			({ ref }) => {
				const r = ref as {
					effectiveRoles?: { value: readonly ModelRole[] };
					classifierRouting?: { value: boolean };
				};
				return r.effectiveRoles?.value.length === 2 && r.classifierRouting?.value === true;
			},
			context,
		);
		const traceOf = async (): Promise<TraceLedger> =>
			asOwner(async (ctx) => {
				const ref = await ctx.get(ProjectKind.contract, { workspace: h.workspace, thing });
				try {
					const read = withTicks(ref, "read");
					if (read === undefined) throw new Error("no read tick");
					return await until(read.trace!, (value) => value !== undefined, within("the trace", ctx));
				} finally {
					ref.release();
				}
			});
		const waitTrace = async (done: (ledger: TraceLedger) => boolean, ms = 5_000): Promise<TraceLedger> => {
			const deadline = Date.now() + ms;
			for (;;) {
				const ledger = await traceOf();
				if (done(ledger)) return ledger;
				if (Date.now() > deadline) throw new Error(`timed out waiting for the trace: ${JSON.stringify(ledger)}`);
				await new Promise((resolve) => setTimeout(resolve, 50));
			}
		};
		const turn = async (responses: readonly ReturnType<typeof fauxAssistantMessage>[], prompt = "Go.") => {
			h.respond([...responses]);
			const status = await h.ask(prompt, context);
			if (status.status !== "done") throw new Error(`the harness turn did not finish: ${status.status}`);
		};
		const answer = (
			choice: string,
			confidence: number,
			probabilities: Record<string, number>,
			complexity: "minimal" | "standard" | "high" = "standard",
			complexityConfidence = 0.9,
			complexityProbabilities: Record<string, number> = {
				high: 0.05,
				standard: 0.05,
				minimal: 0.05,
				[complexity]: 0.9,
			},
		) => {
			reply = () =>
				new Response(
					JSON.stringify({
						model: "gpt-6-luna",
						answers: [
							{
								name: CLASSIFY_QUESTION,
								type: "choice",
								choice,
								probabilities: Object.entries(probabilities).map(([value, probability]) => ({
									value,
									probability,
								})),
								confidence,
							},
							{
								name: CLASSIFY_COMPLEXITY_QUESTION,
								type: "choice",
								choice: complexity,
								probabilities: Object.entries(complexityProbabilities).map(([value, probability]) => ({
									value,
									probability,
								})),
								confidence: complexityConfidence,
							},
						],
					}),
					{ status: 200, headers: { "content-type": "application/json" } },
				);
		};
		const clearSelection = async () => {
			await t.host.root(
				async (ctx) => {
					const settings = await ctx.get(DecisionSettingsKind.contract, {
						workspace: pi,
						thing: decisionSettings,
					});
					try {
						await settings.clearSelection!({}, ctx);
					} finally {
						settings.release();
					}
				},
				context,
				{ principal: by },
			);
		};
		return await work({
			t,
			h,
			project: thing,
			turn,
			traceOf,
			waitTrace,
			answer,
			failProvider: () => {
				reply = () => new Response("provider exploded", { status: 500 });
			},
			hangProvider: (on) => {
				hang = on;
			},
			clearSelection,
		});
	} finally {
		globalThis.fetch = realFetch;
		try {
			await h.close(context);
		} finally {
			try {
				await t.close(context);
			} finally {
				await copy.remove();
				await rm(base, { recursive: true, force: true });
			}
		}
	}
}

/** The spawn script used by classifier corpus spawns. */
export function spawnScript(name: string, task: string): ReturnType<typeof fauxAssistantMessage> {
	return script(
		`return await tools.pi__subagents__tools__spawn({ name: ${JSON.stringify(name)}, task: ${JSON.stringify(task)} });`,
	);
}

export { said };
