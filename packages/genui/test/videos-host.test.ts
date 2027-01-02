import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { VideoTargetKind, VideoVimeoKind, VideoYoutubeKind } from "../connection-contract.ts";
import { GenuiToolsKind } from "../contract.ts";
import { GENUI_VIDEOS } from "../names.ts";
import { fetchVideo } from "../video-connection.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const original = globalThis.fetch;
const asked: string[] = [];
let t: TestServer;
let h: TestHarness;
let admin: string;
let pi: WorkspaceId;
beforeEach(async () => {
	asked.length = 0;
	admin = await mkdtemp(join(tmpdir(), "genui-video-"));
	await writeFile(join(admin, "pi.json"), JSON.stringify({ kinds: {} }));
	globalThis.fetch = async (input, init) => {
		const url = String(input);
		asked.push(url);
		assert.equal(init?.redirect, "error");
		return new Response(
			JSON.stringify({ title: "A video", author_name: "Author", thumbnail_width: 1280, thumbnail_height: 720 }),
		);
	};
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER], admin: { folder: admin } }, context);
	h = await testHarness(t, { plugins: [ROOT] }, context);
	const store = await thingsStore(t.host, context);
	pi = store.pi;
	const tools = (await store.placesIn(pi, context)).find((row) => row.kind === GenuiToolsKind.name)!;
	const principal = await owner(t, context);
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(GenuiToolsKind.contract, { workspace: pi, thing: tools.thing });
			try {
				await ref.setPreset!({ preset: "full" }, ctx);
			} finally {
				ref.release();
			}
		},
		context,
		{ principal },
	);
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
		globalThis.fetch = original;
		await rm(admin, { recursive: true, force: true });
	}
});

const yt = "https://youtu.be/aqz-KE-bpKQ";
const vimeo = "https://vimeo.com/76979871";
async function make(kind: "youtube" | "vimeo" | "target", target = yt, workspace: WorkspaceId = pi): Promise<ThingId> {
	const me = await owner(t, context);
	return await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const by = { kind: "person" as const, person: me.person };
		const made =
			kind === "target"
				? await makeThing(things, VideoTargetKind, { workspace, name: "Video", input: { target }, by }, ctx)
				: kind === "youtube"
					? await makeThing(
							things,
							VideoYoutubeKind,
							{ workspace, name: "YouTube", input: { endpoint: "youtube" }, by },
							ctx,
						)
					: await makeThing(
							things,
							VideoVimeoKind,
							{ workspace, name: "Vimeo", input: { endpoint: "vimeo" }, by },
							ctx,
						);
		return made.thing as unknown as ThingId;
	}, context);
}
async function call(...urls: string[]): Promise<string> {
	h.respond([
		fauxAssistantMessage(
			[fauxToolCall("codemode", { code: `return await tools.${GENUI_VIDEOS}({ urls: ${JSON.stringify(urls)} });` })],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("Done")]),
	]);
	assert.equal((await h.ask("Video metadata", context)).status, "done");
	const result = h.results().at(-1)!;
	assert.equal(result.isError, false, result.text);
	return result.text;
}
async function deny(kind: string, url: string) {
	await writeFile(join(admin, "pi.json"), JSON.stringify({ kinds: { [kind]: { deny: [{ url }] } } }));
	await t.apply(context);
}
it("missing endpoint and target never call a provider", async () => {
	assert.match(await call(yt), /unavailable/);
	await make("youtube");
	assert.match(await call(yt), /unavailable/);
	assert.deepEqual(asked, []);
});
it("configured public videos use only fixed endpoints and exact judged targets without redirects", async () => {
	await make("youtube");
	await make("vimeo");
	await make("target", yt);
	await make("target", vimeo);
	const result = await call("https://www.youtube.com/watch?v=aqz-KE-bpKQ&t=30", vimeo);
	assert.equal((result.match(/A video/g) ?? []).length, 2);
	assert.equal(asked.length, 2);
	const a = new URL(asked[0]!);
	const b = new URL(asked[1]!);
	assert.equal(a.origin + a.pathname, "https://www.youtube.com/oembed");
	assert.equal(a.searchParams.get("url"), yt);
	assert.equal(b.origin + b.pathname, "https://vimeo.com/api/oembed.json");
	assert.equal(b.searchParams.get("url"), vimeo);
});
it("denial of the fixed provider endpoint prevents network", async () => {
	await make("youtube");
	await make("target");
	await deny("apo.genui.video-youtube", "https://www.youtube.com/oembed");
	assert.match(await call(yt), /unavailable/);
	assert.deepEqual(asked, []);
});
it("denial of the exact video target prevents network but allows a different video", async () => {
	const other = "https://youtu.be/abcdefghijk";
	await make("youtube");
	await make("target");
	await make("target", other);
	await deny("apo.genui.video-target", yt);
	const result = await call(yt, other);
	assert.match(result, /unavailable/);
	assert.match(result, /A video/);
	assert.equal(asked.length, 1);
	assert.equal(new URL(asked[0]!).searchParams.get("url"), other);
});
it("a blocked nearer target shadows an allowed ancestor", async () => {
	await make("youtube");
	await make("target");
	const near = await make("target", yt, h.workspace);
	await t.host.root(async (ctx) => (await ctx.get(Things, {})).markRuns({ thing: near }, ctx), context);
	assert.match(await call(yt), /unavailable/);
	assert.deepEqual(asked, []);
});
it("duplicate matching targets are ambiguous", async () => {
	await make("youtube");
	await make("target");
	await make("target");
	assert.match(await call(yt), /unavailable/);
	assert.deepEqual(asked, []);
});
it("rejects private, unsafe, and mismatched video targets", async () => {
	await assert.rejects(() => make("target", "https://vimeo.com/76979871/8272103f6e"));
	await assert.rejects(() => make("target", "https://user:pass@youtu.be/aqz-KE-bpKQ"));
	const endpoint = await make("youtube");
	const target = await make("target");
	await assert.rejects(() =>
		t.host.root((ctx) => fetchVideo(endpoint, target, "https://youtu.be/abcdefghijk", ctx), context),
	);
	assert.match(
		await call("https://example.com/abc", "https://vimeo.com/76979871/8272103f6e"),
		/cannot be used|Not a video link/,
	);
	assert.deepEqual(asked, []);
});
it("revoking a target cancels its in-flight request", async () => {
	const endpoint = await make("youtube");
	const target = await make("target");
	let started!: () => void;
	const running = new Promise<void>((resolve) => {
		started = resolve;
	});
	globalThis.fetch = async (input, init) => {
		asked.push(String(input));
		started();
		return await new Promise<Response>((_resolve, reject) =>
			init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true }),
		);
	};
	const stopped = assert.rejects(t.host.root((ctx) => fetchVideo(endpoint, target, yt, ctx), context));
	await running;
	await deny("apo.genui.video-target", yt);
	await stopped;
	assert.equal(asked.length, 1);
});

it("denial of the Vimeo endpoint blocks only Vimeo", async () => {
	await make("youtube");
	await make("vimeo");
	await make("target", yt);
	await make("target", vimeo);
	await deny("apo.genui.video-vimeo", "https://vimeo.com/api/oembed.json");
	const result = await call(vimeo, yt);
	assert.match(result, /unavailable/);
	assert.match(result, /A video/);
	assert.equal(asked.length, 1);
	assert.equal(new URL(asked[0]!).origin, "https://www.youtube.com");
});
it("a blocked nearer provider shadows an allowed ancestor", async () => {
	await make("youtube");
	await make("target");
	const near = await make("youtube", yt, h.workspace);
	await t.host.root(async (ctx) => (await ctx.get(Things, {})).markRuns({ thing: near }, ctx), context);
	assert.match(await call(yt), /unavailable/);
	assert.deepEqual(asked, []);
});
it("a provider network failure reports unavailable rather than inventing facts", async () => {
	await make("youtube");
	await make("target");
	globalThis.fetch = async (input) => {
		asked.push(String(input));
		throw new Error("offline");
	};
	assert.match(await call(yt), /provider did not answer/);
	assert.equal(asked.length, 1);
});

it("duplicate nearest provider connections refuse without a request", async () => {
	await make("youtube");
	await make("youtube");
	await make("target");
	assert.match(await call(yt), /unavailable/);
	assert.deepEqual(asked, []);
});
it("revoking a provider endpoint cancels its in-flight request", async () => {
	const endpoint = await make("youtube");
	const target = await make("target");
	let started!: () => void;
	const running = new Promise<void>((resolve) => {
		started = resolve;
	});
	globalThis.fetch = async (input, init) => {
		asked.push(String(input));
		started();
		return await new Promise<Response>((_resolve, reject) =>
			init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true }),
		);
	};
	const stopped = assert.rejects(t.host.root((ctx) => fetchVideo(endpoint, target, yt, ctx), context));
	await running;
	await deny("apo.genui.video-youtube", "https://www.youtube.com/oembed");
	await stopped;
	assert.equal(asked.length, 1);
});

it("identifies each failed video URL in the agent tool's batch output", async () => {
	const result = await call(yt, vimeo);
	assert.ok(result.includes(`${yt}: Video metadata is unavailable`));
	assert.ok(result.includes(`${vimeo}: Video metadata is unavailable`));
	assert.deepEqual(asked, []);
});

it("reports provider HTTP errors distinctly from policy failures", async () => {
	await make("youtube");
	await make("target");
	for (const status of [403, 404, 429, 503]) {
		globalThis.fetch = async (input, init) => {
			asked.push(String(input));
			assert.equal(init?.redirect, "error");
			return new Response("provider body not for the user", { status });
		};
		const result = await call(yt);
		assert.ok(result.includes(`${yt}: Video metadata is unavailable: the provider returned HTTP ${status}.`));
		assert.doesNotMatch(result, /check the video connections and device policy/);
		assert.doesNotMatch(result, /provider body not for the user/);
	}
	assert.equal(asked.length, 4);
});
