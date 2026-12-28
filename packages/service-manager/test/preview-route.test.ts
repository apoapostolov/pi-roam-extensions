// The preview proxy's URL rewriting: root-absolute paths in attributes, scripts and CSS carry the preview prefix,
// while self-closing tags' `/>`, a lone `"/"` and URLs that already carry the prefix are left as they are.

import assert from "node:assert/strict";
import { it } from "node:test";
import { rewriteHtml, rewriteUrls } from "../preview-route.ts";

it("prefixes root-absolute URLs without touching self-closing tags, lone slashes or prefixed URLs", () => {
	assert.equal(
		rewriteUrls('<img src="/a.png"/><path d="M0 0"/><circle/>', "/p/tok"),
		'<img src="/p/tok/a.png"/><path d="M0 0"/><circle/>',
	);
	assert.equal(
		rewriteUrls('<script>fetch(\'/api/x\');var p="/";x.split("/");const u="https://e.com";</script>', "/p/tok"),
		'<script>fetch(\'/p/tok/api/x\');var p="/";x.split("/");const u="https://e.com";</script>',
	);
	assert.equal(
		rewriteUrls('<style>body{background:url(/img.png)} .a{background:url("/b.png")}</style>', "/p/tok"),
		'<style>body{background:url(/p/tok/img.png)} .a{background:url("/p/tok/b.png")}</style>',
	);
	assert.equal(
		rewriteUrls('<script src="/p/tok/app.js"></script>', "/p/tok"),
		'<script src="/p/tok/app.js"></script>',
	);
});

it("puts the base in the head and leaves SVG self-closing tags and script slashes intact", () => {
	assert.equal(
		rewriteHtml(
			'<html><head><title>x</title></head><body><svg><path d="M0 0"/></svg><script src="/app.js"></script><script>var p="/";</script></body></html>',
			"/p/tok",
		),
		'<html><head><base href="/p/tok/"><title>x</title></head><body><svg><path d="M0 0"/></svg><script src="/p/tok/app.js"></script><script>var p="/";</script></body></html>',
	);
});
