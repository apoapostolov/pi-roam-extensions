// The server facet: the tools' switches, the seeded writing settings and their values, and the read the check tool
// makes to learn which settings are in effect (the seed thing in Pi, read as the server).

import {
	allow,
	arr,
	bool,
	type Ctx,
	constant,
	defineFacet,
	deny,
	int,
	invalid,
	method,
	nul,
	num,
	obj,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	query,
	str,
	type ThingId,
} from "@earendil-works/pi-roam/v1";
import { MANAGE, switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { OneThing, ServerRuntime, thingServer } from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import {
	CONTEXTS,
	DEFAULT_CONTEXT,
	DEFAULT_PROFILE,
	DEFAULT_PROSE_EM_DASH,
	DEFAULT_REGISTERS,
	ExceptionRow,
	HemmingwayRewrite,
	HemmingwaySettingsKind,
	type HemmingwayThinking,
	HumanizerConfig,
	type HumanizerProfile,
	type HumanizerSettingsId,
	HumanizerSettingsKind,
	HumanizerToolsKind,
	RegisterRow,
	type RewriteAnswer,
	SWITCHES,
} from "./contract.ts";
import { DEFAULT_THINKING, HEMMINGWAY_MODEL, listModels, rewrite, type ThinkingLevel } from "./hemmingway.ts";
import { humanizerPlugin } from "./plugin.ts";

/** What the settings store, version 2: the three fields of version 1 and the two the version adds. */
export type HumanizerSettingsValue = {
	context: string;
	registers: { id: string; label: string; builtIn: boolean }[];
	proseEmDash: boolean;
	bannedWords: string[];
	off: string[];
	exceptions: { rule: string; globs: string[] }[];
};

/** The version 2 defaults, also what a malformed old value migrates to. */
export const DEFAULT_SETTINGS_VALUE: HumanizerSettingsValue = {
	context: DEFAULT_CONTEXT,
	registers: DEFAULT_REGISTERS.map((row) => ({ ...row })),
	proseEmDash: DEFAULT_PROSE_EM_DASH,
	bannedWords: [],
	off: [],
	exceptions: [],
};

/** A context name stored in an older value, or the default. */
function contextOf(value: unknown, registers: { id: string }[]): string {
	const candidate = typeof value === "string" ? value.trim().toLowerCase() : "";
	if (candidate === "") return DEFAULT_CONTEXT;
	if (registers.some((row) => row.id === candidate)) return candidate;
	if ((CONTEXTS as readonly string[]).includes(candidate)) return candidate;
	return DEFAULT_CONTEXT;
}

/** Words, trimmed, without blanks and without repeats, in the order given. */
function wordsOf(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	return [...new Set(value.map((word) => String(word).trim()).filter((word) => word !== ""))];
}

/** Exception rows, each with a rule and at least one glob, trimmed and lower-cased. */
function exceptionsOf(value: unknown): { rule: string; globs: string[] }[] {
	if (!Array.isArray(value)) return [];
	const rows: { rule: string; globs: string[] }[] = [];
	for (const row of value) {
		if (row === null || typeof row !== "object") continue;
		const given = row as { rule?: unknown; globs?: unknown };
		const rule = String(given.rule ?? "")
			.trim()
			.toLowerCase();
		const globs = (Array.isArray(given.globs) ? given.globs : [])
			.map((glob) => String(glob).trim().toLowerCase())
			.filter((glob) => glob !== "");
		if (rule !== "" && globs.length > 0) rows.push({ rule, globs });
	}
	return rows;
}

/**
 * The settings value's version 2 migration: a version 1 value keeps its register, its em dash rule and its words,
 * with nothing switched off and no exceptions yet; a malformed old value migrates as the defaults.
 */
export function registersOf(value: unknown): { id: string; label: string; builtIn: boolean }[] {
	if (!Array.isArray(value)) return DEFAULT_REGISTERS.map((row) => ({ ...row }));
	const rows: { id: string; label: string; builtIn: boolean }[] = [];
	const seen = new Set<string>();
	for (const row of value) {
		if (row === null || typeof row !== "object") continue;
		const given = row as { id?: unknown; label?: unknown; builtIn?: unknown };
		const id = String(given.id ?? "")
			.trim()
			.toLowerCase();
		const label = String(given.label ?? "").trim();
		if (id === "" || seen.has(id)) continue;
		seen.add(id);
		rows.push({ id, label: label === "" ? id : label, builtIn: given.builtIn === true });
	}
	for (const builtin of DEFAULT_REGISTERS) {
		if (!seen.has(builtin.id)) rows.push({ ...builtin });
	}
	return rows.length === 0 ? DEFAULT_REGISTERS.map((row) => ({ ...row })) : rows;
}

export function migrateSettings(old: unknown, from: number): HumanizerSettingsValue {
	const record = (old !== null && typeof old === "object" ? old : {}) as Record<string, unknown>;
	const registers = registersOf(record.registers);
	if (from <= 2) {
		return {
			context: contextOf(record.context, registers),
			registers,
			proseEmDash: record.proseEmDash === true,
			bannedWords: wordsOf(record.bannedWords),
			off: from <= 1 ? [] : [...new Set(wordsOf(record.off).map((rule) => rule.toLowerCase()))],
			exceptions: from <= 1 ? [] : exceptionsOf(record.exceptions),
		};
	}
	return {
		context: contextOf(record.context, registers),
		registers,
		proseEmDash: record.proseEmDash === true,
		bannedWords: wordsOf(record.bannedWords),
		off: [...new Set(wordsOf(record.off).map((rule) => rule.toLowerCase()))],
		exceptions: exceptionsOf(record.exceptions),
	};
}

/** The switches a versioned value keeps: the names the tools kind still knows, each once. */
export function migrateSwitches(old: unknown): string[] {
	if (!Array.isArray(old)) return [];
	const known = new Set<string>([...SWITCHES, MANAGE]);
	return [...new Set(old.filter((name): name is string => typeof name === "string" && known.has(name)))];
}

/** The switches of the seeded tools thing, version 2: the rewrite switch joins the two reading tools. */
const Switches = humanizerPlugin.thingValue(HumanizerToolsKind, "switches", {
	...switchesValue(SWITCHES),
	version: 2,
	migrate: migrateSwitches,
});

/** One row of the Hemmingway key table: the vault token bound to the settings thing, its hint and the spending switch. */
const HemmingwayKeys = humanizerPlugin.table("hemmingway-key", {
	version: 1,
	columns: { id: str(), token: str(), hint: str(), thing: str(), enabled: bool() },
	key: ["id"],
});

/** One row of the Hemmingway choice table: the model, the thinking level and the model ids last listed for the key. */
const HemmingwayChoice = humanizerPlugin.table("hemmingway-choice", {
	version: 1,
	columns: { id: str(), model: str(), thinking: str(), models: str() },
	key: ["id"],
});

/** One row of the spend table: when a rewrite ran and what it cost, estimated from the usage Hemmingway reported. */
const HemmingwaySpend = humanizerPlugin.table("hemmingway-spend", {
	version: 1,
	columns: { id: str(), at: int(), nano: int() },
	key: ["id"],
});

/** The row's id: one Hemmingway key per Pi, on its seeded settings thing. */
const HEMMINGWAY_ROW = "key";

/** How many recent rewrites the spend windows are summed over, and how long the two windows are. */
const SPEND_ROWS = 500;
const DAY_MS = 24 * 60 * 60 * 1000;
const MONTH_MS = 30 * DAY_MS;

/** The model ids kept as JSON text, never throwing on a malformed value. */
export function modelListOf(value: unknown): string[] {
	try {
		const parsed = typeof value === "string" ? JSON.parse(value) : value;
		return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string" && id !== "") : [];
	} catch {
		return [];
	}
}

/**
 * The Hemmingway key, choice and spending as the server keeps them: the vault token (never the key) with its hint
 * and spending switch, the chosen model and thinking level with the listed models, and the spend windows. Served to
 * the settings kind and to the rewrite remote.
 */
const HemmingwayStore = humanizerPlugin.local("hemmingway-store", {
	version: 2,
	params: {},
	members: {
		enabled: bool(),
		keySet: bool(),
		keyHint: str(),
		model: str(),
		thinking: str(),
		models: arr(str()),
		spend24h: num(),
		spend30d: num(),
		rewrites24h: int(),
		setKey: method(obj({ token: str(), hint: str(), thing: str() }), nul()),
		clear: method(obj({}), nul()),
		setEnabled: method(obj({ on: bool() }), bool()),
		setModel: method(obj({ model: str() }), str()),
		setThinking: method(obj({ thinking: str() }), str()),
		setModels: method(obj({ models: arr(str()) }), arr(str())),
		record: method(obj({ id: str(), at: int(), nano: int() }), nul()),
		row: method(
			obj({}),
			obj({
				token: str(),
				hint: str(),
				thing: str(),
				enabled: bool(),
				model: str(),
				thinking: str(),
			}),
		),
	},
});

/**
 * The writing settings as one stored value, version 2: the register, the em dash rule, the owner's own words, the
 * families switched off here and the file exceptions. A version 1 value migrates through `migrateSettings`.
 */
const SettingsValues = humanizerPlugin.thingValue(HumanizerSettingsKind, "values", {
	version: 3,
	schema: obj({
		context: str({ min: 1, max: 60 }),
		registers: arr(RegisterRow),
		proseEmDash: bool(),
		bannedWords: arr(str()),
		off: arr(str()),
		exceptions: arr(ExceptionRow),
	}),
	empty: DEFAULT_SETTINGS_VALUE,
	migrate: migrateSettings,
});

/** The seeded settings thing, read once per call by the check tool's config remote. */
const SeedProfile = humanizerPlugin.local("seed", {
	version: 1,
	params: {},
	members: {
		profile: method(
			obj({}),
			obj({
				context: str(),
				proseEmDash: bool(),
				bannedWords: arr(str()),
				off: arr(str()),
				exceptions: arr(ExceptionRow),
			}),
		),
	},
});

/** The account the tools kind admits: the session's own agent only, for the config remote's admission. */
const WORKER_ONLY = "A session's own agent only";

export default defineFacet((host, _self) => {
	serveToolSwitches(host, HumanizerToolsKind, SWITCHES, Switches);

	host.serve(HemmingwayStore, (_params, self) => {
		const rows = self.table(HemmingwayKeys);
		const all = self.query(
			rows,
			query(HemmingwayKeys).orderBy((row) => row.id, "asc"),
			1,
		);
		const one = self.derive([all], ([found]) => found[0]);
		const choices = self.table(HemmingwayChoice);
		const allChoices = self.query(
			choices,
			query(HemmingwayChoice).orderBy((row) => row.id, "asc"),
			1,
		);
		const choice = self.derive([allChoices], ([found]) => found[0]);
		const spends = self.table(HemmingwaySpend);
		const recent = self.query(
			spends,
			query(HemmingwaySpend).orderBy((row) => row.at, "desc"),
			SPEND_ROWS,
		);
		/** The stored key row, or nothing while none is written. */
		const currentRow = async (ctx: Ctx<PiRoamPrincipal>) =>
			(await self.tx((tx) => tx.get(rows, { id: HEMMINGWAY_ROW }), ctx)) as
				| { token?: string; hint?: string; thing?: string; enabled?: boolean }
				| null
				| undefined;
		/** The stored choice row, or nothing while none is written. */
		const currentChoice = async (ctx: Ctx<PiRoamPrincipal>) =>
			(await self.tx((tx) => tx.get(choices, { id: HEMMINGWAY_ROW }), ctx)) as
				| { model?: string; thinking?: string; models?: string }
				| null
				| undefined;
		/** Writes the key row, keeping whether spending is switched on. */
		const write = async (next: { token: string; hint: string; thing: string }, ctx: Ctx<PiRoamPrincipal>) => {
			const current = await currentRow(ctx);
			await self.tx(async (tx) => {
				tx.put(rows, { id: HEMMINGWAY_ROW, ...next, enabled: current?.enabled === true });
			}, ctx);
			return null;
		};
		/** Writes the choice row, keeping the fields `next` leaves out. */
		const writeChoice = async (
			next: { model?: string; thinking?: string; models?: string },
			ctx: Ctx<PiRoamPrincipal>,
		) => {
			const current = await currentChoice(ctx);
			await self.tx(async (tx) => {
				tx.put(choices, {
					id: HEMMINGWAY_ROW,
					model: next.model ?? current?.model ?? HEMMINGWAY_MODEL,
					thinking: next.thinking ?? current?.thinking ?? DEFAULT_THINKING,
					models: next.models ?? current?.models ?? "[]",
				});
			}, ctx);
			return null;
		};
		/** What the rewrites within `window` milliseconds of now cost (nanodollars added up), and how many they were. */
		const spent = (list: readonly { at?: number; nano?: number }[], window: number) => {
			const since = Date.now() - window;
			let nano = 0;
			let count = 0;
			for (const row of list) {
				if ((row.at ?? 0) < since) continue;
				nano += row.nano ?? 0;
				count++;
			}
			return { costUsd: nano / 1e9, count };
		};
		return {
			enabled: self.derive([one], ([row]) => row?.enabled === true),
			keySet: self.derive([one], ([row]) => row !== undefined && row.token !== ""),
			keyHint: self.derive([one], ([row]) => row?.hint ?? ""),
			model: self.derive([choice], ([row]) => (row?.model ?? "") || HEMMINGWAY_MODEL),
			thinking: self.derive([choice], ([row]) => (row?.thinking ?? "") || DEFAULT_THINKING),
			models: self.derive([choice], ([row]) => modelListOf(row?.models)),
			spend24h: self.derive([recent], ([list]) => spent(list, DAY_MS).costUsd),
			spend30d: self.derive([recent], ([list]) => spent(list, MONTH_MS).costUsd),
			rewrites24h: self.derive([recent], ([list]) => spent(list, DAY_MS).count),
			setKey: ({ token, hint, thing }, ctx) => write({ token, hint, thing }, ctx),
			clear: (_args, ctx) => write({ token: "", hint: "", thing: "" }, ctx),
			setEnabled: async ({ on }, ctx) => {
				const current = await currentRow(ctx);
				await self.tx(async (tx) => {
					tx.put(rows, {
						id: HEMMINGWAY_ROW,
						token: current?.token ?? "",
						hint: current?.hint ?? "",
						thing: current?.thing ?? "",
						enabled: on,
					});
				}, ctx);
				return on;
			},
			setModel: async ({ model }, ctx) => {
				const clean = model.trim() === "" ? HEMMINGWAY_MODEL : model.trim();
				await writeChoice({ model: clean }, ctx);
				return clean;
			},
			setThinking: async ({ thinking }, ctx) => {
				const clean: HemmingwayThinking =
					thinking === "low" || thinking === "medium" || thinking === "xhigh" ? thinking : "off";
				await writeChoice({ thinking: clean }, ctx);
				return clean;
			},
			setModels: async ({ models }, ctx) => {
				const clean = [...new Set(models.map((id) => id.trim()).filter((id) => id !== ""))];
				await writeChoice({ models: JSON.stringify(clean) }, ctx);
				return clean;
			},
			record: async ({ id, at, nano }, ctx) => {
				await self.tx(async (tx) => {
					tx.put(spends, { id, at, nano });
				}, ctx);
				return null;
			},
			row: async (_args, ctx) => {
				const found = await currentRow(ctx);
				const picked = await currentChoice(ctx);
				return {
					token: found?.token ?? "",
					hint: found?.hint ?? "",
					thing: found?.thing ?? "",
					enabled: found?.enabled === true,
					model: (picked?.model ?? "") || HEMMINGWAY_MODEL,
					thinking: (picked?.thinking ?? "") || DEFAULT_THINKING,
				};
			},
		};
	});

	thingServer(host, HemmingwaySettingsKind, {
		implement: ({ thing, self }) => {
			const store = self.get(HemmingwayStore, {});
			const id = String(thing);
			/** The key from Pi's vault, or "" when none is saved or the vault cannot be read here. */
			const keyNow = async (ctx: Ctx<PiRoamPrincipal>): Promise<string> => {
				const row = await store.row({}, ctx);
				if (row.token === "" || row.thing === "") return "";
				try {
					const secrets = await ctx.get(Secrets, {});
					return await withSecret(
						secrets,
						{ thing: row.thing as ThingId, token: row.token },
						(bytes) => new TextDecoder().decode(bytes),
						ctx,
					);
				} catch {
					return "";
				}
			};
			return {
				enabled: () => store.enabled,
				keySet: () => store.keySet,
				keyHint: () => store.keyHint,
				model: () => store.model,
				thinking: () => store.thinking,
				models: () => store.models,
				spend24h: () => store.spend24h,
				spend30d: () => store.spend30d,
				rewrites24h: () => store.rewrites24h,
				setKey: async ({ key }, ctx) => {
					const clean = key.trim();
					if (clean === "") throw invalid("args", "humanizer: the Hemmingway key is empty");
					if (clean.length < 8) throw invalid("args", "humanizer: the Hemmingway key is too short");
					const secrets = await ctx.get(Secrets, {});
					const bytes = new TextEncoder().encode(clean);
					let token: string;
					try {
						token = await secrets.put({ thing, value: bytes }, ctx);
					} finally {
						bytes.fill(0);
					}
					await store.setKey({ token, hint: clean.slice(-4), thing: id }, ctx);
					await secrets.keepOnly({ thing, tokens: [token] }, ctx);
					// List the models the key may use; a failed listing leaves the list as it was.
					const listed = await listModels({ key: clean });
					if (listed.ok) await store.setModels({ models: listed.models }, ctx);
					return true;
				},
				removeKey: async (_args, ctx) => {
					await store.clear({}, ctx);
					await (await ctx.get(Secrets, {})).keepOnly({ thing, tokens: [] }, ctx);
					await store.setEnabled({ on: false }, ctx);
					return null;
				},
				setEnabled: ({ on }, ctx) => store.setEnabled({ on }, ctx),
				setModel: ({ model }, ctx) => store.setModel({ model }, ctx),
				setThinking: async ({ thinking }, ctx) => {
					await store.setThinking({ thinking }, ctx);
					return thinking;
				},
				refreshModels: async (_args, ctx) => {
					const key = await keyNow(ctx);
					if (key === "") throw invalid("args", "humanizer: save a Hemmingway API key before listing its models");
					const listed = await listModels({ key });
					if (!listed.ok) throw invalid("args", listed.error);
					return store.setModels({ models: listed.models }, ctx);
				},
			};
		},
	});

	host.serve(
		HemmingwayRewrite,
		(_params, _principal, _admitted, object) => {
			const store = object.get(HemmingwayStore, {});
			const miss = (error: string): RewriteAnswer => ({
				ok: false,
				text: "",
				model: "",
				promptTokens: 0,
				cachedTokens: 0,
				completionTokens: 0,
				costUsd: 0,
				error,
			});
			return {
				rewrite: async ({ text }, ctx) => {
					const row = await store.row({}, ctx);
					if (!row.enabled) {
						return miss("Hemmingway rewriting is off: turn it on in Settings, Plugins, Humanizer, Hemmingway.");
					}
					if (row.token === "" || row.thing === "") {
						return miss("No Hemmingway API key is saved: add it in Settings, Plugins, Humanizer, Hemmingway.");
					}
					let key = "";
					try {
						const secrets = await ctx.get(Secrets, {});
						key = await withSecret(
							secrets,
							{ thing: row.thing as ThingId, token: row.token },
							(bytes) => new TextDecoder().decode(bytes),
							ctx,
						);
					} catch {
						return miss("Pi's vault could not be read for the Hemmingway key.");
					}
					const outcome = await rewrite({
						text,
						key,
						model: row.model,
						thinking: row.thinking as ThinkingLevel,
					});
					if (!outcome.ok) return miss(outcome.error);
					await store.record(
						{
							id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
							at: Date.now(),
							nano: Math.round(outcome.costUsd * 1e9),
						},
						ctx,
					);
					return {
						ok: true,
						text: outcome.text,
						model: outcome.model,
						promptTokens: outcome.usage.promptTokens,
						cachedTokens: outcome.usage.cachedTokens,
						completionTokens: outcome.usage.completionTokens,
						costUsd: outcome.costUsd,
					};
				},
			};
		},
		{
			admit: (_params, principal) => constant(principal.kind === "worker" ? allow({}) : deny(WORKER_ONLY)),
		},
	);

	thingServer(host, HumanizerSettingsKind, {
		values: [SettingsValues],
		implement: ({ thing, self }) => {
			const settings = SettingsValues.at(self, thing as HumanizerSettingsId);
			return {
				context: () => self.derive([settings.value], ([{ context }]) => context),
				registers: () => self.derive([settings.value], ([{ registers }]) => registers),
				proseEmDash: () => self.derive([settings.value], ([{ proseEmDash }]) => proseEmDash),
				bannedWords: () => self.derive([settings.value], ([{ bannedWords }]) => bannedWords),
				off: () => self.derive([settings.value], ([{ off }]) => off),
				exceptions: () => self.derive([settings.value], ([{ exceptions }]) => exceptions),
				setContext: async ({ context }, ctx) => {
					await settings.update((current) => {
						current.context = context;
						return current;
					}, ctx);
					return context;
				},
				setProseEmDash: async ({ on }, ctx) => {
					await settings.update((current) => {
						current.proseEmDash = on;
						return current;
					}, ctx);
					return on;
				},
				setBannedWords: async ({ words }, ctx) => {
					const clean = words.map((word) => word.trim()).filter((word) => word !== "");
					await settings.update((current) => {
						current.bannedWords = clean;
						return current;
					}, ctx);
					return clean;
				},
				setOff: async ({ rules }, ctx) => {
					const clean = [...new Set(wordsOf(rules).map((rule) => rule.toLowerCase()))];
					await settings.update((current) => {
						current.off = clean;
						return current;
					}, ctx);
					return clean;
				},
				setExceptions: async ({ rows }, ctx) => {
					const clean = exceptionsOf(rows);
					await settings.update((current) => {
						current.exceptions = clean;
						return current;
					}, ctx);
					return clean;
				},
				setRegisters: async ({ rows }, ctx) => {
					const clean = registersOf(rows);
					await settings.update((current) => {
						current.registers = clean;
						return current;
					}, ctx);
					return clean;
				},
				addRegister: async ({ label }, ctx) => {
					const cleanLabel = label.trim();
					const base = cleanLabel
						.toLowerCase()
						.replace(/[^a-z0-9]+/g, "-")
						.replace(/^-+|-+$/g, "");
					const id = base === "" ? `register-${Date.now()}` : base;
					let unique = id;
					const current = (await (settings as { value: unknown }).value) as {
						registers?: { id: string; label: string; builtIn: boolean }[];
					};
					const ids = new Set((current.registers ?? []).map((row: { id: string }) => row.id));
					let n = 2;
					while (ids.has(unique)) {
						unique = `${id}-${n}`;
						n += 1;
					}
					const row = { id: unique, label: cleanLabel, builtIn: false };
					await settings.update((cur) => {
						cur.registers = [...cur.registers, row];
						return cur;
					}, ctx);
					return row;
				},
				renameRegister: async ({ id, label }, ctx) => {
					const cleanLabel = label.trim();
					if (cleanLabel === "") throw invalid("args", "humanizer: a register needs a name");
					const current = (await (settings as { value: unknown }).value) as {
						registers?: { id: string; label: string; builtIn: boolean }[];
					};
					const found = (current.registers ?? []).find((row: { id: string }) => row.id === id);
					if (found === undefined) throw invalid("args", "humanizer: no such register");
					await settings.update((cur) => {
						cur.registers = cur.registers.map((row: { id: string; label: string; builtIn: boolean }) =>
							row.id === id ? { ...row, label: cleanLabel } : row,
						);
						return cur;
					}, ctx);
					return { ...found, label: cleanLabel };
				},
				removeRegister: async ({ id }, ctx) => {
					const current = (await (settings as { value: unknown }).value) as {
						registers?: { id: string; label: string; builtIn: boolean }[];
					};
					const found = (current.registers ?? []).find((row: { id: string }) => row.id === id);
					if (found === undefined) throw invalid("args", "humanizer: no such register");
					if (found.builtIn) throw invalid("args", "humanizer: a built-in register cannot be removed");
					await settings.update((cur) => {
						cur.registers = cur.registers.filter(
							(row: { id: string; label: string; builtIn: boolean }) => row.id !== id,
						);
						if (cur.context === id) cur.context = "auto";
						return cur;
					}, ctx);
					return null;
				},
			};
		},
		making: async ({ thing, input }, ctx) => {
			await SettingsValues.start(
				thing,
				{
					...DEFAULT_SETTINGS_VALUE,
					...(input.context === undefined ? {} : { context: input.context }),
					...(input.registers === undefined ? {} : { registers: input.registers }),
					...(input.proseEmDash === undefined ? {} : { proseEmDash: input.proseEmDash }),
					...(input.bannedWords === undefined ? {} : { bannedWords: input.bannedWords }),
					...(input.off === undefined ? {} : { off: input.off }),
					...(input.exceptions === undefined ? {} : { exceptions: input.exceptions }),
				},
				ctx,
			);
		},
	});

	host.serve(SeedProfile, (_params, self) => {
		const runtime = self.registry(ServerRuntime);
		return {
			profile: async (_args, ctx): Promise<HumanizerProfile> => {
				try {
					return await runtime.value.host.root(async (root) => {
						const seeded = await root.get(OneThing, { kind: HumanizerSettingsKind.name });
						const id = seeded.thing.value as string;
						if (id === "") return DEFAULT_PROFILE;
						const ref = await root.get(HumanizerSettingsKind.contract, {
							workspace: PI_WORKSPACE,
							thing: id as ThingId,
						});
						return {
							context: ref.context !== undefined ? ref.context.value : "",
							proseEmDash: ref.proseEmDash !== undefined ? ref.proseEmDash.value : DEFAULT_PROFILE.proseEmDash,
							bannedWords: ref.bannedWords !== undefined ? [...ref.bannedWords.value] : [],
							off: ref.off !== undefined ? [...ref.off.value] : [],
							exceptions:
								ref.exceptions !== undefined
									? ref.exceptions.value.map((row) => ({ rule: row.rule, globs: [...row.globs] }))
									: [],
						};
					}, ctx);
				} catch {
					return DEFAULT_PROFILE;
				}
			},
		};
	});

	host.serve(
		HumanizerConfig,
		(_params, _principal, _admitted, object) => {
			const seed = object.get(SeedProfile, {});
			return { read: (_args, ctx) => seed.profile({}, ctx) };
		},
		{
			admit: (_params, principal) => constant(principal.kind === "worker" ? allow({}) : deny(WORKER_ONLY)),
		},
	);
});
