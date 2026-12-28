// The photos settings on the server: the provider keys' vault tokens in the plugin's own keys table (never the keys
// themselves: the row keeps only the token, the thing it is bound to and the key's last 4 characters), the settings
// kind's methods (writing keys into Pi's vault through Secrets) and the photo search the find_photos tool asks for:
// a remote the session's worker holds for one call. Wikimedia Commons needs no key; Openverse is asked anonymously
// and, with the app's optional client ID + secret saved, with its own bearer token (higher rate limits); Unsplash
// needs its Access Key.

import {
	allow,
	bool,
	type Ctx,
	constant,
	deny,
	type FacetHost,
	invalid,
	method,
	nul,
	obj,
	type PiRoamPrincipal,
	query,
	str,
	type ThingId,
} from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { GenuiPhotosKind, PhotosSearch } from "./contract.ts";
import { searchPhotos } from "./photos-net.ts";
import { genuiPlugin } from "./plugin.ts";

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
		(_params, _principal, _admitted, self) => {
			const store = self.get(PhotosStore, {});
			/** The vault text for one provider row, "" when none is set or the vault cannot be read here. */
			const secretFor = async (provider: string, ctx: Ctx<PiRoamPrincipal>): Promise<string> => {
				const row = await store.keyOf({ id: provider }, ctx);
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
					// A vault that can't be read on this Pi leaves the search with the keyless sources.
					return "";
				}
			};
			return {
				find: async ({ query: text, limit }, ctx) => {
					const unsplash = (await secretFor(UNSPLASH, ctx)).trim();
					let openverse: { id: string; secret: string } | undefined;
					const app = await secretFor(OPENVERSE, ctx);
					if (app !== "") {
						try {
							const parsed = JSON.parse(app) as { id?: unknown; secret?: unknown };
							if (
								typeof parsed.id === "string" &&
								typeof parsed.secret === "string" &&
								parsed.id !== "" &&
								parsed.secret !== ""
							) {
								openverse = { id: parsed.id, secret: parsed.secret };
							}
						} catch {
							openverse = undefined;
						}
					}
					return searchPhotos(text, {
						limit,
						unsplashKey: unsplash,
						openverseKey: openverse,
						signal: ctx.abortSignal,
					});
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
