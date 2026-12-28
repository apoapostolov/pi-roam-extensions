// The secret tool: a masked card stores the value straight into Pi's vault through the server route; the request,
// answer, conversation and model see only a reference and a last-four hint, never the secret.

import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { callAnswer } from "@earendil-works/pi-roam/v1/testing";
import { AskNextSecrets, SECRET_STORE_PATH, SecretRequest } from "../contract.ts";
import { SECRET_TOOL } from "../names.ts";
import { SECRET_USAGE, toSecretInput } from "../secret.ts";
import { lastToolResult, resultValue, said, startWorld, type World } from "./support.ts";

let w: World | undefined;
afterEach(async () => {
	await w?.close();
	w = undefined;
});

it("checks secret arguments and answers usage for secret({})", () => {
	assert.deepEqual(toSecretInput(undefined), { kind: "refused", problem: "expected an object" });
	assert.deepEqual(toSecretInput({}), { kind: "usage" });
	assert.deepEqual(toSecretInput({ name: " API key ", description: " for deploy ", replace: true }), {
		kind: "ok",
		input: { name: "API key", description: "for deploy", replace: true },
	});
	assert.equal(toSecretInput({ name: "   " }).kind, "refused");
	assert.match(SECRET_USAGE, /replace: true/);
});

async function store(world: World, request: string, value: string, replace = false): Promise<Response> {
	const token = world.t.token(world.own);
	return await fetch(`http://127.0.0.1:${world.t.port}${SECRET_STORE_PATH}`, {
		method: "POST",
		headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
		body: JSON.stringify({
			request,
			name: "Deploy key",
			description: "Used for deploys",
			value,
			replace,
		}),
	});
}

it("stores a secret in the vault and returns only a reference to the agent", async () => {
	const code =
		`const usage = await tools.${SECRET_TOOL}({}); ` +
		`const asked = await tools.${SECRET_TOOL}({ name: "Deploy key", description: "Used for deploys" }); ` +
		"return { usage, asked };";
	w = await startWorld([callAnswer("codemode", { code }), "Stored."]);
	await w.send("I need the deploy key.");
	const request = await w.card();
	const view = await w.read(request);
	assert.equal(view.type, SecretRequest.name);
	assert.deepEqual(view.input, { name: "Deploy key", description: "Used for deploys", replace: false });

	const secret = "deploy-key-super-secret-9876";
	const first = await store(w, request, secret);
	assert.equal(first.status, 200);
	const body = (await first.json()) as { ref: string; name: string; hint: string };
	assert.match(body.ref, /^secret_[a-f0-9]{24}$/);
	assert.equal(body.name, "Deploy key");
	assert.equal(body.hint, "9876");
	assert.equal(JSON.stringify(body).includes(secret), false);

	// A second store without replace is refused and does not change the vault.
	const refused = await store(w, request, "another-value-1111");
	assert.equal(refused.status, 409);
	assert.equal(((await refused.json()) as { error: string }).error, "exists");

	const token = `Secret stored: Deploy key (ref: ${body.ref}, hint: ${body.hint})`;
	await w.answer(request, token);
	const done = await w.finalDone((now) => said(now, "Stored."));
	const value = resultValue(lastToolResult(done)) as {
		usage: { usage: string };
		asked: { status: string; text: string };
	};
	assert.equal(value.usage.usage, SECRET_USAGE);
	assert.deepEqual(value.asked, { status: "resolved", text: token });
	// The secret value is nowhere in the request view or the settled conversation.
	assert.equal(JSON.stringify(await w.read(request)).includes(secret), false);
	assert.equal(JSON.stringify(done).includes(secret), false);

	// The server-only API reads the secret's bytes, and says only metadata through lookup.
	const read = await w.t.host.root(async (ctx) => {
		const api = await ctx.get(AskNextSecrets, {});
		const lookup = await api.lookup({ ref: body.ref }, ctx);
		const bytes = await api.read({ ref: body.ref }, ctx);
		try {
			return { lookup, value: new TextDecoder().decode(bytes) };
		} finally {
			bytes.fill(0);
		}
	}, context);
	assert.equal(read.value, secret);
	assert.equal(read.lookup.found, true);
	assert.equal(read.lookup.hint, "9876");
});

it("replaces a secret only when replace is true and wipes the old one", async () => {
	const code = `return await tools.${SECRET_TOOL}({ name: "Deploy key", description: "Used for deploys", replace: true });`;
	w = await startWorld([callAnswer("codemode", { code }), "Replaced."]);
	await w.send("Replace the deploy key.");
	const request = await w.card();
	const oldValue = "old-secret-aaaa";
	const first = await store(w, request, oldValue);
	assert.equal(first.status, 200);
	const oldBody = (await first.json()) as { ref: string };

	const newValue = "new-secret-bbbb";
	const second = await store(w, request, newValue, true);
	assert.equal(second.status, 200);
	const newBody = (await second.json()) as { ref: string; hint: string };
	assert.equal(newBody.ref, oldBody.ref);
	assert.equal(newBody.hint, "bbbb");

	const read = await w.t.host.root(async (ctx) => {
		const api = await ctx.get(AskNextSecrets, {});
		const bytes = await api.read({ ref: newBody.ref }, ctx);
		try {
			return new TextDecoder().decode(bytes);
		} finally {
			bytes.fill(0);
		}
	}, context);
	assert.equal(read, newValue);
	assert.equal(JSON.stringify(newBody).includes(newValue), false);
});
