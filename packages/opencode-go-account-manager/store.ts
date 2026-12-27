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
import { ServerRuntime, thingAs } from "@earendil-works/pi-roam/v1/server";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import {
	DEFAULT_INTERVAL_MIN,
	DEFAULT_MANUAL_DAYS,
	DEFAULT_ROLLING_BELOW,
	DEFAULT_THRESHOLD,
	DEFAULT_WEEKLY_BELOW,
	KeyInfo,
	KeyUsage,
	PoolData,
	PoolId,
} from "./contract.ts";
import { opencodeGoAccountManagerPlugin } from "./plugin.ts";
import { bestKey, fetchUsage, manualKeyOf, pickKey } from "./quota.ts";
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

/** A key as version 3 stored it: with its account email, before the pill's window thresholds. Kept for the migration. */
const KeyInfoV3 = obj({
	id: str(),
	label: str(),
	account: str(),
	hint: str(),
	renewDay: int(),
	addedAt: EpochMs,
	checkedAt: EpochMs,
	state: oneOf("ok", "error", "unknown"),
	error: str(),
	usage: union([KeyUsage, nul()]),
});

/** The pool's state as version 3 stored it. Kept only for the migration. */
const PoolDataV3 = obj({
	keys: arr(KeyInfoV3),
	active: str(),
	threshold: int(),
	checkedAt: EpochMs,
	rotatedAt: EpochMs,
	lastError: str(),
});

/** Version 2's pool state with an account email (empty: none) on every key; pure, as `migrate` is. */
export function migratePoolDataV2(old: Static<typeof PoolDataV2>): Static<typeof PoolDataV3> {
	return { ...old, keys: old.keys.map((key) => ({ ...key, account: "" })) };
}

/** The pool's state as version 4 stored it: with the pill's window thresholds, before the check interval. Kept for the migration. */
const PoolDataV4 = obj({
	keys: arr(KeyInfoV3),
	active: str(),
	threshold: int(),
	rollingBelow: int(),
	weeklyBelow: int(),
	checkedAt: EpochMs,
	rotatedAt: EpochMs,
	lastError: str(),
});

/** Version 3's pool state with the pill's default window thresholds; pure, as `migrate` is. */
export function migratePoolDataV3(old: Static<typeof PoolDataV3>): Static<typeof PoolDataV4> {
	return { ...old, rollingBelow: DEFAULT_ROLLING_BELOW, weeklyBelow: DEFAULT_WEEKLY_BELOW };
}

/** The pool's state as version 5 stored it: with the check interval, before the manual key choice. Kept for the migration. */
const PoolDataV5 = obj({
	keys: arr(KeyInfoV3),
	active: str(),
	threshold: int(),
	intervalMin: int(),
	rollingBelow: int(),
	weeklyBelow: int(),
	checkedAt: EpochMs,
	rotatedAt: EpochMs,
	lastError: str(),
});

/** Version 4's pool state with the default check interval; pure, as `migrate` is. */
export function migratePoolDataV4(old: Static<typeof PoolDataV4>): Static<typeof PoolDataV5> {
	return { ...old, intervalMin: DEFAULT_INTERVAL_MIN };
}

/** Version 5's pool state with no manual choice and the default hold; pure, as `migrate` is. */
export function migratePoolDataV5(old: Static<typeof PoolDataV5>): PoolData {
	return { ...old, manualKey: "", manualUntil: 0 as EpochMs, manualDays: DEFAULT_MANUAL_DAYS };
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

/** The pool table at version 3: a cell's keys carry their account email; older cells migrate when read. */
const RowsV3 = evolveTable(RowsV2, (t) =>
	t.json(
		"data",
		json(PoolDataV3, {
			version: 3,
			migrate: (old, from) => {
				let value = old as unknown as Static<typeof PoolDataV2>;
				if (from < 2) value = migratePoolData(old as unknown as Static<typeof PoolDataV1>);
				return migratePoolDataV2(value);
			},
		}),
	),
);

/** The pool table at version 4: a cell carries the pill's window thresholds; older cells migrate when read. */
const RowsV4 = evolveTable(RowsV3, (t) =>
	t.json(
		"data",
		json(PoolDataV4, {
			version: 4,
			migrate: (old, from) => {
				let value = old as unknown as Static<typeof PoolDataV2>;
				if (from < 2) value = migratePoolData(old as unknown as Static<typeof PoolDataV1>);
				return migratePoolDataV3(migratePoolDataV2(value));
			},
		}),
	),
);

/** The pool table at version 5: a cell carries the check interval; older cells migrate when read. */
const RowsV5 = evolveTable(RowsV4, (t) =>
	t.json(
		"data",
		json(PoolDataV5, {
			version: 5,
			migrate: (old, from) => {
				let value = old as unknown as Static<typeof PoolDataV2>;
				if (from < 2) value = migratePoolData(old as unknown as Static<typeof PoolDataV1>);
				const v4 =
					from >= 4 ? (old as unknown as Static<typeof PoolDataV4>) : migratePoolDataV3(migratePoolDataV2(value));
				return migratePoolDataV4(v4);
			},
		}),
	),
);

/**
 * The pool's state and its vault tokens, one row per pool thing. Version 6: a cell carries the manual key choice and
 * a cell stored at an older version migrates when read.
 */
export const Rows = evolveTable(RowsV5, (t) =>
	t.json(
		"data",
		json(PoolData, {
			version: 6,
			migrate: (old, from) => {
				if (from >= 5) return migratePoolDataV5(old as unknown as Static<typeof PoolDataV5>);
				let value = old as unknown as Static<typeof PoolDataV2>;
				if (from < 2) value = migratePoolData(old as unknown as Static<typeof PoolDataV1>);
				const v4 =
					from >= 4 ? (old as unknown as Static<typeof PoolDataV4>) : migratePoolDataV3(migratePoolDataV2(value));
				return migratePoolDataV5(migratePoolDataV4(v4));
			},
		}),
	),
);

type Row = { readonly pool: PoolId; readonly data: PoolData; readonly tokens: KeyToken[] };

const ZERO = 0 as EpochMs;

/** Milliseconds in a day: the manual choice's hold is counted in days. */
const DAY_MS = 86_400_000;

/** What a pool is before its first key: no keys, no active key, the default threshold. */
const EMPTY: PoolData = {
	keys: [],
	active: "",
	manualKey: "",
	manualUntil: ZERO,
	manualDays: DEFAULT_MANUAL_DAYS,
	threshold: DEFAULT_THRESHOLD,
	intervalMin: DEFAULT_INTERVAL_MIN,
	rollingBelow: DEFAULT_ROLLING_BELOW,
	weeklyBelow: DEFAULT_WEEKLY_BELOW,
	checkedAt: ZERO,
	rotatedAt: ZERO,
	lastError: "",
};

/** The pool's server object: the kind's methods call it, and the page's view follows its `pool`. */
export const PoolStore = opencodeGoAccountManagerPlugin.local("store", {
	version: 6,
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
		/** Sets how often the pool checks every key, in minutes. */
		setIntervalMin: method(obj({ pool: PoolId, minutes: int() }), nul()),
		/** Forces key `id` active and keeps it as the manual choice until the hold runs out. */
		selectKey: method(obj({ pool: PoolId, id: str() }), nul()),
		/** Sets how long a manual key choice holds, in days. */
		setManualDays: method(obj({ pool: PoolId, days: int() }), nul()),
		/** Sets when the pill shows the 5-hour window: 0 always, else only under this percent left. */
		setRollingBelow: method(obj({ pool: PoolId, value: int() }), nul()),
		/** Sets when the pill shows the week window: 0 always, else only under this percent left. */
		setWeeklyBelow: method(obj({ pool: PoolId, value: int() }), nul()),
		/** Checks every key's quota now; rotates to the best key when `force` or when the active key should give way. */
		check: method(obj({ pool: PoolId, force: bool() }), nul()),
		/** Checks in the background, under the server's own life: after a key was added or removed. */
		nudge: method(obj({ pool: PoolId }), nul()),
	},
});

/** Serves the pool's store, its check every ten minutes and the rotation of Pi's OpenCode Go model provider. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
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
		// The server's own context while the object is live: background checks run under it.
		const live = Promise.withResolvers<Ctx<PiRoamPrincipal>>();

		/**
		 * Waits the pool's check interval (minutes) before the next check, in short steps so a changed interval takes
		 * effect at once: a new value restarts the wait from its change.
		 */
		const waitInterval = async (ctx: Ctx<PiRoamPrincipal>): Promise<void> => {
			let minutes = pool.value.intervalMin;
			let due = Date.now() + minutes * 60_000;
			for (;;) {
				const left = due - Date.now();
				if (left <= 0) return;
				await sleep(Math.min(left, 20_000), ctx);
				const current = pool.value.intervalMin;
				if (current !== minutes) {
					minutes = current;
					due = Date.now() + minutes * 60_000;
				}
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
				// A manual choice whose hold ran out, or whose key is gone, ends with this check.
				const manualLapsed =
					current.data.manualKey !== "" &&
					(now >= current.data.manualUntil || !current.data.keys.some((key) => key.id === current.data.manualKey));
				const next: PoolData = {
					...current.data,
					keys,
					checkedAt: now,
					...(manualLapsed ? { manualKey: "", manualUntil: ZERO } : {}),
				};
				tx.put(rows, { ...current, data: next });
				return next;
			}, ctx);
			if (force) {
				const target = bestKey(data.keys, data.threshold, now);
				if (target === undefined) await patchData(id, { lastError: "No key's quota is known yet." }, ctx);
				else {
					// "Rotate to best" is an explicit choice of its own: a manual hold gives way to it.
					await patchData(id, { manualKey: "", manualUntil: ZERO }, ctx);
					await rotateTo(id, target, ctx);
				}
				return;
			}
			// A live manual choice keeps its key active, whatever the threshold and the candidate order say.
			const manual = manualKeyOf(data.keys, data.manualKey, data.manualUntil, now);
			if (manual !== undefined) {
				if (data.active !== manual.id) await rotateTo(id, manual.id, ctx);
				return;
			}
			// A manual choice that ended with this check hands the pool back to the rules: the best key by priority.
			if (row.data.manualKey !== "" && data.manualKey === "") {
				const target = bestKey(data.keys, data.threshold, now);
				if (target !== undefined && target !== data.active) await rotateTo(id, target, ctx);
				return;
			}
			const pick = pickKey(data.keys, data.active, data.threshold, now);
			if (pick !== undefined) await rotateTo(id, pick.id, ctx);
		};

		self.onLive(async (ctx) => {
			live.resolve(ctx);
			try {
				for (;;) {
					const id = poolIdOf.value;
					if (id !== "")
						await checkPool(id, false, ctx).catch((error: unknown) => {
							if (ctx.abortSignal?.aborted) return;
							reportError("opencode-go-account-manager: its check failed", error, ctx);
						});
					await waitInterval(ctx);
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
						manualKey: row.data.manualKey === keyId ? "" : row.data.manualKey,
						manualUntil: row.data.manualKey === keyId ? ZERO : row.data.manualUntil,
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
			setIntervalMin: async ({ pool: id, minutes }, ctx) => {
				await patchData(id, { intervalMin: minutes }, ctx);
				return null;
			},
			setManualDays: async ({ pool: id, days }, ctx) => {
				await patchData(id, { manualDays: days }, ctx);
				return null;
			},
			selectKey: async ({ pool: id, id: keyId }, ctx) => {
				const chosen = await self.tx(async (tx) => {
					const row = await readRow(tx, id);
					if (!row.data.keys.some((key) => key.id === keyId)) return false;
					const days = row.data.manualDays > 0 ? row.data.manualDays : DEFAULT_MANUAL_DAYS;
					const data: PoolData = {
						...row.data,
						manualKey: keyId,
						manualUntil: (epochNow() + days * DAY_MS) as EpochMs,
					};
					tx.put(rows, { ...row, data });
					return true;
				}, ctx);
				// The forced switch: the chosen key becomes active now (and again on the next check if Pi refuses yet).
				if (chosen) await rotateTo(id, keyId, ctx);
				return null;
			},
			setRollingBelow: async ({ pool: id, value }, ctx) => {
				await patchData(id, { rollingBelow: value }, ctx);
				return null;
			},
			setWeeklyBelow: async ({ pool: id, value }, ctx) => {
				await patchData(id, { weeklyBelow: value }, ctx);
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
