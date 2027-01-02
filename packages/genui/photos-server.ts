// The photos settings on the server: the provider keys' vault tokens in the plugin's own keys table (never the keys
// themselves: the row keeps only the token, the thing it is bound to and the key's last 4 characters), the settings
// kind's methods (writing keys into Pi's vault through Secrets) and the photo search the find_photos tool asks for:
// a remote the session's worker holds for one call. Wikimedia Commons needs no key; Unsplash needs its Access Key.
// Openverse searches are optional and use separate restricted search and OAuth connections.

import {
	allow,
	bool,
	type Ctx,
	constant,
	deny,
	type FacetHost,
	invalid,
	ManagedThingsList,
	method,
	nul,
	obj,
	type PiRoamPrincipal,
	query,
	str,
	type ThingId,
	until,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { policyRefusal, runBlock, ThingBlocks, thingServer } from "@earendil-works/pi-roam/v1/server";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { checkConnection, fetchConnection, GenuiConnectionKind } from "./connection.ts";
import {
	OPENVERSE_SEARCH_URL,
	OPENVERSE_TOKEN_URL,
	OpenverseSearchKind,
	OpenverseTokenKind,
	UNSPLASH_URL,
	WIKIMEDIA_URL,
} from "./connection-contract.ts";
import { GenuiPhotosKind, PhotosSearch } from "./contract.ts";
import { checkOpenverseConnections, openverseSearch, openverseToken } from "./openverse-connection.ts";
import { searchPhotos } from "./photos-net.ts";
import { genuiPlugin } from "./plugin.ts";
import { checkUnsplashConnection, fetchUnsplashConnection, UnsplashConnectionKind } from "./unsplash-connection.ts";

/** The Unsplash access key's row in the keys table. */
export const UNSPLASH = "unsplash";
/** The Openverse OAuth app's row (client ID + secret, one vault value as JSON). */
export const OPENVERSE = "openverse";

/** One row per provider key: its vault token, the thing the token is bound to, its last 4 characters. */
const Keys = genuiPlugin.table("keys", {
	version: 1,
	columns: { id: str(), hint: str(), token: str(), thing: str() },
	key: ["id"],
});

/** The photos settings' server object: the key rows as the settings kind reads them, written by the kind's methods. */
export const PhotosStore = genuiPlugin.local("store", {
	version: 2,
	params: {},
	members: {
		/** Whether an Unsplash key is set. */
		unsplashKeySet: bool(),
		/** The last 4 characters of the Unsplash key ("" when none is set). */
		unsplashHint: str(),
		/** Whether Openverse app credentials are set. */
		openverseKeySet: bool(),
		/** The last 4 characters of the Openverse client ID ("" when none is set). */
		openverseHint: str(),
		/** Writes one provider's row: its vault token, the thing it is bound to and its last 4 characters. */
		setKey: method(obj({ id: str(), hint: str(), token: str(), thing: str() }), nul()),
		/** Blanks one provider's row (no key set). */
		clearKey: method(obj({ id: str() }), nul()),
		/** One provider's vault token and the thing it is bound to: both "" when no key is set. */
		keyOf: method(obj({ id: str() }), obj({ token: str(), thing: str() })),
	},
});

/** Serves the photos settings kind (its key methods and the read state the page shows) and the photo search remote. */
export function servePhotos(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(PhotosStore, (_params, self) => {
		const rows = self.table(Keys);
		const all = self.query(
			rows,
			query(Keys).orderBy((row) => row.id, "asc"),
			2,
		);
		const unsplashRows = self.derive([all], ([found]) => found.filter((row) => row.id === UNSPLASH));
		const openverseRows = self.derive([all], ([found]) => found.filter((row) => row.id === OPENVERSE));
		const unsplash = self.derive([unsplashRows], ([found]) => found[0]);
		const openverse = self.derive([openverseRows], ([found]) => found[0]);
		const setRow = async (id: string, hint: string, token: string, thing: string, ctx: Ctx<PiRoamPrincipal>) => {
			await self.tx(async (tx) => {
				tx.put(rows, { id, hint, token, thing });
			}, ctx);
			return null;
		};
		return {
			unsplashKeySet: self.derive([unsplash], ([found]) => found !== undefined && found.token !== ""),
			unsplashHint: self.derive([unsplash], ([found]) => found?.hint ?? ""),
			openverseKeySet: self.derive([openverse], ([found]) => found !== undefined && found.token !== ""),
			openverseHint: self.derive([openverse], ([found]) => found?.hint ?? ""),
			setKey: async ({ id, hint, token, thing }, ctx) => setRow(id, hint, token, thing, ctx),
			clearKey: async ({ id }, ctx) => setRow(id, "", "", "", ctx),
			keyOf: async ({ id }, ctx) => {
				const found = (await self.tx((tx) => tx.get(rows, { id }), ctx)) as
					| { token?: string; thing?: string }
					| null
					| undefined;
				return { token: found?.token ?? "", thing: found?.thing ?? "" };
			},
		};
	});

	thingServer(host, GenuiPhotosKind, {
		implement: ({ thing, self }) => {
			const store = self.get(PhotosStore, {});
			const id = String(thing) as ThingId;
			/** The vault tokens that stay for this thing: those of every provider row still set, minus the one being written. */
			const keepFor = async (skip: string, added: string, ctx: Ctx<PiRoamPrincipal>) => {
				const tokens = added === "" ? [] : [added];
				for (const provider of [UNSPLASH, OPENVERSE]) {
					if (provider === skip) continue;
					const row = await store.keyOf({ id: provider }, ctx);
					if (row.token !== "" && row.thing === id) tokens.push(row.token);
				}
				await (await ctx.get(Secrets, {})).keepOnly({ thing: id, tokens }, ctx);
			};
			/** Puts one secret value in Pi's vault, returns its token (the bytes wiped after). */
			const vaultPut = async (text: string, ctx: Ctx<PiRoamPrincipal>): Promise<string> => {
				const secrets = await ctx.get(Secrets, {});
				const bytes = new TextEncoder().encode(text);
				try {
					return await secrets.put({ thing: id, value: bytes }, ctx);
				} finally {
					bytes.fill(0);
				}
			};
			return {
				unsplashKeySet: () => store.unsplashKeySet,
				unsplashKeyHint: () => store.unsplashHint,
				openverseKeySet: () => store.openverseKeySet,
				openverseKeyHint: () => store.openverseHint,
				/** Puts the trimmed key in Pi's vault and keeps its token and last 4 characters. */
				setUnsplashKey: async ({ key }, ctx: Ctx<PiRoamPrincipal>) => {
					const clean = key.trim();
					if (clean === "") throw invalid("args", "genui: the Unsplash access key is empty");
					const token = await vaultPut(clean, ctx);
					await store.setKey({ id: UNSPLASH, hint: clean.slice(-4), token, thing: id }, ctx);
					await keepFor(UNSPLASH, token, ctx);
					return null;
				},
				/** Forgets the key: its row is blanked and its vault value removed (other providers' kept). */
				removeUnsplashKey: async (_args, ctx: Ctx<PiRoamPrincipal>) => {
					await store.clearKey({ id: UNSPLASH }, ctx);
					await keepFor(UNSPLASH, "", ctx);
					return null;
				},
				/** Puts the Openverse app's client ID and secret in Pi's vault as one JSON value. */
				setOpenverseKey: async ({ id: clientId, secret }, ctx: Ctx<PiRoamPrincipal>) => {
					const cleanId = clientId.trim();
					const cleanSecret = secret.trim();
					if (cleanId === "" || cleanSecret === "")
						throw invalid("args", "genui: the Openverse client ID and secret are both needed");
					const token = await vaultPut(JSON.stringify({ id: cleanId, secret: cleanSecret }), ctx);
					await store.setKey({ id: OPENVERSE, hint: cleanId.slice(-4), token, thing: id }, ctx);
					await keepFor(OPENVERSE, token, ctx);
					return null;
				},
				/** Forgets the Openverse credentials: its row is blanked and its vault value removed. */
				removeOpenverseKey: async (_args, ctx: Ctx<PiRoamPrincipal>) => {
					await store.clearKey({ id: OPENVERSE }, ctx);
					await keepFor(OPENVERSE, "", ctx);
					return null;
				},
			};
		},
	});

	host.serve(
		PhotosSearch,
		(_params, principal, _admitted, self) => {
			if (principal.kind !== "worker") throw invalid("args", "genui: worker required");
			const connections = self.get(ManagedThingsList, {
				workspace: principal.session,
				kind: GenuiConnectionKind.name,
				from: "",
			});
			const unsplashConnections = self.get(ManagedThingsList, {
				workspace: principal.session,
				kind: UnsplashConnectionKind.name,
				from: "",
			});
			const openverseConnections = self.get(ManagedThingsList, {
				workspace: principal.session,
				kind: OpenverseSearchKind.name,
				from: "",
			});
			const tokenConnections = self.get(ManagedThingsList, {
				workspace: principal.session,
				kind: OpenverseTokenKind.name,
				from: "",
			});
			const store = self.get(PhotosStore, {});
			/** The vault text for one provider row, "" when none is set or the vault cannot be read here. */
			const secretFor = async (
				row: { token: string; thing: string },
				ctx: Ctx<PiRoamPrincipal>,
			): Promise<string> => {
				if (row.token === "" || row.thing === "") return "";
				try {
					const secrets = await ctx.get(Secrets, {});
					return await withSecret(
						secrets,
						{ thing: row.thing as ThingId, token: row.token },
						(bytes) => new TextDecoder().decode(bytes),
						ctx,
					);
				} catch (error) {
					if (ctx.abortSignal?.aborted) throw error;
					return "";
				}
			};
			const nearestConnection = async (
				list: typeof connections,
				provider: string,
				ctx: Ctx<PiRoamPrincipal>,
				optional = false,
			): Promise<ThingId | undefined> => {
				const listed = await list.list.watch(ctx);
				let rows: typeof listed.value.rows;
				try {
					rows = listed.value.rows.filter((row) => !row.hidden);
				} finally {
					await listed.stop();
				}
				const nearest = rows.at(-1);
				if (nearest === undefined) {
					if (optional) return undefined;
					throw invalid("args", `genui: no ${provider} connection`);
				}
				if (rows.filter((row) => row.level === nearest.level).length !== 1)
					throw invalid("args", `genui: ambiguous ${provider} connections`);
				return nearest.thing;
			};
			return {
				find: async ({ query: text, limit }, ctx) => {
					const wikimedia = await nearestConnection(connections, "Wikimedia", ctx);
					if (wikimedia === undefined) throw invalid("args", "genui: no Wikimedia connection");
					const openverse = await nearestConnection(openverseConnections, "Openverse search", ctx, true);
					let tokenConnection: ThingId | undefined;
					let credentials: { id: string; secret: string } | undefined;
					if (openverse !== undefined) {
						const row = await store.keyOf({ id: OPENVERSE }, ctx);
						if (row.token !== "") {
							tokenConnection = await nearestConnection(tokenConnections, "Openverse token", ctx);
							if (tokenConnection === undefined) throw invalid("args", "genui: no Openverse token connection");
							const saved = await secretFor(row, ctx);
							try {
								const value: unknown = JSON.parse(saved);
								if (
									typeof value !== "object" ||
									value === null ||
									!("id" in value) ||
									!("secret" in value) ||
									typeof value.id !== "string" ||
									typeof value.secret !== "string" ||
									value.id === "" ||
									value.secret === ""
								)
									throw new Error("invalid credentials");
								credentials = { id: value.id, secret: value.secret };
							} catch {
								throw invalid("args", "genui: Openverse credentials cannot be read");
							}
						}
						await checkOpenverseConnections(openverse, tokenConnection, ctx);
					}
					const unsplashRow = await store.keyOf({ id: UNSPLASH }, ctx);
					const unsplash = (await secretFor(unsplashRow, ctx)).trim();
					if ((unsplashRow.token !== "" || unsplashRow.thing !== "") && unsplash === "")
						throw invalid("args", "genui: Unsplash credential cannot be read");
					const unsplashConnection =
						unsplash === "" ? undefined : await nearestConnection(unsplashConnections, "Unsplash", ctx);
					if (unsplashConnection !== undefined) await checkUnsplashConnection(unsplashConnection, ctx);
					// Keep all selected policy judgements live until the whole search ends.
					const selected = [
						{ thing: wikimedia, kind: GenuiConnectionKind.name, url: WIKIMEDIA_URL },
						...(unsplashConnection === undefined
							? []
							: [{ thing: unsplashConnection, kind: UnsplashConnectionKind.name, url: UNSPLASH_URL }]),
						...(openverse === undefined
							? []
							: [{ thing: openverse, kind: OpenverseSearchKind.name, url: OPENVERSE_SEARCH_URL }]),
						...(tokenConnection === undefined
							? []
							: [{ thing: tokenConnection, kind: OpenverseTokenKind.name, url: OPENVERSE_TOKEN_URL }]),
					];
					const scopes = await Promise.all(
						selected.map(async ({ thing, kind, url }) => ({
							kind,
							runs: { kind: "url" as const, url },
							blocks: await ctx.get(ThingBlocks, { thing, kind }),
						})),
					);
					const work = new AbortController();
					let policyFailure: unknown;
					const checkSelected = () => {
						for (const { kind, runs, blocks } of scopes) {
							const block = runBlock(blocks.judged.value, runs);
							if (block !== undefined) {
								policyFailure ??= policyRefusal(kind, block);
								work.abort();
								throw policyFailure;
							}
						}
					};
					checkSelected();
					const policyWatch = withCancel(ctx);
					const watchers = scopes.map(({ kind, runs, blocks }) =>
						until(blocks.judged, (judged) => runBlock(judged, runs) !== undefined, policyWatch.context)
							.then((judged) => {
								const block = runBlock(judged, runs);
								if (block !== undefined) {
									policyFailure ??= policyRefusal(kind, block);
									work.abort();
								}
							})
							.catch((error: unknown) => {
								if (!policyWatch.context.abortSignal?.aborted) {
									policyFailure ??= error;
									work.abort();
								}
							}),
					);
					let wikimediaAnswer: unknown;
					let openverseAnswer: unknown;
					let unsplashAnswer: unknown;
					try {
						[wikimediaAnswer, openverseAnswer, unsplashAnswer] = await Promise.all([
							(async (): Promise<unknown> => {
								try {
									return JSON.parse(await fetchConnection(wikimedia, ctx, text, work.signal)) as unknown;
								} catch (error) {
									if (ctx.abortSignal?.aborted || work.signal.aborted) throw error;
									await checkConnection(wikimedia, ctx);
									if (ctx.abortSignal?.aborted || work.signal.aborted) throw error;
									return null;
								}
							})(),
							(async (): Promise<unknown> => {
								if (openverse === undefined) return null;
								try {
									const bearer =
										credentials === undefined || tokenConnection === undefined
											? ""
											: await openverseToken(tokenConnection, openverse, credentials, ctx, work.signal);
									checkSelected();
									work.signal.throwIfAborted();
									return await openverseSearch(openverse, tokenConnection, text, bearer, ctx, work.signal);
								} catch (error) {
									if (ctx.abortSignal?.aborted || work.signal.aborted) throw error;
									await checkOpenverseConnections(openverse, tokenConnection, ctx);
									if (ctx.abortSignal?.aborted || work.signal.aborted) throw error;
									return null;
								}
							})(),
							(async (): Promise<unknown> => {
								if (unsplashConnection === undefined) return null;
								try {
									return JSON.parse(
										await fetchUnsplashConnection(unsplashConnection, text, unsplash, ctx, work.signal),
									) as unknown;
								} catch (error) {
									if (ctx.abortSignal?.aborted || work.signal.aborted) throw error;
									await checkUnsplashConnection(unsplashConnection, ctx);
									if (ctx.abortSignal?.aborted || work.signal.aborted) throw error;
									return null;
								}
							})(),
						]);
						checkSelected();
						ctx.abortSignal?.throwIfAborted();
						if (policyFailure !== undefined) throw policyFailure;
						const photos = await searchPhotos(text, {
							limit,
							wikimediaAnswer,
							openverseAnswer,
							unsplashAnswer,
							unsplashKey: unsplash,
							signal: ctx.abortSignal,
						});
						checkSelected();
						ctx.abortSignal?.throwIfAborted();
						if (policyFailure !== undefined) throw policyFailure;
						return photos;
					} catch (error) {
						if (policyFailure !== undefined) throw policyFailure;
						checkSelected();
						throw error;
					} finally {
						work.abort();
						policyWatch.cancel();
						await Promise.all(watchers);
					}
				},
			};
		},
		{ admit: workerOnly },
	);
}

/** Admits a session's worker, nobody else: the photo search is the agents' tool. */
function workerOnly(_params: object, principal: PiRoamPrincipal) {
	return constant(principal.kind === "worker" ? allow({}) : deny("genui: the photo search is for a session's agents"));
}
