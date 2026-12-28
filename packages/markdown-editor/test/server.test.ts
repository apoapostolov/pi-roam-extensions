// The Markdown editor's document on the server: Write saves the Markdown and Read follows it; a Viewer reads it and
// cannot save; a make's first text is the document's from the start; a save past the document's bound is refused,
// keeping what was saved; the Markdown survives a reload of the facet. A kind's own server, proved on `kindServer`.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { DOCUMENT_MAX, DocumentKind } from "../contract.ts";
import { markdownEditorPlugin } from "../plugin.ts";
import markdownEditorServer from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let k: KindServer<typeof DocumentKind>;
beforeEach(async () => {
	k = await kindServer(
		{ name: markdownEditorPlugin.name, root: ROOT, server: markdownEditorServer },
		DocumentKind,
		context,
	);
});
afterEach(() => k.close());

it("saves the Markdown for a Participant (Write) and Read follows it", async () => {
	const ann = await k.person("Ann");
	const document = await k.thingIn(k.pi);
	await k.role(k.pi, document, { kind: "person", person: ann.person }, "participant");
	await k.holding(ann, k.pi, document, async (ref, ctx) => {
		await until(ref.markdown!, (markdown) => markdown === "", within("an empty document", ctx));
		await ref.writeText!({ markdown: "# Plan\n\n- one\n" }, ctx);
		await until(ref.markdown!, (markdown) => markdown === "# Plan\n\n- one\n", within("the saved Markdown", ctx));
		await ref.writeText!({ markdown: "# Plan\n\n- one\n- two\n" }, ctx);
		await until(ref.markdown!, (markdown) => markdown === "# Plan\n\n- one\n- two\n", within("the second save", ctx));
	});
});

it("makes a document with its first text, and lets a Viewer read it but not save it", async () => {
	const ann = await k.person("Ann");
	const document = await k.thingIn(k.pi, "Notes", { markdown: "# Notes\n" });
	await k.role(k.pi, document, { kind: "person", person: ann.person }, "viewer");
	await k.holding(ann, k.pi, document, async (ref, ctx) => {
		assert.equal(ref.writeText, undefined, "no Write tick, no write method");
		await until(ref.markdown!, (markdown) => markdown === "# Notes\n", within("the first text", ctx));
	});
});

it("refuses a save past the document's bound, keeping what was saved", async () => {
	const ann = await k.person("Ann");
	const document = await k.thingIn(k.pi, "Plan", { markdown: "# Plan\n" });
	await k.role(k.pi, document, { kind: "person", person: ann.person }, "participant");
	await k.holding(ann, k.pi, document, async (ref, ctx) => {
		await until(ref.markdown!, (markdown) => markdown === "# Plan\n", within("the saved Markdown", ctx));
		const tooLong = "a".repeat(DOCUMENT_MAX + 1);
		await refused(
			Promise.resolve().then(() => ref.writeText!({ markdown: tooLong }, ctx)),
			"invalid",
		);
		await until(ref.markdown!, (markdown) => markdown === "# Plan\n", within("the Markdown kept", ctx));
	});
});

it("keeps the Markdown across a reload of the facet", async () => {
	const ann = await k.person("Ann");
	const document = await k.thingIn(k.pi);
	await k.role(k.pi, document, { kind: "person", person: ann.person }, "participant");
	await k.holding(ann, k.pi, document, async (ref, ctx) => {
		await ref.writeText!({ markdown: "# Saved\n" }, ctx);
		await until(ref.markdown!, (markdown) => markdown === "# Saved\n", within("the saved Markdown", ctx));
	});
	await k.reload();
	await k.holding(ann, k.pi, document, async (ref, ctx) => {
		await until(ref.markdown!, (markdown) => markdown === "# Saved\n", within("the Markdown after the reload", ctx));
	});
});
