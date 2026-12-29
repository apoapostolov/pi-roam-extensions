// The project kind on the server: its instructions, notes, files and pins, values the base stores and retires with the project; the
// "listed" mark and the Selection the sidebar shows.
// roam-test: keeps no state

import {
	type Admission,
	type Admit,
	allow,
	arr,
	bool,
	constant,
	defineFacet,
	deny,
	type EpochMs,
	type FacetHost,
	forbidden,
	int,
	invalid,
	type JsonValue,
	keyed,
	map,
	method,
	obj,
	oneOf,
	opt,
	type PiRoamPrincipal,
	SessionId,
	str,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey, type ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { callerKey, SessionAccess, serveMarks, serveSelections, thingServer } from "@earendil-works/pi-roam/v1/server";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import {
	FILES_KEPT,
	GOAL_MAX,
	Listed,
	MEMORY_MAX,
	MODEL_ROLES_KEPT,
	ModelRole,
	Notes,
	OUTPUTS_KEPT,
	Outputs,
	PINS_KEPT,
	Pin,
	Place,
	Plans,
	ProjectFile,
	ProjectKind,
	ProjectSessions,
	Projects,
	PULLS_KEPT,
	Pulls,
	Reports,
	RoleName,
	SessionItems,
	ThreadRoles,
	ThreadRolesMap,
	VIEWS_KEPT,
	View,
	Watch,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { projectsPlugin } from "./plugin.ts";
import { newsOf, told } from "./src/pull-requests/news.ts";
import { readPulls } from "./src/pull-requests/pulls.ts";
import { serveWatch } from "./src/pull-requests/watch.ts";
import { sameFile, samePin } from "./src/shared/items.ts";
import { Notice } from "./src/shared/notices.ts";
import { planned } from "./src/shared/plan.ts";
import { roleProblem } from "./src/shared/roles.ts";
import { serveSweep } from "./src/sweep.ts";

/** How many threads' notes a project keeps, the newest: a long project's old ones go. */
const NOTES_KEPT = 200;

const Goal = projectsPlugin.thingValue(ProjectKind, "goal", {
	version: 1,
	schema: str({ max: GOAL_MAX }),
	empty: "",
});

const StoredNotes = projectsPlugin.thingValue(ProjectKind, "notes", { version: 1, schema: Notes, empty: {} });

const StoredPlans = projectsPlugin.thingValue(ProjectKind, "plans", { version: 1, schema: Plans, empty: {} });

const StoredReports = projectsPlugin.thingValue(ProjectKind, "reports", { version: 1, schema: Reports, empty: {} });

const Files = projectsPlugin.thingValue(ProjectKind, "files", { version: 1, schema: arr(ProjectFile), empty: [] });

const Pins = projectsPlugin.thingValue(ProjectKind, "pins", { version: 1, schema: arr(Pin), empty: [] });

const StoredOutputs = projectsPlugin.thingValue(ProjectKind, "outputs", { version: 1, schema: Outputs, empty: {} });

const StoredPulls = projectsPlugin.thingValue(ProjectKind, "pulls", { version: 1, schema: Pulls, empty: {} });

const Memory = projectsPlugin.thingValue(ProjectKind, "memory", {
	version: 1,
	schema: str({ max: MEMORY_MAX }),
	empty: "",
});

const Reacts = projectsPlugin.thingValue(ProjectKind, "reacts", { version: 1, schema: bool(), empty: true });

const ClassifierRouting = projectsPlugin.thingValue(ProjectKind, "classifier-routing", {
	version: 1,
	schema: bool(),
	empty: false,
});

const Places = projectsPlugin.thingValue(ProjectKind, "places", { version: 1, schema: arr(Place), empty: [] });

const Views = projectsPlugin.thingValue(ProjectKind, "views", { version: 1, schema: arr(View), empty: [] });

/**
 * A stored roles value of an older version as the roles of version 2: every role as it was (version 1 roles carry only
 * name, description, model and default) and its delegation profile — playbook, tools, backup models — when it has
 * one. An entry that is no role at all is dropped.
 */
export function migrateRoles(old: JsonValue, from: number): ModelRole[] {
	if (from > 2 || !Array.isArray(old)) return [];
	const roles: ModelRole[] = [];
	for (const entry of old) {
		if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
		const role = entry as { readonly [key: string]: unknown };
		if (typeof role.name !== "string" || typeof role.description !== "string" || !isChoice(role.model)) continue;
		const prompt = typeof role.prompt === "string" && role.prompt.trim() !== "" ? { prompt: role.prompt } : {};
		const tools = Array.isArray(role.tools)
			? role.tools.filter((tool): tool is string => typeof tool === "string" && tool.trim() !== "")
			: [];
		const fallbacks = Array.isArray(role.fallbacks) ? role.fallbacks.filter(isChoice) : [];
		roles.push({
			name: role.name,
			description: role.description,
			model: role.model,
			...(role.default === true ? { default: true } : {}),
			...prompt,
			...(tools.length === 0 ? {} : { tools }),
			...(fallbacks.length === 0 ? {} : { fallbacks }),
		});
	}
	return roles.slice(-MODEL_ROLES_KEPT);
}

/** Whether `value` has a model choice's shape: a provider, a model and a thinking level, each text. */
function isChoice(value: unknown): value is ModelChoice {
	if (typeof value !== "object" || value === null) return false;
	const choice = value as { readonly [key: string]: unknown };
	return (
		typeof choice.provider === "string" && typeof choice.model === "string" && typeof choice.thinking === "string"
	);
}

/** The model roles a project keeps: version 2 adds each role's delegation profile (playbook, tools, backup models). */
const StoredRoles = projectsPlugin.thingValue(ProjectKind, "roles", {
	version: 2,
	schema: arr(ModelRole, { max: MODEL_ROLES_KEPT }),
	empty: [],
	migrate: migrateRoles,
});
const Noticed = projectsPlugin.thingValue(ProjectKind, "noticed", {
	version: 1,
	schema: arr(str({ max: 160 })),
	empty: [],
});
const Nudged = projectsPlugin.thingValue(ProjectKind, "nudged", {
	version: 1,
	schema: map(int<EpochMs>({ min: 0 })),
	empty: {},
});
const MaxThreads = projectsPlugin.thingValue(ProjectKind, "max-threads", {
	version: 1,
	schema: int({ min: 0, max: 50 }),
	empty: 0,
});
const Refusals = projectsPlugin.thingValue(ProjectKind, "refusals", {
	version: 1,
	schema: arr(obj({ name: str({ max: 200 }), at: int<EpochMs>({ min: 0 }), by: ConversationKey })),
	empty: [],
});
const Asked = projectsPlugin.thingValue(ProjectKind, "asked", {
	version: 1,
	schema: map(obj({ question: str({ max: 400 }), at: int<EpochMs>({ min: 0 }), request: opt(str({ max: 120 })) })),
	empty: {},
});
const Verified = projectsPlugin.thingValue(ProjectKind, "verified", {
	version: 1,
	schema: map(
		obj({
			verdict: oneOf("passed", "failed"),
			evidence: str({ min: 1, max: 400 }),
			by: str({ max: 200 }),
			at: int<EpochMs>({ min: 0 }),
		}),
	),
	empty: {},
});
const Knowledge = projectsPlugin.thingValue(ProjectKind, "knowledge", {
	version: 1,
	schema: arr(
		obj({
			id: str({ max: 8 }),
			kind: oneOf("decision", "fact", "requirement", "pitfall", "preference"),
			text: str({ min: 1, max: 600 }),
			by: str({ max: 200 }),
			from: ConversationKey,
			at: int<EpochMs>({ min: 0 }),
			evidence: opt(str({ max: 300 })),
		}),
	),
	empty: [],
});
const Notices = projectsPlugin.thingValue(ProjectKind, "notices", { version: 1, schema: arr(Notice), empty: [] });

const StoredWatch = projectsPlugin.thingValue(ProjectKind, "watch", { version: 1, schema: Watch, empty: {} });

/** How many opened pull requests a project watches, the newest. */
const WATCHED_KEPT = 200;

const MEMORY_FULL = `projects: the shared memory holds ${MEMORY_MAX} characters: shorten or drop what no longer matters first`;

const VIEWS_FULL = `projects: a project has at most ${VIEWS_KEPT} custom views: remove one first`;

/** How long a pull request's state holds before it is asked for again. */
const PULL_LASTS_MS = 60_000;

const ROLES_KEPT = 200;

/** The stored thread-role snapshot of one session. */
const ThreadRolesDoc = obj({ roles: ThreadRolesMap });

const ThreadRolesStore = projectsPlugin.document("thread-roles", {
	version: 1,
	schema: ThreadRolesDoc,
	keyed: true,
	persist: true,
	initial: () => ({ roles: {} }),
	checkpointWhen: () => true,
});

/** Server-private: a session owns its thread roles, keyed by its id. */
const ThreadRolesService = projectsPlugin.local("thread-roles-store", {
	version: 1,
	params: {},
	members: {
		snapshots: keyed(ThreadRolesDoc),
		write: method(obj({ session: SessionId, conversation: ConversationKey, role: opt(RoleName) })),
		prune: method(obj({ session: SessionId, names: arr(RoleName) })),
		clear: method(obj({ session: SessionId })),
	},
});

const threadRolesDenied: Admission<never> = deny("projects: no access to these thread roles");
const admitThreadRoles: Admit<typeof ThreadRoles, PiRoamPrincipal> = ({ session }, principal, self) => {
	if (principal.kind === "worker" && principal.session === session)
		return constant(allow({ granted: ["read", "write"] }));
	if (principal.kind !== "person") return constant(threadRolesDenied);
	const { answer } = self.get(SessionAccess, { session, callerKey: callerKey(principal) });
	return self.derive([answer], ([access]) =>
		access?.ticks.includes("read") ? allow({ granted: ["read"] }) : threadRolesDenied,
	);
};

function serveThreadRoles(host: FacetHost<PiRoamPrincipal>) {
	host.serve(ThreadRolesService, (_params, self) => {
		const snapshots = self.document(ThreadRolesStore);
		return {
			snapshots,
			write: ({ session, conversation, role }, ctx) =>
				self.tx(async (tx) => {
					const value = await tx.draft(snapshots, session);
					const next = { ...value.roles };
					if (role === undefined) delete next[conversation];
					else next[conversation] = role;
					const entries = Object.entries(next);
					value.roles = Object.fromEntries(entries.length <= ROLES_KEPT ? entries : entries.slice(-ROLES_KEPT));
					return null;
				}, ctx),
			prune: async ({ session, names }, ctx) => {
				const keep = new Set(names);
				await self.tx(async (tx) => {
					const value = await tx.draft(snapshots, session);
					value.roles = Object.fromEntries(Object.entries(value.roles).filter(([, role]) => keep.has(role)));
					return null;
				}, ctx);
				return null;
			},
			clear: async ({ session }, ctx) => {
				await snapshots.retire(session, ctx);
				return null;
			},
		};
	});
}

export default defineFacet((host, facet) => {
	serveMarks(host, [Listed]);
	serveSelections(host, [ProjectSessions, SessionItems, Projects]);
	serveWatch(host);
	serveSweep(host);
	serveThreadRoles(host);
	host.serve(
		ThreadRoles,
		({ session }, principal, _admitted, self) => {
			const store = self.get(ThreadRolesService, {});
			const snapshot = store.snapshots.at(session);
			return {
				roles: () => self.derive([snapshot], ([value]) => value?.roles ?? {}),
				setRole: async ({ conversation, role }, ctx) => {
					if (principal.kind !== "worker" || principal.session !== session)
						throw forbidden("projects: only this session's agents can set thread roles");
					await store.write({ session, conversation, role }, ctx);
					return null;
				},
			};
		},
		{ admit: admitThreadRoles },
	);
	facet.contribute(SessionRemoved, async (session, ctx) => {
		await (await ctx.get(ThreadRolesService, {})).clear({ session }, ctx);
	});
	thingServer(host, ProjectKind, {
		values: [
			Goal,
			StoredNotes,
			StoredPlans,
			StoredReports,
			Files,
			Pins,
			StoredOutputs,
			StoredPulls,
			Memory,
			Reacts,
			ClassifierRouting,
			StoredWatch,
			Places,
			Views,
			StoredRoles,
			Noticed,
			Nudged,
			MaxThreads,
			Refusals,
			Asked,
			Verified,
			Knowledge,
			Notices,
		],
		implement: ({ thing, workspace, self }) => {
			const goal = Goal.at(self, thing);
			const notes = StoredNotes.at(self, thing);
			const plans = StoredPlans.at(self, thing);
			const reports = StoredReports.at(self, thing);
			const files = Files.at(self, thing);
			const pins = Pins.at(self, thing);
			const outputs = StoredOutputs.at(self, thing);
			const pulls = StoredPulls.at(self, thing);
			const memory = Memory.at(self, thing);
			const reacts = Reacts.at(self, thing);
			const classifierRouting = ClassifierRouting.at(self, thing);
			const places = Places.at(self, thing);
			const views = Views.at(self, thing);
			const roles = StoredRoles.at(self, thing);
			const watch = StoredWatch.at(self, thing);
			const noticed = Noticed.at(self, thing);
			const nudged = Nudged.at(self, thing);
			const maxThreads = MaxThreads.at(self, thing);
			const refusals = Refusals.at(self, thing);
			const asked = Asked.at(self, thing);
			const verified = Verified.at(self, thing);
			const knowledge = Knowledge.at(self, thing);
			const notices = Notices.at(self, thing);
			/** Changes one thread's outputs. */
			const change = (
				conversation: string,
				to: (before: Outputs[string]) => Outputs[string],
				ctx: Parameters<typeof outputs.update>[1],
			) =>
				outputs.update((all) => {
					const next = to(all[conversation] ?? { files: [], pulls: [] });
					// The newest thread last, so the oldest go first.
					const { [conversation]: _, ...others } = all;
					return Object.fromEntries([...Object.entries(others), [conversation, next]].slice(-NOTES_KEPT));
				}, ctx);
			return {
				outputs: () => outputs.value,
				pulls: () => pulls.value,
				memory: () => memory.value,
				reacts: () => reacts.value,
				classifierRouting: () => classifierRouting.value,
				places: () => places.value,
				views: () => views.value,
				roles: () => roles.value,
				noticed: () => noticed.value,
				nudged: () => nudged.value,
				maxThreads: () => maxThreads.value,
				refusals: () => refusals.value,
				asked: () => asked.value,
				verified: () => verified.value,
				knowledge: () => knowledge.value,
				notices: () => notices.value,
				goal: () => goal.value,
				notes: () => notes.value,
				plans: () => plans.value,
				reports: () => reports.value,
				files: () => files.value,
				pins: () => pins.value,
				setGoal: async ({ goal: text }, ctx) => {
					await goal.update(() => text, ctx);
					return null;
				},
				setNote: async ({ conversation, line, status }, ctx) => {
					const at = Date.now() as EpochMs;
					await notes.update((before) => newest({ ...before, [conversation]: { line, at } }), ctx);
					await change(
						conversation,
						({ files, pulls }) => ({ files, pulls, ...(status === undefined ? {} : { status }) }),
						ctx,
					);
					return null;
				},
				setPlan: async ({ conversation, steps, done }, ctx) => {
					await plans.update((all) => {
						// The newest thread last, so the oldest go first.
						const { [conversation]: before, ...others } = all;
						const next = planned(before, steps, done);
						if (next === undefined) throw invalid("args", "projects: give `steps` before `done`");
						return Object.fromEntries([...Object.entries(others), [conversation, next]].slice(-NOTES_KEPT));
					}, ctx);
					return null;
				},
				setReport: async ({ conversation, kind, summary }, ctx) => {
					const at = Date.now() as EpochMs;
					await reports.update((all) => {
						// The newest thread last, so the oldest go first.
						const { [conversation]: _, ...others } = all;
						return Object.fromEntries(
							[...Object.entries(others), [conversation, { kind, summary, at }]].slice(-NOTES_KEPT),
						);
					}, ctx);
					return null;
				},
				addFiles: async ({ files: added, conversation }, ctx) => {
					await files.update((before) => {
						const kept = before.filter((file) => !added.some((one) => sameFile(file, one)));
						return [...kept, ...added].slice(-FILES_KEPT);
					}, ctx);
					if (conversation !== undefined)
						await change(
							conversation,
							(before) => ({
								...before,
								files: [
									...before.files.filter((file) => !added.some((one) => sameFile(file, one))),
									...added,
								].slice(-OUTPUTS_KEPT),
							}),
							ctx,
						);
					return null;
				},
				addPulls: async ({ conversation, pulls: added, opened }, ctx) => {
					await change(
						conversation,
						(before) => ({ ...before, pulls: [...new Set([...before.pulls, ...added])].slice(-PULLS_KEPT) }),
						ctx,
					);
					if (opened === true)
						await watch.update((before) => {
							const fresh = { conversation, failed: "", conflict: "", said: "", wakes: 0 };
							const all = Object.entries({ ...Object.fromEntries(added.map((url) => [url, fresh])), ...before });
							return Object.fromEntries(all.slice(-WATCHED_KEPT));
						}, ctx);
					return null;
				},
				remember: async ({ line }, ctx) => {
					await memory.update((before) => {
						const kept = before.trimEnd();
						const after = `${kept}${kept === "" ? "" : "\n"}- ${line.trim()}`;
						if (after.length > MEMORY_MAX) throw invalid("args", MEMORY_FULL);
						return after;
					}, ctx);
					return null;
				},
				editMemory: async ({ old, new: text }, ctx) => {
					await memory.update((before) => {
						if (before.split(old).length !== 2)
							throw invalid("args", "projects: `old` must occur exactly once in the memory");
						const after = before.replace(old, () => text);
						if (after.length > MEMORY_MAX) throw invalid("args", MEMORY_FULL);
						return after;
					}, ctx);
					return null;
				},
				setMemory: async ({ memory: text, was }, ctx) => {
					await memory.update((before) => {
						const after = before.startsWith(was) ? text + before.slice(was.length) : undefined;
						if (after === undefined || after.length > MEMORY_MAX)
							throw forbidden("projects: the memory changed meanwhile", {
								message: messages.message("memoryChanged"),
							});
						return after;
					}, ctx);
					return null;
				},
				setPlace: async ({ machine, place }, ctx) => {
					if (place !== undefined && place.machine !== machine)
						throw invalid("args", "projects: a place is of the machine it is set for");
					await places.update((before) => {
						const at = before.findIndex((one) => one.machine === machine);
						if (place === undefined) return before.filter((one) => one.machine !== machine);
						return at === -1 ? [...before, place] : before.with(at, place);
					}, ctx);
					return null;
				},
				setReacts: async ({ reacts: on }, ctx) => {
					await reacts.update(() => on, ctx);
					return null;
				},
				setClassifierRouting: async ({ classifierRouting: on }, ctx) => {
					await classifierRouting.update(() => on, ctx);
					return null;
				},
				pullNews: async (_args, ctx) => {
					if (!reacts.value.value) return [];
					const open = Object.entries(watch.value.value).filter(([url]) => {
						const state = pulls.value.value[url]?.is.state;
						return state !== "merged" && state !== "closed";
					});
					if (open.length === 0) return [];
					const now = await readPulls(open.map(([url]) => url));
					const at = Date.now() as EpochMs;
					const read = Object.fromEntries([...now].map(([url, { is }]) => [url, { is, at }]));
					await pulls.update((before) => ({ ...before, ...read }), ctx);
					return open.flatMap(([url, before]) => {
						const is = now.get(url);
						return is === undefined ? [] : newsOf(url, before, is);
					});
				},
				newsTold: async ({ news }, ctx) => {
					await watch.update((before) => {
						const watched = before[news.url];
						return watched === undefined ? before : { ...before, [news.url]: told(watched, news) };
					}, ctx);
					return null;
				},
				refreshPulls: async (_args, ctx) => {
					const now = Date.now() as EpochMs;
					const named = new Set(Object.values(outputs.value.value).flatMap((output) => output.pulls));
					const due = [...named].filter((url) => {
						const known = pulls.value.value[url];
						return known === undefined || (known.is.state !== "merged" && now - known.at >= PULL_LASTS_MS);
					});
					if (due.length === 0) return null;
					const read = [...(await readPulls(due))].map(([url, { is }]) => [url, { is, at: now }] as const);
					await pulls.update((before) => {
						const kept = Object.entries(before).filter(([url]) => named.has(url));
						return { ...Object.fromEntries(kept), ...Object.fromEntries(read) };
					}, ctx);
					return null;
				},
				removeFile: async ({ file }, ctx) => {
					await files.update((before) => before.filter((one) => !sameFile(one, file)), ctx);
					await outputs.update(
						(all) =>
							Object.fromEntries(
								Object.entries(all).map(([key, output]) => [
									key,
									{ ...output, files: output.files.filter((one) => !sameFile(one, file)) },
								]),
							),
						ctx,
					);
					await pins.update((before) => before.filter((pin) => !samePin(pin, { kind: "file", file })), ctx);
					return null;
				},
				setPin: async ({ pin, pinned }, ctx) => {
					await pins.update((before) => {
						const others = before.filter((one) => !samePin(one, pin));
						return pinned ? [...others, pin].slice(-PINS_KEPT) : others;
					}, ctx);
					return null;
				},
				addView: async (_args, ctx) => {
					const id = newViewId();
					await views.update((before) => added(before, { id }), ctx);
					return { view: id };
				},
				setView: async ({ view: id, name, artifact }, ctx) => {
					await views.update((before) => {
						const at = before.findIndex((one) => one.id === id);
						if (at === -1) throw invalid("args", "projects: that custom view was removed");
						const { name: hadName, artifact: hadArtifact } = before[at]!;
						const named = name === undefined ? hadName : name.trim();
						const shows = artifact ?? hadArtifact;
						return before.with(at, {
							id,
							...(named === undefined || named === "" ? {} : { name: named }),
							...(shows === undefined ? {} : { artifact: shows }),
						});
					}, ctx);
					return null;
				},
				removeView: async ({ view: id }, ctx) => {
					await views.update((before) => before.filter((one) => one.id !== id), ctx);
					return null;
				},
				setRoles: async ({ roles: given }, ctx) => {
					// Each role keeps its delegation profile: trimmed, and absent when it is empty.
					const normalised = given.map((role) => {
						const prompt = role.prompt?.trim() ?? "";
						const tools = (role.tools ?? []).map((tool) => tool.trim());
						const fallbacks = role.fallbacks ?? [];
						return {
							name: role.name.trim(),
							description: role.description.trim(),
							model: role.model,
							...(role.default === true ? { default: true } : {}),
							...(prompt === "" ? {} : { prompt }),
							...(tools.length === 0 ? {} : { tools }),
							...(fallbacks.length === 0 ? {} : { fallbacks: [...fallbacks] }),
						};
					});
					const problem = roleProblem(normalised);
					if (problem !== undefined) throw invalid("args", problem);
					await roles.update(() => normalised, ctx);
					// A role that was renamed or removed no longer names an active thread role.
					await (await ctx.get(ThreadRolesService, {})).prune(
						{ session: workspace as SessionId, names: normalised.map(({ name }) => name) },
						ctx,
					);
					return null;
				},
				showArtifact: async ({ artifact }, ctx) => {
					const id = newViewId();
					await views.update((before) => {
						if (before.some((one) => one.artifact?.thing === artifact.thing)) return before;
						const at = before.findIndex((one) => one.artifact === undefined);
						return at === -1 ? added(before, { id, artifact }) : before.with(at, { ...before[at]!, artifact });
					}, ctx);
					return null;
				},

				claimNotice: async ({ id }, ctx) => {
					let fresh = true;
					await noticed.update((before) => {
						if (before.includes(id)) {
							fresh = false;
							return before;
						}
						return [...before, id].slice(-200);
					}, ctx);
					return { fresh };
				},
				nudgeTold: async ({ conversation, at }, ctx) => {
					await nudged.update((before) => {
						const next = { ...before, [conversation]: at };
						const entries = Object.entries(next);
						if (entries.length <= 200) return next;
						return Object.fromEntries(entries.slice(-200));
					}, ctx);
					return null;
				},
				setThreadLimit: async ({ limit }, ctx) => {
					await maxThreads.update(() => limit, ctx);
					return null;
				},
				refuseThread: async ({ name, by }, ctx) => {
					const at = Date.now() as EpochMs;
					await refusals.update(
						(before) => [...before.filter((r) => r.name !== name), { name, at, by }].slice(-20),
						ctx,
					);
					return null;
				},
				clearRefusal: async ({ name }, ctx) => {
					await refusals.update((before) => before.filter((r) => r.name !== name), ctx);
					return null;
				},
				recordAsked: async ({ conversation, question, request }, ctx) => {
					const at = Date.now() as EpochMs;
					await asked.update(
						(before) => ({
							...before,
							[conversation]: { question, at, ...(request === undefined ? {} : { request }) },
						}),
						ctx,
					);
					return null;
				},
				questionSettled: async ({ conversation }, ctx) => {
					await asked.update((before) => {
						const { [conversation]: _, ...rest } = before;
						return rest;
					}, ctx);
					return null;
				},
				setVerified: async ({ conversation, verdict, evidence, by }, ctx) => {
					const at = Date.now() as EpochMs;
					await verified.update((before) => ({ ...before, [conversation]: { verdict, evidence, by, at } }), ctx);
					return null;
				},
				learn: async ({ kind, text, evidence, by, from }, ctx) => {
					const id = crypto.randomUUID().slice(0, 8);
					const at = Date.now() as EpochMs;
					await knowledge.update(
						(before) =>
							[...before, { id, kind, text, by, from, at, ...(evidence ? { evidence } : {}) }].slice(-100),
						ctx,
					);
					return { id };
				},
				unlearn: async ({ id }, ctx) => {
					await knowledge.update((before) => before.filter((e) => e.id !== id), ctx);
					return null;
				},
				notice: async ({ id, kind, conversation, text }, ctx) => {
					const at = Date.now() as EpochMs;
					await notices.update((before) => {
						if (before.some((n) => n.id === id)) return before;
						return [
							...before,
							{ id, kind, ...(conversation === undefined ? {} : { conversation }), text, at },
						].slice(-50);
					}, ctx);
					return null;
				},
			};
		},
	});
});

/** A new custom view's id. */
function newViewId(): string {
	return crypto.randomUUID().slice(0, 8);
}

/** `views` and one more, refused when there are `VIEWS_KEPT`. */
function added(views: readonly View[], view: View): View[] {
	if (views.length >= VIEWS_KEPT) throw invalid("args", VIEWS_FULL);
	return [...views, view];
}

/** `notes`, only the newest `NOTES_KEPT`. */
function newest(notes: Notes): Notes {
	const entries = Object.entries(notes);
	if (entries.length <= NOTES_KEPT) return notes;
	return Object.fromEntries(entries.sort(([, a], [, b]) => b.at - a.at).slice(0, NOTES_KEPT));
}
