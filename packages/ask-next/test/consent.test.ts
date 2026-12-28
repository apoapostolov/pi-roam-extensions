// The consent tool's pure rules and end-to-end flow: exact action preview, scoped grants, high-risk typed phrase,
// server-side validation, grant checks and denials.

import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { callAnswer } from "@earendil-works/pi-roam/v1/testing";
import {
	CONSENT_USAGE,
	consentActionKey,
	consentResultText,
	grantAllows,
	PLACE_GRANT_MS,
	toConsentInput,
	validateConsentAnswer,
} from "../consent.ts";
import {
	AskNextConsent,
	CONSENT_STORE_PATH,
	type ConsentAction,
	type ConsentInput,
	ConsentRequest,
} from "../contract.ts";
import { CONSENT_TOOL } from "../names.ts";
import { lastToolResult, resultValue, said, startWorld, type World } from "./support.ts";

let w: World | undefined;
afterEach(async () => {
	await w?.close();
	w = undefined;
});

const ACTION: ConsentAction = { kind: "command", summary: "Delete build directory", details: "rm -rf build" };

function inputOf(over: Partial<ConsentInput> = {}): ConsentInput {
	return {
		action: ACTION,
		impacts: ["Removes build artifacts"],
		risk: "high",
		scopes: ["once", "session"],
		phrase: "DELETE BUILD",
		...over,
	};
}

it("derives the canonical action key, validates arguments and checks high-risk answers", () => {
	assert.equal(consentActionKey(ACTION), consentActionKey({ ...ACTION, details: "  rm -rf build  " }));
	assert.notEqual(consentActionKey(ACTION), consentActionKey({ ...ACTION, summary: "Delete src" }));

	const parsed = toConsentInput({
		action: { kind: "command", summary: "Delete build directory", details: "rm -rf build" },
		impacts: ["Removes build artifacts"],
		risk: "high",
		phrase: "DELETE BUILD",
	});
	assert.equal(parsed.kind, "ok");
	if (parsed.kind === "ok") assert.deepEqual(parsed.input.scopes, ["once", "session"]);
	assert.deepEqual(toConsentInput({}), { kind: "usage" });
	assert.equal(toConsentInput({ action: { kind: "nope", summary: "x" }, impacts: ["y"] }).kind, "refused");
	const input = inputOf();
	assert.doesNotThrow(() =>
		validateConsentAnswer(input, { decision: "allow", scope: "session", typed: "DELETE BUILD", reason: "" }),
	);
	assert.throws(() =>
		validateConsentAnswer(input, { decision: "allow", scope: "session", typed: "delete", reason: "" }),
	);
	assert.throws(() =>
		validateConsentAnswer(input, { decision: "allow", scope: "place", typed: "DELETE BUILD", reason: "" }),
	);
	assert.doesNotThrow(() =>
		validateConsentAnswer(input, { decision: "deny", scope: "once", typed: "", reason: "Not now" }),
	);
	assert.equal(
		consentResultText(input, { decision: "deny", scope: "once", typed: "", reason: "Not now" }),
		"Consent denied: Delete build directory — Not now",
	);
	assert.match(CONSENT_USAGE, /typing `phrase`/);
});

it("matches grants by session and place, respecting expiry", () => {
	const key = consentActionKey(ACTION);
	const now = 1_000_000;
	const row = {
		id: "place:x:place",
		actionKey: key,
		kind: "command",
		summary: ACTION.summary,
		scope: "place" as const,
		session: "",
		place: "place-a",
		createdAt: now,
		expiresAt: now + PLACE_GRANT_MS,
	};
	assert.ok(grantAllows([row], key, "", "place-a", now) !== undefined);
	assert.equal(grantAllows([row], key, "", "place-b", now), undefined);
	assert.equal(grantAllows([row], key, "", "place-a", now + PLACE_GRANT_MS + 1), undefined);
});

async function postConsent(world: World, body: Record<string, unknown>): Promise<Response> {
	return await fetch(`http://127.0.0.1:${world.t.port}${CONSENT_STORE_PATH}`, {
		method: "POST",
		headers: {
			"content-type": "application/json",
			authorization: `Bearer ${world.t.token(world.own)}`,
		},
		body: JSON.stringify(body),
	});
}

it("allows a session-scoped high-risk action with typed confirmation and records a grant", async () => {
	const code =
		`const usage = await tools.${CONSENT_TOOL}({}); ` +
		`const asked = await tools.${CONSENT_TOOL}({ action: { kind: "command", summary: "Delete build directory", details: "rm -rf build" }, impacts: ["Removes build artifacts"], risk: "high", phrase: "DELETE BUILD" }); ` +
		"return { usage, asked };";
	w = await startWorld([callAnswer("codemode", { code }), "Done."]);
	await w.send("Delete the build directory.");
	const request = await w.card();
	const view = await w.read(request);
	assert.equal(view.type, ConsentRequest.name);
	assert.deepEqual(view.input, {
		action: ACTION,
		impacts: ["Removes build artifacts"],
		risk: "high",
		scopes: ["once", "session"],
		phrase: "DELETE BUILD",
	});

	const wrong = await postConsent(w, {
		request,
		decision: "allow",
		scope: "session",
		typed: "delete build",
		reason: "",
	});
	assert.equal(wrong.status, 400);

	const ok = await postConsent(w, {
		request,
		decision: "allow",
		scope: "session",
		typed: "DELETE BUILD",
		reason: "",
	});
	assert.equal(ok.status, 200);
	const done = await w.finalDone((now) => said(now, "Done."));
	const value = resultValue(lastToolResult(done)) as {
		usage: { usage: string };
		asked: { status: string; text: string };
	};
	assert.equal(value.usage.usage, CONSENT_USAGE);
	assert.deepEqual(value.asked, { status: "resolved", text: "Consent granted (session): Delete build directory" });

	const checked = await w.t.host.root(async (ctx) => {
		const api = await ctx.get(AskNextConsent, {});
		const key = consentActionKey(ACTION);
		return {
			check: await api.check({ actionKey: key, session: w!.session, place: "" }, ctx),
			list: await api.list({ session: w!.session, place: "" }, ctx),
		};
	}, context);
	assert.deepEqual(checked.check, { allowed: true, scope: "session", reason: "" });
	assert.equal(checked.list.length, 1);
	assert.equal(checked.list[0]?.summary, "Delete build directory");
});

it("denies without granting anything", async () => {
	const code = `return await tools.${CONSENT_TOOL}({ action: { kind: "edit", summary: "Rewrite config" }, impacts: ["Changes settings"], risk: "medium" });`;
	w = await startWorld([callAnswer("codemode", { code }), "Fine."]);
	await w.send("Change the config.");
	const request = await w.card();
	const denied = await postConsent(w, {
		request,
		decision: "deny",
		scope: "once",
		typed: "",
		reason: "Not this time",
	});
	assert.equal(denied.status, 200);
	const done = await w.finalDone((now) => said(now, "Fine."));
	assert.deepEqual(resultValue(lastToolResult(done)), {
		status: "resolved",
		text: "Consent denied: Rewrite config — Not this time",
	});
	const checked = await w.t.host.root(async (ctx) => {
		const api = await ctx.get(AskNextConsent, {});
		return await api.check(
			{
				actionKey: consentActionKey({ kind: "edit", summary: "Rewrite config", details: "" }),
				session: w!.session,
				place: "",
			},
			ctx,
		);
	}, context);
	assert.equal(checked.allowed, false);
});
