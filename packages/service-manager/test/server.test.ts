// The server side end to end: `Services` reads the project's service file, starts a tiny Node service in a kept
// terminal on This device, proxies its page with rewritten URLs, and stops it; a reader sees the panel but can't start.

import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Context,
	BACKGROUND_CONTEXT as context,
	type Reference,
	ThingsList,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	builtInPlugin,
	owner,
	person,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { ServiceKind, Services, type ServiceView } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

const SERVICE_JS = `
const http = require("node:http");
const port = Number(process.env.PORT);
http
	.createServer((req, res) => {
		if (req.url === "/") {
			res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
			res.end('<!doctype html><html><head><title>Shop</title><link rel="stylesheet" href="/app.css"></head><body><p>Shop is up</p><script src="/app.js"></script></body></html>');
			return;
		}
		if (req.url === "/app.js") {
			res.writeHead(200, { "content-type": "application/javascript" });
			res.end('fetch("/api/items");');
			return;
		}
		if (req.url === "/app.css") {
			res.writeHead(200, { "content-type": "text/css" });
			res.end("body { background: url(/bg.png); }");
			return;
		}
		if (req.url === "/api/items") {
			res.writeHead(200, { "content-type": "application/json" });
			res.end(JSON.stringify({ items: [1] }));
			return;
		}
		res.writeHead(404, { "content-type": "text/plain" });
		res.end("missing");
	})
	.listen(port, "127.0.0.1");
`;

type ServiceRef = Reference<typeof Services>;

let t: TestServer;
let h: TestHarness;
let dir: string;
let machine: string;
let port: number;
let own: Awaited<ReturnType<typeof owner>>;

/** A free loopback port for the test service. */
async function freePort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const server = createServer();
		server.once("error", reject);
		server.listen(0, "127.0.0.1", () => {
			const address = server.address();
			if (address === null || typeof address === "string") {
				server.close();
				reject(new Error("no address"));
				return;
			}
			const found = address.port;
			server.close(() => resolve(found));
		});
	});
}

beforeEach(async () => {
	dir = await mkdtemp(join(tmpdir(), "service-server-"));
	port = await freePort();
	await writeFile(join(dir, "service.cjs"), SERVICE_JS);
	await writeFile(
		join(dir, ".pi-service.json"),
		JSON.stringify(
			{
				version: 1,
				services: [
					{
						id: "web",
						name: "Web",
						command: `"${process.execPath}" service.cjs`,
						port,
						env: { PORT: String(port) },
					},
				],
			},
			null,
			2,
		),
	);
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	own = await owner(t, context);
	const store = await thingsStore(t.host, context);
	const place = (await store.placesIn(store.pi, context)).find((row) => row.kind === "pi.environments.this-device");
	assert.ok(place?.thing !== undefined);
	machine = place.thing;
	h = await testHarness(
		t,
		{
			plugins: [ROOT, builtInPlugin("environments")],
			location: { machine: machine as never, folder: dir as never },
		},
		context,
	);
});

afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		try {
			await t?.close(context);
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	}
});

/** Runs `fn` on the server as the owner, holding the project's `Services` object. */
async function withServices<T>(fn: (services: ServiceRef, ctx: Context) => Promise<T>): Promise<T> {
	return t.host.root(
		async (ctx) => {
			const services = await ctx.get(Services, {
				session: h.session,
				machine: machine as never,
				folder: dir as never,
			});
			try {
				return await fn(services, ctx);
			} finally {
				services.release();
			}
		},
		context,
		{ principal: own },
	);
}

/** The panel's live view of the project's services. */
async function view(): Promise<ServiceView> {
	return withServices(async (services, ctx) => {
		const watch = await services.view.watch(ctx);
		try {
			return watch.value;
		} finally {
			await watch.stop();
		}
	});
}

/** Waits until the view satisfies `done`. */
async function waitView(done: (current: ServiceView) => boolean, what: string): Promise<ServiceView> {
	const started = Date.now();
	let last: ServiceView | undefined;
	while (Date.now() - started < 30_000) {
		last = await view();
		if (done(last)) return last;
		await new Promise((resolve) => setTimeout(resolve, 250));
	}
	assert.fail(`timed out waiting for ${what}: ${JSON.stringify(last)}`);
}

it("reads the file, starts the service, proxies its page rewritten and stops it", async () => {
	await withServices(async (services, ctx) => {
		await services.refresh({}, ctx);
	});
	const initial = await view();
	assert.equal(initial.file.kind, "ready");
	assert.equal(initial.runs[0]?.phase, "stopped");

	await withServices(async (services, ctx) => {
		await services.start({ id: "web" }, ctx);
	});
	const running = await waitView((current) => current.runs[0]?.phase !== "starting", "the service to settle");
	const run = running.runs[0];
	assert.ok(run !== undefined);
	assert.equal(run.phase, "running", JSON.stringify(run));
	assert.equal(run.direct, `http://127.0.0.1:${port}/`);
	assert.ok(run.proxy.startsWith("/x/apo.service-manager/preview/"));
	assert.ok(run.proxy.endsWith("/"));
	const prefix = run.proxy.slice(0, -1);

	const base = `http://127.0.0.1:${t.port}`;
	const home = await fetch(`${base}${run.proxy}`);
	assert.equal(home.status, 200);
	const policy = home.headers.get("content-security-policy") ?? "";
	assert.ok(policy.includes("sandbox allow-scripts"), "the proxied page runs sandboxed");
	assert.equal(policy.includes("allow-same-origin"), false, "the proxied page has an opaque origin, not Pi's");
	assert.equal(
		home.headers.get("access-control-allow-origin"),
		"*",
		"its modules and fetches work from the opaque origin",
	);
	assert.equal(home.headers.get("cross-origin-resource-policy"), "cross-origin");
	const html = await home.text();
	assert.ok(html.includes(`<base href="${run.proxy}">`), html);
	assert.ok(html.includes(`src="${prefix}/app.js"`), html);
	assert.ok(html.includes(`href="${prefix}/app.css"`), html);
	assert.ok(html.includes("Shop is up"), html);

	const script = await fetch(`${base}${run.proxy}app.js`);
	assert.equal(script.status, 200);
	assert.equal(await script.text(), `fetch("${prefix}/api/items");`);

	const css = await fetch(`${base}${run.proxy}app.css`);
	assert.equal(await css.text(), `body { background: url(${prefix}/bg.png); }`);

	const api = await fetch(`${base}${run.proxy}api/items`);
	assert.deepEqual(await api.json(), { items: [1] });

	const wrong = await fetch(`${base}/x/apo.service-manager/preview/nope/`);
	assert.equal(wrong.status, 404);

	await withServices(async (services, ctx) => {
		await services.stop({ id: "web" }, ctx);
	});
	const stopped = await waitView((current) => current.runs[0]?.phase === "stopped", "the service to stop");
	assert.equal(stopped.runs[0]?.phase, "stopped");
	const closed = await waitPortClosed(port, 8_000);
	assert.equal(closed, true, "the stopped service still answers on its port");
	const after = await fetch(`${base}${run.proxy}`);
	assert.equal(after.status, 502);
});

/** Waits until nothing answers on `port` for up to `ms`. */
async function waitPortClosed(port: number, ms: number): Promise<boolean> {
	const until = Date.now() + ms;
	while (Date.now() < until) {
		try {
			const response = await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(500) });
			await response.body?.cancel();
		} catch {
			return true;
		}
		await new Promise((resolve) => setTimeout(resolve, 200));
	}
	return false;
}

it("registers a missing service file from the project it detects, and refuses to write for a reader", async () => {
	await rm(join(dir, ".pi-service.json"));
	await writeFile(
		join(dir, "package.json"),
		JSON.stringify({ name: "shop", scripts: { dev: "vite" }, devDependencies: { vite: "^6.0.0" } }),
	);
	await withServices(async (services, ctx) => {
		await services.refresh({}, ctx);
	});
	const registered = await view();
	assert.equal(registered.file.kind, "ready");
	assert.deepEqual(registered.file.kind === "ready" ? registered.file.services.map((service) => service.id) : [], [
		"shop",
	]);
	const written = JSON.parse(await readFile(join(dir, ".pi-service.json"), "utf8")) as { services: { id: string }[] };
	assert.deepEqual(
		written.services.map((service) => service.id),
		["shop"],
	);

	await rm(join(dir, ".pi-service.json"));
	const vic = await person(t, { name: "Vic", in: [h.session], role: "viewer" }, context);
	const seen = await t.host.root(
		async (ctx) => {
			const services = await ctx.get(Services, {
				session: h.session,
				machine: machine as never,
				folder: dir as never,
			});
			try {
				await (services as unknown as { refresh(a: object, c: Context): Promise<null> }).refresh({}, ctx);
				const watch = await services.view.watch(ctx);
				try {
					return watch.value.file.kind;
				} finally {
					await watch.stop();
				}
			} finally {
				services.release();
			}
		},
		context,
		{ principal: vic },
	);
	assert.equal(seen, "missing");
	assert.equal(
		await readFile(join(dir, ".pi-service.json"), "utf8").then(
			() => true,
			() => false,
		),
		false,
	);
});

it("lets a reader see the panel but refuses to start a service", async () => {
	const vic = await person(t, { name: "Vic", in: [h.session], role: "viewer" }, context);
	await withServices(async (services, ctx) => {
		await services.refresh({}, ctx);
	});
	const answer = await t.host.root(
		async (ctx) => {
			const services = await ctx.get(Services, {
				session: h.session,
				machine: machine as never,
				folder: dir as never,
			});
			try {
				const start = (services as unknown as { start?: (a: { id: string }, c: Context) => Promise<null> }).start;
				if (start === undefined) return "no start";
				try {
					await start({ id: "web" }, ctx);
					return "started";
				} catch (error) {
					return `refused: ${error instanceof Error ? error.message : String(error)}`;
				}
			} finally {
				services.release();
			}
		},
		context,
		{ principal: vic },
	);
	assert.match(answer, /refused: .*Use on the machine/);
});

it("registers each service as a Service artifact in the session and keeps them in step", async () => {
	const writeFileOf = (ids: readonly { id: string; name?: string }[]) =>
		writeFile(
			join(dir, ".pi-service.json"),
			JSON.stringify({
				version: 1,
				services: ids.map((each) => ({
					...each,
					command: `"${process.execPath}" service.cjs`,
					port,
					env: { PORT: String(port) },
				})),
			}),
		);
	await writeFileOf([
		{ id: "web", name: "Web" },
		{ id: "api", name: "API" },
	]);
	/** Runs sync and reads the live artifact refs in one holder, as a page holding the object does. */
	const sync = () =>
		withServices(async (services, ctx) => {
			await services.sync({}, ctx);
			const watch = await (
				services as unknown as {
					artifacts: {
						watch(c: Context): Promise<{ value: { service: string; thing: string }[]; stop(): Promise<void> }>;
					};
				}
			).artifacts.watch(ctx);
			try {
				return watch.value;
			} finally {
				await watch.stop();
			}
		});
	const listed = () =>
		t.host.root(
			async (ctx) => {
				const listRef = await ctx.get(ThingsList, {
					workspace: h.session as unknown as WorkspaceId,
					kind: ServiceKind.name,
					from: "here",
				});
				try {
					const watch = await listRef.list.watch(ctx);
					try {
						return watch.value.rows.map((row: { thing: string; name: string; letIn: boolean }) => ({
							thing: row.thing,
							letIn: row.letIn,
							name: row.name,
						}));
					} finally {
						await watch.stop();
					}
				} finally {
					listRef.release();
				}
			},
			context,
			{ principal: own },
		);
	const refs = await sync();
	const first = await listed();
	assert.deepEqual(first.map((row) => row.name).sort(), ["API", "Web"]);
	assert.deepEqual(refs.map((ref) => ref.service).sort(), ["api", "web"]);
	assert.deepEqual(refs.map((ref) => ref.thing).sort(), first.map((row) => row.thing).sort());
	// The artifact's state names the service and the project.
	const web = first.find((row) => row.name === "Web");
	assert.ok(web !== undefined);
	const stored = await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(ServiceKind.contract, {
				workspace: h.session as unknown as WorkspaceId,
				thing: web.thing as never,
			});
			try {
				const watch = await (
					ref as unknown as {
						service: { watch(c: Context): Promise<{ value: string; stop(): Promise<void> }> };
					}
				).service.watch(ctx);
				try {
					return {
						service: watch.value,
						machine: await (
							ref as unknown as {
								machine: { watch(c: Context): Promise<{ value: string; stop(): Promise<void> }> };
							}
						).machine
							.watch(ctx)
							.then(async (w) => {
								const value = w.value;
								await w.stop();
								return value;
							}),
						folder: await (
							ref as unknown as {
								folder: { watch(c: Context): Promise<{ value: string; stop(): Promise<void> }> };
							}
						).folder
							.watch(ctx)
							.then(async (w) => {
								const value = w.value;
								await w.stop();
								return value;
							}),
					};
				} finally {
					await watch.stop();
				}
			} finally {
				ref.release();
			}
		},
		context,
		{ principal: own },
	);
	assert.deepEqual(stored, { service: "web", machine, folder: dir });

	// Taking a service out of the file takes its artifact out on the next sync.
	await writeFileOf([{ id: "web", name: "Web" }]);
	const after = await sync();
	const second = await listed();
	assert.deepEqual(
		second.map((row) => row.name),
		["Web"],
	);
	assert.deepEqual(
		after.map((ref) => ref.service),
		["web"],
	);
});
