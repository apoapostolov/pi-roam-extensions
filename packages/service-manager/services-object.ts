// `Services { session, machine, folder }` on the server: a project's service file and its running services for a
// person (or an agent) present in the session who may use its machine there. The object holds no state of its own
// beyond the live view: the manager owns the runs, and this object subscribes to its changes while held.

import {
	type Admission,
	type Admit,
	allow,
	deny,
	type FacetHost,
	forbidden,
	type PiRoamPrincipal,
	type ThingId,
	ThingsList,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections } from "@earendil-works/pi-roam/v1/server/environments";
import { placeAccess } from "@earendil-works/pi-roam/v1/server/files";
import { ServiceArtifactsStore } from "./artifact-kind.ts";
import {
	type ServiceArtifactId,
	type ServiceArtifactRef,
	type ServiceArtifactState,
	type ServiceDetector,
	ServiceDetectors,
	ServiceKind,
	Services,
} from "./contract.ts";
import type { ManagerDeps, Project, ServiceManager } from "./manager.ts";
import { servicePlugin } from "./plugin.ts";

/** What `Services`' admission allows: Use (the machine's ticks there) or Read. */
type ServicesAdmitted = { readonly access: "use" | "read" };

/**
 * `Services`' admission: a person or session agent present in the session with Use or Read on the machine there
 * (`placeAccess`), live; anyone else is denied with the machine rule's words.
 */
const admitServices: Admit<typeof Services, PiRoamPrincipal> = ({ session, machine }, principal, self) => {
	const caller = callerOfPrincipal(principal);
	return self.derive(
		[placeAccess({ workspace: session, machine }, caller, self)],
		([access]): Admission<ServicesAdmitted> => {
			switch (access.kind) {
				case "use":
					return allow({ access: "use" });
				case "read":
					return allow({ access: "read" });
				case "none":
					return deny(access.denial.text, access.denial.message);
			}
		},
	);
};

/** Refuses a change of the services to a reader without Use. */
function needUse(access: "use" | "read"): void {
	if (access !== "use") throw forbidden("service: Use on the machine is needed to start, stop or register a service");
}

/** Serves `Services` on `host`: the panel's live view and its start, stop, restart, register and refresh calls. */
export function serveServices(host: FacetHost<PiRoamPrincipal>, manager: ServiceManager, nodeDir: string): void {
	host.serve(
		Services,
		(params, _principal, admitted, self) => {
			const { session, machine, folder } = params;
			const things = self.get(Things, {});
			const keep = self.registry(MachineConnections);
			const detectors = self.registry(ServiceDetectors);
			const deps: ManagerDeps = {
				things,
				keep: () => keep.value,
				detectors: () => detectors.value as readonly ServiceDetector[],
				nodeDir,
			};
			const project: Project = { session, machine, folder };
			const state = self.writable(manager.snapshot(machine, folder));
			const view = self.derive([state], ([value]) => value);
			const publish = () => state.set(manager.snapshot(machine, folder));
			self.open(
				async () => manager.subscribe(machine, folder, publish),
				(stop) => stop(),
			);
			const artifactsWrite = self.writable<ServiceArtifactRef[]>([]);
			const artifacts = self.derive([artifactsWrite], ([rows]) => rows);
			const artifactsStore = self.get(ServiceArtifactsStore, {});
			return {
				view,
				artifacts,
				sync: async (_args, ctx) => {
					await manager.refresh(deps, project, admitted.access === "use", ctx);
					const file = manager.fileOf(machine, folder);
					if (file.kind !== "ready") return null;
					const sessionWorkspace = session as unknown as WorkspaceId;
					// The session's service artifacts living there now, and what each stands for.
					const listRef = await ctx.get(ThingsList, {
						workspace: sessionWorkspace,
						kind: ServiceKind.name,
						from: "here",
					});
					let listed: readonly { readonly thing: ThingId; readonly name: string }[] = [];
					try {
						const watch = await listRef.list.watch(ctx);
						try {
							listed = watch.value.rows;
						} finally {
							await watch.stop();
						}
					} finally {
						listRef.release();
					}
					const existing = new Map<string, { readonly thing: ThingId; readonly row: ServiceArtifactState }>();
					const names = new Map<ThingId, string>();
					for (const row of listed) {
						names.set(row.thing, row.name);
						const stored = await artifactsStore.get({ artifact: row.thing as ServiceArtifactId }, ctx);
						if (stored !== null) existing.set(stored.service, { thing: row.thing, row: stored });
					}
					const wanted = new Set<string>();
					const byService = new Map<string, ThingId>();
					for (const service of file.services) {
						wanted.add(service.id);
						const name = (service.name ?? service.id).slice(0, 120);
						const have = existing.get(service.id);
						if (have === undefined) {
							const made = await makeThing(
								things,
								ServiceKind,
								{
									workspace: sessionWorkspace,
									name,
									input: { service: service.id, machine, folder },
									by: { kind: "plugin", plugin: servicePlugin.name },
								},
								ctx,
							);
							byService.set(service.id, made.thing);
							continue;
						}
						byService.set(service.id, have.thing);
						if (have.row.machine !== machine || have.row.folder !== folder) {
							await artifactsStore.put(
								{ artifact: have.thing as ServiceArtifactId, service: service.id, machine, folder },
								ctx,
							);
						}
						const current = names.get(have.thing);
						if (current !== undefined && current !== name) {
							await things.rename({ thing: have.thing, name }, ctx);
						}
					}
					for (const [service, have] of existing) {
						if (wanted.has(service)) continue;
						await things.remove({ thing: have.thing }, ctx);
					}
					const refs: ServiceArtifactRef[] = [];
					for (const service of file.services) {
						const thing = byService.get(service.id);
						if (thing !== undefined) refs.push({ service: service.id, thing });
					}
					artifactsWrite.set(refs);
					return null;
				},
				refresh: async (_args, ctx) => {
					await manager.refresh(deps, project, admitted.access === "use", ctx);
					return null;
				},
				register: async (_args, ctx) => {
					needUse(admitted.access);
					await manager.register(deps, project, ctx);
					return null;
				},
				start: async ({ id }, ctx) => {
					needUse(admitted.access);
					await manager.start(deps, project, id, ctx);
					return null;
				},
				stop: async ({ id }, ctx) => {
					needUse(admitted.access);
					await manager.stop(deps, project, id, ctx);
					return null;
				},
				restart: async ({ id }, ctx) => {
					needUse(admitted.access);
					await manager.restart(deps, project, id, ctx);
					return null;
				},
			};
		},
		{ admit: admitServices },
	);
}
