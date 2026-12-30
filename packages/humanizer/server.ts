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
	HumanizerConfig,
	type HumanizerProfile,
	type HumanizerSettingsId,
	HumanizerSettingsKind,
	HumanizerToolsKind,
	SWITCHES,
} from "./contract.ts";
import { humanizerPlugin } from "./plugin.ts";

/** The switches of the seeded tools thing. */
const Switches = humanizerPlugin.thingValue(HumanizerToolsKind, "switches", switchesValue(SWITCHES));

/** The writing settings as one stored value: the register, the em dash rule and the owner's own words. */
const SettingsValues = humanizerPlugin.thingValue(HumanizerSettingsKind, "values", {
	version: 1,
	schema: obj({ context: oneOf(...CONTEXTS), proseEmDash: bool(), bannedWords: arr(str()) }),
	empty: { context: DEFAULT_CONTEXT, proseEmDash: DEFAULT_PROSE_EM_DASH, bannedWords: [] },
});

/** The seeded settings thing, read once per call by the check tool's config remote. */
const SeedProfile = humanizerPlugin.local("seed", {
	version: 1,
	params: {},
	members: { profile: method(obj({}), obj({ context: str(), proseEmDash: bool(), bannedWords: arr(str()) })) },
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
			};
		},
		making: async ({ thing, input }, ctx) => {
			await SettingsValues.start(
				thing,
				{
					context: input.context ?? DEFAULT_CONTEXT,
					proseEmDash: input.proseEmDash ?? DEFAULT_PROSE_EM_DASH,
					bannedWords: input.bannedWords ?? [],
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
