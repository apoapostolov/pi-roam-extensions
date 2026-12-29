import {
	arr,
	epochNow,
	type FacetHost,
	invalid,
	keyed,
	method,
	obj,
	type PiRoamPrincipal,
	SessionId,
	type Static,
} from "@earendil-works/pi-roam/v1";
import type { CatalogData } from "./catalog-io.ts";
import { upgradeSeed } from "./catalog-v1.ts";
import { Binding, DefaultId, HISTORY_LIMIT, messages, Profiles, ProfilesKind, type SwitchProfile } from "./contract.ts";
import { profilesPlugin } from "./plugin.ts";
import { defaultProfiles } from "./profile.ts";

/**
 * Version 3 adds each profile's optional `fallbackModel`. Version 1 seeds upgrade field by field; version 2 values
 * already have the seed text and carry over unchanged.
 */
export function migrateCatalog(old: unknown, from: number): CatalogData {
	if (from === 1) {
		const { profiles, defaultId } = old as CatalogData;
		return { profiles: profiles.map(upgradeSeed), defaultId };
	}
	if (from === 2) {
		const { profiles, defaultId } = old as CatalogData;
		return { profiles, defaultId };
	}
	throw new Error(`Unsupported profile catalog version ${from}.`);
}

export const Catalog = profilesPlugin.thingValue(ProfilesKind, "catalog", {
	version: 3,
	migrate: migrateCatalog,
	schema: obj({ profiles: Profiles, defaultId: DefaultId }),
	empty: { profiles: defaultProfiles, defaultId: "" },
});

const Snapshot = obj({ bindings: arr(Binding) });
type SnapshotData = Static<typeof Snapshot>;
/**
 * Version 2 adds each binding profile's optional `fallbackModel`; version 1 snapshots carry over unchanged (the
 * field is optional).
 */
const Snapshots = profilesPlugin.document("snapshots", {
	version: 2,
	schema: Snapshot,
	keyed: true,
	persist: true,
	initial: () => ({ bindings: [] }),
	checkpointWhen: () => true,
	migrate: (old) => old as SnapshotData,
});

/** Server-private. A session owns its snapshots even if the source preset is edited, moved or removed. */
export const BindingStore = profilesPlugin.local("binding-store", {
	version: 1,
	params: {},
	members: {
		snapshots: keyed(Snapshot),
		write: method(obj({ session: SessionId, binding: Binding })),
		clear: method(obj({ session: SessionId })),
	},
});

export function reject(reason: string): never {
	throw invalid("args", reason, { message: messages.message("invalidInput", reason) });
}

type RefusalKey = Extract<Parameters<typeof messages>[0], `server${string}`>;
export function refuse(key: RefusalKey): never {
	throw invalid("args", messages.in(undefined)(key), { message: messages.message(key) });
}

function checkRevision(previous: Binding | undefined, expected: number) {
	if ((previous?.revision ?? 0) !== expected) refuse("serverBindingChanged");
}

/** Check before touching the native model. A null baseline is a real choice, not a missing one. */
export function nextBinding(previous: Binding | undefined, change: SwitchProfile): Binding {
	checkRevision(previous, change.revision);
	const { conversation, profile, revision } = change;
	const history = [...(previous?.history ?? []), { at: epochNow(), name: profile?.name ?? "No profile" }];
	return {
		conversation,
		profile,
		baseline: previous?.profile ? previous.baseline : change.baseline,
		revision: revision + 1,
		history: history.slice(-HISTORY_LIMIT),
	};
}

export function serveStorage(host: FacetHost<PiRoamPrincipal>) {
	host.serve(BindingStore, (_params, self) => {
		const snapshots = self.document(Snapshots);
		return {
			snapshots,
			write: ({ session, binding }, ctx) =>
				self.tx(async (tx) => {
					const { bindings } = await tx.draft(snapshots, session);
					const index = bindings.findIndex((row) => row.conversation === binding.conversation);
					checkRevision(bindings[index], binding.revision - 1);
					if (index < 0) bindings.push(binding);
					else bindings[index] = binding;
					return null;
				}, ctx),
			clear: async ({ session }, ctx) => {
				await snapshots.retire(session, ctx);
				return null;
			},
		};
	});
}
