// The provider make form in a page: its second field is the API key (a secret input), there is no name line (the
// sheet title is the provider's name), a keyed preset needs the key, and the input holds preset, name, endpoint and key.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import type { ReactNode } from "react";
import type { ProviderInput } from "../contract.ts";
import { DecisionProviderMake } from "../provider-make.tsx";

type State =
	| { readonly kind: "ready"; readonly input: ProviderInput; readonly name: string }
	| { readonly kind: "missing"; readonly line: string };

function Part({ states, prefill }: { readonly states: State[]; readonly prefill?: Partial<ProviderInput> }): ReactNode {
	const Make = DecisionProviderMake as unknown as (props: {
		readonly blocked: boolean;
		readonly onState: (state: State) => void;
		readonly prefill?: Partial<ProviderInput>;
	}) => ReactNode;
	return <Make blocked={false} onState={(state) => void states.push(state)} prefill={prefill} />;
}

it("draws the API key second, has no name line, needs it for a keyed preset, and hands preset, name, endpoint and key", async () => {
	const page = await componentPage({ as: "editor" });
	const states: State[] = [];
	page.render(<Part states={states} />);
	await waitFor(() => assert.ok(document.querySelector("[data-decision-make-key]") !== null));
	const labels = [...document.querySelectorAll("label")].map((label) => label.textContent?.trim() ?? "");
	assert.deepEqual(labels, ["Provider", "API key", "Endpoint"]);
	assert.equal(document.querySelector("[data-decision-make-name]"), null);
	const keyInput = document.querySelector<HTMLElement>("[data-decision-make-key]");
	assert.ok(keyInput !== null, "the key field is drawn");
	assert.equal(keyInput.getAttribute("type"), "password");
	await waitFor(() => assert.equal(states.at(-1)?.kind, "missing"));
	await page.user.type(keyInput, "ts-test-key-1234");
	await waitFor(() => assert.ok(states.some((state) => state.kind === "ready")));
	const ready = states.filter((state): state is Extract<State, { kind: "ready" }> => state.kind === "ready").at(-1);
	assert.deepEqual(ready, {
		kind: "ready",
		name: "TypeSafe Jev",
		input: {
			name: "TypeSafe Jev",
			preset: "typesafe",
			baseUrl: "",
			accountId: "",
			key: "ts-test-key-1234",
		},
	});
});

it("keeps a prefill name and needs Cloudflare's account id and key", async () => {
	const page = await componentPage({ as: "editor" });
	const states: State[] = [];
	page.render(<Part states={states} prefill={{ name: "CF", preset: "cloudflare", baseUrl: "", accountId: "" }} />);
	await waitFor(() => assert.ok(document.querySelector("[data-decision-make-account]") !== null));
	assert.equal(states.at(-1)?.kind, "missing");
	const keyInput = document.querySelector<HTMLElement>("[data-decision-make-key]");
	const accountInput = document.querySelector<HTMLElement>("[data-decision-make-account]");
	assert.ok(keyInput !== null, "the key field is drawn");
	assert.ok(accountInput !== null, "the account id field is drawn");
	await page.user.type(keyInput, "cf-test-key-123456");
	await page.user.type(accountInput, "acct123");
	await waitFor(() => assert.ok(states.some((state) => state.kind === "ready")));
	const ready = states.filter((state): state is Extract<State, { kind: "ready" }> => state.kind === "ready").at(-1);
	assert.deepEqual(ready?.input, {
		name: "CF",
		preset: "cloudflare",
		baseUrl: "",
		accountId: "acct123",
		key: "cf-test-key-123456",
	});
});

it("names an unnamed custom endpoint after its preset title and needs no key", async () => {
	const page = await componentPage({ as: "editor" });
	const states: State[] = [];
	page.render(
		<Part
			states={states}
			prefill={{ preset: "custom", baseUrl: "http://localhost:8000/v1", accountId: "", key: "" }}
		/>,
	);
	await waitFor(() => assert.ok(states.some((state) => state.kind === "ready")));
	const ready = states.filter((state): state is Extract<State, { kind: "ready" }> => state.kind === "ready").at(-1);
	assert.deepEqual(ready, {
		kind: "ready",
		name: "Custom System One",
		input: {
			name: "Custom System One",
			preset: "custom",
			baseUrl: "http://localhost:8000/v1",
			accountId: "",
			key: "",
		},
	});
});
