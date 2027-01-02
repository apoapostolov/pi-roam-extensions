// A raw Durable harness on a scripted model with a window of any size: `testHarness` has one size only.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context, num, obj, str } from "@earendil-works/pi-roam/v1";
import {
	type AssistantMessage,
	type Conversation,
	createModels,
	createRegistry,
	defineExtension,
	defineTool,
	type EntryRecord,
	fauxAssistantMessage,
	fauxProvider,
	fauxToolCall,
	Harness,
	type HarnessOptions,
	type Message,
	type Storage,
} from "@earendil-works/pi-roam/v1/worker";
import { type ReminderData, type ReminderHost, reminderHooks } from "../reminder.ts";
import { RULES } from "../rules.ts";

export { context };
export const KIND = "test.reminder";

/** What the scripted model does next: call `grow` for so many tokens, hand off with a call as long, fail, or answer. */
export type Step =
	| { readonly grow: number }
	| { readonly handoff: number }
	| { readonly fail: string }
	| { readonly say: string };

/** One provider, two sizes of window. */
export const MILLION = { provider: "faux", modelId: "million" };
export const QUARTER = { provider: "faux", modelId: "quarter" };

export type Bench = Awaited<ReturnType<typeof bench>>;

export async function bench(
	storage: Storage,
	{
		host = {},
		settings,
		model = MILLION,
	}: {
		readonly host?: Partial<ReminderHost>;
		readonly settings?: HarnessOptions["settings"];
		readonly model?: typeof MILLION;
	} = {},
) {
	const failures: unknown[] = [];
	const reports: unknown[] = [];
	const asked: (readonly Message[])[] = [];
	const steps: Step[] = [];
	const provider = fauxProvider({
		provider: "faux",
		models: [
			{ id: "million", contextWindow: 1_000_000 },
			{ id: "quarter", contextWindow: 250_000 },
		],
		tokenSize: { min: 100_000, max: 100_000 },
	});
	const answer = ({ messages }: { readonly messages: readonly Message[] }): AssistantMessage => {
		// A summary Durable asks for by itself is no step of the script.
		const last = JSON.stringify(messages.at(-1)).slice(-6000);
		if (/summar/i.test(last)) return fauxAssistantMessage("SUMMARY");
		asked.push(messages);
		const step = steps.shift() ?? { say: "done" };
		if ("grow" in step) return grow(step.grow);
		if ("handoff" in step) return call(fauxToolCall("hand_off", { pad: "p".repeat(step.handoff * 4) }));
		// An answer that failed, with no usage.
		if ("fail" in step) throw new Error(step.fail);
		return fauxAssistantMessage(step.say);
	};
	// Durable cuts a tool's result at 50 KB, so what is larger grows by the call itself.
	const grow = (tokens: number) =>
		call(fauxToolCall("grow", tokens > 12_000 ? { tokens: 0, pad: "p".repeat(tokens * 4) } : { tokens, pad: "" }));
	const call = (tool: ReturnType<typeof fauxToolCall>) => fauxAssistantMessage(tool, { stopReason: "toolUse" });
	provider.setResponses(Array.from({ length: 400 }, () => answer as never));
	const models = createModels();
	models.setProvider(provider.provider);
	const registry = createRegistry();
	let harness: Harness | undefined;
	registry.install(
		defineExtension({
			name: "test",
			tools: [
				defineTool({
					name: "grow",
					description: "Adds tokens",
					parameters: obj({ tokens: num(), pad: str() }),
					execute: async ({ tokens }) => ({ output: [{ type: "text", text: "x".repeat(tokens * 4) }] }),
				}),
				defineTool({
					name: "hand_off",
					description: "Fresh context",
					parameters: obj({ pad: str() }),
					execute: async () => ({ output: [], control: { handoff: "carry on" } }),
				}),
			],
			hooks: reminderHooks({
				kind: KIND,
				harness: () => harness,
				rules: () => RULES,
				permits: () => true,
				content: (tokens, main) => [{ type: "text", text: `REMINDER ${tokens} ${main ? "main" : "sub"}` }],
				failed: (error) => failures.push(error),
				...host,
			}),
		}),
	);
	harness = await Harness.open(
		storage,
		{ models, registry, settings, onReport: (report) => reports.push(report) },
		context,
	);
	const root = await harness.root(context, { agent: { model } });
	/** Runs `script` after one input and waits until all is quiet. */
	const run = async (script: readonly Step[], conversation: Conversation = root) => {
		steps.push(...script);
		const sent = await conversation.submit({ type: "input", content: "go" }, context);
		const settled = await sent.wait(context);
		await harness.waitForIdle(context);
		return settled;
	};
	/** The marks reminded of so far, the oldest first. */
	const marks = async (conversation: Conversation = root) =>
		(await kept(conversation)).filter(({ kind }) => kind === KIND).map(({ data }) => (data as ReminderData).mark);
	const kept = async (conversation: Conversation = root): Promise<readonly EntryRecord[]> =>
		(await conversation.entries({ order: "ascending" }, 500, undefined, context)).items;
	return { harness, root, run, marks, kept, asked, failures, reports, calls: () => provider.state.callCount };
}

/** How many reminders a request held. */
export const reminders = (messages: readonly Message[]) =>
	messages.filter(({ role, content }) => role === "user" && JSON.stringify(content).includes("REMINDER")).length;

export const folder = () => mkdtempSync(join(tmpdir(), "reminder-"));
