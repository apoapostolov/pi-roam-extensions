// The Service artifact kind on the server: one thing of `ServiceKind` per project service, living in a session. Its
// own table keeps which service of which project (machine and folder) each artifact stands for, written before the
// commit that makes the thing (`making`) and dropped when the thing goes (`deleted`). The artifacts are made by
// `Services.sync`, which reads the project's .pi-service.json; opening one (its browser view) starts its service.

import {
	eq,
	type FacetHost,
	FolderPath,
	method,
	nul,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { ServiceArtifactId, ServiceArtifactState, ServiceId, ServiceKind } from "./contract.ts";
import { servicePlugin } from "./plugin.ts";

/** One row per service artifact: the service and the project (machine, folder) it stands for. */
const ArtifactRows = servicePlugin.table("artifacts", {
	version: 1,
	// Columns carry plain strings: a branded schema's pattern is no column constraint.
	columns: {
		artifact: ServiceArtifactId,
		service: str(),
		machine: str(),
		folder: str(),
	},
	key: ["artifact"],
});

/** The service artifacts' store: a live row per artifact for the kind's state, and the writes `sync` and the kind make. */
export const ServiceArtifactsStore = servicePlugin.local("artifacts", {
	version: 1,
	params: {},
	members: {
		/** Each artifact's row by its thing id (`one`: the key, one row or none). */
		rows: queries(ServiceArtifactState, { one: obj({ artifact: ServiceArtifactId }) }),
		/** Artifact `artifact`'s row, or `null` when it has none. */
		get: method(obj({ artifact: ServiceArtifactId }), union([ServiceArtifactState, nul()])),
		/** Writes artifact `artifact`'s row (one for that thing, replaced when there is one). */
		put: method(
			obj({ artifact: ServiceArtifactId, service: ServiceId, machine: MachineId, folder: FolderPath }),
			nul(),
		),
		/** Removes artifact `artifact`'s row; safe to repeat. */
		remove: method(obj({ artifact: ServiceArtifactId }), nul()),
	},
});

/** Serves `ServiceArtifactsStore` and the `ServiceKind` thing on `host`. */
export function serveArtifacts(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(ServiceArtifactsStore, (_params, self) => {
		const rows = self.table(ArtifactRows);
		return {
			rows: self.queries(
				rows,
				{
					map: ({ service, machine, folder }) => ({ service, machine, folder }),
					reads: ["service", "machine", "folder"],
				},
				{
					one: ({ artifact }: { artifact: ServiceArtifactId }) =>
						query(ArtifactRows).where((row) => eq(row.artifact, artifact)),
				},
			),
			get: ({ artifact }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(rows, { artifact });
					return row === undefined ? null : { service: row.service, machine: row.machine, folder: row.folder };
				}, ctx),
			put: ({ artifact, service, machine, folder }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(rows, { artifact });
					if (row === undefined) tx.put(rows, { artifact, service, machine, folder });
					else tx.update(rows, { artifact }, { service, machine, folder });
					return null;
				}, ctx),
			remove: ({ artifact }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(rows, { artifact })) !== undefined) tx.delete(rows, { artifact });
					return null;
				}, ctx),
		};
	});
	thingServer(host, ServiceKind, {
		implement: ({ thing, self }) => {
			const store = self.get(ServiceArtifactsStore, {});
			const row = self.liveQuery(store.rows.one, { artifact: thing }, { first: 1 });
			return {
				service: () => self.derive([row], ([{ rows }]) => rows[0]?.service ?? ""),
				machine: () => self.derive([row], ([{ rows }]) => rows[0]?.machine ?? ""),
				folder: () => self.derive([row], ([{ rows }]) => rows[0]?.folder ?? ""),
			};
		},
		/** A new artifact's row, written before the commit that makes the thing. */
		making: async ({ thing, input }, ctx) => {
			await (await ctx.get(ServiceArtifactsStore, {})).put(
				{ artifact: thing, service: input.service, machine: input.machine, folder: input.folder },
				ctx,
			);
		},
		/** Its row goes with it; safe to repeat. */
		deleted: async (thing, ctx) => {
			await (await ctx.get(ServiceArtifactsStore, {})).remove({ artifact: thing }, ctx);
		},
	});
}
