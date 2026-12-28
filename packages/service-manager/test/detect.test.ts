// Detection over real temporary projects: a Vite monorepo, Next, Create React App, plain servers and Django.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { NodeExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import { detectServices } from "../detect.ts";

/** Writes `files` below a fresh temporary folder and answers the folder. */
async function fixture(files: Record<string, unknown>): Promise<string> {
	const dir = await mkdtemp(join(tmpdir(), "service-detect-"));
	for (const [path, value] of Object.entries(files)) {
		const full = join(dir, path);
		await mkdir(dirname(full), { recursive: true });
		await writeFile(full, typeof value === "string" ? value : JSON.stringify(value, null, 2));
	}
	return dir;
}

/** The services found in `files`, with the folder removed afterwards. */
async function detect(files: Record<string, unknown>) {
	const dir = await fixture(files);
	const env = new NodeExecutionEnv({ cwd: dir });
	try {
		return await detectServices(env, dir, context);
	} finally {
		await env.cleanup(context);
		await rm(dir, { recursive: true, force: true });
	}
}

test("detects a Vite monorepo's apps and skips the root's workspace runner", async () => {
	const services = await detect({
		"package.json": {
			name: "shop",
			private: true,
			scripts: { dev: "pnpm -r dev" },
			devDependencies: { turbo: "^2.0.0" },
		},
		"pnpm-workspace.yaml": "packages:\n  - 'apps/*'\n",
		"apps/web/package.json": {
			name: "@shop/web",
			scripts: { dev: "vite" },
			devDependencies: { vite: "^6.0.0" },
		},
		"apps/api/package.json": {
			name: "api",
			scripts: { start: "node server.js" },
			dependencies: { express: "^4.0.0" },
		},
	});
	const byId = new Map(services.map((service) => [service.id, service]));
	assert.deepEqual([...byId.keys()].sort(), ["api", "web"]);
	assert.deepEqual(byId.get("web"), {
		id: "web",
		name: "web",
		folder: "apps/web",
		command: "npm run dev -- --host 127.0.0.1 --port 5173 --strictPort",
		port: 5173,
		open: "/",
	});
	assert.deepEqual(byId.get("api"), {
		id: "api",
		name: "api",
		folder: "apps/api",
		command: "npm run start",
		port: 3000,
		open: "/",
		env: { PORT: "3000" },
	});
});

test("detects Next with its own host and port flags", async () => {
	const services = await detect({
		"package.json": {
			name: "site",
			scripts: { dev: "next dev" },
			dependencies: { next: "^15.0.0" },
		},
	});
	assert.deepEqual(
		services.map((service) => [service.id, service.folder, service.command, service.port]),
		[["site", ".", "npm run dev -- -H 127.0.0.1 -p 3000", 3000]],
	);
});

test("detects Create React App with its environment", async () => {
	const services = await detect({
		"package.json": {
			name: "dashboard",
			scripts: { start: "react-scripts start" },
			dependencies: { "react-scripts": "^5.0.0" },
		},
	});
	assert.deepEqual(services, [
		{
			id: "dashboard",
			name: "dashboard",
			folder: ".",
			command: "npm run start",
			port: 3000,
			open: "/",
			env: { PORT: "3000", HOST: "127.0.0.1", BROWSER: "none" },
		},
	]);
});

test("detects Django at the root", async () => {
	const services = await detect({ "manage.py": "#!/usr/bin/env python\n" });
	assert.equal(services.length, 1);
	const [service] = services;
	assert.equal(service!.id, "web");
	assert.equal(service!.port, 8000);
	assert.match(service!.command, /^python/);
	assert.match(service!.command, /manage\.py runserver 127\.0\.0\.1:8000$/);
});

test("allocates the next free port when two services want the same one", async () => {
	const services = await detect({
		"package.json": { name: "root", private: true, workspaces: ["apps/*"] },
		"apps/a/package.json": { name: "a", scripts: { start: "node a.js" }, dependencies: { express: "^4.0.0" } },
		"apps/b/package.json": { name: "b", scripts: { start: "node b.js" }, dependencies: { express: "^4.0.0" } },
	});
	assert.deepEqual(services.map((service) => service.port).sort(), [3000, 3001]);
	assert.deepEqual(services.map((service) => service.id).sort(), ["a", "b"]);
});

test("finds no service in a package that is no web server", async () => {
	const services = await detect({
		"package.json": { name: "tool", scripts: { dev: "node tool.js" } },
	});
	assert.deepEqual(services, []);
});
