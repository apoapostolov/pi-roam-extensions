// The plugin on the server: its tools kind's switches, the todo store, the two boards a session's agents and page hold
// (`TodoBoard`, the main conversation's list, and `TodoThreadBoard`, one per other conversation of the session, both
// admitted to whoever is present in the session, edited by its own agents and people at Participant or above), and the
// cleanup of a session's lists when the session is removed for good.

import {
	type Admission,
	type Admit,
	type AdmitSelf,
	allow,
	bool,
	type Ctx,
	constant,
	contribute,
	defineFacet,
	deny,
	type FolderPath,
	type Implementation,
	idOf,
	invalid,
	obj,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	type Self,
	type SessionId,
	ThingsList,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { type ConversationKey, MANAGE, switchesValue } from "@earendil-works/pi-roam/v1/harness";
import {
	callerOfPrincipal,
	givesTo,
	OneThing,
	ServerRuntime,
	Things,
	thingServer,
	WorkspaceKindOf,
} from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	TODO_MARKDOWN_FILE,
	TODO_SWITCHES,
	TodoBoard,
	type TodoItem,
	type TodoSettingsId,
	TodoSettingsKind,
	TodoThreadBoard,
	TodoToolsKind,
} from "./contract.ts";
import { renderTodoMarkdown } from "./markdown.ts";
import { todoPlugin } from "./plugin.ts";
import { serveStore, TodoStore } from "./store.ts";

/** A stored value of an older version as the switches: known names kept, unknown ones dropped. */
export function migrateSwitches(old: unknown): string[] {
	if (!Array.isArray(old)) return [];
	const known = new Set<string>([...TODO_SWITCHES, MANAGE]);
	const kept = old.filter((name): name is string => typeof name === "string" && known.has(name));
	return [...new Set(kept)];
}

/** The todo tools' switches, a value per thing: none off until written; version 2 adds the four new switches. */
const Switches = todoPlugin.thingValue(TodoToolsKind, "switches", {
	...switchesValue(TODO_SWITCHES),
	version: 2,
	migrate: migrateSwitches,
});

/** The general settings stored value: Row actions on by default, Markdown and Project Management off until written. */
export type TodoSettingsValue = { rowActions: boolean; markdown: boolean; projectManagement: boolean };

/** Version 3 adds rowActions: true to older stored settings values and keeps both older switches. */
export function migrateSettings(old: unknown): TodoSettingsValue {
	const record = typeof old === "object" && old !== null ? (old as Record<string, unknown>) : {};
	return {
		rowActions: record.rowActions !== false,
		markdown: record.markdown === true,
		projectManagement: record.projectManagement === true,
	};
}

const SettingsValues = todoPlugin.thingValue(TodoSettingsKind, "values", {
	version: 3,
	schema: obj({ rowActions: bool(), markdown: bool(), projectManagement: bool() }),
	empty: { rowActions: true, markdown: false, projectManagement: false },
	migrate: migrateSettings,
});

/** Where session `session` works: its agent thing's default location, or none. */
async function sessionLocation(
	session: SessionId,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<{ readonly machine: MachineId; readonly folder: FolderPath } | undefined> {
	const listed = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
	const watched = await listed.list.watch(ctx);
	const row = watched.value.rows.findLast((entry) => !entry.hidden);
	await watched.stop();
	if (row === undefined) return undefined;
	const thing = idOf(AgentKind, row);
	if (thing === undefined) return undefined;
	const agent = await ctx.get(AgentKind.contract, { workspace: session, thing });
	const at = (
		agent as unknown as {
			location?: { readonly value?: { machine: MachineId; folder: FolderPath } | null };
		}
	).location?.value;
	return at ?? undefined;
}

/** No tasks yet: what a board's `items` answers while its list has no row. */
const NO_ITEMS: TodoItem[] = [];

const EDIT = allow({ granted: ["edit"] });
const READ = allow({});
const NOT_HERE: Admission<never> = deny("todo: no todo list of yours there");

/**
 * Both boards' admission: the server and the session's own worker edit; a person present in the session reads it and
 * edits it at Participant or above (the session workspace's `request` tick); anyone else is denied alike. A thread's
 * list belongs to the session too: its agents (a subagent among them) edit it and people present read or edit it by
 * their role there.
 */
function admitInSession(session: SessionId, principal: PiRoamPrincipal, self: AdmitSelf) {
	if (principal.kind === "server") return constant(EDIT);
	const caller = callerOfPrincipal(principal);
	const kind = self.get(WorkspaceKindOf, { workspace: session }).kind;
	return self.derive([kind, givesTo(self, session, caller)], ([of, answers]) => {
		if (of !== SessionWorkspace.name || !Object.hasOwn(answers, session)) return NOT_HERE;
		const answer = answers[session]!;
		// A session's own agents are Editor there (the place's Rename tick); people edit at Participant (`request`).
		const edits = caller.kind === "agent" ? answer.ticks.includes("rename") : answer.ticks.includes("request");
		return edits ? EDIT : READ;
	});
}

/** What a board serves: `TodoBoard`'s methods, which both boards declare alike. */
type BoardImplementation = Implementation<typeof TodoBoard, Ctx<PiRoamPrincipal>>;

/** What `serveBoard` serves, for `TodoBoard` (`conversation` none) or `TodoThreadBoard` (that conversation's list). */
function serveBoard(
	self: Self<PiRoamPrincipal>,
	session: SessionId,
	conversation: ConversationKey | undefined,
): BoardImplementation {
	const store = self.get(TodoStore, {});
	const things = self.get(Things, {});
	const connections = self.registry(MachineConnections);
	const runtime = self.registry(ServerRuntime);
	/** Which list every store call names: the session's own, or this board's conversation. */
	const where = conversation === undefined ? { session } : { session, conversation };
	const rows =
		conversation === undefined
			? self.liveQuery(store.lists.ofSession, { session }, { first: 1 })
			: self.liveQuery(store.threads.ofConversation, { session, conversation }, { first: 1 });
	/** Reads the seeded general settings as the server: Markdown and Project Management both off until written. */
	const readSettings = (ctx: Ctx<PiRoamPrincipal>): Promise<TodoSettingsValue> =>
		runtime.value.host.root(async (root) => {
			const one = await root.get(OneThing, { kind: TodoSettingsKind.name });
			const thing = one.thing.value;
			if (thing === "") return { rowActions: true, markdown: false, projectManagement: false };
			const settings = await root.get(TodoSettingsKind.contract, {
				workspace: PI_WORKSPACE,
				thing,
			});
			const value = settings as unknown as {
				rowActions?: { readonly value?: unknown };
				markdown?: { readonly value?: unknown };
				projectManagement?: { readonly value?: unknown };
			};
			return {
				rowActions: value.rowActions?.value !== false,
				markdown: value.markdown?.value === true,
				projectManagement: value.projectManagement?.value === true,
			};
		}, ctx);
	const hasCreateTags = (args: { readonly tags?: unknown; readonly tasks?: readonly { readonly tags?: unknown }[] }) =>
		args.tags !== undefined || (args.tasks ?? []).some((task) => task.tags !== undefined);
	const needProjectManagement = (settings: TodoSettingsValue) => {
		if (!settings.projectManagement) {
			throw invalid("args", "todo: tags require Project Management on in Todo Settings");
		}
	};
	/** After a change to the session's own list, writes TODO.md in the session's working folder when Markdown is on. */
	const syncMarkdown = async (ctx: Ctx<PiRoamPrincipal>, settings: TodoSettingsValue): Promise<void> => {
		// Only the session's own list hands off to the file: a subagent conversation's list never overwrites it.
		if (conversation !== undefined || !settings.markdown) return;
		await runtime.value.host.root(async (root) => {
			const location = await sessionLocation(session, root);
			if (location === undefined) return;
			const host = await reachMachine(things, connections.value, session, location.machine, root);
			if (host === undefined) return;
			const { tasks } = await store.list({ session }, root);
			const path = await host.env.joinPath([location.folder, TODO_MARKDOWN_FILE], root);
			if (!path.ok) {
				throw invalid("args", `todo: could not resolve ${TODO_MARKDOWN_FILE}: ${path.error.message}`);
			}
			const written = await host.env.writeFile(
				path.value,
				renderTodoMarkdown(tasks, settings.projectManagement),
				root,
			);
			if (!written.ok) {
				throw invalid("args", `todo: could not write ${TODO_MARKDOWN_FILE}: ${written.error.message}`);
			}
		}, ctx);
	};
	return {
		items: self.derive([rows], ([{ rows: found }]) => found[0]?.items ?? NO_ITEMS),
		create: async (args, ctx) => {
			const settings = await readSettings(ctx);
			if (hasCreateTags(args)) needProjectManagement(settings);
			const result = await store.create({ ...where, ...args }, ctx);
			await syncMarkdown(ctx, settings);
			return result;
		},
		update: async (args, ctx) => {
			const settings = await readSettings(ctx);
			if (args.tags !== undefined) needProjectManagement(settings);
			const result = await store.update({ ...where, ...args }, ctx);
			await syncMarkdown(ctx, settings);
			return result;
		},
		remove: async (args, ctx) => {
			const settings = await readSettings(ctx);
			const result = await store.remove({ ...where, ...args }, ctx);
			await syncMarkdown(ctx, settings);
			return result;
		},
		clear: async (_args, ctx) => {
			const settings = await readSettings(ctx);
			const result = await store.clear(where, ctx);
			await syncMarkdown(ctx, settings);
			return result;
		},
		list: (args, ctx) => store.list({ ...where, ...args }, ctx),
		get: (args, ctx) => store.get({ ...where, ...args }, ctx),
		reorder: async (args, ctx) => {
			const settings = await readSettings(ctx);
			const result = await store.reorder({ ...where, ...args }, ctx);
			await syncMarkdown(ctx, settings);
			return result;
		},
		bulk: async (args, ctx) => {
			const settings = await readSettings(ctx);
			const result = await store.bulk({ ...where, ...args }, ctx);
			await syncMarkdown(ctx, settings);
			return result;
		},
		cleanup: async (args, ctx) => {
			const settings = await readSettings(ctx);
			const result = await store.cleanup({ ...where, ...args }, ctx);
			await syncMarkdown(ctx, settings);
			return result;
		},
		next: (_args, ctx) => store.next(where, ctx),
	};
}

/** `TodoBoard`'s admission: the one every board of the session's lists has. */
const admitAtSession: Admit<typeof TodoBoard, PiRoamPrincipal> = ({ session }, principal, self) =>
	admitInSession(session, principal, self);

/** `TodoThreadBoard`'s admission: the same as `TodoBoard`'s, for the session and its conversation's list. */
const admitAtThread: Admit<typeof TodoThreadBoard, PiRoamPrincipal> = ({ session }, principal, self) =>
	admitInSession(session, principal, self);

export default defineFacet((host) => {
	serveToolSwitches(host, TodoToolsKind, TODO_SWITCHES, Switches);
	thingServer(host, TodoSettingsKind, {
		values: [SettingsValues],
		implement: ({ thing, self }) => {
			const settings = SettingsValues.at(self, thing as TodoSettingsId);
			return {
				rowActions: () => self.derive([settings.value], ([{ rowActions }]) => rowActions),
				markdown: () => self.derive([settings.value], ([{ markdown }]) => markdown),
				projectManagement: () => self.derive([settings.value], ([{ projectManagement }]) => projectManagement),
				setRowActions: async ({ enabled }, ctx) => {
					let written = enabled;
					await settings.update((current) => {
						current.rowActions = enabled;
						written = current.rowActions;
						return current;
					}, ctx);
					return written;
				},
				setMarkdown: async ({ enabled }, ctx) => {
					let written = enabled;
					await settings.update((current) => {
						current.markdown = enabled;
						written = current.markdown;
						return current;
					}, ctx);
					return written;
				},
				setProjectManagement: async ({ enabled }, ctx) => {
					let written = enabled;
					await settings.update((current) => {
						current.projectManagement = enabled;
						written = current.projectManagement;
						return current;
					}, ctx);
					return written;
				},
			};
		},
		making: async ({ thing, input }, ctx) => {
			await SettingsValues.start(
				thing,
				{
					rowActions: input.rowActions ?? true,
					markdown: input.markdown ?? false,
					projectManagement: input.projectManagement ?? false,
				},
				ctx,
			);
		},
	});
	serveStore(host);
	host.serve(TodoBoard, ({ session }, _principal, _admitted, self) => serveBoard(self, session, undefined), {
		admit: admitAtSession,
	});
	host.serve(
		TodoThreadBoard,
		({ session, conversation }, _principal, _admitted, self) => serveBoard(self, session, conversation),
		{ admit: admitAtThread },
	);
	// A session removed for good takes its own list and every conversation's list; safe to repeat.
	contribute(host, todoPlugin.id("forget"), (own) => {
		const store = own.get(TodoStore, {});
		own.contribute(SessionRemoved, async (session: SessionId, ctx) => {
			await store.forget({ session }, ctx);
		});
	});
});
