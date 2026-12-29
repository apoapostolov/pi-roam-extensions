import assert from "node:assert/strict";
import { test } from "node:test";
import { CATALOG_MAX_CHARS, exportCatalog, importCatalog } from "../catalog-io.ts";
import { messages } from "../messages.ts";
import { defaultProfiles, type Profile } from "../profile.ts";

const zh = () =>
	messages.in({
		locale: "zh-Hans",
		formats: "zh-Hans",
		dir: "ltr",
		chain: ["zh-Hans"],
		translations: { catalogs: new Map(), own: new Map(), locales: ["zh-Hans"] } as never,
		report: () => {},
	});

const alpha: Profile = {
	...defaultProfiles[1]!,
	id: "alpha",
	name: "Alpha",
	model: { provider: "prov", model: "primary" },
	fallbackModel: { provider: "prov", model: "backup" },
	thinking: "high",
	tools: ["read", "bash"],
	enabled: false,
};
const beta: Profile = {
	...defaultProfiles[2]!,
	id: "beta",
	name: "Beta",
	model: { provider: "prov", model: "primary" },
	fallbackModel: { provider: "prov", model: "backup" },
};
const catalog = { profiles: [alpha, beta], defaultId: "beta" };

test("exported catalogs round-trip through import with every profile field and the default", () => {
	const json = exportCatalog(catalog);
	const parsed = JSON.parse(json) as { format: string; version: number; profiles: Profile[]; defaultId: string };
	assert.equal(parsed.format, "apo.agent-profiles.catalog");
	assert.equal(parsed.version, 1);
	assert.deepEqual(parsed.profiles, catalog.profiles);
	assert.equal(parsed.defaultId, "beta");
	assert.deepEqual(importCatalog(json), catalog);
	// A second export after import is byte-identical.
	assert.equal(exportCatalog(importCatalog(json)), json);
});

test("export and import normalize a default that is not an enabled main profile to empty", () => {
	assert.equal(JSON.parse(exportCatalog({ ...catalog, defaultId: "alpha" })).defaultId, "");
	const doc = {
		format: "apo.agent-profiles.catalog",
		version: 1,
		profiles: [alpha, beta],
		defaultId: "missing",
	};
	assert.equal(importCatalog(JSON.stringify(doc)).defaultId, "");
	doc.defaultId = "beta";
	assert.equal(importCatalog(JSON.stringify(doc)).defaultId, "beta");
});

test("import rejects malformed JSON, wrong format or version, unknown fields and oversized input", () => {
	assert.throws(() => importCatalog("{"), /not valid JSON/);
	assert.throws(() => importCatalog("[]"), /invalid format/);
	assert.throws(() => importCatalog("null"), /invalid format/);
	assert.throws(() => importCatalog(JSON.stringify({ ...catalog })), /format must be/);
	assert.throws(
		() => importCatalog(JSON.stringify({ format: "apo.agent-profiles.catalog", version: 2, ...catalog })),
		/Unsupported catalog version 2/,
	);
	assert.throws(
		() =>
			importCatalog(JSON.stringify({ format: "apo.agent-profiles.catalog", version: 1, ...catalog, extra: true })),
		/invalid format/,
	);
	assert.throws(() => importCatalog("x".repeat(CATALOG_MAX_CHARS + 1)), /longer than allowed/);
});

test("import enforces profile limits, duplicates, profile validation and fallback rules", () => {
	const file = (profiles: unknown[], defaultId = "") =>
		JSON.stringify({ format: "apo.agent-profiles.catalog", version: 1, profiles, defaultId });
	assert.throws(() => importCatalog(file([alpha, alpha])), /already in use/);
	assert.throws(() => importCatalog(file([{ ...alpha, name: "" }])), /invalid format/);
	assert.throws(() => importCatalog(file([{ ...alpha, rolePrompt: " " }])), /role prompt/);
	assert.throws(
		() => importCatalog(file([{ ...alpha, model: undefined, fallbackModel: { provider: "p", model: "m" } }])),
		/primary model/,
	);
	assert.throws(
		() => importCatalog(file([{ ...alpha, fallbackModel: { provider: "", model: "m" } }])),
		/invalid format/,
	);
	const tooMany = Array.from({ length: 101 }, (_, i) => ({ ...alpha, id: `p${i}` }));
	assert.throws(() => importCatalog(file(tooMany)), /invalid format/);
	assert.throws(() => exportCatalog({ profiles: [{ ...alpha, rolePrompt: " " }], defaultId: "" }), /role prompt/);
});

test("import and export validation messages are localized in Simplified Chinese", () => {
	const t = zh();
	assert.throws(
		() => importCatalog("{", t),
		(error: unknown) => {
			assert.equal((error as Error).message, t("catalogInvalidJson"));
			assert.match((error as Error).message, /角色列表/);
			return true;
		},
	);
	assert.throws(
		() =>
			importCatalog(
				JSON.stringify({
					format: "apo.agent-profiles.catalog",
					version: 1,
					profiles: [alpha, alpha],
					defaultId: "",
				}),
				t,
			),
		(error: unknown) => {
			assert.equal((error as Error).message, t("duplicateId", alpha.id));
			assert.match((error as Error).message, /标识符/);
			return true;
		},
	);
	assert.throws(
		() =>
			importCatalog(
				JSON.stringify({
					format: "apo.agent-profiles.catalog",
					version: 1,
					profiles: [{ ...alpha, model: undefined, fallbackModel: { provider: "p", model: "m" } }],
					defaultId: "",
				}),
				t,
			),
		(error: unknown) => {
			assert.equal((error as Error).message, t("fallbackNeedsModel"));
			return true;
		},
	);
});
