import {
	type Admission,
	type Admit,
	allow,
	type Context,
	type Ctx,
	constant,
	createLanguage,
	defineFacet,
	deny,
	LocaleChoice,
	NO_TIME,
	type PiRoamPrincipal,
	type SessionId,
	type ThingId,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { callerKey, callerOfPrincipal, givesTo, SessionAccess, thingServer } from "@earendil-works/pi-roam/v1/server";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { AgentConversation, AgentKind, ConversationChoice, ROOT_MAIN } from "@earendil-works/pi-roam/v1/sessions";
import { ProfilesKind, SessionAgentCatalog, SessionBindings, type SwitchProfile } from "./contract.ts";
import { messages, type Translate } from "./messages.ts";
import { profilesPlugin } from "./plugin.ts";
import { activity, modelChanged, sameProfile, switchPlan } from "./policy.ts";
import { defaultMain, defaultProfiles, type Profile, validateProfiles } from "./profile.ts";
import { BindingStore, Catalog, nextBinding, refuse, reject, serveStorage } from "./storage.ts";

function checked(profiles: Profile[]) {
	try {
		return validateProfiles(profiles);
	} catch (error) {
		if (error instanceof Error) reject(error.message);
		refuse("serverInvalid");
	}
}

const refused: Admission<never> = deny("agent-profiles: no access to these session bindings");
/** Usage counts only order the menu; cap them so a counter never grows without bound. */
const MAX_USAGE = 1_000_000_000;
const anyone: Admit<typeof SessionAgentCatalog, PiRoamPrincipal> = () => constant(allow({}));
const admit: Admit<typeof SessionBindings, PiRoamPrincipal> = ({ session }, principal, self) => {
	if (principal.kind !== "person" && !(principal.kind === "worker" && principal.session === session))
		return constant(refused);
	const { answer } = self.get(SessionAccess, { session, callerKey: callerKey(principal) });
	return self.derive([answer], ([access]) => {
		if (!access?.ticks.includes("read")) return refused;
		const edit = principal.kind === "person" && access.ticks.includes("configure");
		return allow({ agentThing: access.agentThing, granted: edit ? ["edit" as const] : [] });
	});
};

/** Override kinds have at most one thing per depth. Never fall back past a nearer inaccessible list. */
function nearest(given: ReturnType<typeof givesTo>["value"], tick: "read" | "use" | "edit") {
	let nearest: ThingId | undefined;
	let depth = Infinity;
	for (const [thing, answer] of Object.entries(given)) {
		if (answer.kind !== ProfilesKind.name || answer.depth >= depth) continue;
		depth = answer.depth;
		nearest = answer.ticks.includes(tick) ? (thing as ThingId) : undefined;
	}
	return nearest;
}

async function checkProfile(
	session: SessionId,
	profile: Profile,
	caller: ReturnType<typeof givesTo>,
	agents: ReturnType<typeof givesTo>,
	ctx: Ctx<PiRoamPrincipal>,
) {
	const thing = nearest(caller.value, "read");
	if (!thing || nearest(agents.value, "use") !== thing) refuse("serverAccess");
	const catalog = withTicks(await ctx.get(ProfilesKind.contract, { workspace: session, thing }), "read");
	const current = catalog?.profiles.value.find((row) => row.id === profile.id);
	if (!current?.enabled || !current.main || !sameProfile(current, profile)) refuse("serverProfileChanged");
}

/** Gate failures are plain strings, so they are rendered in the caller's language rather than English. */
async function readerFor(ctx: Ctx<PiRoamPrincipal>): Promise<Translate> {
	const pick = (await ctx.get(LocaleChoice, {})).pick.value;
	const language = pick
		? createLanguage(pick, { catalogs: new Map(), own: new Map(), locales: [] }, () => {})
		: undefined;
	return messages.reading(() => language);
}

function sameModel(a: ModelChoice | null, b: ModelChoice | null) {
	return a?.provider === b?.provider && a?.model === b?.model && a?.thinking === b?.thinking;
}

/** First binding must not start a worker before creation finishes. Active histories have a live feed. */
async function applyChange(
	session: SessionId,
	thing: ThingId,
	change: SwitchProfile,
	ctx: Ctx<PiRoamPrincipal>,
	t: Translate,
) {
	const { conversation, profile, model } = change;
	const agent = await ctx.get(AgentKind.contract, { workspace: session, thing });
	const [main, conversations, subagents] = await Promise.all([
		until(agent.main, (key) => key !== null, ctx),
		until(agent.conversations, (value) => value !== undefined, ctx),
		until(agent.subagents, (value) => value !== undefined, ctx),
	]);
	if (main !== conversation) refuse("serverMainOnly");
	const row = conversations.rows.find((item) => item.conversation === conversation);
	if (!row && conversation !== ROOT_MAIN) refuse("serverWait");
	const busy = row?.run.kind === "busy";
	if (busy) refuse("serverBusy");
	const status = row?.lastActivityAt
		? activity((await ctx.get(AgentConversation, { session, conversation })).view?.value, false, true, t)
		: { started: false };
	const plan = switchPlan(
		profile,
		{
			...status,
			running: subagents.rows.filter(
				(item) => item.run.kind === "busy" || (item.run.kind === "idle" && item.lastActivityAt === NO_TIME),
			).length,
		},
		t,
	);
	if (plan.kind === "blocked" || (plan.kind === "confirm" && !change.confirmFresh)) reject(plan.message);
	const configure = withTicks(agent, "configure");
	if (!configure) refuse("serverConfigure");
	// Creation already chose the model. An explicit null, in contrast, is a native reset.
	if (model === undefined) return;
	if (profile && modelChanged(profile, model)) refuse("serverMismatch");
	const choice = await ctx.get(ConversationChoice, { session, conversation });
	const original = choice.model.value;
	if (sameModel(model, original)) return;
	if (agent.main.value !== conversation) refuse("serverMainChanged");
	await configure.setModel({ conversation, model }, ctx);
	// Two stores: compensate on failure only while this session still shows the value we wrote.
	return async () => {
		if (
			choice.state.value.kind === "live" &&
			agent.main.value === conversation &&
			sameModel(choice.model.value, model)
		)
			await withTicks(agent, "configure")?.setModel({ conversation, model: original }, ctx);
	};
}

/** Serialize the native model change and our write across callers and facet reloads, not just the document commit. */
async function exclusive<T>(session: SessionId, ctx: Context, run: () => Promise<T>): Promise<T> {
	return await navigator.locks.request(
		`${profilesPlugin.id("switch")}:${session}`,
		ctx.abortSignal === undefined ? {} : { signal: ctx.abortSignal },
		run,
	);
}

export default defineFacet((host, facet) => {
	thingServer(host, ProfilesKind, {
		values: [Catalog],
		making: async ({ thing, input }, ctx) => {
			const profiles = checked(input.profiles ?? defaultProfiles);
			await Catalog.start(
				thing,
				{
					profiles,
					defaultId: defaultMain(profiles, input.defaultId)?.id ?? "",
					sortByUsage: false,
					usage: [],
				},
				ctx,
			);
		},
		implement: ({ thing, workspace, caller, self }) => {
			const catalog = Catalog.at(self, thing);
			// A worker may only write through the nearest list in effect, even when a nearer list is not live in its
			// holding (a loading/failed override must block the parent rather than fall back to it). Persons keep access
			// to any list they may edit, as in Settings.
			const workerAnswers = caller.kind === "agent" ? givesTo(self, workspace, caller) : undefined;
			const checkWorkerNearest = () => {
				if (
					workerAnswers !== undefined &&
					(nearest(workerAnswers.value, "use") !== thing || nearest(workerAnswers.value, "edit") !== thing)
				)
					refuse("serverAccess");
			};
			return {
				profiles: () => self.derive([catalog.value], ([state]) => state.profiles),
				defaultId: () => self.derive([catalog.value], ([state]) => state.defaultId),
				sortByUsage: () => self.derive([catalog.value], ([state]) => state.sortByUsage),
				usage: () => self.derive([catalog.value], ([state]) => state.usage),
				setProfiles: ({ profiles, expected, defaultId, expectedDefaultId }, ctx) => {
					checkWorkerNearest();
					const next = checked(profiles);
					return catalog.update((state) => {
						checkWorkerNearest();
						const current = state.profiles;
						if (expectedDefaultId !== undefined && expectedDefaultId !== state.defaultId)
							refuse("serverDefaultChanged");
						if (
							expected &&
							(current.length !== expected.length || expected.some((p, i) => !sameProfile(p, current[i]!)))
						)
							refuse("serverListChanged");
						return {
							...state,
							profiles: next,
							defaultId: defaultMain(next, defaultId ?? state.defaultId)?.id ?? "",
						};
					}, ctx);
				},
				setSortByUsage: ({ value }, ctx) => {
					checkWorkerNearest();
					return catalog.update((state) => ({ ...state, sortByUsage: value }), ctx);
				},
				recordUse: ({ id }, ctx) => {
					checkWorkerNearest();
					return catalog.update((state) => {
						if (!state.profiles.some((p) => p.id === id)) return state;
						const previous = state.usage.find((entry) => entry.id === id);
						const count = Math.min((previous?.count ?? 0) + 1, MAX_USAGE);
						const usage = previous
							? state.usage.map((entry) => (entry.id === id ? { id, count } : entry))
							: [...state.usage, { id, count }];
						return { ...state, usage };
					}, ctx);
				},
			};
		},
	});
	serveStorage(host);
	facet.contribute(SessionRemoved, async (session, ctx) => {
		await exclusive(session, ctx, async () => (await ctx.get(BindingStore, {})).clear({ session }, ctx));
	});
	host.serve(
		SessionBindings,
		({ session }, principal, { agentThing }, self) => {
			const store = self.get(BindingStore, {});
			const snapshot = store.snapshots.at(session);
			const caller = givesTo(self, session, callerOfPrincipal(principal));
			const agents = givesTo(self, session, { kind: "agent", session });
			return {
				bindings: self.derive([snapshot], ([value]) => value.bindings),
				switchProfile: (change, ctx) =>
					exclusive(session, ctx, async () => {
						const previous = snapshot.value.bindings.find((row) => row.conversation === change.conversation);
						const binding = nextBinding(previous, change);
						const thing = change.profile ? nearest(caller.value, "read") : undefined;
						if (change.profile) await checkProfile(session, change.profile, caller, agents, ctx);
						const rollback = await applyChange(session, agentThing, change, ctx, await readerFor(ctx));
						try {
							const written = await store.write({ session, binding }, ctx);
							// Counting usage is best effort: a read-only list or a concurrent edit never blocks a switch.
							if (thing && change.profile) {
								try {
									const catalog = withTicks(
										await ctx.get(ProfilesKind.contract, { workspace: session, thing }),
										"read",
									);
									await catalog?.recordUse?.({ id: change.profile.id }, ctx);
								} catch {
									// The binding is already saved; a missed count only changes the menu's order.
								}
							}
							return written;
						} catch (error) {
							if (rollback && !ctx.abortSignal?.aborted) {
								try {
									await rollback();
								} catch {
									refuse("serverRollback");
								}
							}
							throw error;
						}
					}),
			};
		},
		{ admit },
	);
	host.serve(
		SessionAgentCatalog,
		({ session }, _principal, _admitted, self) => ({
			thing: self.derive(
				[givesTo(self, session, { kind: "agent", session })],
				([answers]) => nearest(answers, "use") ?? null,
			),
		}),
		{ admit: anyone },
	);
});
