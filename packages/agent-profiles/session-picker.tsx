import { NO_TIME, type SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation, ConversationChoice } from "@earendil-works/pi-roam/v1/sessions";
import { useAction, useHeld, useHost, useLinks, useMessages, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { firstOffered, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useNearestDefaults, useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { composerBinding } from "./composer-binding.ts";
import { SessionAgentCatalog, SessionBindings } from "./contract.ts";
import { messages, type Translate } from "./messages.ts";
import { ProfilePicker, useProfiles } from "./picker.tsx";
import { activity, sameProfile, switchPlan } from "./policy.ts";
import { applyModel, type Profile } from "./profile.ts";
import { RoleLabel } from "./role-label.tsx";
import { newSession } from "./start.tsx";
import { ThreadRoles } from "./thread-roles-contract.ts";

/** A refused parent catalog is the reason a session-only profile cannot be copied, not the fallback message. */
export function createBlocked(
	parent: { readonly loading: boolean; readonly failure: string | undefined; readonly profiles: readonly Profile[] },
	profile: Profile,
	t: Translate,
): string | undefined {
	if (parent.loading) return t("pickerNoParent");
	if (parent.failure) return parent.failure;
	if (!parent.profiles.some((p) => sameProfile(p, profile))) return t("pickerSessionOnly");
	return undefined;
}

export function SessionPicker({ session, conversation }: { session: SessionId; conversation: ConversationKey }) {
	return <BoundPicker key={`${session}/${conversation}`} conversation={conversation} session={session} />;
}

/** The project model role assigned to `conversation`, while Project Orchestrator is serving its thread roles. */
function useThreadRole(session: SessionId, conversation: ConversationKey): string | undefined {
	const hold = useHeld(ThreadRoles, { session }, ["roles"]);
	return hold.kind === "ready" ? hold.held.data.roles[conversation] : undefined;
}

function BoundPicker({ session, conversation }: { session: SessionId; conversation: ConversationKey }) {
	const { t } = useMessages(messages);
	const host = useHost();
	const links = useLinks();
	const workspace = useWorkspace(session, ["info"]);
	const parent = workspace.kind === "ready" ? workspace.held.data.info.parent : null;
	const nextPlace = parent ?? session;
	const defaults = useNearestDefaults(nextPlace);
	const parentProfiles = useProfiles(nextPlace);
	const nextOffered = useSessionModels(nextPlace, "new");
	const offered = useSessionModels(session, "own");
	const agent = useSessionAgent(session, ["main", "conversations", "subagents"]);
	const role = useThreadRole(session, conversation);
	const feed = useHeld(AgentConversation, { session, conversation }, ["view"]);
	const choice = useHeld(ConversationChoice, { session, conversation }, ["model"]);
	const sessions = useHeld(SessionBindings, { session }, ["bindings"]);
	const agentCatalog = useHeld(SessionAgentCatalog, { session }, ["thing"]);
	const offeredCatalog = useProfiles(session);
	const held = sessions.kind === "ready" ? sessions.held : undefined;
	const action = useAction(held?.can.edit);
	if (!held || agent.kind !== "ready" || choice.kind !== "ready") return null;
	const saved = held.data.bindings.find((item) => item.conversation === conversation);
	const display = composerBinding(saved?.profile, role, agent.held.data.main === conversation);
	if (display.kind === "role") return <RoleLabel name={display.name} />;
	if (display.kind === "none") return null;
	const value = display.value;
	const current = choice.held.data.model;
	const own = agent.held.data.conversations.rows.find((c) => c.conversation === conversation);
	const view = feed.kind === "ready" ? feed.held.data.view : null;
	const state = {
		...activity(view, own?.run.kind === "busy", !!own?.lastActivityAt, t),
		running: agent.held.data.subagents.rows.filter(
			(row) => row.run.kind === "busy" || (row.run.kind === "idle" && row.lastActivityAt === NO_TIME),
		).length,
	};
	const edit = held.can.edit;
	if (!edit) state.blocked = t("pickerNoPermission");
	else if (
		agentCatalog.kind === "ready" &&
		offeredCatalog.thing !== undefined &&
		agentCatalog.held.data.thing !== offeredCatalog.thing
	)
		state.blocked = t("pickerAgentProfilesLocked");
	const choose = async (profile: Profile | null) => {
		const plan = switchPlan(profile, state, t);
		if (!edit || plan.kind === "blocked") throw new Error(plan.message);
		const baseline = saved?.profile ? saved.baseline : current;
		const model = profile
			? applyModel(profile, current, offered.kind === "ready" ? offered.rows : undefined, t)
			: baseline;
		const outcome = await action.run((ctx) =>
			edit.switchProfile(
				{
					conversation,
					profile,
					baseline,
					model,
					revision: saved?.revision ?? 0,
					confirmFresh: plan.kind === "confirm",
				},
				ctx,
			),
		);
		if (outcome.kind !== "done") throw new Error(outcome.kind === "failed" ? outcome.error : t("pickerApplyingWait"));
	};
	const create = async (profile: Profile) => {
		if (!parent || defaults.kind !== "ready" || nextOffered.kind !== "ready" || parentProfiles.loading)
			throw new Error(t("pickerNoParent"));
		const blocked = createBlocked(parentProfiles, profile, t);
		if (blocked) throw new Error(blocked);
		const baseline = defaults.defaults?.model ?? firstOffered(nextOffered.rows);
		const model = applyModel(profile, baseline, nextOffered.rows, t);
		if (!model) throw new Error(t("pickerNoModel"));
		const outcome = await action.run((ctx) =>
			newSession({ host, workspace: parent, model, profile, baseline, keepPrivate: true }, ctx),
		);
		if (outcome.kind !== "done") throw new Error(outcome.kind === "failed" ? outcome.error : t("pickerCreatingWait"));
		links.open({ kind: "workspace", workspace: outcome.value });
	};
	return (
		<ProfilePicker
			workspace={session}
			value={value}
			model={current}
			onChange={choose}
			history={saved?.history}
			state={state}
			onNew={parent ? create : undefined}
		/>
	);
}
