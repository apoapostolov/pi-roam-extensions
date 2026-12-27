// The pool's server side: its row (the keys' labels and usage; never the key values), the check every ten minutes,
// choosing the key and rotating Pi's OpenCode Go model provider. The key values live in Pi's vault (Secrets), bound to
// the pool thing: a key's row keeps only the vault's opaque token, and the page never sees either.

import {
	arr,
	bool,
	type Ctx,
	EpochMs,
	epochNow,
	evolveTable,
	type FacetHost,
	int,
	json,
	method,
	nul,
	obj,
	oneOf,
	type PiRoamPrincipal,
	plugin,
	query,
	reportError,
	type Static,
	sleep,
	str,
	type Tx,
	union,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import { OneThing, ServerRuntime, thingAs } from "@earendil-works/pi-roam/v1/server";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { DEFAULT_THRESHOLD, KeyInfo, KeyUsage, PoolData, PoolId, PoolKind } from "./contract.ts";
import { opencodeGoAccountManagerPlugin } from "./plugin.ts";
import { bestKey, CHECK_INTERVAL_MS, fetchUsage, pickKey } from "./quota.ts";
import { applyKey } from "./rotate.ts";

/** A key's vault token: server-only, never in the state the page reads. */
const KeyToken = obj({ id: str(), token: str() });
type KeyToken = { id: string; token: string };

/** A key as version 1 stored it: no renewal day yet. Kept only so stored pools migrate (`migratePoolData`). */
const KeyInfoV1 = obj({
	id: str(),
	label: str(),
	hint: str(),
	addedAt: EpochMs,
	checkedAt: EpochMs,
	state: oneOf("ok", "error", "unknown"),
	error: str(),
	usage: union([KeyUsage, nul()]),
});

/** The pool's state as version 1 stored it. Kept only for the migration. */
const PoolDataV1 = obj({
	keys: arr(KeyInfoV1),
	active: str(),
	threshold: int(),
	checkedAt: EpochMs,
	rotatedAt: EpochMs,
	lastError: str(),
});

/** The pool table as this plugin's first release declared it: kept for the history the store replays. */
const RowsV1 = opencodeGoAccountManagerPlugin.table("pools", {
	version: 1,
	columns: {
		pool: PoolId,
		data: json(PoolDataV1, { version: 1 }),
		tokens: json(arr(KeyToken), { version: 1 }),
	},
	key: ["pool"],
});

/** A key as version 2 stored it: with its renewal day, before the account email. Kept for the migration. */
const KeyInfoV2 = obj({
	id: str(),
	label: str(),
	hint: str(),
	renewDay: int(),
	addedAt: EpochMs,
	checkedAt: EpochMs,
	state: oneOf("ok", "error", "unknown"),
	error: str(),
	usage: union([KeyUsage, nul()]),
});

/** The pool's state as version 2 stored it. Kept only for the migration. */
const PoolDataV2 = obj({
	keys: arr(KeyInfoV2),
	active: str(),
	threshold: int(),
	checkedAt: EpochMs,
	rotatedAt: EpochMs,
	lastError: str(),
});

/** Version 1's pool state with a renewal day (0: not set) on every key; pure, as `migrate` is. */
export function migratePoolData(old: Static<typeof PoolDataV1>): Static<typeof PoolDataV2> {
	return { ...old, keys: old.keys.map((key) => ({ ...key, renewDay: 0 })) };
}

/** Version 2's pool state with an account email (empty: none) on every key; pure, as `migrate` is. */
export function migratePoolDataV2(old: Static<typeof PoolDataV2>): PoolData {
	return { ...old, keys: old.keys.map((key) => ({ ...key, account: "" })) };
}

/** The pool table at version 2: a cell's keys carry a renewal day; a cell stored at version 1 migrates when read. */
const RowsV2 = evolveTable(RowsV1, (t) =>
	t.json(
		"data",
		json(PoolDataV2, {
			version: 2,
			migrate: (old) => migratePoolData(old as unknown as Static<typeof PoolDataV1>),
		}),
	),
);

/**
 * The pool's state and its vault tokens, one row per pool thing. Version 3: a cell's keys carry their account email,
 * and a cell stored at version 1 or 2 migrates when read.
 */
export const Rows = evolveTable(RowsV2, (t) =>
	t.json(
		"data",
		json(PoolData, {
			version: 3,
			migrate: (old, from) => {
				let value = old as unknown as Static<typeof PoolDataV2>;
				if (from < 2) value = migratePoolData(old as unknown as Static<typeof PoolDataV1>);
				return migratePoolDataV2(value);
			},
		}),
	),
);

/**
 * The old plugin name `apo.opencode-go-quota`, whose `pools` table is read once to carry an existing pool's settings
 * (keys, labels, renewal days, accounts and their vault secrets) over to this plugin's store.
 */
const legacyPlugin = plugin("apo.opencode-go-quota");

/** The pool table as the old name declared it: version 1, then its two migrations. */
const LegacyRowsV1 = legacyPlugin.table("pools", {
	version: 1,
	columns: {
		pool: PoolId,
		data: json(PoolDataV1, { version: 1 }),
		tokens: json(arr(KeyToken), { version: 1 }),
	},
	key: ["pool"],
});
const LegacyRowsV2 = evolveTable(LegacyRowsV1, (t) =>
	t.json(
		"data",
		json(PoolDataV2, {
			version: 2,
			migrate: (old) => migratePoolData(old as unknown as Static<typeof PoolDataV1>),
		}),
	),
);
const LegacyRows = evolveTable(LegacyRowsV2, (t) =>
	t.json(
		"data",
		json(PoolData, {
			version: 3,
			migrate: (old, from) => {
				let value = old as unknown as Static<typeof PoolDataV2>;
				if (from < 2) value = migratePoolData(old as unknown as Static<typeof PoolDataV1>);
				return migratePoolDataV2(value);
			},
		}),
	),
);

/** The old store's rows, read only: what was saved under `apo.opencode-go-quota` before the rename. */
const LegacyStore = legacyPlugin.local("store", {
	version: 3,
	params: {},
	members: {
		pools: arr(obj({ pool: PoolId, data: PoolData, tokens: arr(KeyToken) })),
	},
});

type Row = { readonly pool: PoolId; readonly data: PoolData; readonly tokens: KeyToken[] };

const ZERO = 0 as EpochMs;

/** What a pool is before its first key: no keys, no active key, the default threshold. */
const EMPTY: PoolData = {
	keys: [],
	active: "",
	threshold: DEFAULT_THRESHOLD,
	checkedAt: ZERO,
	rotatedAt: ZERO,
	lastError: "",
};

/** The pool's server object: the kind's methods call it, and the page's view follows its `pool`. */
export const PoolStore = opencodeGoAccountManagerPlugin.local("store", {
	version: 3,
	params: {},
	members: {
		/** The pool's state as the page reads it (no vault tokens). */
		pool: PoolData,
		/** The pool thing's id ("" before it is seeded). */
		poolId: str(),
		/** Adds a key whose value is already in Pi's vault at `token`. */
		addKey: method(obj({ pool: PoolId, label: str(), account: str(), hint: str(), token: str() }), KeyInfo),
		/** Removes key `id` and every secret of the pool no key uses. */
		removeKey: method(obj({ pool: PoolId, id: str() }), nul()),
		/** Renames key `id` and sets the email of its account (empty: none). */
		renameKey: method(obj({ pool: PoolId, id: str(), label: str(), account: str() }), nul()),
		/** Sets the renewal day (1–31) of key `id`; 0 clears it. */
		setRenewDay: method(obj({ pool: PoolId, id: str(), day: int() }), nul()),
		/** Sets the remaining-quota threshold (percent). */
		setThreshold: method(obj({ pool: PoolId, threshold: int() }), nul()),
		/** Checks every key's quota now; rotates to the best key when `force` or when the active key should give way. */
		check: method(obj({ pool: PoolId, force: bool() }), nul()),
		/** Checks in the background, under the server's own life: after a key was added or removed. */
		nudge: method(obj({ pool: PoolId }), nul()),
	},
});

/** Serves the pool's store, its check every ten minutes and the rotation of Pi's OpenCode Go model provider. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(LegacyStore, (_params, self) => {
		const rows = self.table(LegacyRows);
		const all = self.query(
			rows,
			query(LegacyRows).orderBy((row) => row.pool, "asc"),
			1,
		);
		return {
			pools: self.derive([all], ([items]) =>
				items.map((row) => ({ pool: row.pool, data: row.data, tokens: row.tokens })),
			),
		};
	});

	host.serve(PoolStore, (_params, self) => {
		const rows = self.table(Rows);
		const all = self.query(
			rows,
			query(Rows).orderBy((row) => row.pool, "asc"),
			1,
		);
		const pool = self.derive([all], ([items]) => items[0]?.data ?? EMPTY);
		const poolIdOf = self.derive([all], ([items]) => items[0]?.pool ?? ("" as PoolId));
		const providers = thingAs(self, ModelProvider);
		const runtime = self.registry(ServerRuntime);
		const legacy = self.get(LegacyStore, {});
		const seeded = self.get(OneThing, { kind: PoolKind.name });
		// The server's own context while the object is live: background checks run under it.
		const live = Promise.withResolvers<Ctx<PiRoamPrincipal>>();

		/**
		 * Carries a pool saved under the old plugin name (`apo.opencode-go-quota`) over to this store, once: its keys'
		 * rows are copied to the new pool thing and each key's vault secret is re-sealed for it; the old secrets go
		 * after the copy is saved. Does nothing when this store already has a pool or the old one has no rows.
		 */
		const carryOver = async (ctx: Ctx<PiRoamPrincipal>): Promise<void> => {
			const old = legacy.pools.value;
			// Only a pool with no keys of its own takes the old one's: a pool with keys is already in use.
			if (old.length === 0 || (all.value[0]?.data.keys.length ?? 0) > 0) return;
			// The seeded pool thing, once the things layer has made it.
			let target = seeded.thing.value;
			for (let tries = 0; tries < 150 && target === ""; tries += 1) {
				await sleep(100, ctx);
				target = seeded.thing.value;
			}
			const id = (all.value[0]?.pool ?? target) as PoolId;
			if (id === "") return;
			const secrets = await ctx.get(Secrets, {});
			for (const row of old) {
				if (row.data.keys.length === 0) continue;
				const tokens: KeyToken[] = [];
				for (const token of row.tokens) {
					const fresh = await withSecret(
						secrets,
						{ thing: row.pool, token: token.token },
						(bytes) => secrets.put({ thing: id, value: bytes }, ctx),
						ctx,
					);
					tokens.push({ id: token.id, token: fresh });
				}
				await self.tx((tx) => tx.put(rows, { pool: id, data: row.data, tokens }), ctx);
				// The old pool's secrets go once its copy is saved; a vault that refuses leaves them for a later start.
				await secrets.keepOnly({ thing: row.pool }, ctx).catch(() => undefined);
			}
		};

		const readRow = async (tx: Tx, id: PoolId): Promise<Row> => {
			const found = await tx.get(rows, { pool: id });
			return found ?? { pool: id, data: EMPTY, tokens: [] };
		};

		/** Writes the data fields given onto the row as stored now: the keys and tokens it has stay as they are. */
		const patchData = (id: PoolId, patch: Partial<PoolData>, ctx: Ctx<PiRoamPrincipal>): Promise<PoolData> =>
			self.tx(async (tx) => {
				const row = await readRow(tx, id);
				const data: PoolData = { ...row.data, ...patch };
				tx.put(rows, { ...row, data });
				return data;
			}, ctx);

		/** Gives the OpenCode Go model provider key `keyId` of pool `id`, as the caller `ctx` acts. */
		const rotateTo = async (id: PoolId, keyId: string, ctx: Ctx<PiRoamPrincipal>): Promise<boolean> => {
			const row = await self.tx((tx) => readRow(tx, id), ctx);
			const token = row.tokens.find((t) => t.id === keyId)?.token;
			if (token === undefined) return false;
			const secrets = await ctx.get(Secrets, {});
			let value = "";
			try {
				value = await withSecret(secrets, { thing: id, token }, (bytes) => new TextDecoder().decode(bytes), ctx);
			} catch {
				await patchData(id, { lastError: "A key could not be read from Pi's vault." }, ctx);
				return false;
			}
			const result = await applyKey(providers, runtime.value.host, value, ctx);
			value = "";
			if (!result.ok) {
				await patchData(id, { lastError: result.error }, ctx);
				return false;
			}
			await self.tx(async (tx) => {
				const current = await readRow(tx, id);
				// A key removed while the provider was signing in is not made active.
				if (!current.data.keys.some((key) => key.id === keyId)) return;
				const data: PoolData = { ...current.data, active: keyId, rotatedAt: epochNow(), lastError: "" };
				tx.put(rows, { ...current, data });
			}, ctx);
			return true;
		};

		/** Reads every key's quota from OpenCode Go, saves it and rotates the model provider when it should. */
		const checkPool = async (id: PoolId, force: boolean, ctx: Ctx<PiRoamPrincipal>): Promise<void> => {
			const row = await self.tx((tx) => readRow(tx, id), ctx);
			const secrets = await ctx.get(Secrets, {});
			const tokens = new Map(row.tokens.map((token) => [token.id, token.token]));
			const now = epochNow();
			const checked: KeyInfo[] = [];
			for (const key of row.data.keys) {
				const token = tokens.get(key.id);
				if (token === undefined) {
					checked.push({ ...key, state: "error", error: "Missing secret", checkedAt: now });
					continue;
				}
				let value = "";
				try {
					value = await withSecret(secrets, { thing: id, token }, (bytes) => new TextDecoder().decode(bytes), ctx);
				} catch {
					checked.push({ ...key, state: "error", error: "Unreadable secret", checkedAt: now });
					continue;
				}
				const outcome = await fetchUsage(value);
				value = "";
				checked.push(
					outcome.ok
						? { ...key, state: "ok", error: "", usage: outcome.usage, checkedAt: now }
						: { ...key, state: "error", error: outcome.error, checkedAt: now },
				);
			}
			// Merged onto the row as it is now: a key added, removed, renamed or given a renewal day while the requests
			// ran keeps that, and only the check's own answers (state, error, usage, checkedAt) are taken.
			const data = await self.tx(async (tx) => {
				const current = await readRow(tx, id);
				const fresh = new Map(checked.map((key) => [key.id, key]));
				const keys = current.data.keys.map((key) => {
					const answer = fresh.get(key.id);
					if (answer === undefined) return key;
					return {
						...key,
						state: answer.state,
						error: answer.error,
						usage: answer.usage,
						checkedAt: answer.checkedAt,
					};
				});
				const next: PoolData = { ...current.data, keys, checkedAt: now };
				tx.put(rows, { ...current, data: next });
				return next;
			}, ctx);
			if (force) {
				const target = bestKey(data.keys);
				if (target === undefined) await patchData(id, { lastError: "No key's quota is known yet." }, ctx);
				else await rotateTo(id, target, ctx);
				return;
			}
			const pick = pickKey(data.keys, data.active, data.threshold);
			if (pick !== undefined) await rotateTo(id, pick.id, ctx);
		};

		self.onLive(async (ctx) => {
			live.resolve(ctx);
			try {
				await carryOver(ctx).catch((error: unknown) => {
					if (ctx.abortSignal?.aborted) return;
					reportError("opencode-go-account-manager: carrying over the old pool failed", error, ctx);
				});
				for (;;) {
					const id = poolIdOf.value;
					if (id !== "")
						await checkPool(id, false, ctx).catch((error: unknown) => {
							if (ctx.abortSignal?.aborted) return;
							reportError("opencode-go-account-manager: its check failed", error, ctx);
						});
					await sleep(CHECK_INTERVAL_MS, ctx);
				}
			} catch {
				// The context ended (a reload or the server closing): the loop is over.
			}
		});

		return {
			pool,
			poolId: poolIdOf,
			addKey: ({ pool: id, label, account, hint, token }, ctx) =>
				self.tx(async (tx) => {
					const row = await readRow(tx, id);
					const entry: KeyInfo = {
						id: uuidv7() as KeyInfo["id"],
						label,
						account,
						hint,
						renewDay: 0,
						addedAt: epochNow(),
						checkedAt: ZERO,
						state: "unknown",
						error: "",
						usage: null,
					};
					tx.put(rows, {
						...row,
						data: { ...row.data, keys: [...row.data.keys, entry] },
						tokens: [...row.tokens, { id: entry.id, token }],
					});
					return entry;
				}, ctx),
			removeKey: async ({ pool: id, id: keyId }, ctx) => {
				let kept: KeyToken[] = [];
				await self.tx(async (tx) => {
					const row = await readRow(tx, id);
					kept = row.tokens.filter((token) => token.id !== keyId);
					const data: PoolData = {
						...row.data,
						keys: row.data.keys.filter((key) => key.id !== keyId),
						active: row.data.active === keyId ? "" : row.data.active,
					};
					tx.put(rows, { ...row, data, tokens: kept });
				}, ctx);
				// The removed key's value leaves Pi's vault too; any value no key uses goes with it. Safe to repeat.
				await (await ctx.get(Secrets, {})).keepOnly({ thing: id, tokens: kept.map((token) => token.token) }, ctx);
				return null;
			},
			renameKey: async ({ pool: id, id: keyId, label, account }, ctx) => {
				await self.tx(async (tx) => {
					const row = await readRow(tx, id);
					// Only the key's label and account email change; nothing else about the key is touched.
					const keys = row.data.keys.map((key) => (key.id === keyId ? { ...key, label, account } : key));
					tx.put(rows, { ...row, data: { ...row.data, keys } });
				}, ctx);
				return null;
			},
			setRenewDay: async ({ pool: id, id: keyId, day }, ctx) => {
				await self.tx(async (tx) => {
					const row = await readRow(tx, id);
					const keys = row.data.keys.map((key) => (key.id === keyId ? { ...key, renewDay: day } : key));
					tx.put(rows, { ...row, data: { ...row.data, keys } });
				}, ctx);
				return null;
			},
			setThreshold: async ({ pool: id, threshold }, ctx) => {
				await patchData(id, { threshold }, ctx);
				return null;
			},
			check: async ({ pool: id, force }, ctx) => {
				await checkPool(id, force, ctx);
				return null;
			},
			nudge: ({ pool: id }, _ctx) => {
				void live.promise.then((ctx) =>
					checkPool(id, false, ctx).catch((error: unknown) => {
						// The object ended while the check ran (a reload, the server closing): nothing to report.
						if (ctx.abortSignal?.aborted) return;
						reportError("opencode-go-account-manager: its check failed", error, ctx);
					}),
				);
				return Promise.resolve(null);
			},
		};
	});
}
