import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { BLOCK_GROUPS, BLOCK_KINDS, INFO_TYPES } from "../blocks.ts";
import { CATALOG, CATALOG_KINDS } from "../catalog.ts";
import { genuiInstructions } from "../guide.ts";
import * as Names from "../names.ts";

const read = (name: string) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");

it("every block kind sits in exactly one group, the catalog and the settings", () => {
	const seen = new Map<string, string>();
	for (const group of BLOCK_GROUPS) {
		for (const kind of group.kinds) {
			assert.ok(!seen.has(kind), `${kind} is in ${String(seen.get(kind))} and ${group.id}`);
			seen.set(kind, group.id);
		}
	}
	assert.equal(seen.size, BLOCK_KINDS.length);
	for (const kind of BLOCK_KINDS) assert.ok(seen.has(kind), `${kind} is in no group`);
	const catalog = new Map<string, number>();
	for (const entry of CATALOG) catalog.set(entry.kind, (catalog.get(entry.kind) ?? 0) + 1);
	assert.equal(CATALOG_KINDS.length, BLOCK_KINDS.length);
	for (const kind of BLOCK_KINDS) assert.equal(catalog.get(kind) === 1, true, `${kind} catalog`);
	const settings = read("settings.tsx");
	const messages = read("messages.ts");
	const labelMap = settings.slice(settings.indexOf("BLOCK_WORDS") >= 0 ? settings.indexOf("BLOCK_WORDS") : 0);
	for (const kind of BLOCK_KINDS) {
		const m = new RegExp(`\\b${kind}: \\["(\\w+)", "(\\w+)"\\]`).exec(labelMap);
		assert.ok(m !== null, `${kind} has no settings words`);
		const label = m?.[1] ?? "";
		const line = m?.[2] ?? "";
		const count = (key: string) => messages.split(new RegExp(`\\b${key}:`)).length - 1;
		assert.ok(count(label) >= 2, `${label} (en + de)`);
		assert.ok(count(line) >= 2, `${line} (en + de)`);
	}
	for (const kind of INFO_TYPES) assert.ok((BLOCK_KINDS as readonly string[]).includes(kind), `INFO_TYPES ${kind}`);
});

it("the guide names every tool and keeps it cheap when blocks are off", () => {
	const text = genuiInstructions();
	for (const [key, value] of Object.entries(Names)) {
		if (!key.startsWith("GENUI_") || key === "GENUI_TOOLS" || key === "GENUI_SHOW") continue;
		assert.ok(text.includes(String(value)), `${key} missing from the guide`);
	}
	assert.match(text, /\n\nTOOLS\n/);
	assert.match(text, /\n\nBLOCKS\n/);
	const off = genuiInstructions([]);
	assert.match(off, /No block kinds are switched on here/);
	assert.ok(!off.includes("\n\nBLOCKS\n"));
});
