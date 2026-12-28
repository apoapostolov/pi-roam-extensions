// The service file: parsing, its problems, formatting, merging detected services and modifying one.

import assert from "node:assert/strict";
import { test } from "node:test";
import { SERVICE_FILE_VERSION, type ServiceEntry, type ServiceFile } from "../contract.ts";
import {
	formatServiceFile,
	mergeServices,
	modifyService,
	normalizeFolder,
	normalizeOpen,
	parseServiceFile,
} from "../service-file.ts";

const WEB: ServiceEntry = {
	id: "web",
	name: "web",
	folder: "apps/web",
	command: "npm run dev",
	port: 5173,
	open: "/",
};

test("parses a service file, defaults and normalizes its fields", () => {
	const parsed = parseServiceFile(
		JSON.stringify({
			version: 1,
			services: [
				{ id: "web", command: "npm run dev", port: 5173, folder: "./apps/web/", open: "app" },
				{ id: "api", command: "node api.js", port: 3000, env: { PORT: "3000" } },
			],
		}),
	);
	assert.equal(parsed.ok, true);
	if (!parsed.ok) return;
	assert.equal(parsed.file.version, SERVICE_FILE_VERSION);
	assert.deepEqual(parsed.file.services, [
		{ id: "web", command: "npm run dev", port: 5173, folder: "apps/web", open: "/app" },
		{ id: "api", command: "node api.js", port: 3000, env: { PORT: "3000" } },
	]);
});

test("a missing version reads as version 1", () => {
	const parsed = parseServiceFile(JSON.stringify({ services: [WEB] }));
	assert.equal(parsed.ok, true);
	if (parsed.ok) assert.equal(parsed.file.version, 1);
});

test("reports the problems of a malformed file", () => {
	const cases: readonly [string, RegExp][] = [
		["{ not json", /not valid JSON/],
		["[]", /one JSON object/],
		[JSON.stringify({ version: 2, services: [] }), /Unsupported version 2/],
		[JSON.stringify({ version: 1 }), /must be an array/],
		[JSON.stringify({ version: 1, services: [{ id: "Bad Id", command: "x", port: 1 }] }), /id must be/],
		[JSON.stringify({ version: 1, services: [{ id: "a", command: "", port: 1 }] }), /command must be/],
		[JSON.stringify({ version: 1, services: [{ id: "a", command: "x", port: 0 }] }), /port must be/],
		[
			JSON.stringify({ version: 1, services: [{ id: "a", command: "x", port: 1, folder: "../out" }] }),
			/folder must be a relative path/,
		],
		[
			JSON.stringify({
				version: 1,
				services: [
					{ id: "a", command: "x", port: 1 },
					{ id: "a", command: "y", port: 2 },
				],
			}),
			/listed twice/,
		],
	];
	for (const [text, pattern] of cases) {
		const parsed = parseServiceFile(text);
		assert.equal(parsed.ok, false, text);
		if (!parsed.ok) assert.match(parsed.problem, pattern, text);
	}
});

test("formats a file that reads back the same", () => {
	const file: ServiceFile = { version: 1, services: [WEB, { id: "api", command: "node api.js", port: 3000 }] };
	const text = formatServiceFile(file);
	assert.ok(text.endsWith("\n"));
	const parsed = parseServiceFile(text);
	assert.deepEqual(parsed, { ok: true, file });
});

test("merges detected services without overwriting existing ones", () => {
	const file: ServiceFile = { version: 1, services: [{ ...WEB, command: "my custom dev" }] };
	const detected: ServiceEntry[] = [
		{ ...WEB, command: "npm run dev -- --port 5173" },
		{ id: "api", name: "api", folder: "apps/api", command: "npm run start", port: 3000, open: "/" },
	];
	const merged = mergeServices(file, detected);
	assert.deepEqual(merged.added, ["api"]);
	assert.equal(merged.file.services.length, 2);
	assert.equal(merged.file.services[0]!.command, "my custom dev");
	assert.equal(merged.file.services[1]!.id, "api");
});

test("modifies a service: add, update, remove", () => {
	const empty: ServiceFile = { version: 1, services: [] };
	assert.equal(modifyService(empty, { id: "web" }).ok, false);
	const added = modifyService(empty, { id: "web", command: "npm run dev", port: 5173, name: "Web" });
	assert.equal(added.ok, true);
	if (!added.ok) return;
	assert.deepEqual(added.service, { id: "web", command: "npm run dev", port: 5173, name: "Web" });
	const updated = modifyService(added.file, { id: "web", port: 5180, open: "/app" });
	assert.equal(updated.ok, true);
	if (!updated.ok) return;
	assert.deepEqual(updated.service, {
		id: "web",
		command: "npm run dev",
		port: 5180,
		name: "Web",
		open: "/app",
	});
	const removed = modifyService(updated.file, { id: "web", remove: true });
	assert.equal(removed.ok, true);
	if (removed.ok) {
		assert.equal(removed.service, null);
		assert.deepEqual(removed.file.services, []);
	}
});

test("normalizes folders and opened paths", () => {
	assert.equal(normalizeFolder("."), ".");
	assert.equal(normalizeFolder(""), ".");
	assert.equal(normalizeFolder("apps\\web"), "apps/web");
	assert.equal(normalizeFolder("./apps//web/"), "apps/web");
	assert.equal(normalizeFolder("/etc"), undefined);
	assert.equal(normalizeFolder("C:\\web"), undefined);
	assert.equal(normalizeFolder("../web"), undefined);
	assert.equal(normalizeOpen(undefined), "/");
	assert.equal(normalizeOpen(""), "/");
	assert.equal(normalizeOpen("app"), "/app");
	assert.equal(normalizeOpen("/app"), "/app");
});
