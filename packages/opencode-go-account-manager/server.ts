// The plugin on the server: the pool kind (its state, methods and ticks), the pool's store and its ten-minute check,
// and the live view the page holds for the title bar pill.

import { defineFacet, invalid } from "@earendil-works/pi-roam/v1";
import { admitOwner, thingServer } from "@earendil-works/pi-roam/v1/server";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { type KeyInfo, PoolKind, PoolView } from "./contract.ts";
import { PoolStore, serveStore } from "./store.ts";

export default defineFacet((host) => {
	serveStore(host);

	// The page's live view of the pool, for the owner: the title bar pill holds it.
	host.serve(
		PoolView,
		(_params, _principal, _admitted, object) => {
			const store = object.get(PoolStore, {});
			return {
				pool: object.derive([store.poolId], ([id]) => id),
				keys: object.derive([store.pool], ([data]) => data.keys),
				active: object.derive([store.pool], ([data]) => data.active),
				manualKey: object.derive([store.pool], ([data]) => data.manualKey),
				manualUntil: object.derive([store.pool], ([data]) => data.manualUntil),
				manualDays: object.derive([store.pool], ([data]) => data.manualDays),
				threshold: object.derive([store.pool], ([data]) => data.threshold),
				intervalMin: object.derive([store.pool], ([data]) => data.intervalMin),
				rollingBelow: object.derive([store.pool], ([data]) => data.rollingBelow),
				weeklyBelow: object.derive([store.pool], ([data]) => data.weeklyBelow),
				checkedAt: object.derive([store.pool], ([data]) => data.checkedAt),
				rotatedAt: object.derive([store.pool], ([data]) => data.rotatedAt),
				lastError: object.derive([store.pool], ([data]) => data.lastError),
			};
		},
		{ admit: admitOwner },
	);

	thingServer(host, PoolKind, {
		implement: ({ thing, self }) => {
			const store = self.get(PoolStore, {});
			return {
				keys: () => self.derive([store.pool], ([data]) => data.keys),
				active: () => self.derive([store.pool], ([data]) => data.active),
				manualKey: () => self.derive([store.pool], ([data]) => data.manualKey),
				manualUntil: () => self.derive([store.pool], ([data]) => data.manualUntil),
				manualDays: () => self.derive([store.pool], ([data]) => data.manualDays),
				threshold: () => self.derive([store.pool], ([data]) => data.threshold),
				intervalMin: () => self.derive([store.pool], ([data]) => data.intervalMin),
				rollingBelow: () => self.derive([store.pool], ([data]) => data.rollingBelow),
				weeklyBelow: () => self.derive([store.pool], ([data]) => data.weeklyBelow),
				checkedAt: () => self.derive([store.pool], ([data]) => data.checkedAt),
				rotatedAt: () => self.derive([store.pool], ([data]) => data.rotatedAt),
				lastError: () => self.derive([store.pool], ([data]) => data.lastError),
				/** Puts the trimmed key in Pi's vault, adds its row and checks its quota in the background. */
				addKey: async ({ label, key, account }, ctx) => {
					const clean = key.trim();
					const secrets = await ctx.get(Secrets, {});
					const bytes = new TextEncoder().encode(clean);
					let token: string;
					try {
						token = await secrets.put({ thing, value: bytes }, ctx);
					} finally {
						bytes.fill(0);
					}
					const service = await ctx.get(PoolStore, {});
					const entry: KeyInfo = await service.addKey(
						{ pool: thing, label: label.trim(), account: account.trim(), hint: clean.slice(-4), token },
						ctx,
					);
					await service.nudge({ pool: thing }, ctx);
					return entry;
				},
				removeKey: async ({ id }, ctx) => {
					const service = await ctx.get(PoolStore, {});
					await service.removeKey({ pool: thing, id }, ctx);
					await service.nudge({ pool: thing }, ctx);
					return null;
				},
				renameKey: async ({ id, label, account }, ctx) => {
					const clean = label.trim();
					if (clean === "") throw invalid("args", "A key's label can't be empty");
					const service = await ctx.get(PoolStore, {});
					await service.renameKey({ pool: thing, id, label: clean, account: account.trim() }, ctx);
					return null;
				},
				setRenewDay: async ({ id, day }, ctx) => {
					const service = await ctx.get(PoolStore, {});
					await service.setRenewDay({ pool: thing, id, day }, ctx);
					return null;
				},
				setThreshold: async ({ threshold }, ctx) => {
					const service = await ctx.get(PoolStore, {});
					await service.setThreshold({ pool: thing, threshold }, ctx);
					return null;
				},
				setIntervalMin: async ({ minutes }, ctx) => {
					const service = await ctx.get(PoolStore, {});
					await service.setIntervalMin({ pool: thing, minutes }, ctx);
					return null;
				},
				selectKey: async ({ id }, ctx) => {
					const service = await ctx.get(PoolStore, {});
					await service.selectKey({ pool: thing, id }, ctx);
					return null;
				},
				setManualDays: async ({ days }, ctx) => {
					const service = await ctx.get(PoolStore, {});
					await service.setManualDays({ pool: thing, days }, ctx);
					return null;
				},
				setRollingBelow: async ({ value }, ctx) => {
					const service = await ctx.get(PoolStore, {});
					await service.setRollingBelow({ pool: thing, value }, ctx);
					return null;
				},
				setWeeklyBelow: async ({ value }, ctx) => {
					const service = await ctx.get(PoolStore, {});
					await service.setWeeklyBelow({ pool: thing, value }, ctx);
					return null;
				},
				checkNow: async (ctx) => {
					const service = await ctx.get(PoolStore, {});
					await service.check({ pool: thing, force: false }, ctx);
					return null;
				},
				rotateNow: async (ctx) => {
					const service = await ctx.get(PoolStore, {});
					await service.check({ pool: thing, force: true }, ctx);
					return null;
				},
			};
		},
	});
});
