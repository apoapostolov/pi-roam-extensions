// The server facet: the tools' switches, the seeded writing settings and their values, and the read the check tool
// makes to learn which settings are in effect (the seed thing in Pi, read as the server).

import {
	allow,
	arr,
	bool,
	constant,
	defineFacet,
	deny,
	method,
	obj,
	oneOf,
	PI_WORKSPACE,
	str,
	type ThingId,
} from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { OneThing, ServerRuntime, thingServer } from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import {
	CONTEXTS,
	DEFAULT_CONTEXT,
	DEFAULT_PROFILE,
	DEFAULT_PROSE_EM_DASH,
	ExceptionRow,
	HumanizerConfig,
	type HumanizerProfile,
	type HumanizerSettingsId,
	HumanizerSettingsKind,
	HumanizerToolsKind,
	SWITCHES,
} from "./contract.ts";
import { humanizerPlugin } from "./plugin.ts";

/** What the settings store, version 2: the three fields of version 1 and the two the version adds. */
export type HumanizerSettingsValue = {
	context: (typeof CONTEXTS)[number];
	proseEmDash: boolean;
	bannedWords: string[];
	off: string[];
	exceptions: { rule: string; globs: string[] }[];
};

/** The version 2 defaults, also what a malformed old value migrates to. */
export const DEFAULT_SETTINGS_VALUE: HumanizerSettingsValue = {
	context: DEFAULT_CONTEXT,
	proseEmDash: DEFAULT_PROSE_EM_DASH,
	bannedWords: [],
	off: [],
	exceptions: [],
};

/** A context name stored in an older value, or the default. */
function contextOf(value: unknown): (typeof CONTEXTS)[number] {
	return CONTEXTS.find((choice) => choice === value) ?? DEFAULT_CONTEXT;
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
export function migrateSettings(old: unknown, from: number): HumanizerSettingsValue {
	const record = (old !== null && typeof old === "object" ? old : {}) as Record<string, unknown>;
	if (from <= 1) {
		return {
			context: contextOf(record.context),
			proseEmDash: record.proseEmDash === true,
			bannedWords: wordsOf(record.bannedWords),
			off: [],
			exceptions: [],
		};
	}
	return {
		context: contextOf(record.context),
		proseEmDash: record.proseEmDash === true,
		bannedWords: wordsOf(record.bannedWords),
		off: [...new Set(wordsOf(record.off).map((rule) => rule.toLowerCase()))],
		exceptions: exceptionsOf(record.exceptions),
	};
}

/** The switches of the seeded tools thing. */
const Switches = humanizerPlugin.thingValue(HumanizerToolsKind, "switches", switchesValue(SWITCHES));

/**
 * The writing settings as one stored value, version 2: the register, the em dash rule, the owner's own words, the
 * families switched off here and the file exceptions. A version 1 value migrates through `migrateSettings`.
 */
const SettingsValues = humanizerPlugin.thingValue(HumanizerSettingsKind, "values", {
	version: 2,
	schema: obj({
		context: oneOf(...CONTEXTS),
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

	thingServer(host, HumanizerSettingsKind, {
		values: [SettingsValues],
		implement: ({ thing, self }) => {
			const settings = SettingsValues.at(self, thing as HumanizerSettingsId);
			return {
				context: () => self.derive([settings.value], ([{ context }]) => context),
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
			};
		},
		making: async ({ thing, input }, ctx) => {
			await SettingsValues.start(
				thing,
				{
					...DEFAULT_SETTINGS_VALUE,
					...(input.context === undefined ? {} : { context: input.context }),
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
