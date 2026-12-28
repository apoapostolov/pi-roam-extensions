// The plugin on the server: the provider kind (its classifier model catalog, vault key, endpoint changes judged by
// device policy, deleted cleanup), the seeded Decision settings kind (selected classifier model and timeout), and the
// Classifiers remote other plugins call (models, selected, classify) served on the server with keys read there only.

import {
	allow,
	type Ctx,
	constant,
	defineFacet,
	type EpochMs,
	invalid,
	type PiRoamPrincipal,
	type ThingId,
} from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { Classifiers, DecisionProviderKind, DecisionSettingsKind, type ProviderSummary } from "./contract.ts";
import { ProviderPrepared, prepareProvider, runsOfProvider } from "./own.server.ts";
import { presetOf } from "./protocols/presets.ts";
import {
	addProviderModel,
	classify,
	listModels,
	refreshProviderModels,
	removeProviderModel,
	selectedInfo,
	testProviderModel,
} from "./service.ts";
import { DecisionStore, serveStore } from "./store.ts";

/** Puts a key into Pi's vault for provider `thing`, records its hint on the row, and refreshes the catalogue when the provider lists its own models. */
async function storeProviderKey(ctx: Ctx<PiRoamPrincipal>, thing: ThingId, key: string): Promise<void> {
	const clean = key.trim();
	if (clean === "") return;
	if (clean.length < 8) throw invalid("args", "decision: the key is too short");
	const secrets = await ctx.get(Secrets, {});
	const bytes = new TextEncoder().encode(clean);
	let token: string;
	try {
		token = await secrets.put({ thing, value: bytes }, ctx);
	} finally {
		bytes.fill(0);
	}
	const state = await ctx.get(DecisionStore, {});
	await state.setKey({ provider: String(thing), token, hint: clean.slice(-4) }, ctx);
	await secrets.keepOnly({ thing, tokens: [token] }, ctx);
	// A provider whose preset lists its own models refreshes them now; a failed refresh is kept as lastError.
	await refreshProviderModels(ctx, String(thing), { key: clean }).catch(() => {});
}

export default defineFacet((host) => {
	serveStore(host);

	thingServer(host, DecisionProviderKind, {
		// Device policy may allow or deny the endpoints providers call: a provider's prepared value is its connection,
		// and what it runs is its endpoint URL.
		policy: {
			restrict: {
				runs: {
					prepared: ProviderPrepared,
					prepare: async (input) => prepareProvider(input),
					runsOf: (prepared) => runsOfProvider(prepared),
					recover: async (thing, ctx) => {
						await (await ctx.get(DecisionStore, {})).recoverProvider({ provider: thing }, ctx);
					},
				},
			},
		},
		// The provider's row is written before the commit that makes it; the model catalog starts as its preset's.
		making: async ({ thing, workspace, input, prepared }, ctx) => {
			if (prepared === undefined) throw invalid("args", "decision: the provider was not prepared");
			const preset = presetOf(prepared.preset);
			if (preset === undefined) throw invalid("args", `decision: unknown provider preset "${prepared.preset}"`);
			const store = await ctx.get(DecisionStore, {});
			await store.make(
				{
					provider: thing,
					workspace,
					name: prepared.name,
					preset: prepared.preset,
					protocol: prepared.protocol,
					baseUrl: prepared.baseUrl,
					accountId: prepared.accountId,
					models: preset.models.map((model) => ({ ...model, input: [...model.input] })),
					modelsAt: 0 as EpochMs,
				},
				ctx,
			);
			// A key typed in the make goes straight to Pi's vault; the row keeps only its hint.
			await storeProviderKey(ctx, thing, input.key);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(DecisionStore, {})).remove({ provider: thing }, ctx);
		},
		implement: ({ thing, self }) => {
			const store = self.get(DecisionStore, {});
			const find = (rows: readonly ProviderSummary[]) => rows.find((row) => String(row.provider) === String(thing));
			return {
				label: () => self.derive([store.providers], ([rows]) => find(rows)?.name ?? ""),
				preset: () => self.derive([store.providers], ([rows]) => find(rows)?.preset ?? ""),
				protocol: () => self.derive([store.providers], ([rows]) => find(rows)?.protocol ?? ""),
				baseUrl: () => self.derive([store.providers], ([rows]) => find(rows)?.baseUrl ?? ""),
				accountId: () => self.derive([store.providers], ([rows]) => find(rows)?.accountId ?? ""),
				keySet: () => self.derive([store.providers], ([rows]) => find(rows)?.keySet ?? false),
				keyHint: () => self.derive([store.providers], ([rows]) => find(rows)?.keyHint ?? ""),
				models: () => self.derive([store.providers], ([rows]) => find(rows)?.models ?? []),
				modelsAt: () => self.derive([store.providers], ([rows]) => find(rows)?.modelsAt ?? (0 as EpochMs)),
				lastError: () => self.derive([store.providers], ([rows]) => find(rows)?.lastError ?? ""),
				setEndpoint: async ({ baseUrl, accountId }, ctx) => {
					await (await ctx.get(DecisionStore, {})).changeEndpoint({ provider: thing, baseUrl, accountId }, ctx);
					return null;
				},
				setKey: async ({ key }, ctx) => {
					await storeProviderKey(ctx, thing, key);
					return null;
				},
				removeKey: async (_args, ctx) => {
					const state = await ctx.get(DecisionStore, {});
					await state.clearKey({ provider: thing }, ctx);
					await (await ctx.get(Secrets, {})).keepOnly({ thing: thing as unknown as ThingId, tokens: [] }, ctx);
					return null;
				},
				refreshModels: async (_args, ctx) => refreshProviderModels(ctx, thing),
				addModel: async ({ id, name, input }, ctx) => addProviderModel(ctx, thing, { id, name, input }),
				removeModel: async ({ id }, ctx) => removeProviderModel(ctx, thing, id),
				test: async ({ model }, ctx) => testProviderModel(ctx, thing, model),
			};
		},
	});

	thingServer(host, DecisionSettingsKind, {
		implement: ({ self }) => {
			const store = self.get(DecisionStore, {});
			return {
				provider: () => self.derive([store.selectionInfo], ([info]) => info.provider),
				model: () => self.derive([store.selectionInfo], ([info]) => info.model),
				timeoutMs: () => self.derive([store.selectionInfo], ([info]) => info.timeoutMs),
				providers: () => self.derive([store.providers], ([rows]) => rows),
				select: async ({ provider, model }, ctx) => {
					await (await ctx.get(DecisionStore, {})).select({ provider, model }, ctx);
					return null;
				},
				clearSelection: async (_args, ctx) => {
					await (await ctx.get(DecisionStore, {})).clearSelection({}, ctx);
					return null;
				},
				setTimeoutMs: async ({ ms }, ctx) => {
					await (await ctx.get(DecisionStore, {})).setTimeoutMs({ ms }, ctx);
					return null;
				},
			};
		},
	});

	// The API other plugins call from server code or a session worker. Keys stay on the server; the answers are the
	// classifier's. Any caller in this Pi may hold it (the settings and keys are managed through the kinds' ticks).
	host.serve(
		Classifiers,
		(_params, _principal, _admitted, _self) => ({
			models: async (args, ctx) => listModels(ctx, args),
			selected: async (_args, ctx) => selectedInfo(ctx),
			classify: async (input, ctx) => classify(ctx, input),
		}),
		{ admit: (_params: object, _principal: PiRoamPrincipal) => constant(allow({})) },
	);
});
