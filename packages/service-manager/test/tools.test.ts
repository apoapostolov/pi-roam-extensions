// The service tools with an agent on a faux model (`testHarness`): registering the services detected in the
// conversation's folder, modifying one, listing the file and detection, and removing one; an impossible add comes
// back as an error result.

import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	builtInPlugin,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { SERVICE_GUIDANCE } from "../worker.ts";
import { jsonValue } from "./json-value.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const REGISTER = "tools.apo__service_manager__tools__register";
const MODIFY = "tools.apo__service_manager__tools__modify";
const LIST = "tools.apo__service_manager__tools__list";

let t: TestServer;
let h: TestHarness;
let dir: string;

beforeEach(async () => {
	dir = await mkdtemp(join(tmpdir(), "service-tools-"));
	await writeFile(
		join(dir, "package.json"),
		JSON.stringify({
			name: "shop",
			scripts: { dev: "vite" },
			devDependencies: { vite: "^6.0.0" },
		}),
	);
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	const store = await thingsStore(t.host, context);
	const place = (await store.placesIn(store.pi, context)).find((row) => row.kind === "pi.environments.this-device");
	assert.ok(place?.thing !== undefined);
	h = await testHarness(
		t,
		{
			plugins: [ROOT, builtInPlugin("environments")],
			location: { machine: place.thing as never, folder: dir as never },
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

/** The model's next answers: one codemode call running `code`, then a short text. */
function answer(code: string): void {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code: `return await (async () => { ${code} })();` })], {
			stopReason: "toolUse",
		}),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
}

it("registers the detected service, modifies it, adds and removes another, and lists the file", async () => {
	answer(`
		const registered = await ${REGISTER}({});
		const modified = await ${MODIFY}({ id: "shop", port: 5200, open: "/app" });
		const added = await ${MODIFY}({ id: "api", command: "node api.js", port: 3001 });
		const listed = await ${LIST}({});
		const removed = await ${MODIFY}({ id: "api", remove: true });
		const after = await ${LIST}({});
		return { registered, modified, added, listed, removed, after };
	`);
	assert.equal((await h.ask("Register this project's services.", context)).status, "done");
	const result = h.results().at(-1);
	assert.ok(result !== undefined && !result.isError, result?.text);
	const value = jsonValue(result.text) as {
		registered: { added: string[]; services: { id: string }[]; detected: { id: string }[] };
		modified: { service: { port: number; open?: string } };
		added: { service: { id: string; port: number } };
		listed: { status: string; services: { id: string }[] };
		removed: { service: null };
		after: { services: { id: string }[] };
	};
	assert.deepEqual(value.registered.added, ["shop"]);
	assert.deepEqual(
		value.registered.services.map((service) => service.id),
		["shop"],
	);
	assert.deepEqual(
		value.registered.detected.map((service) => service.id),
		["shop"],
	);
	assert.equal(value.modified.service.port, 5200);
	assert.equal(value.modified.service.open, "/app");
	assert.equal(value.added.service.port, 3001);
	assert.equal(value.listed.status, "ready");
	assert.deepEqual(
		value.listed.services.map((service) => service.id),
		["shop", "api"],
	);
	assert.equal(value.removed.service, null);
	assert.deepEqual(
		value.after.services.map((service) => service.id),
		["shop"],
	);
	const written = JSON.parse(await readFile(join(dir, ".pi-service.json"), "utf8")) as {
		version: number;
		services: { id: string; command: string; port: number; open?: string }[];
	};
	assert.equal(written.version, 1);
	assert.deepEqual(written.services, [
		{
			id: "shop",
			name: "shop",
			folder: ".",
			command: "npm run dev -- --host 127.0.0.1 --port 5173 --strictPort",
			port: 5200,
			open: "/app",
		},
	]);
	const section = h.sections().get("service") ?? "";
	assert.ok(section.includes(SERVICE_GUIDANCE), section);
});

it("refuses adding a service without command and port", async () => {
	answer(`return await ${MODIFY}({ id: "api" });`);
	await h.ask("Add the api service.", context);
	const result = h.results().at(-1);
	assert.equal(result?.isError, true, result?.text);
	assert.match(result?.text ?? "", /command and port are needed/);
});
