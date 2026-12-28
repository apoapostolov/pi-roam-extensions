// The decision plugin's server store: the providers table (each provider's preset, endpoint, classifier model catalog
// and vault token reference; never a key value), the settings table (the selected classifier model and request
// timeout), and the local contract the kinds, the service and device-policy recovery go through. A provider's endpoint
// is a thing that connects somewhere: endpoint changes are judged by device policy (mark, write, settle).

import {
	arr,
	type Context,
	type Ctx,
	EpochMs,
	type FacetHost,
	type Implementation,
	int,
	json,
	method,
	nul,
	obj,
	type PiRoamPrincipal,
	query,
	type Static,
	str,
	type ThingId,
	type Tx,
	union,
} from "@earendil-works/pi-roam/v1";
import {
	type Current,
	type JudgedRow,
	OneThing,
	policyNow,
	policyRefusal,
	policySnapshot,
	sameRuns,
	storeWork,
	ThingKinds,
	type ThingRuns,
	Things,
	type Writer,
	writeBlock,
} from "@earendil-works/pi-roam/v1/server";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import {
	DEFAULT_TIMEOUT_MS,
	DecisionProviderId,
	DecisionProviderKind,
	DecisionSettingsId,
	DecisionSettingsKind,
	MAX_TIMEOUT_MS,
	MIN_TIMEOUT_MS,
	ModelEntry,
	ProviderState,
	ProviderSummary,
	SelectionInfo,
} from "./contract.ts";
import { prepareProvider, providerReady, runsOfProvider } from "./own.server.ts";
import { decisionPlugin } from "./plugin.ts";

/** One provider's row in this plugin's table. */
type ProviderRow = {
	readonly provider: DecisionProviderId;
	readonly workspace: string;
	readonly name: string;
	readonly preset: string;
	readonly protocol: string;
	readonly baseUrl: string;
	readonly accountId: string;
	readonly catalog: ModelCatalog;
	readonly modelsAt: EpochMs;
	readonly token: string;
	readonly hint: string;
	readonly lastError: string;
};

/** One settings row: the selection of a Decision settings thing. */
type SettingsRow = {
	readonly settings: DecisionSettingsId;
	readonly provider: string;
	readonly model: string;
	readonly timeoutMs: number;
};

const EMPTY_SELECTION: SelectionInfo = { provider: "", model: "", timeoutMs: DEFAULT_TIMEOUT_MS };

const ModelCatalog = obj({ models: arr(ModelEntry) });
type ModelCatalog = Static<typeof ModelCatalog>;

const Providers = decisionPlugin.table("providers", {
	version: 1,
	columns: {
		provider: DecisionProviderId,
		workspace: str(),
		name: str(),
		preset: str(),
		protocol: str(),
		baseUrl: str(),
		accountId: str(),
		catalog: json(ModelCatalog, { version: 1 }),
		modelsAt: EpochMs,
		token: str(),
		hint: str(),
		lastError: str(),
	},
	key: ["provider"],
});

const Settings = decisionPlugin.table("settings", {
	version: 1,
	columns: {
		settings: DecisionSettingsId,
		provider: str(),
		model: str(),
		timeoutMs: int(),
	},
	key: ["settings"],
});

/** A provider row's safe state (what the provider's Settings face reads). */
function stateOf(row: ProviderRow): ProviderState {
	return {
		label: row.name,
		preset: row.preset,
		protocol: row.protocol,
		baseUrl: row.baseUrl,
		accountId: row.accountId,
		keySet: row.token !== "",
		keyHint: row.hint,
		models: [...row.catalog.models],
		modelsAt: row.modelsAt,
		lastError: row.lastError,
	};
}

/** A provider row as the Decision Settings list shows it. */
function summaryOf(row: ProviderRow): ProviderSummary {
	return {
		provider: row.provider,
		name: row.name,
		preset: row.preset,
		protocol: row.protocol,
		baseUrl: row.baseUrl,
		accountId: row.accountId,
		keySet: row.token !== "",
		keyHint: row.hint,
		models: [...row.catalog.models],
		modelsAt: row.modelsAt,
		lastError: row.lastError,
	};
}

/** The decision plugin's server store (see the file's head). */
export const DecisionStore = decisionPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		/** Every configured provider as the Decision Settings list shows it, ordered by id. */
		providers: arr(ProviderSummary),
		/** The selected classifier model and timeout of the seeded Decision settings thing. */
		selectionInfo: SelectionInfo,
		/** Every configured provider, as the service lists classifier models. */
		listProviders: method(obj({}), arr(ProviderSummary)),
		/** The current selection (defaults when no row was written yet). */
		selection: method(obj({}), SelectionInfo),
		/** Selects provider/providerModel after checking it exists, is a classifier model of that provider and the provider is ready. */
		select: method(obj({ provider: str(), model: str() }), nul()),
		/** Clears the selection (timeout kept). */
		clearSelection: method(obj({}), nul()),
		/** Sets the request timeout in milliseconds. */
		setTimeoutMs: method(obj({ ms: int({ min: MIN_TIMEOUT_MS, max: MAX_TIMEOUT_MS }) }), nul()),
		/** Adds a made provider's row (the making hook). */
		make: method(
			obj({
				provider: str(),
				workspace: str(),
				name: str(),
				preset: str(),
				protocol: str(),
				baseUrl: str(),
				accountId: str(),
				models: arr(ModelEntry),
				modelsAt: EpochMs,
			}),
			nul(),
		),
		/** A provider's call data: its safe state and its vault token reference; null when the provider is gone. */
		call: method(
			obj({ provider: str() }),
			union([obj({ state: ProviderState, token: str(), workspace: str() }), nul()]),
		),
		/** Changes a provider's endpoint and drops its vault token reference and key hint, judged by device policy. */
		changeEndpoint: method(obj({ provider: str(), baseUrl: str(), accountId: str() }), nul()),
		/** Writes a provider's vault token reference and key hint. */
		setKey: method(obj({ provider: str(), token: str(), hint: str() }), nul()),
		/** Clears a provider's vault token reference and key hint. */
		clearKey: method(obj({ provider: str() }), nul()),
		/** Writes a provider's classifier model catalog. */
		setModels: method(obj({ provider: str(), models: arr(ModelEntry), modelsAt: EpochMs }), nul()),
		/** Writes a provider's last error (empty clears it). */
		setError: method(obj({ provider: str(), error: str() }), nul()),
		/** Removes a provider's row, clears the selection if it named it, and drops its vault secrets. */
		remove: method(obj({ provider: str() }), nul()),
		/** Recovers a provider's policy fact from its row (the policy recover hook). */
		recoverProvider: method(obj({ provider: str() }), nul()),
	},
});

/** Serves the decision store on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(DecisionStore, (_params, self) => {
		const providers = self.table(Providers);
		const settings = self.table(Settings);
		const all = self.query(
			providers,
			query(Providers).orderBy((row) => row.provider, "asc"),
			500,
		);
		const providerViews = self.derive([all], ([rows]) => rows.map(summaryOf));
		const settingsRows = self.query(
			settings,
			query(Settings).orderBy((row) => row.settings, "asc"),
			500,
		);
		const seeded = self.get(OneThing, { kind: DecisionSettingsKind.name });
		const seededThing = seeded.thing;
		const selectionInfo = self.derive([settingsRows, seededThing], ([rows, id]) => {
			const row = rows.find((entry) => String(entry.settings) === String(id));
			return row === undefined
				? EMPTY_SELECTION
				: { provider: row.provider, model: row.model, timeoutMs: row.timeoutMs };
		});
		const policy = policySnapshot(self);
		const kinds = self.registry(ThingKinds);
		const things = self.get(Things, {});
		let live: Context | undefined;
		// The seeded thing's name follows the plugin's title for a Pi that seeded it under the old default name.
		let named = false;
		self.onLive((ctx) => {
			live = ctx;
			const id = seededThing.value;
			if (named || id === "") return;
			named = true;
			void (async () => {
				try {
					const name = await things.nameOf({ thing: id as unknown as ThingId }, ctx);
					if (name === "Decision")
						await things.rename({ thing: id as unknown as ThingId, name: "Decision API" }, ctx);
				} catch {
					// A Pi that refuses the rename keeps the thing's old name; the plugin's title still reads Decision API.
				}
			})();
		});

		/** `ctx`'s chain under the store object's lifetime, so a cancelled caller still settles what committed. */
		const workOf = (ctx: Context): Context => {
			if (live === undefined) throw new Error("decision: the store isn't live yet");
			return storeWork(ctx, live);
		};

		/** Throws the policy's refusal unless device policy now admits `runs` over `row`. */
		const judgeWrite = (row: JudgedRow, runs: ThingRuns, writer: Writer): void => {
			const facts = kinds.value.get(DecisionProviderKind.name)?.value.policy;
			if (facts === undefined) throw policyRefusal(DecisionProviderKind.name, { reason: "unregistered" });
			const block = writeBlock(policyNow(policy), facts, row, runs, writer);
			if (block !== undefined) throw policyRefusal(DecisionProviderKind.name, block);
		};

		const readRow = async (tx: Tx, id: DecisionProviderId): Promise<ProviderRow | undefined> =>
			await tx.get(providers, { provider: id });

		const readSettings = async (tx: Tx, id: DecisionSettingsId): Promise<SettingsRow> => {
			const found = await tx.get(settings, { settings: id });
			return (
				found ?? {
					settings: id,
					provider: "",
					model: "",
					timeoutMs: DEFAULT_TIMEOUT_MS,
				}
			);
		};

		const impl: Implementation<typeof DecisionStore, Ctx<PiRoamPrincipal>> = {
			providers: providerViews,
			selectionInfo,
			listProviders: async () => providerViews.value,
			selection: async () => selectionInfo.value,
			select: async ({ provider, model }, ctx) => {
				const id = seededThing.value as DecisionSettingsId;
				if (id === "") throw new Error("decision: the Decision settings thing isn't ready yet");
				await self.tx(async (tx) => {
					const row = await readRow(tx, provider as DecisionProviderId);
					if (row === undefined) throw new Error("decision: that provider no longer exists");
					if (!row.catalog.models.some((entry) => entry.id === model)) {
						throw new Error("decision: that model is not one of the provider's classifier models");
					}
					if (!providerReady(row.preset, row.token !== "", row.accountId)) {
						throw new Error("decision: the provider has no key yet");
					}
					const current = await readSettings(tx, id);
					tx.put(settings, { ...current, provider, model });
				}, ctx);
				return null;
			},
			clearSelection: async (_args, ctx) => {
				const id = seededThing.value as DecisionSettingsId;
				if (id === "") return null;
				await self.tx(async (tx) => {
					const current = await readSettings(tx, id);
					tx.put(settings, { ...current, provider: "", model: "" });
				}, ctx);
				return null;
			},
			setTimeoutMs: async ({ ms }, ctx) => {
				const id = seededThing.value as DecisionSettingsId;
				if (id === "") throw new Error("decision: the Decision settings thing isn't ready yet");
				await self.tx(async (tx) => {
					const current = await readSettings(tx, id);
					tx.put(settings, { ...current, timeoutMs: ms });
				}, ctx);
				return null;
			},
			make: async ({ provider, workspace, name, preset, protocol, baseUrl, accountId, models, modelsAt }, ctx) => {
				const id = provider as DecisionProviderId;
				await self.tx(async (tx) => {
					const existing = await readRow(tx, id);
					tx.put(providers, {
						provider: id,
						workspace,
						name,
						preset,
						protocol,
						baseUrl,
						accountId,
						catalog: { models },
						modelsAt,
						token: existing?.token ?? "",
						hint: existing?.hint ?? "",
						lastError: existing?.lastError ?? "",
					});
				}, ctx);
				return null;
			},
			call: async ({ provider }, ctx) => {
				const row = await self.tx((tx) => readRow(tx, provider as DecisionProviderId), ctx);
				if (row === undefined) return null;
				return {
					state: stateOf(row),
					token: row.token,
					workspace: row.workspace,
				};
			},
			changeEndpoint: async ({ provider, baseUrl, accountId }, ctx) => {
				const id = provider as DecisionProviderId;
				const thing = id as unknown as ThingId;
				const current = await self.tx((tx) => readRow(tx, id), ctx);
				if (current === undefined) throw new Error("decision: that provider no longer exists");
				const prepared = prepareProvider({
					name: current.name,
					preset: current.preset,
					baseUrl,
					accountId,
					key: "",
				});
				if (prepared.baseUrl === current.baseUrl && prepared.accountId === current.accountId) return null;
				const work = workOf(ctx);
				const judged = await things.judgedRow({ thing }, work);
				const runs = runsOfProvider(prepared);
				if (judged !== null) judgeWrite(judged, runs, { kind: "caller" });
				const { token } = await things.markRuns({ thing }, work);
				try {
					await self.tx(async (tx) => {
						const row = await readRow(tx, id);
						if (row === undefined) return;
						tx.put(providers, {
							...row,
							baseUrl: prepared.baseUrl,
							accountId: prepared.accountId,
							token: "",
							hint: "",
						});
					}, ctx);
				} finally {
					const after = await self.tx((tx) => readRow(tx, id), ctx);
					const settled: Current =
						after === undefined
							? { kind: "unknown", why: "no provider row" }
							: {
									kind: "known",
									runs: runsOfProvider(
										prepareProvider({
											name: after.name,
											preset: after.preset,
											baseUrl: after.baseUrl,
											accountId: after.accountId,
											key: "",
										}),
									),
								};
					await things.settleRuns({ thing, token, current: settled }, work);
				}
				// The old key's value leaves Pi's vault with the endpoint it was saved for.
				await (await ctx.get(Secrets, {})).keepOnly({ thing, tokens: [] }, ctx);
				return null;
			},
			setKey: async ({ provider, token, hint }, ctx) => {
				const id = provider as DecisionProviderId;
				await self.tx(async (tx) => {
					const row = await readRow(tx, id);
					if (row === undefined) throw new Error("decision: that provider no longer exists");
					tx.put(providers, { ...row, token, hint });
				}, ctx);
				return null;
			},
			clearKey: async ({ provider }, ctx) => {
				const id = provider as DecisionProviderId;
				await self.tx(async (tx) => {
					const row = await readRow(tx, id);
					if (row === undefined) return;
					tx.put(providers, { ...row, token: "", hint: "" });
				}, ctx);
				return null;
			},
			setModels: async ({ provider, models, modelsAt }, ctx) => {
				const id = provider as DecisionProviderId;
				await self.tx(async (tx) => {
					const row = await readRow(tx, id);
					if (row === undefined) throw new Error("decision: that provider no longer exists");
					tx.put(providers, { ...row, catalog: { models }, modelsAt });
				}, ctx);
				return null;
			},
			setError: async ({ provider, error }, ctx) => {
				const id = provider as DecisionProviderId;
				await self.tx(async (tx) => {
					const row = await readRow(tx, id);
					if (row === undefined) return;
					tx.put(providers, { ...row, lastError: error });
				}, ctx);
				return null;
			},
			remove: async ({ provider }, ctx) => {
				const id = provider as DecisionProviderId;
				const thing = id as unknown as ThingId;
				const currentId = seededThing.value as DecisionSettingsId;
				await self.tx(async (tx) => {
					await tx.delete(providers, { provider: id });
					if (currentId !== "") {
						const current = await readSettings(tx, currentId);
						if (current.provider === provider) {
							tx.put(settings, { ...current, provider: "", model: "" });
						}
					}
				}, ctx);
				await (await ctx.get(Secrets, {})).keepOnly({ thing, tokens: [] }, ctx);
				return null;
			},
			recoverProvider: async ({ provider }, ctx) => {
				const id = provider as DecisionProviderId;
				const thing = id as unknown as ThingId;
				const work = workOf(ctx);
				const judged = await things.judgedRow({ thing }, work);
				if (judged === null) return null;
				const row = await self.tx((tx) => readRow(tx, id), work);
				let current: Current;
				if (row === undefined) {
					current = { kind: "unknown", why: "no provider row" };
				} else {
					const prepared = prepareProvider({
						name: row.name,
						preset: row.preset,
						baseUrl: row.baseUrl,
						accountId: row.accountId,
						key: "",
					});
					const runs = runsOfProvider(prepared);
					if (judged.runs !== undefined && sameRuns(judged.runs, runs)) return null;
					current = { kind: "known", runs };
				}
				const { token } = await things.markRuns({ thing }, work);
				await things.settleRuns({ thing, token, current }, work);
				return null;
			},
		};
		return impl;
	});
}
