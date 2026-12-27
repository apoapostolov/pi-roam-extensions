// The photos settings on the server: the Unsplash access key's vault token in the plugin's own keys table (never the
// key itself: the row keeps only the token, the thing it is bound to and the key's last 4 characters), the settings
// kind's methods (writing the key into Pi's vault through Secrets) and the photo search the find_photos tool asks for:
// a remote the session's worker holds for one call.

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

/** The Unsplash key's row in the keys table. */
export const UNSPLASH = "unsplash";

/** One row per provider key (Unsplash today): its vault token, the thing the token is bound to, its last 4 characters. */
const Keys = genuiPlugin.table("keys", {
	version: 1,
	columns: { id: str(), hint: str(), token: str(), thing: str() },
	key: ["id"],
});

/** The photos settings' server object: the key row as the settings kind reads it, written by the kind's methods. */
export const PhotosStore = genuiPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		/** Whether an Unsplash key is set. */
		unsplashKeySet: bool(),
		/** The last 4 characters of the key ("" when none is set). */
		unsplashHint: str(),
		/** Writes the key's row: its vault token, the thing it is bound to and its last 4 characters. */
		setKey: method(obj({ hint: str(), token: str(), thing: str() }), nul()),
		/** Blanks the key's row (no key set). */
		clearKey: method(obj({}), nul()),
		/** The key's vault token and the thing it is bound to: both "" when no key is set. */
		keyOf: method(obj({}), obj({ token: str(), thing: str() })),
	},
});

/** Serves the photos settings kind (its key methods and the read state the page shows) and the photo search remote. */
export function servePhotos(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(PhotosStore, (_params, self) => {
		const rows = self.table(Keys);
		const all = self.query(
			rows,
			query(Keys).orderBy((row) => row.id, "asc"),
			1,
		);
		const row = self.derive([all], ([found]) => found[0]);
		return {
			unsplashKeySet: self.derive([row], ([found]) => found !== undefined && found.token !== ""),
			unsplashHint: self.derive([row], ([found]) => found?.hint ?? ""),
			setKey: async ({ hint, token, thing }, ctx) => {
				await self.tx(async (tx) => {
					tx.put(rows, { id: UNSPLASH, hint, token, thing });
				}, ctx);
				return null;
			},
			clearKey: async (_args, ctx) => {
				await self.tx(async (tx) => {
					tx.put(rows, { id: UNSPLASH, hint: "", token: "", thing: "" });
				}, ctx);
				return null;
			},
			keyOf: async (_args, ctx) => {
				const found = await self.tx((tx) => tx.get(rows, { id: UNSPLASH }), ctx);
				return { token: found?.token ?? "", thing: found?.thing ?? "" };
			},
		};
	});

	thingServer(host, GenuiPhotosKind, {
		implement: ({ thing, self }) => {
			const store = self.get(PhotosStore, {});
			const id = String(thing) as ThingId;
			return {
				unsplashKeySet: () => store.unsplashKeySet,
				unsplashKeyHint: () => store.unsplashHint,
				/** Puts the trimmed key in Pi's vault (the old value leaves it) and keeps its token and last 4 characters. */
				setUnsplashKey: async ({ key }, ctx: Ctx<PiRoamPrincipal>) => {
					const clean = key.trim();
					if (clean === "") throw invalid("args", "genui: the Unsplash access key is empty");
					const secrets = await ctx.get(Secrets, {});
					const bytes = new TextEncoder().encode(clean);
					let token: string;
					try {
						token = await secrets.put({ thing: id, value: bytes }, ctx);
					} finally {
						bytes.fill(0);
					}
					await store.setKey({ hint: clean.slice(-4), token, thing: id }, ctx);
					// Whatever the vault held for this thing before (an older key, a put a failure left behind) goes.
					await secrets.keepOnly({ thing: id, tokens: [token] }, ctx);
					return null;
				},
				/** Forgets the key: its row is blanked and its vault value removed. */
				removeUnsplashKey: async (_args, ctx: Ctx<PiRoamPrincipal>) => {
					await store.clearKey({}, ctx);
					await (await ctx.get(Secrets, {})).keepOnly({ thing: id, tokens: [] }, ctx);
					return null;
				},
			};
		},
	});

	host.serve(
		PhotosSearch,
		(_params, _principal, _admitted, self) => {
			const store = self.get(PhotosStore, {});
			return {
				find: async ({ query: text, limit }, ctx) => {
					const key = await store.keyOf({}, ctx);
					let unsplash = "";
					if (key.token !== "" && key.thing !== "") {
						try {
							const secrets = await ctx.get(Secrets, {});
							unsplash = await withSecret(
								secrets,
								{ thing: key.thing as ThingId, token: key.token },
								(bytes) => new TextDecoder().decode(bytes),
								ctx,
							);
						} catch {
							// A vault that can't be read on this Pi leaves the search with the keyless sources.
							unsplash = "";
						}
					}
					return searchPhotos(text, { limit, unsplashKey: unsplash, signal: ctx.abortSignal });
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
