// The project kind (`apo.project-orchestrator.project`): one lives in a session and makes that session a project's orchestrator.
// It holds the instructions a person writes (`goal`, their name in 0.1.0), a one-line note per thread, the files added
// to the project from anywhere on a machine, and what is pinned. Threads are the session's subagents, so nothing
// about them but the note is kept here: running, failed and resolved (archived) are the sessions plugin's.
// Data only: every facet imports it.

import {
	arr,
	bool,
	type EpochMs,
	editor,
	type IdOf,
	int,
	lit,
	map,
	marked,
	method,
	nul,
	obj,
	oneOf,
	opt,
	PersonId,
	participant,
	Server,
	SessionId,
	type Static,
	str,
	ThingId,
	union,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { FilePath } from "@earendil-works/pi-roam/v1/files";
import { ConversationKey, InputAuthor, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { messages } from "./messages.ts";
import { projectsPlugin } from "./plugin.ts";
import {
	ADMISSION_DISPATCH_ID_MAX,
	ADMISSION_ID_MAX,
	ADMISSION_REASON_MAX,
	AdmissionSnapshot,
	Admissions,
	AdmitResult,
	AdmitSpawnArgs,
	AttachResult,
	CancelResult,
	ClaimStartResult,
	FailResult,
	PromoteResult,
	ReconcileResult,
	ReleaseResult,
} from "./src/shared/admission.ts";
import {
	IntercomAckArgs,
	IntercomBindResult,
	IntercomClaimDeliveryArgs,
	IntercomDueArgs,
	IntercomFailArgs,
	IntercomMessage,
	IntercomRetryArgs,
	IntercomRetryResult,
	IntercomSendArgs,
	IntercomSendResult,
	IntercomStatusArgs,
	IntercomStatusResult,
} from "./src/shared/intercom.ts";
import { Notice, NoticeKind } from "./src/shared/notices.ts";
import { OUTBOX_TEXT_MAX, Outbox } from "./src/shared/outbox.ts";
import {
	PULSE_CARD_ID_MAX,
	PULSE_CHANGE_MAX,
	PULSE_CHANGES_MAX,
	PULSE_FINGERPRINT_MAX,
	PULSE_OP_MAX,
	PULSE_RUN_ID_MAX,
	PULSE_SLOT_MAX,
	PULSE_SUMMARY_MAX,
	PulseCardAdded,
	PulseCardEdit,
	PulseCardFields,
	PulseClaimResult,
	PulseConfigV1,
	PulseCountsSchema,
	PulseNowResult,
	PulseRecordResult,
	PulseRunTrigger,
	PulseState,
	PulseStateV1,
} from "./src/shared/pulse.ts";
import { TraceEvent, TraceEventLegacy, TraceLedger, TraceLedgerLegacy } from "./src/shared/trace.ts";

export { messages } from "./messages.ts";

/** The longest note: one line in the panel. */
export const NOTE_MAX = 160;

/** The longest result-revision fingerprint a verification verdict binds to. */
export const VERIFY_FINGERPRINT_MAX = 200;

/** The longest goal. It is in every request of the orchestrator and its threads. */
export const GOAL_MAX = 4_000;

/**
 * A project's instructions, as a person writes them: its main goal, constraints that apply across threads, what must be
 * reviewed before work is accepted (review gates) and what must be true to call the project done (completion gates).
 * Every field is plain text; empty is unset.
 */
export const Instructions = obj({
	mainGoal: str({ max: GOAL_MAX, default: "" }),
	constraints: str({ max: GOAL_MAX, default: "" }),
	reviewGates: str({ max: GOAL_MAX, default: "" }),
	completionGates: str({ max: GOAL_MAX, default: "" }),
});
export type Instructions = Static<typeof Instructions>;

/** An unset project's instructions: every field empty. */
export const EMPTY_INSTRUCTIONS: Instructions = {
	mainGoal: "",
	constraints: "",
	reviewGates: "",
	completionGates: "",
};

/** The instruction fields in the order the prompt and the panel show them. */
export const INSTRUCTION_FIELDS = ["mainGoal", "constraints", "reviewGates", "completionGates"] as const;
export type InstructionField = (typeof INSTRUCTION_FIELDS)[number];

/** The message key naming each instruction field. */
export const INSTRUCTION_LABELS = {
	mainGoal: "instructionMainGoal",
	constraints: "instructionConstraints",
	reviewGates: "instructionReviewGates",
	completionGates: "instructionCompletionGates",
} as const satisfies Record<InstructionField, string>;

/** Whether every instruction field is empty once surrounding whitespace is trimmed. */
export function instructionsEmpty(instructions: Instructions): boolean {
	return INSTRUCTION_FIELDS.every((field) => instructions[field].trim() === "");
}

/**
 * The instructions as text: only the non-empty fields, each under its label, in a stable order. This is what the project's
 * agents read and what the legacy `goal` value holds.
 */
export function instructionsText(instructions: Instructions): string {
	const lines: string[] = [];
	for (const field of INSTRUCTION_FIELDS) {
		const text = instructions[field].trim();
		if (text === "") continue;
		lines.push(`${messages(INSTRUCTION_LABELS[field])}: ${text}`);
	}
	return lines.join("\n");
}

/** Each thread's note by its conversation, and when it was written. */
export const Notes = map(obj({ line: str({ max: NOTE_MAX }), at: int<EpochMs>({ min: 0 }) }));

/** Each thread's note (see `Notes`). */
export type Notes = Static<typeof Notes>;

/** The longest step of a thread's work and the most steps: a few words each, a card's worth. */
export const STEP_MAX = 80;
export const STEPS_MAX = 10;

/** What a thread says it will do, in order, and how many of those it has done: the first `done` of them. */
export const Steps = arr(str({ min: 1, max: STEP_MAX }), { min: 1, max: STEPS_MAX });
export const Plan = obj({ steps: Steps, done: int({ min: 0, max: STEPS_MAX }) });
export type Plan = Static<typeof Plan>;

/** Each thread's plan by its conversation; none until it gave one. */
export const Plans = map(Plan);
export type Plans = Static<typeof Plans>;

/** What a thread tells the orchestrator of its work as it goes: going on, stuck, or blocked. */
export const ReportKind = oneOf("progress", "stalled", "problem");
export type ReportKind = Static<typeof ReportKind>;

/** The longest summary of a report: one line in the panel. */
export const REPORT_SUMMARY_MAX = 200;

/** The longest details of a report: in the message to the orchestrator only, never in the project. */
export const REPORT_DETAILS_MAX = 4_000;

/** A thread's report to the orchestrator, as the project keeps its last: its kind and its one line. */
export const Report = obj({
	kind: ReportKind,
	summary: str({ min: 1, max: REPORT_SUMMARY_MAX }),
	at: int<EpochMs>({ min: 0 }),
});
export type Report = Static<typeof Report>;

/** Each thread's last report by its conversation; none until it reported. */
export const Reports = map(Report);
export type Reports = Static<typeof Reports>;

/** A pull request on GitHub, by its address: nothing after its number. */
export const PULL_PATTERN = "https://github\\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/pull/[0-9]+";
export const PullUrl = str({ max: 300, pattern: `^${PULL_PATTERN}$` });

/** How many files and pull requests are kept per thread, the newest. */
export const OUTPUTS_KEPT = 12;
export const PULLS_KEPT = 60;

/**
 * What a thread says of its work once it rests: `ready` for a person to look at, or `waiting` for something that is
 * neither a person's answer nor its own work (another thread, a build).
 */
export const ThreadStatus = oneOf("ready", "waiting");

/** What a thread made, and how it says its work stands. */
export const Output = obj({
	status: opt(ThreadStatus),
	files: arr(obj({ machine: MachineId, path: FilePath })),
	pulls: arr(PullUrl),
});

/** Each thread's outputs by its conversation. */
export const Outputs = map(Output);
export type Outputs = Static<typeof Outputs>;

/** A pull request as GitHub last said it. */
export const PullState = obj({
	state: oneOf("open", "draft", "merged", "closed", "unknown"),
	checks: oneOf("none", "running", "passed", "failed"),
	title: str({ max: 300 }),
});
export type PullState = Static<typeof PullState>;

/** Each pull request's state by its address, and when it was asked. */
export const Pulls = map(obj({ is: PullState, at: int<EpochMs>({ min: 0 }) }));
export type Pulls = Static<typeof Pulls>;

/** A machine threads may run on: where they start on it. */
export const Place = obj({ machine: MachineId, name: str({ max: 200 }), folder: FilePath });
export type Place = Static<typeof Place>;

/** Legacy custom views: how many a project could keep (each was a tab of the panel). Kept for stored data and the ProjectKind v2 contract fingerprint; the panel and agent tools no longer use views. */
export const VIEWS_KEPT = 12;

/** How many model roles a project keeps. */
export const MODEL_ROLES_KEPT = 12;

/** The longest role playbook: what a thread given the role is told to do, appended to its task. */
export const ROLE_PROMPT_MAX = 2_000;

/** The most tools a role names in its profile, and how long each tool name may be. */
export const ROLE_TOOLS_MAX = 40;
export const ROLE_TOOL_MAX = 100;

/** The most backup models a role names, tried in order while the session does not offer the one before. */
export const ROLE_FALLBACKS_MAX = 5;

/** The most skill names a role asks its threads to load first. */
export const ROLE_SKILLS_MAX = 12;

/** How many skills a project curates, how many of them workers are told to read first, and how long a name may be. */
export const PROJECT_SKILLS_MAX = 32;
export const PROJECT_SKILLS_READ_FIRST_MAX = 6;
export const SKILL_NAME_MAX = 100;

/** How the project uses a curated skill: suggested (optional, use when relevant) or read first for workers (an instruction, not a preload). */
export const SkillDelivery = oneOf("suggested", "worker-start");
export type SkillDelivery = Static<typeof SkillDelivery>;

/** One skill a project curates, by exact Pi skill name (no description, path or body is stored). */
export const ProjectSkill = obj({ name: str({ min: 1, max: SKILL_NAME_MAX }), delivery: SkillDelivery });
export type ProjectSkill = Static<typeof ProjectSkill>;

/** The project's curated skills, in deterministic name order (see `src/shared/skills.ts`). */
export const ProjectSkills = arr(ProjectSkill, { max: PROJECT_SKILLS_MAX });
export type ProjectSkills = Static<typeof ProjectSkills>;

export const RoleName = str({ min: 1, max: 30, pattern: "^[a-z][a-z0-9_-]*$" });

/** How demanding a role's work is: minimal (small or quick work, cheap models), standard (the usual) or high (deep or tricky work). */
export const Complexity = oneOf("minimal", "standard", "high");
export type Complexity = Static<typeof Complexity>;

/** One tool name a role's profile names (as subagents' `tools` takes them: a tool, `codemode`, or a namespace). */
export const RoleTool = str({ min: 1, max: ROLE_TOOL_MAX });

/**
 * What a spawn without `model` does when the project's default role has no model offered in the session: `continue`
 * falls through to the cheapest offered model cheaper than the orchestrator's (the original behaviour), `refuse`
 * blocks the spawn with a message naming the role so the person can fix it. Only applies while the session's offered
 * models are known.
 */
export const UnavailableDefault = oneOf("continue", "refuse");
export type UnavailableDefault = Static<typeof UnavailableDefault>;

/**
 * A model role as version 1 through 3 of the project kind carry it, frozen for their contract fingerprints: a kind of
 * delegated work, its model, and optionally its playbook, tools and backup models (no skills). Version 4 of the project
 * kind and the Pi-level settings kind use `ModelRole` below, which adds `skills`.
 */
export const ModelRoleV1 = obj({
	name: RoleName,
	description: str({ min: 1, max: 200 }),
	model: ModelChoice,
	default: opt(bool()),
	prompt: opt(str({ max: ROLE_PROMPT_MAX })),
	tools: opt(arr(RoleTool, { min: 1, max: ROLE_TOOLS_MAX })),
	fallbacks: opt(arr(ModelChoice, { min: 1, max: ROLE_FALLBACKS_MAX })),
});
export type ModelRoleV1 = Static<typeof ModelRoleV1>;

/**
 * A model role as versions 4 through 7 of the project kind and versions 1 and 2 of the Pi settings kind carry it, frozen
 * for their contract fingerprints: the same as `ModelRole` without the complexity level. Version 8 of the project kind
 * and version 3 of the settings kind use `ModelRole` below, which adds `level`.
 */
export const ModelRoleV4 = obj({
	name: RoleName,
	description: str({ min: 1, max: 200 }),
	model: ModelChoice,
	default: opt(bool()),
	prompt: opt(str({ max: ROLE_PROMPT_MAX })),
	tools: opt(arr(RoleTool, { min: 1, max: ROLE_TOOLS_MAX })),
	fallbacks: opt(arr(ModelChoice, { min: 1, max: ROLE_FALLBACKS_MAX })),
	skills: opt(arr(str({ min: 1, max: SKILL_NAME_MAX }), { min: 1, max: ROLE_SKILLS_MAX })),
});
export type ModelRoleV4 = Static<typeof ModelRoleV4>;

/** The model roles as versions 4 through 7 of the project kind and versions 1 and 2 of the settings kind keep them: at most 12. */
export const RolesV4 = arr(ModelRoleV4, { max: MODEL_ROLES_KEPT });
export type RolesV4 = Static<typeof RolesV4>;

/**
 * A model role: a kind of delegated work and how a thread given that role runs. Its `description` says what it is for;
 * its `model` is the model it runs on (today one of them is the default role, whose model a spawn without one uses).
 * Optional are its complexity `level` (minimal, standard or high; missing means standard), its playbook (`prompt`: how a
 * thread of this role should work, appended to the spawn's task), the tools it reaches for (`tools`: an allowlist the
 * orchestrator may give a thread, absent: inherit all), its backups (`fallbacks`: models tried in order when the
 * session does not offer the primary one) and the exact names of the skills its threads are told to read first
 * (`skills`: up to 12 exact Pi skill names, never paths or bodies). Several roles may share a name and differ by level;
 * `roleProblem` makes `(name, level)` unique.
 */
export const ModelRole = obj({
	name: RoleName,
	description: str({ min: 1, max: 200 }),
	model: ModelChoice,
	level: opt(Complexity),
	default: opt(bool()),
	prompt: opt(str({ max: ROLE_PROMPT_MAX })),
	tools: opt(arr(RoleTool, { min: 1, max: ROLE_TOOLS_MAX })),
	fallbacks: opt(arr(ModelChoice, { min: 1, max: ROLE_FALLBACKS_MAX })),
	skills: opt(arr(str({ min: 1, max: SKILL_NAME_MAX }), { min: 1, max: ROLE_SKILLS_MAX })),
});
export type ModelRole = Static<typeof ModelRole>;

/** The model roles a project or the Pi keeps: at most 12. */
export const Roles = arr(ModelRole, { max: MODEL_ROLES_KEPT });
export type Roles = Static<typeof Roles>;

/** Where a project takes its model roles from: Pi's default roles (`pi`) or its own saved list (`project`). */
export const RolesSource = oneOf("pi", "project");
export type RolesSource = Static<typeof RolesSource>;

/** How the server's live view of Pi's default roles stands: reading, ready, or failed (no defaults, retried). */
export const RoleDefaultsState = oneOf("ready", "loading", "failed");
export type RoleDefaultsState = Static<typeof RoleDefaultsState>;

/** One atomic stored roles value (version 4): where they come from and the project's own list (empty when `pi`), each role with its explicit level. */
export const StoredRolesValue = obj({ source: RolesSource, roles: Roles });
export type StoredRolesValue = Static<typeof StoredRolesValue>;

/** Legacy custom view's id (formerly its piece of the panel's address). Kept dormant for stored data and contract compatibility. */
export const ViewId = str({ max: 8, pattern: "^[0-9a-f]{8}$" });

/** Legacy: the artifact a custom view showed, with its name when it was chosen. Kept dormant for stored data and contract compatibility. */
export const ViewArtifact = obj({ thing: ThingId, name: str({ max: 200 }) });
export type ViewArtifact = Static<typeof ViewArtifact>;

/** Legacy custom view (formerly a tab of the panel showing one artifact). Kept dormant for stored data and contract compatibility. */
export const View = obj({ id: ViewId, name: opt(str({ max: 200 })), artifact: opt(ViewArtifact) });
export type View = Static<typeof View>;

/** The longest shared memory: all of it is in every request of the project's agents. */
export const MEMORY_MAX = 12_000;

/** How many active knowledge entries a project keeps, and how many archived ones it keeps. */
export const KNOWLEDGE_ACTIVE_KEPT = 100;
export const KNOWLEDGE_ARCHIVED_KEPT = 200;

/** The bounds of one knowledge entry: its statement, evidence and author label. */
export const KNOWLEDGE_TEXT_MAX = 600;
export const KNOWLEDGE_EVIDENCE_MAX = 300;
export const KNOWLEDGE_BY_MAX = 200;

/** What a knowledge entry is about: a decision, fact, requirement, pitfall or preference. */
export const KNOWLEDGE_KINDS = ["decision", "fact", "requirement", "pitfall", "preference"] as const;
export const KnowledgeKind = oneOf("decision", "fact", "requirement", "pitfall", "preference");
export type KnowledgeKind = Static<typeof KnowledgeKind>;

/** Where a knowledge entry was learned or recorded: its conversation and (when known) the entry within it. */
export const KnowledgeSource = obj({
	conversation: ConversationKey,
	entry: opt(str({ max: 200 })),
});
export type KnowledgeSource = Static<typeof KnowledgeSource>;

/** Who wrote a knowledge entry, as the server identified them: a person or a session's agent. */
export const KnowledgeAuthor = union([
	obj({ kind: lit("person"), person: PersonId, name: str({ min: 1, max: KNOWLEDGE_BY_MAX }) }),
	obj({ kind: lit("agent"), session: SessionId }),
]);
export type KnowledgeAuthor = Static<typeof KnowledgeAuthor>;

/**
 * One durable knowledge record: its statement, kind, who first said it (`by`, `author`, and for an agent `from` and
 * `source`), when it was said (`at`), and its curation state (`revision`, `updatedAt`, archived timestamp, superseding
 * entry, always-included priority). Revision is optimistic: every edit names the revision it started from.
 */
export const KnowledgeEntry = obj({
	id: str({ max: 8 }),
	kind: KnowledgeKind,
	text: str({ min: 1, max: KNOWLEDGE_TEXT_MAX }),
	by: str({ max: KNOWLEDGE_BY_MAX }),
	from: opt(ConversationKey),
	at: int<EpochMs>({ min: 0 }),
	evidence: opt(str({ max: KNOWLEDGE_EVIDENCE_MAX })),
	revision: int({ min: 1 }),
	updatedAt: int<EpochMs>({ min: 0 }),
	author: opt(KnowledgeAuthor),
	editedBy: opt(KnowledgeAuthor),
	source: opt(KnowledgeSource),
	archivedAt: opt(int<EpochMs>({ min: 0 })),
	supersededBy: opt(str({ max: 8 })),
	alwaysInclude: opt(lit(true)),
});
export type KnowledgeEntry = Static<typeof KnowledgeEntry>;

/** What the thread that opened a pull request was last told of it: the commit of each, the time of the newest word. */
export const Watched = obj({
	conversation: ConversationKey,
	failed: str(),
	conflict: str(),
	said: str(),
	/** How often failed checks and conflicts woke the thread. */
	wakes: int({ min: 0 }),
});
export type Watched = Static<typeof Watched>;

/** The pull requests threads opened, by address. */
export const Watch = map(Watched);
export type Watch = Static<typeof Watch>;

/** One piece of news for a thread; `mark` says which, so it is told once: a commit, or a time. */
export const News = obj({
	url: PullUrl,
	conversation: ConversationKey,
	kind: oneOf("failed", "conflict", "said"),
	mark: str(),
	by: str({ max: 200 }),
	wake: opt(int({ min: 1 })),
});
export type News = Static<typeof News>;

/** How many files a project keeps, the newest, and how many one call adds. */
export const FILES_KEPT = 200;
export const FILES_AT_ONCE = 50;

/** How many pins a project keeps, the newest: each is in every request of its agents. */
export const PINS_KEPT = 30;

/** A file or a folder added to the project: where it is. What it is, its size and its time are read from the machine. */
export const ProjectFile = obj({ machine: MachineId, path: FilePath });

/** A file or a folder added to the project (see `ProjectFile`). */
export type ProjectFile = Static<typeof ProjectFile>;

/** What is pinned: a file or folder, or a thing of the session with its name when it was pinned. */
export const Pin = union([
	obj({ kind: lit("file"), file: ProjectFile }),
	obj({ kind: lit("thing"), thing: ThingId, name: str({ max: 200 }) }),
]);

/** What is pinned (see `Pin`). */
export type Pin = Static<typeof Pin>;

/** How many worktrees a project records, the newest active ones and some released for recovery. */
export const WORKTREES_KEPT = 200;

/** How long a spawn's claim on a worktree stays live: a spawn settling binds or releases it well before. */
export const WORKTREE_CLAIM_TTL_MS = 5 * 60_000;

/** The longest a spawn's claim id (its call id, clamped) may be. */
export const WORKTREE_CLAIM_MAX = 120;

/** The longest a removal attempt's token may be. */
export const WORKTREE_REMOVAL_TOKEN_MAX = 64;

/**
 * How long a conversation's removal hold on a worktree stays live: longer than the worst case of the git removal it
 * guards (`GIT_TIMEOUT_SECONDS` in `src/agents/worktrees.ts`, 10 minutes), and renewed while git runs, so a live
 * removal never loses its hold; an abandoned hold expires after `worktreeRemovalTtlMs()` so a crash frees the worktree.
 */
export const WORKTREE_REMOVAL_TTL_MS = 15 * 60_000;

/** A worktree's recorded lifecycle: reserved before provisioning, provisioned once git made it, bound to a thread, released when removed. */
export const WorktreeState = oneOf("reserved", "provisioned", "bound", "released");
export type WorktreeState = Static<typeof WorktreeState>;

/**
 * A starting spawn's claim on a provisioned, unowned worktree: the spawn call's id (`call`) that claimed it, the
 * conversation that started the spawn (`by`) and when it was claimed (`at`). One spawn claims a worktree at a time:
 * the claim becomes the new thread's ownership when the spawn settles (`bindWorktree`) or is dropped when the spawn
 * fails or is refused (`releaseWorktreeClaim`), and it expires on its own after `worktreeClaimTtlMs()` so a crash
 * between the claim and the spawn settling never leaves the worktree stuck.
 */
export const WorktreeClaim = obj({
	call: str({ min: 1, max: WORKTREE_CLAIM_MAX }),
	by: ConversationKey,
	at: int<EpochMs>({ min: 0 }),
});
export type WorktreeClaim = Static<typeof WorktreeClaim>;

/**
 * One removal attempt's hold on a worktree: while it is live no spawn may claim or bind the worktree and no other
 * removal may run on it, so a folder cannot be deleted under a thread starting in it. Each attempt has its own
 * `token`: the hold is taken atomically with `beginWorktreeRemoval`, renewed while its git runs
 * (`renewWorktreeRemoval`), and only that exact token may drop it with `cancelWorktreeRemoval` when git refused or
 * finish it with `releasedWorktree`; a duplicate concurrent attempt from the same conversation is refused. An
 * abandoned hold expires after `worktreeRemovalTtlMs()`.
 */
export const WorktreeRemoval = obj({
	by: ConversationKey,
	token: str({ min: 1, max: WORKTREE_REMOVAL_TOKEN_MAX }),
	at: int<EpochMs>({ min: 0 }),
});
export type WorktreeRemoval = Static<typeof WorktreeRemoval>;

/**
 * One worktree as versions 1 to 3 recorded it: the same fields as `Worktree` without the spawn claim version 4 added.
 * Kept as its own declaration so the version 1, 2 and 3 contracts' state and method shapes (and fingerprints) stay
 * exactly what they were.
 */
const WorktreeRecord = obj({
	id: str({ min: 1, max: 32 }),
	machine: opt(MachineId),
	repo: str({ max: 1000 }),
	root: FilePath,
	branch: str({ min: 1, max: 200 }),
	folder: FilePath,
	base: str({ max: 200 }),
	baseSha: str({ min: 4, max: 64 }),
	state: WorktreeState,
	owner: opt(ConversationKey),
	by: ConversationKey,
	at: int<EpochMs>({ min: 0 }),
	boundAt: opt(int<EpochMs>({ min: 0 })),
	releasedAt: opt(int<EpochMs>({ min: 0 })),
});
export type WorktreeRecord = Static<typeof WorktreeRecord>;

/** The worktrees a project records in versions 1 to 3 (see `WorktreeRecord`). */
export const WorktreesV3 = arr(WorktreeRecord, { max: WORKTREES_KEPT });

/**
 * One worktree a project provisioned (version 4): its stable id (one per canonical repository and branch), the
 * canonical repository identity and root folder, its branch, folder, base ref and expected base commit, and its
 * ownership lifecycle. The owner is the thread bound to it; `by` is the conversation that provisioned it; `claim` is
 * a starting spawn's hold on it, if any.
 */
export const Worktree = obj({
	id: str({ min: 1, max: 32 }),
	machine: opt(MachineId),
	repo: str({ max: 1000 }),
	root: FilePath,
	branch: str({ min: 1, max: 200 }),
	folder: FilePath,
	base: str({ max: 200 }),
	baseSha: str({ min: 4, max: 64 }),
	state: WorktreeState,
	owner: opt(ConversationKey),
	claim: opt(WorktreeClaim),
	removal: opt(WorktreeRemoval),
	by: ConversationKey,
	at: int<EpochMs>({ min: 0 }),
	boundAt: opt(int<EpochMs>({ min: 0 })),
	releasedAt: opt(int<EpochMs>({ min: 0 })),
});
export type Worktree = Static<typeof Worktree>;

/** The worktrees a project records (see `Worktree`). */
export const Worktrees = arr(Worktree, { max: WORKTREES_KEPT });
export type Worktrees = Static<typeof Worktrees>;

/**
 * One verification verdict of a thread's result. It binds to the exact result revision (`fingerprint`) and records the
 * trusted calling conversation (`verifier`), the derived display name (`by`) and when it was recorded (`at`, a
 * server-stamped monotonic write identity). A migrated
 * version 1 record has `legacy: true` and no verifier or fingerprint: it is kept for history and is always stale.
 */
export const VerifiedRecord = obj({
	verdict: oneOf("passed", "failed"),
	evidence: str({ min: 1, max: 400 }),
	by: str({ max: 200 }),
	verifier: opt(ConversationKey),
	fingerprint: opt(str({ min: 1, max: VERIFY_FINGERPRINT_MAX })),
	at: int<EpochMs>({ min: 0 }),
	legacy: opt(lit(true)),
});
export type VerifiedRecord = Static<typeof VerifiedRecord>;

/** Each thread's latest verification verdict by its conversation. */
export const VerifiedMap = map(VerifiedRecord);
export type VerifiedMap = Static<typeof VerifiedMap>;

/**
 * Version 8 verification verdict: the same verdict fields plus the thread's work revision fingerprint (ignoring
 * external pull request check state), so a failed review can derive Changes requested across pull request drift while
 * the full result fingerprint still binds pass freshness and resolve authority. Versioned kind contracts 1–7 keep the
 * old `VerifiedRecord` schema and exact fingerprints.
 */
export const VerifiedRecordV8 = obj({
	verdict: oneOf("passed", "failed"),
	evidence: str({ min: 1, max: 400 }),
	by: str({ max: 200 }),
	verifier: opt(ConversationKey),
	fingerprint: opt(str({ min: 1, max: VERIFY_FINGERPRINT_MAX })),
	workFingerprint: opt(str({ min: 1, max: VERIFY_FINGERPRINT_MAX })),
	at: int<EpochMs>({ min: 0 }),
	legacy: opt(lit(true)),
});
export type VerifiedRecordV8 = Static<typeof VerifiedRecordV8>;

/** Each thread's latest verification verdict by its conversation (version 8 schema). */
export const VerifiedMapV8 = map(VerifiedRecordV8);
export type VerifiedMapV8 = Static<typeof VerifiedMapV8>;

/** The longest reason an orchestrator may give for holding a ready thread for the person's attention. */
export const REVIEW_REASON_MAX = 300;

/** How many review records a project keeps, the newest: old ones go as threads are forgotten. */
export const REVIEWS_KEPT = 200;

/**
 * How a thread's review was explicitly settled for its current work: `needs-person` is a deliberate orchestrator hold
 * for the person's attention (optional reason), `changes-requested` is a failed AI review sent back to idle rework, and
 * `settled` is a passed review that archived the thread (so a reopened, still-open pull request is not auto-ready). The
 * record binds to the thread's work revision (`fingerprint`, which ignores external pull request check changes), so new
 * work, a new note, another verdict, clearing or resolving ends it.
 */
export const ReviewKind = oneOf("needs-person", "changes-requested", "settled");
export type ReviewKind = Static<typeof ReviewKind>;

/** One explicit review state record (see `ReviewKind`); `at` is its server-stamped monotonic write identity. */
export const ReviewRecord = obj({
	kind: ReviewKind,
	reason: opt(str({ min: 1, max: REVIEW_REASON_MAX })),
	by: str({ max: 200 }),
	fingerprint: str({ min: 1, max: VERIFY_FINGERPRINT_MAX }),
	at: int<EpochMs>({ min: 0 }),
});
export type ReviewRecord = Static<typeof ReviewRecord>;

/** The input of `setReviewState`: the kind, optional reason, author and work revision (the server stamps its time). */
export const ReviewRecordInput = obj({
	kind: ReviewKind,
	reason: opt(str({ min: 1, max: REVIEW_REASON_MAX })),
	by: str({ max: 200 }),
	fingerprint: str({ min: 1, max: VERIFY_FINGERPRINT_MAX }),
});
export type ReviewRecordInput = Static<typeof ReviewRecordInput>;

/** Each thread's latest review state record by its conversation. */
export const Reviews = map(ReviewRecord);
export type Reviews = Static<typeof Reviews>;

/** The write identity of a verification verdict as a guarded verdict commit expects to find it. */
export const VerifiedWrite = obj({
	at: int<EpochMs>({ min: 0 }),
	verdict: oneOf("passed", "failed"),
	fingerprint: opt(str({ min: 1, max: VERIFY_FINGERPRINT_MAX })),
	workFingerprint: opt(str({ min: 1, max: VERIFY_FINGERPRINT_MAX })),
});
export type VerifiedWrite = Static<typeof VerifiedWrite>;

/** A verdict write carrying the full result revision and the thread's work revision. */
export const VerdictInput = obj({
	verdict: oneOf("passed", "failed"),
	evidence: str({ min: 1, max: 400 }),
	by: str({ max: 200 }),
	verifier: ConversationKey,
	fingerprint: str({ min: 1, max: VERIFY_FINGERPRINT_MAX }),
	workFingerprint: opt(str({ min: 1, max: VERIFY_FINGERPRINT_MAX })),
});
export type VerdictInput = Static<typeof VerdictInput>;

/** The guarded verdict commit's expected identities: current verdict and current review/hold record. */
export const VerdictCommitExpectation = obj({
	verified: union([VerifiedWrite, nul()]),
	review: union([ReviewRecord, nul()]),
});
export type VerdictCommitExpectation = Static<typeof VerdictCommitExpectation>;

export const CommitVerdictResult = obj({
	committed: bool(),
	reason: opt(oneOf("verdict-changed", "review-changed")),
	/** The exact verdict write identity, when committed. */
	verified: opt(VerifiedWrite),
});
export type CommitVerdictResult = Static<typeof CommitVerdictResult>;

export const SetReviewStateResult = obj({ committed: bool() });
export type SetReviewStateResult = Static<typeof SetReviewStateResult>;

/** How many dispatch/result receipts a project keeps, the newest: old ones go as threads are forgotten. */
export const RECEIPTS_KEPT = 200;

/** Who asked for a thread's dispatch, as far as the worker can prove: the calling conversation in the session. */
export const ReceiptRequester = obj({
	conversation: ConversationKey,
	kind: oneOf("orchestrator", "thread", "unknown"),
	name: opt(str({ max: 200 })),
});
export type ReceiptRequester = Static<typeof ReceiptRequester>;

/** How the model and role were chosen for a dispatch. */
export const ReceiptRouteVia = oneOf(
	"explicit-role",
	"classified-role",
	"default-role",
	"cheaper-model",
	"explicit-model",
	"follow-model",
	"unknown",
);
export type ReceiptRouteVia = Static<typeof ReceiptRouteVia>;

/**
 * The model route as versions 6 and 7 of the project kind carried it, frozen for their contract fingerprints: the
 * same as `ReceiptRoute` below without the complexity level fields.
 */
export const ReceiptRouteV6 = obj({
	via: ReceiptRouteVia,
	role: opt(RoleName),
	requested: opt(ModelChoice),
	chosen: opt(ModelChoice),
	fallback: opt(int({ min: 0, max: ROLE_FALLBACKS_MAX - 1 })),
	inventory: oneOf("known", "unknown"),
});
export type ReceiptRouteV6 = Static<typeof ReceiptRouteV6>;

/**
 * The model route a thread actually got, as the worker resolved it: the role chosen (if one was), the complexity
 * level requested and the level of the role entry that ran (with `levelFallback` when another level of the same
 * family was used), the model the role or caller asked for, the model passed to the thread after offered fallback
 * resolution and thinking clamping, which backup was used when one was (0-based index into the role's fallbacks),
 * and whether the session's offered models were known (`unknown`: the configured model passed through unchecked).
 */
export const ReceiptRoute = obj({
	via: ReceiptRouteVia,
	role: opt(RoleName),
	level: opt(Complexity),
	requestedLevel: opt(Complexity),
	levelFallback: opt(bool()),
	requested: opt(ModelChoice),
	chosen: opt(ModelChoice),
	fallback: opt(int({ min: 0, max: ROLE_FALLBACKS_MAX - 1 })),
	inventory: oneOf("known", "unknown"),
});
export type ReceiptRoute = Static<typeof ReceiptRoute>;

/** A role's advisory tool allowlist as the spawn task carried it: guidance, never an enforced sandbox. */
export const ReceiptTools = obj({
	names: arr(RoleTool, { min: 1, max: ROLE_TOOLS_MAX }),
	policy: oneOf("advisory"),
});
export type ReceiptTools = Static<typeof ReceiptTools>;

/** The exact skill names a role's guidance named, delivered as guidance only (never a preload or a catalogue rewrite). */
export const ReceiptSkills = obj({
	names: arr(str({ min: 1, max: SKILL_NAME_MAX }), { min: 1, max: ROLE_SKILLS_MAX }),
	delivery: oneOf("guidance-only"),
});
export type ReceiptSkills = Static<typeof ReceiptSkills>;

/** Where a spawn asked the thread to start (its machine and folder), as known at dispatch time. */
export const ReceiptLocation = obj({ machine: MachineId, folder: FilePath });
export type ReceiptLocation = Static<typeof ReceiptLocation>;

/** A person's Review request recorded on a thread's receipt: when, and who Pi proved asked. */
export const ReviewRequest = obj({
	at: int<EpochMs>({ min: 0 }),
	by: opt(KnowledgeAuthor),
});
export type ReviewRequest = Static<typeof ReviewRequest>;

/** What kind of dispatch a receipt's route/profile came from: a new thread's spawn or an existing thread's update. */
export const ReceiptDispatchKind = oneOf("spawn", "update");
export type ReceiptDispatchKind = Static<typeof ReceiptDispatchKind>;

/** The dispatch part of a receipt as versions 6 and 7 of the project kind carried it, frozen for their fingerprints. */
export const ReceiptDispatchV6 = obj({
	dispatch: opt(ReceiptDispatchKind),
	requester: opt(ReceiptRequester),
	route: opt(ReceiptRouteV6),
	tools: opt(ReceiptTools),
	skills: opt(ReceiptSkills),
	playbook: opt(lit(true)),
	location: opt(ReceiptLocation),
});
export type ReceiptDispatchV6 = Static<typeof ReceiptDispatchV6>;

/** The dispatch part of a receipt: what the worker resolved and gave the thread, never prompt text or transcript. */
export const ReceiptDispatch = obj({
	dispatch: opt(ReceiptDispatchKind),
	requester: opt(ReceiptRequester),
	route: opt(ReceiptRoute),
	tools: opt(ReceiptTools),
	skills: opt(ReceiptSkills),
	playbook: opt(lit(true)),
	location: opt(ReceiptLocation),
});
export type ReceiptDispatch = Static<typeof ReceiptDispatch>;

/** One compact dispatch/result receipt as versions 6 and 7 of the project kind carried it, frozen for their fingerprints. */
export const ReceiptV6 = obj({
	dispatch: opt(ReceiptDispatchKind),
	requester: opt(ReceiptRequester),
	route: opt(ReceiptRouteV6),
	tools: opt(ReceiptTools),
	skills: opt(ReceiptSkills),
	playbook: opt(lit(true)),
	location: opt(ReceiptLocation),
	review: opt(ReviewRequest),
	at: int<EpochMs>({ min: 0 }),
});
export type ReceiptV6 = Static<typeof ReceiptV6>;

/**
 * One compact dispatch/result receipt, bound to a thread's conversation and refreshed live. It keeps only admitted
 * structured metadata: what kind of dispatch it was (`spawn` or `update`), who asked (the calling conversation; a
 * dispatch's human actor is not provable), how the role and model were resolved (including the role's complexity
 * level, requested and resolved, and the offered backup actually used), what that dispatch actually delivered
 * (advisory tools and guidance-only skill names only on a spawn task, whether a playbook was appended on that spawn,
 * never its text), where it started and the last person review request (kept apart from the dispatch requester).
 * Verification, outputs, pull requests and the worktree are read live from their own records.
 */
export const Receipt = obj({
	dispatch: opt(ReceiptDispatchKind),
	requester: opt(ReceiptRequester),
	route: opt(ReceiptRoute),
	tools: opt(ReceiptTools),
	skills: opt(ReceiptSkills),
	playbook: opt(lit(true)),
	location: opt(ReceiptLocation),
	review: opt(ReviewRequest),
	at: int<EpochMs>({ min: 0 }),
});
export type Receipt = Static<typeof Receipt>;

/** Each thread's receipt by its conversation as versions 6 and 7 of the project kind carried it. */
export const ReceiptsV6 = map(ReceiptV6);
export type ReceiptsV6 = Static<typeof ReceiptsV6>;

/** Each thread's receipt by its conversation. */
export const Receipts = map(Receipt);
export type Receipts = Static<typeof Receipts>;

/** One thread refusal at the project's thread limit: its unique id, name, time and caller. */
export const Refusal = obj({
	id: str({ min: 1, max: 80 }),
	name: str({ max: 200 }),
	at: int<EpochMs>({ min: 0 }),
	by: ConversationKey,
});
export type Refusal = Static<typeof Refusal>;

/** One thread question to a person: the exact request identity, its conversation, text and time. */
export const AskedEntry = obj({
	conversation: ConversationKey,
	question: str({ max: 400 }),
	at: int<EpochMs>({ min: 0 }),
	request: opt(str({ max: 120 })),
});
export type AskedEntry = Static<typeof AskedEntry>;

/** A project: its instructions, its threads' notes, its added files and its pins. */
export const ProjectKindV1 = projectsPlugin.thing("project", {
	version: 1,
	make: { atLeast: editor },
	state: {
		goal: str({ max: GOAL_MAX }),
		instructions: Instructions,
		notes: Notes,
		plans: Plans,
		reports: Reports,
		files: arr(ProjectFile),
		pins: arr(Pin),
		outputs: Outputs,
		pulls: Pulls,
		memory: str({ max: MEMORY_MAX }),
		reacts: bool(),
		classifierRouting: bool(),
		unavailableDefault: UnavailableDefault,
		places: arr(Place),
		// Legacy dormant custom views; kept so existing stored data and the v2 contract fingerprint stay unchanged.
		views: arr(View),
		roles: arr(ModelRoleV1, { max: MODEL_ROLES_KEPT }),
		noticed: arr(str({ max: 160 }), { max: 200 }),
		nudged: map(int<EpochMs>({ min: 0 })),
		maxThreads: int({ min: 0, max: 50 }),
		refusals: arr(Refusal, { max: 20 }),
		asked: map(AskedEntry),
		outbox: Outbox,
		verified: VerifiedMap,
		knowledge: arr(KnowledgeEntry, { max: KNOWLEDGE_ACTIVE_KEPT + KNOWLEDGE_ARCHIVED_KEPT }),
		notices: arr(Notice, { max: 50 }),
		worktrees: WorktreesV3,
	},
	methods: {
		setGoal: method(obj({ goal: str({ max: GOAL_MAX }) })),
		/** Replaces the project's instructions with its four structured fields, and syncs the legacy goal text. */
		setInstructions: method(obj({ instructions: Instructions }), nul()),
		/** Sets one thread's note and status (none given: none); the others stay. */
		setNote: method(
			obj({ conversation: ConversationKey, line: str({ min: 1, max: NOTE_MAX }), status: opt(ThreadStatus) }),
		),
		/** Sets one thread's steps, how many are done, or both; new steps start with none done. */
		setPlan: method(
			obj({
				conversation: ConversationKey,
				steps: opt(Steps),
				done: opt(int({ min: 0, max: STEPS_MAX })),
			}),
		),
		/** Keeps the report a thread sent the orchestrator: its kind and its one line. */
		setReport: method(
			obj({
				conversation: ConversationKey,
				kind: ReportKind,
				summary: str({ min: 1, max: REPORT_SUMMARY_MAX }),
			}),
		),
		/** Adds files or folders, as what thread `conversation` made when given; one there already moves to the end. */
		addFiles: method(obj({ files: arr(ProjectFile, { max: FILES_AT_ONCE }), conversation: opt(ConversationKey) })),
		/** Adds pull requests a thread works on; of those it `opened` it hears (`Watch`). */
		addPulls: method(
			obj({ conversation: ConversationKey, pulls: arr(PullUrl, { max: PULLS_KEPT }), opened: opt(bool()) }),
		),
		/** Adds a line to the shared memory. */
		remember: method(obj({ line: str({ min: 1, max: 1_000 }) })),
		/** Replaces the one place `old` occurs in the shared memory. */
		editMemory: method(obj({ old: str({ min: 1 }), new: str() })),
		/** Writes the memory a person edited from `was`; lines added meanwhile stay, any other change refuses it. */
		setMemory: method(obj({ memory: str({ max: MEMORY_MAX }), was: str({ max: MEMORY_MAX }) })),
		/** Lets threads run on a machine, changes how, or (none given) no longer lets them. */
		setPlace: method(obj({ machine: MachineId, place: opt(Place) })),
		/** Whether threads hear of their pull requests. */
		setReacts: method(obj({ reacts: bool() })),
		/** Whether a spawn without a model is classified into a model role (off: the default role or a cheaper model is used). */
		setClassifierRouting: method(obj({ classifierRouting: bool() })),
		/** What a spawn without a model does when the default role has no model offered: fall through to a cheaper model (`continue`) or be refused (`refuse`). */
		setUnavailableDefault: method(obj({ unavailableDefault: UnavailableDefault })),
		/** What is new on GitHub for the threads that opened pull requests, and that a thread was told of it. */
		pullNews: method(obj({}), arr(News)),
		newsTold: method(obj({ news: News })),
		/** Asks GitHub again for the pull requests not asked for in the last minute; merged ones stay as they are. */
		refreshPulls: method(obj({})),
		/** Takes a file off the project (and off its pins); the file itself stays. */
		removeFile: method(obj({ file: ProjectFile })),
		/** Pins something, or takes its pin off. */
		setPin: method(obj({ pin: Pin, pinned: bool() })),
		/** Legacy (dormant): adds an empty custom view. Kept for stored data and contract compatibility; no UI calls it. */
		addView: method(obj({}), obj({ view: ViewId })),
		/** Legacy (dormant): changes a custom view's name or artifact. Kept for stored data and contract compatibility; no UI calls it. */
		setView: method(obj({ view: ViewId, name: opt(str({ max: 200 })), artifact: opt(ViewArtifact) })),
		/** Legacy (dormant): removes a custom view; its artifact stays. Kept for stored data and contract compatibility; no UI calls it. */
		removeView: method(obj({ view: ViewId })),
		/** Legacy (dormant): shows an artifact in a custom view. Kept for stored data and contract compatibility; the agents' show_artifact tool was removed. */
		showArtifact: method(obj({ artifact: ViewArtifact })),
		/** Replaces the project's model roles: each its name, description, model, and optionally its playbook, tools and backups. */
		setRoles: method(obj({ roles: arr(ModelRoleV1, { max: MODEL_ROLES_KEPT }) })),
		claimNotice: method(obj({ id: str({ min: 1, max: 160 }) }), obj({ fresh: bool() })),
		/** Stores a pending notice/report intent durably before any send; a second call with the same id is not fresh. */
		enqueueOutbox: method(
			obj({
				id: str({ min: 1, max: 160 }),
				kind: NoticeKind,
				conversation: opt(ConversationKey),
				text: str({ min: 1, max: OUTBOX_TEXT_MAX }),
				author: InputAuthor,
				whenBusy: oneOf("steer", "followUp"),
				report: opt(obj({ kind: ReportKind, summary: str({ min: 1, max: REPORT_SUMMARY_MAX }) })),
			}),
			obj({ fresh: bool() }),
		),
		/** Marks an outbox row sent after a successful send and remembers its panel notice once. */
		outboxAck: method(obj({ id: str({ min: 1, max: 160 }) })),
		/** Records a failed send: retry later with backoff, or dead-letter on a permanent error or attempt cap. */
		outboxFail: method(obj({ id: str({ min: 1, max: 160 }), error: str({ max: 1_000 }), permanent: bool() })),
		nudgeTold: method(obj({ conversation: ConversationKey, at: int<EpochMs>({ min: 0 }) })),
		setThreadLimit: method(obj({ limit: int({ min: 0, max: 50 }) })),
		refuseThread: method(obj({ name: str({ min: 1, max: 200 }), by: ConversationKey })),
		/** Clears only the refusal with this exact id (a newer refusal for the same name stays). */
		clearRefusal: method(obj({ id: str({ min: 1, max: 80 }) })),
		recordAsked: method(
			obj({ conversation: ConversationKey, question: str({ min: 1, max: 400 }), request: opt(str({ max: 120 })) }),
			obj({ id: str({ max: 200 }) }),
		),
		/** Clears only the recorded question with this id whose generation (at) matches; a newer question stays. */
		questionSettled: method(
			obj({ id: str({ min: 1, max: 200 }), at: int<EpochMs>({ min: 0 }) }),
			obj({ removed: bool() }),
		),
		setVerified: method(
			obj({
				conversation: ConversationKey,
				verdict: oneOf("passed", "failed"),
				evidence: str({ min: 1, max: 400 }),
				by: str({ max: 200 }),
				verifier: ConversationKey,
				fingerprint: str({ min: 1, max: VERIFY_FINGERPRINT_MAX }),
			}),
		),
		learn: method(
			obj({
				kind: KnowledgeKind,
				text: str({ min: 1, max: KNOWLEDGE_TEXT_MAX }),
				evidence: opt(str({ max: KNOWLEDGE_EVIDENCE_MAX })),
				by: str({ max: KNOWLEDGE_BY_MAX }),
				from: ConversationKey,
			}),
			obj({ id: str({ max: 8 }) }),
		),
		/** Archives a knowledge entry: the calling agent's own, else refused. */
		unlearn: method(obj({ id: str({ min: 1, max: 8 }) })),
		/** Adds a knowledge entry as the calling person; identical active entries (same kind and text) are kept once. */
		addKnowledge: method(
			obj({
				kind: KnowledgeKind,
				text: str({ min: 1, max: KNOWLEDGE_TEXT_MAX }),
				evidence: opt(str({ max: KNOWLEDGE_EVIDENCE_MAX })),
			}),
			obj({ id: str({ max: 8 }), revision: int({ min: 1 }) }),
		),
		/** Corrects a knowledge entry, naming the revision it started from; creation attribution stays. */
		correctKnowledge: method(
			obj({
				id: str({ min: 1, max: 8 }),
				revision: int({ min: 1 }),
				kind: opt(KnowledgeKind),
				text: opt(str({ min: 1, max: KNOWLEDGE_TEXT_MAX })),
				evidence: opt(str({ max: KNOWLEDGE_EVIDENCE_MAX })),
			}),
			obj({ revision: int({ min: 1 }) }),
		),
		/** Archives a knowledge entry, naming the revision it started from. */
		archiveKnowledge: method(
			obj({ id: str({ min: 1, max: 8 }), revision: int({ min: 1 }) }),
			obj({ revision: int({ min: 1 }) }),
		),
		/** Restores an archived knowledge entry, naming the revision it started from. */
		restoreKnowledge: method(
			obj({ id: str({ min: 1, max: 8 }), revision: int({ min: 1 }) }),
			obj({ revision: int({ min: 1 }) }),
		),
		/** Marks a knowledge entry as always included (prompt priority) or not, naming the revision it started from. */
		setKnowledgeAlwaysInclude: method(
			obj({ id: str({ min: 1, max: 8 }), revision: int({ min: 1 }), alwaysInclude: bool() }),
			obj({ revision: int({ min: 1 }) }),
		),
		notice: method(
			obj({
				id: str({ min: 1, max: 160 }),
				kind: NoticeKind,
				conversation: opt(ConversationKey),
				text: str({ min: 1, max: 400 }),
			}),
		),
		/** Sends the orchestrator a nudge to review a thread that is ready for review, and remembers the notice. */
		reviewThread: method(obj({ conversation: ConversationKey, name: str({ min: 1, max: 200 }) }), nul()),
		/** Records a worktree reserved before git acts; the same intent by the same conversation is idempotent and answers its record. */
		reserveWorktree: method(obj({ worktree: WorktreeRecord }), obj({ worktree: WorktreeRecord, existing: bool() })),
		/** Marks a reserved worktree provisioned (or keeps it bound); only its provisioner may. */
		provisionedWorktree: method(obj({ id: str({ min: 1, max: 32 }), by: ConversationKey }), WorktreeRecord),
		/** Binds a provisioned worktree to its thread, refused while another thread owns it. */
		bindWorktree: method(
			obj({ id: str({ min: 1, max: 32 }), owner: ConversationKey, by: ConversationKey }),
			WorktreeRecord,
		),
		/** Releases a worktree record after its folder was removed; the branch stays. */
		releasedWorktree: method(obj({ id: str({ min: 1, max: 32 }) }), nul()),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: [
				"goal",
				"instructions",
				"notes",
				"plans",
				"reports",
				"files",
				"pins",
				"outputs",
				"pulls",
				"refreshPulls",
				"memory",
				"reacts",
				"classifierRouting",
				"unavailableDefault",
				"places",
				"views",
				"roles",
				"noticed",
				"nudged",
				"maxThreads",
				"refusals",
				"asked",
				"outbox",
				"verified",
				"knowledge",
				"notices",
				"worktrees",
			],
			atLeast: viewer,
		},
		write: {
			label: messages.message("tickNote"),
			for: "agents",
			gives: [
				"read",
				"setNote",
				"setPlan",
				"setReport",
				"addFiles",
				"addPulls",
				"remember",
				"editMemory",
				"pullNews",
				"newsTold",
				"showArtifact",
				"claimNotice",
				"enqueueOutbox",
				"outboxAck",
				"outboxFail",
				"nudgeTold",
				"refuseThread",
				"clearRefusal",
				"asked",
				"questionSettled",
				"setVerified",
				"learn",
				"unlearn",
				"notice",
				"reserveWorktree",
				"provisionedWorktree",
				"bindWorktree",
				"releasedWorktree",
			],
			atLeast: participant,
		},
		edit: {
			label: messages.message("tickEdit"),
			for: "people",
			gives: [
				"read",
				"setGoal",
				"setInstructions",
				"addFiles",
				"removeFile",
				"setPin",
				"setMemory",
				"addKnowledge",
				"correctKnowledge",
				"archiveKnowledge",
				"restoreKnowledge",
				"setKnowledgeAlwaysInclude",
				"setReacts",
				"setClassifierRouting",
				"setUnavailableDefault",
				"setPlace",
				"addView",
				"setView",
				"removeView",
				"setRoles",
				"setThreadLimit",
				"reviewThread",
			],
			atLeast: editor,
		},
	},
});

/**
 * Version 2 adds the project's curated skills: the `skills` state member, the people-only `setProjectSkill` method, and
 * both given by their existing ticks (`read` and `edit`). Version 1's members and ticks are unchanged: its contract
 * stays `ProjectKindV1` at the same fingerprint, and `thingServer` accepts version 1 holders (`accepts: { 1: {} }`), so
 * adding the member maps nothing and older holders keep working.
 */

export const ProjectKindV2 = ProjectKindV1.evolve((e) =>
	e
		.addState("skills", ProjectSkills)
		.addMethod(
			"setProjectSkill",
			obj({ name: str({ min: 1, max: SKILL_NAME_MAX }), delivery: union([SkillDelivery, nul()]) }),
			nul(),
		)
		.changeTick("read", {
			gives: [
				"goal",
				"instructions",
				"notes",
				"plans",
				"reports",
				"files",
				"pins",
				"outputs",
				"pulls",
				"refreshPulls",
				"memory",
				"reacts",
				"classifierRouting",
				"unavailableDefault",
				"places",
				"views",
				"roles",
				"noticed",
				"nudged",
				"maxThreads",
				"refusals",
				"asked",
				"outbox",
				"verified",
				"knowledge",
				"notices",
				"worktrees",
				"skills",
			],
		})
		.changeTick("edit", {
			gives: [
				"read",
				"setGoal",
				"setInstructions",
				"addFiles",
				"removeFile",
				"setPin",
				"setMemory",
				"addKnowledge",
				"correctKnowledge",
				"archiveKnowledge",
				"restoreKnowledge",
				"setKnowledgeAlwaysInclude",
				"setReacts",
				"setClassifierRouting",
				"setUnavailableDefault",
				"setPlace",
				"addView",
				"setView",
				"removeView",
				"setRoles",
				"setProjectSkill",
				"setThreadLimit",
				"reviewThread",
			],
		}),
);

/**
 * Version 3 adds durable admission: `maxExecuting` (executing slots, separate from the open-thread inventory
 * `maxThreads`) and `admissions` (reservations and the bounded dispatch-intent queue), their methods, and gives the
 * new members to the existing ticks (read: both; write: the agent/server admission transitions; edit: the
 * people-only executing limit). Version 1 and 2's members, ticks and methods are unchanged, so their holders keep
 * working (`accepts: { 1: {}, 2: {} }` on the server).
 */
export const ProjectKindV3 = ProjectKindV2.evolve((e) =>
	e
		.addState("maxExecuting", int({ min: 0, max: 50 }))
		.addState("admissions", Admissions)
		.addMethod("setExecutingLimit", obj({ limit: int({ min: 0, max: 50 }) }), nul())
		.addMethod("admitSpawn", AdmitSpawnArgs, AdmitResult)
		.addMethod(
			"attachAdmission",
			obj({
				id: str({ min: 1, max: ADMISSION_ID_MAX }),
				dispatchId: str({ min: 1, max: ADMISSION_DISPATCH_ID_MAX }),
				conversation: ConversationKey,
			}),
			AttachResult,
		)
		.addMethod(
			"failAdmission",
			obj({
				id: str({ min: 1, max: ADMISSION_ID_MAX }),
				dispatchId: str({ min: 1, max: ADMISSION_DISPATCH_ID_MAX }),
				reason: str({ max: ADMISSION_REASON_MAX }),
			}),
			FailResult,
		)
		.addMethod(
			"releaseAdmission",
			obj({
				id: str({ min: 1, max: ADMISSION_ID_MAX }),
				dispatchId: str({ min: 1, max: ADMISSION_DISPATCH_ID_MAX }),
				reason: str({ max: ADMISSION_REASON_MAX }),
			}),
			ReleaseResult,
		)
		.addMethod(
			"cancelIntent",
			obj({
				id: str({ min: 1, max: ADMISSION_ID_MAX }),
				dispatchId: str({ min: 1, max: ADMISSION_DISPATCH_ID_MAX }),
				reason: opt(str({ max: ADMISSION_REASON_MAX })),
			}),
			CancelResult,
		)
		.addMethod(
			"promoteQueued",
			obj({ snapshot: AdmissionSnapshot, upTo: opt(int({ min: 1, max: 50 })) }),
			PromoteResult,
		)
		.addMethod("reconcileAdmission", obj({ snapshot: AdmissionSnapshot }), ReconcileResult)
		.addMethod("claimStart", obj({ id: str({ min: 1, max: ADMISSION_ID_MAX }) }), ClaimStartResult)
		.changeTick("read", {
			gives: [
				"goal",
				"instructions",
				"notes",
				"plans",
				"reports",
				"files",
				"pins",
				"outputs",
				"pulls",
				"refreshPulls",
				"memory",
				"reacts",
				"classifierRouting",
				"unavailableDefault",
				"places",
				"views",
				"roles",
				"noticed",
				"nudged",
				"maxThreads",
				"maxExecuting",
				"admissions",
				"refusals",
				"asked",
				"outbox",
				"verified",
				"knowledge",
				"notices",
				"worktrees",
				"skills",
			],
		})
		.changeTick("write", {
			gives: [
				"read",
				"setNote",
				"setPlan",
				"setReport",
				"addFiles",
				"addPulls",
				"remember",
				"editMemory",
				"pullNews",
				"newsTold",
				"showArtifact",
				"claimNotice",
				"enqueueOutbox",
				"outboxAck",
				"outboxFail",
				"nudgeTold",
				"admitSpawn",
				"attachAdmission",
				"failAdmission",
				"releaseAdmission",
				"cancelIntent",
				"promoteQueued",
				"reconcileAdmission",
				"claimStart",
				"refuseThread",
				"clearRefusal",
				"asked",
				"questionSettled",
				"setVerified",
				"learn",
				"unlearn",
				"notice",
				"reserveWorktree",
				"provisionedWorktree",
				"bindWorktree",
				"releasedWorktree",
			],
		})
		.changeTick("edit", {
			gives: [
				"read",
				"setGoal",
				"setInstructions",
				"addFiles",
				"removeFile",
				"setPin",
				"setMemory",
				"addKnowledge",
				"correctKnowledge",
				"archiveKnowledge",
				"restoreKnowledge",
				"setKnowledgeAlwaysInclude",
				"setReacts",
				"setClassifierRouting",
				"setUnavailableDefault",
				"setPlace",
				"addView",
				"setView",
				"removeView",
				"setRoles",
				"setProjectSkill",
				"setThreadLimit",
				"setExecutingLimit",
				"reviewThread",
			],
		}),
);

/**
 * Version 4 adds Pi-wide default roles and per-role skills: the stored `roles` state member is now the project's own
 * list (each role may carry `skills`), `rolesSource` says whether the project follows Pi's defaults or its own list,
 * `effectiveRoles` is the list the project routes with now, and `piRolesState` says how the server's live read of Pi's
 * defaults stands (`ready`, `loading` or `failed`, never throwing). `usePiRoles` (people edit tick) resets the
 * project to Pi's defaults. Version 1, 2 and 3 holders keep their exact contracts (state `roles` mapped back to
 * `ModelRoleV1`), so `thingServer` accepts them (`accepts` for versions 1 to 3 with the roles mapping; version 5 adds
 * the worktree mappings on top and serves version 4 holders too).
 */
export const ProjectKindV4 = ProjectKindV3.evolve((e) =>
	e
		.state("roles", RolesV4)
		.addState("rolesSource", RolesSource)
		.addState("effectiveRoles", RolesV4)
		.addState("piRolesState", RoleDefaultsState)
		.method("setRoles", obj({ roles: RolesV4 }), nul())
		.addMethod("usePiRoles", obj({}), nul())
		.changeTick("read", {
			gives: [
				"goal",
				"instructions",
				"notes",
				"plans",
				"reports",
				"files",
				"pins",
				"outputs",
				"pulls",
				"refreshPulls",
				"memory",
				"reacts",
				"classifierRouting",
				"unavailableDefault",
				"places",
				"views",
				"roles",
				"rolesSource",
				"effectiveRoles",
				"piRolesState",
				"noticed",
				"nudged",
				"maxThreads",
				"maxExecuting",
				"admissions",
				"refusals",
				"asked",
				"outbox",
				"verified",
				"knowledge",
				"notices",
				"worktrees",
				"skills",
			],
		})
		.changeTick("edit", {
			gives: [
				"read",
				"setGoal",
				"setInstructions",
				"addFiles",
				"removeFile",
				"setPin",
				"setMemory",
				"addKnowledge",
				"correctKnowledge",
				"archiveKnowledge",
				"restoreKnowledge",
				"setKnowledgeAlwaysInclude",
				"setReacts",
				"setClassifierRouting",
				"setUnavailableDefault",
				"setPlace",
				"addView",
				"setView",
				"removeView",
				"setRoles",
				"usePiRoles",
				"setProjectSkill",
				"setThreadLimit",
				"setExecutingLimit",
				"reviewThread",
			],
		}),
);

/** The arguments of `bindWorktree` in version 5: a spawn's claim id (`claim`) and the orchestrator's key (`main`) join `id`, `owner` and `by`. */
export const BindWorktreeArgsV5 = obj({
	id: str({ min: 1, max: 32 }),
	owner: ConversationKey,
	by: ConversationKey,
	claim: opt(str({ min: 1, max: WORKTREE_CLAIM_MAX })),
	main: opt(ConversationKey),
});

/** The arguments of `releasedWorktree` in version 5: who releases it (`by`, with the orchestrator's key `main` allowed) and, when a removal hold exists, the removal attempt's `token` that may finish it. */
export const ReleasedWorktreeArgsV5 = obj({
	id: str({ min: 1, max: 32 }),
	by: opt(ConversationKey),
	removal: opt(str({ min: 1, max: WORKTREE_REMOVAL_TOKEN_MAX })),
	main: opt(ConversationKey),
});

/** The arguments of `claimWorktree`: the worktree's `id`, the spawn call's id (`claim`) and its caller (`by`, with the orchestrator's key `main` allowed when it is the session's orchestrator). */
export const ClaimWorktreeArgs = obj({
	id: str({ min: 1, max: 32 }),
	claim: str({ min: 1, max: WORKTREE_CLAIM_MAX }),
	by: ConversationKey,
	main: opt(ConversationKey),
});

/** The arguments of `beginWorktreeRemoval`: the worktree's `id`, the calling conversation (`by`, with the orchestrator's key `main` when it is the session's orchestrator) and this attempt's unique `token`. */
export const BeginWorktreeRemovalArgs = obj({
	id: str({ min: 1, max: 32 }),
	by: ConversationKey,
	token: str({ min: 1, max: WORKTREE_REMOVAL_TOKEN_MAX }),
	main: opt(ConversationKey),
});

/** Dropping this attempt's removal hold when git refused to remove the worktree: the worktree's `id`, its `by` and the attempt's `token`. */
export const CancelWorktreeRemovalArgs = obj({
	id: str({ min: 1, max: 32 }),
	by: ConversationKey,
	token: str({ min: 1, max: WORKTREE_REMOVAL_TOKEN_MAX }),
});

/** Renewing this attempt's removal hold while its git runs: the worktree's `id`, its `by` and the attempt's `token`. */
export const RenewWorktreeRemovalArgs = obj({
	id: str({ min: 1, max: 32 }),
	by: ConversationKey,
	token: str({ min: 1, max: WORKTREE_REMOVAL_TOKEN_MAX }),
});

/** Dropping a spawn's claim when the spawn failed or was refused: the worktree's `id`, the claim's call id (`claim`) and its caller (`by`). */
export const ReleaseWorktreeClaimArgs = obj({
	id: str({ min: 1, max: 32 }),
	claim: str({ min: 1, max: WORKTREE_CLAIM_MAX }),
	by: ConversationKey,
});

/**
 * Version 5 hardens worktree ownership on top of version 4's general settings. A spawn's claim on a provisioned,
 * unowned worktree is part of the record (`Worktree.claim`), taken, bound and dropped atomically by the server
 * (`claimWorktree`, `bindWorktree`, `releaseWorktreeClaim`), so two spawns into one worktree cannot both pass and
 * leave a thread there unowned. A removal takes its own token-fenced hold (`Worktree.removal`,
 * `beginWorktreeRemoval`, `renewWorktreeRemoval`, `cancelWorktreeRemoval`) before git runs. The worktree methods check
 * who is calling: `bindWorktree` and `releasedWorktree` take `by` and `releasedWorktree` requires it (only the
 * provisioner, the owning thread, a claim's starter or the session's orchestrator `main` may bind or release a
 * worktree), and the new claim and removal methods are given to the write tick. Version 4 (general settings) and older
 * holders keep their exact contracts apart from the worktree members changed here, which `accepts` on the server maps
 * back for versions 1 through 4.
 */
export const ProjectKindV5 = ProjectKindV4.evolve((e) =>
	e
		.state("worktrees", Worktrees)
		.args("reserveWorktree", obj({ worktree: Worktree }))
		.result("reserveWorktree", obj({ worktree: Worktree, existing: bool() }))
		.result("provisionedWorktree", Worktree)
		.args("bindWorktree", BindWorktreeArgsV5)
		.result("bindWorktree", Worktree)
		.args("releasedWorktree", ReleasedWorktreeArgsV5)
		.addMethod("claimWorktree", ClaimWorktreeArgs, Worktree)
		.addMethod("releaseWorktreeClaim", ReleaseWorktreeClaimArgs, nul())
		.addMethod("beginWorktreeRemoval", BeginWorktreeRemovalArgs, Worktree)
		.addMethod("cancelWorktreeRemoval", CancelWorktreeRemovalArgs, nul())
		.addMethod("renewWorktreeRemoval", RenewWorktreeRemovalArgs, nul())
		.changeTick("write", {
			gives: [
				"read",
				"setNote",
				"setPlan",
				"setReport",
				"addFiles",
				"addPulls",
				"remember",
				"editMemory",
				"pullNews",
				"newsTold",
				"showArtifact",
				"claimNotice",
				"enqueueOutbox",
				"outboxAck",
				"outboxFail",
				"nudgeTold",
				"admitSpawn",
				"attachAdmission",
				"failAdmission",
				"releaseAdmission",
				"cancelIntent",
				"promoteQueued",
				"reconcileAdmission",
				"claimStart",
				"refuseThread",
				"clearRefusal",
				"asked",
				"questionSettled",
				"setVerified",
				"learn",
				"unlearn",
				"notice",
				"reserveWorktree",
				"provisionedWorktree",
				"bindWorktree",
				"releasedWorktree",
				"claimWorktree",
				"releaseWorktreeClaim",
				"beginWorktreeRemoval",
				"cancelWorktreeRemoval",
				"renewWorktreeRemoval",
			],
		}),
);

/**
 * Version 6 adds compact dispatch/result receipts: the `receipts` state member (each thread's resolved role, model
 * route including the offered backup used, advisory tools, guidance-only skill names, whether a playbook was
 * appended, start location and the last person review request), the agent write-tick `recordReceipt` method the
 * worker calls when a spawn/update resolves, and the read-tick `receipts` member. Version 5 keeps its exact
 * fingerprint (`2d6f5ce4f296ec53`); older holders keep their exact contracts through `accepts` (versions 1 to 5).
 */
export const ProjectKindV6 = ProjectKindV5.evolve((e) =>
	e
		.addState("receipts", ReceiptsV6)
		.addMethod("recordReceipt", obj({ conversation: ConversationKey, dispatch: ReceiptDispatchV6 }), nul())
		.changeTick("read", {
			gives: [
				"goal",
				"instructions",
				"notes",
				"plans",
				"reports",
				"files",
				"pins",
				"outputs",
				"pulls",
				"refreshPulls",
				"memory",
				"reacts",
				"classifierRouting",
				"unavailableDefault",
				"places",
				"views",
				"roles",
				"rolesSource",
				"effectiveRoles",
				"piRolesState",
				"noticed",
				"nudged",
				"maxThreads",
				"maxExecuting",
				"admissions",
				"refusals",
				"asked",
				"outbox",
				"verified",
				"knowledge",
				"notices",
				"worktrees",
				"skills",
				"receipts",
			],
		})
		.changeTick("write", {
			gives: [
				"read",
				"setNote",
				"setPlan",
				"setReport",
				"addFiles",
				"addPulls",
				"remember",
				"editMemory",
				"pullNews",
				"newsTold",
				"showArtifact",
				"claimNotice",
				"enqueueOutbox",
				"outboxAck",
				"outboxFail",
				"nudgeTold",
				"admitSpawn",
				"attachAdmission",
				"failAdmission",
				"releaseAdmission",
				"cancelIntent",
				"promoteQueued",
				"reconcileAdmission",
				"claimStart",
				"refuseThread",
				"clearRefusal",
				"asked",
				"questionSettled",
				"setVerified",
				"learn",
				"unlearn",
				"notice",
				"reserveWorktree",
				"provisionedWorktree",
				"bindWorktree",
				"releasedWorktree",
				"claimWorktree",
				"releaseWorktreeClaim",
				"beginWorktreeRemoval",
				"cancelWorktreeRemoval",
				"renewWorktreeRemoval",
				"recordReceipt",
			],
		}),
);

/**
 * Version 7 adds the project's local, metadata-only trace ledger: the `trace` state member (a bounded, versioned list
 * of `TraceEvent`s with drop counters) and the `recordTrace` method, given to the write tick (agents and the server),
 * with the read tick exposing the ledger read-only for diagnostics. It evolves live version 6 (the review receipts
 * shape, fingerprint `12fc65097cbad246`), which keeps its exact contract; versions 1 to 6 holders are accepted
 * (`accepts` in the server) and simply do not see the added members.
 */
export const ProjectKindV7 = ProjectKindV6.evolve((e) =>
	e
		.addState("trace", TraceLedgerLegacy)
		.addMethod("recordTrace", obj({ event: TraceEventLegacy }), obj({ recorded: bool() }))
		.changeTick("read", {
			gives: [
				"goal",
				"instructions",
				"notes",
				"plans",
				"reports",
				"files",
				"pins",
				"outputs",
				"pulls",
				"refreshPulls",
				"memory",
				"reacts",
				"classifierRouting",
				"unavailableDefault",
				"places",
				"views",
				"roles",
				"rolesSource",
				"effectiveRoles",
				"piRolesState",
				"noticed",
				"nudged",
				"maxThreads",
				"maxExecuting",
				"admissions",
				"refusals",
				"asked",
				"outbox",
				"verified",
				"knowledge",
				"notices",
				"worktrees",
				"skills",
				"receipts",
				"trace",
			],
		})
		.changeTick("write", {
			gives: [
				"read",
				"setNote",
				"setPlan",
				"setReport",
				"addFiles",
				"addPulls",
				"remember",
				"editMemory",
				"pullNews",
				"newsTold",
				"showArtifact",
				"claimNotice",
				"enqueueOutbox",
				"outboxAck",
				"outboxFail",
				"nudgeTold",
				"admitSpawn",
				"attachAdmission",
				"failAdmission",
				"releaseAdmission",
				"cancelIntent",
				"promoteQueued",
				"reconcileAdmission",
				"claimStart",
				"refuseThread",
				"clearRefusal",
				"asked",
				"questionSettled",
				"setVerified",
				"learn",
				"unlearn",
				"notice",
				"reserveWorktree",
				"provisionedWorktree",
				"bindWorktree",
				"releasedWorktree",
				"claimWorktree",
				"releaseWorktreeClaim",
				"beginWorktreeRemoval",
				"cancelWorktreeRemoval",
				"renewWorktreeRemoval",
				"recordReceipt",
				"recordTrace",
			],
		}),
);

/**
 * Version 8 adds three things to live version 7 (the trace ledger, fingerprint `2fc6536b19a8c35e`), which keeps its
 * exact contract; versions 1 to 7 holders keep their exact shapes through `accepts` in the server:
 *
 * - Complexity levels on model roles: each role may carry a difficulty `level` (minimal, standard or high; missing
 *   still means standard) and the same name may appear at several levels; receipts and spawn-routed traces record the
 *   level requested and resolved.
 * - Pulse, the project's own gentle check clock: the `pulse` state member (whether it is on, whether it is paused,
 *   what and when to check, the scheduling runtime and a bounded ledger of finished and missed checks), the
 *   people-only methods on the edit tick (`setPulse`, `pausePulse`, `runPulseNow`) and the server's scheduling methods
 *   on the write tick (`claimPulseRun`, `completePulseRun`, `failPulseRun`, `missPulseRun`, `armPulse`).
 * - Metadata-only review states and a version 8 verdict schema: `reviews` holds explicit user-attention records
 *   (`needs-person`, metadata only, guarded by expected write identity; no output status is cleared or restored),
 *   `commitVerdict` writes the current verdict on the single `verified` value after checking expected verdict and
 *   review identities (one logically atomic value write, no provisional writes or cross-value rollback), and
 *   `setReviewState` guards hold set/clear writes. The read tick exposes `reviews` and the version 8 `verified` map.
 *
 * Roles, receipts and trace events are mapped without the level fields for older holders with `accepts`; versions 1
 * to 7 simply do not see the added members. A Pulse check in v1 is a deterministic, read-only project-state summary
 * recorded in the project's own history: no model call, no main-agent wake, no outbound message.
 *
 * Version 8 keeps its exact contract for holders built against it; the live kind evolved past it in version 9.
 */
export const ProjectKindV8 = ProjectKindV7.evolve((e) =>
	e
		.state("roles", Roles)
		.state("effectiveRoles", Roles)
		.state("receipts", Receipts)
		.state("trace", TraceLedger)
		.args("setRoles", obj({ roles: Roles }))
		.args("recordReceipt", obj({ conversation: ConversationKey, dispatch: ReceiptDispatch }))
		.args("recordTrace", obj({ event: TraceEvent }))
		.state("verified", VerifiedMapV8)
		.addState("reviews", Reviews)
		.addMethod(
			"setReviewState",
			obj({
				conversation: ConversationKey,
				expected: union([ReviewRecord, nul()]),
				state: union([ReviewRecordInput, nul()]),
			}),
			SetReviewStateResult,
		)
		.addMethod(
			"commitVerdict",
			obj({
				conversation: ConversationKey,
				expected: VerdictCommitExpectation,
				verdict: VerdictInput,
			}),
			CommitVerdictResult,
		)
		.addState("pulse", PulseStateV1)
		.addMethod("setPulse", obj({ enabled: bool(), config: PulseConfigV1 }), nul())
		.addMethod("pausePulse", obj({ paused: bool() }), nul())
		.addMethod("runPulseNow", obj({ op: opt(str({ min: 1, max: PULSE_OP_MAX })) }), PulseNowResult)
		.addMethod(
			"claimPulseRun",
			obj({
				now: int({ min: 0 }),
				runId: str({ min: 1, max: PULSE_RUN_ID_MAX }),
				trigger: PulseRunTrigger,
				slot: str({ max: PULSE_SLOT_MAX }),
				plannedAt: int({ min: 0 }),
			}),
			PulseClaimResult,
		)
		.addMethod(
			"completePulseRun",
			obj({
				now: int({ min: 0 }),
				runId: str({ min: 1, max: PULSE_RUN_ID_MAX }),
				outcome: oneOf("quiet", "changed", "failed"),
				summary: str({ max: PULSE_SUMMARY_MAX }),
				changes: arr(str({ max: PULSE_CHANGE_MAX }), { max: PULSE_CHANGES_MAX }),
				fingerprint: opt(str({ max: PULSE_FINGERPRINT_MAX })),
				counts: opt(PulseCountsSchema),
			}),
			PulseRecordResult,
		)
		.addMethod(
			"failPulseRun",
			obj({
				now: int({ min: 0 }),
				runId: str({ min: 1, max: PULSE_RUN_ID_MAX }),
				reason: str({ max: PULSE_SUMMARY_MAX }),
			}),
			PulseRecordResult,
		)
		.addMethod(
			"missPulseRun",
			obj({
				now: int({ min: 0 }),
				runId: str({ min: 1, max: PULSE_RUN_ID_MAX }),
				slot: str({ max: PULSE_SLOT_MAX }),
				plannedAt: int({ min: 0 }),
			}),
			nul(),
		)
		.addMethod("armPulse", obj({ now: int({ min: 0 }) }), nul())
		.changeTick("read", {
			gives: [
				"goal",
				"instructions",
				"notes",
				"plans",
				"reports",
				"files",
				"pins",
				"outputs",
				"pulls",
				"refreshPulls",
				"memory",
				"reacts",
				"classifierRouting",
				"unavailableDefault",
				"places",
				"views",
				"roles",
				"rolesSource",
				"effectiveRoles",
				"piRolesState",
				"noticed",
				"nudged",
				"maxThreads",
				"maxExecuting",
				"admissions",
				"refusals",
				"asked",
				"outbox",
				"verified",
				"knowledge",
				"notices",
				"worktrees",
				"skills",
				"receipts",
				"trace",
				"pulse",
				"reviews",
			],
		})
		.changeTick("write", {
			gives: [
				"read",
				"setNote",
				"setPlan",
				"setReport",
				"addFiles",
				"addPulls",
				"remember",
				"editMemory",
				"pullNews",
				"newsTold",
				"showArtifact",
				"claimNotice",
				"enqueueOutbox",
				"outboxAck",
				"outboxFail",
				"nudgeTold",
				"admitSpawn",
				"attachAdmission",
				"failAdmission",
				"releaseAdmission",
				"cancelIntent",
				"promoteQueued",
				"reconcileAdmission",
				"claimStart",
				"refuseThread",
				"clearRefusal",
				"asked",
				"questionSettled",
				"setVerified",
				"learn",
				"unlearn",
				"notice",
				"reserveWorktree",
				"provisionedWorktree",
				"bindWorktree",
				"releasedWorktree",
				"claimWorktree",
				"releaseWorktreeClaim",
				"beginWorktreeRemoval",
				"cancelWorktreeRemoval",
				"renewWorktreeRemoval",
				"recordReceipt",
				"recordTrace",
				"setReviewState",
				"commitVerdict",
				"claimPulseRun",
				"completePulseRun",
				"failPulseRun",
				"missPulseRun",
				"armPulse",
			],
		})
		.changeTick("edit", {
			gives: [
				"read",
				"setGoal",
				"setInstructions",
				"addFiles",
				"removeFile",
				"setPin",
				"setMemory",
				"addKnowledge",
				"correctKnowledge",
				"archiveKnowledge",
				"restoreKnowledge",
				"setKnowledgeAlwaysInclude",
				"setReacts",
				"setClassifierRouting",
				"setUnavailableDefault",
				"setPlace",
				"addView",
				"setView",
				"removeView",
				"setRoles",
				"usePiRoles",
				"setThreadLimit",
				"setExecutingLimit",
				"reviewThread",
				"setProjectSkill",
				"setPulse",
				"pausePulse",
				"runPulseNow",
			],
		}),
);

/**
 * Version 9 makes Pulse a list of pulse cards: the `pulse` state member holds `{ enabled, paused, cards }`, where each
 * card has its own name, schedule (daily, anchored interval with active hours, or five-field cron in a named IANA
 * zone), optional instruction, runtime and bounded ledger. It evolves version 8 (`ProjectKindV8`, fingerprint
 * `e060b851db56edd8`), which keeps its exact single-pulse contract; version 8 holders are accepted (`accepts` in the
 * server) and read the first card as their version 1 pulse. Edited on the people-only edit tick: `setPulse` (now only
 * the project's on/off switch), `addPulseCard`, `setPulseCard`, `removePulseCard`, `pausePulse` and `runPulseNow` (one
 * card, or the first when an older caller names none). The write-tick scheduling methods take the card's id (an older
 * caller may omit it: the card holding that run or next slot, or the first card). A check is still a deterministic,
 * read-only project-state summary in the project's own ledger: no model call, no main-agent wake, no outbound message.
 */
export const ProjectKind = ProjectKindV8.evolve((e) =>
	e
		.state("pulse", PulseState)
		.args("setPulse", obj({ enabled: bool() }))
		.addMethod("addPulseCard", PulseCardFields, PulseCardAdded)
		.addMethod("setPulseCard", PulseCardEdit, nul())
		.addMethod("removePulseCard", obj({ id: str({ min: 1, max: PULSE_CARD_ID_MAX }) }), nul())
		.args(
			"runPulseNow",
			obj({
				card: opt(str({ min: 1, max: PULSE_CARD_ID_MAX })),
				op: opt(str({ min: 1, max: PULSE_OP_MAX })),
			}),
		)
		.args(
			"claimPulseRun",
			obj({
				card: opt(str({ min: 1, max: PULSE_CARD_ID_MAX })),
				now: int({ min: 0 }),
				runId: str({ min: 1, max: PULSE_RUN_ID_MAX }),
				trigger: PulseRunTrigger,
				slot: str({ max: PULSE_SLOT_MAX }),
				plannedAt: int({ min: 0 }),
			}),
		)
		.args(
			"completePulseRun",
			obj({
				card: opt(str({ min: 1, max: PULSE_CARD_ID_MAX })),
				now: int({ min: 0 }),
				runId: str({ min: 1, max: PULSE_RUN_ID_MAX }),
				outcome: oneOf("quiet", "changed", "failed"),
				summary: str({ max: PULSE_SUMMARY_MAX }),
				changes: arr(str({ max: PULSE_CHANGE_MAX }), { max: PULSE_CHANGES_MAX }),
				fingerprint: opt(str({ max: PULSE_FINGERPRINT_MAX })),
				counts: opt(PulseCountsSchema),
			}),
		)
		.args(
			"failPulseRun",
			obj({
				card: opt(str({ min: 1, max: PULSE_CARD_ID_MAX })),
				now: int({ min: 0 }),
				runId: str({ min: 1, max: PULSE_RUN_ID_MAX }),
				reason: str({ max: PULSE_SUMMARY_MAX }),
			}),
		)
		.args(
			"missPulseRun",
			obj({
				card: opt(str({ min: 1, max: PULSE_CARD_ID_MAX })),
				now: int({ min: 0 }),
				runId: str({ min: 1, max: PULSE_RUN_ID_MAX }),
				slot: str({ max: PULSE_SLOT_MAX }),
				plannedAt: int({ min: 0 }),
			}),
		)
		.args("armPulse", obj({ card: opt(str({ min: 1, max: PULSE_CARD_ID_MAX })), now: int({ min: 0 }) }))
		.changeTick("edit", {
			gives: [
				"read",
				"setGoal",
				"setInstructions",
				"addFiles",
				"removeFile",
				"setPin",
				"setMemory",
				"addKnowledge",
				"correctKnowledge",
				"archiveKnowledge",
				"restoreKnowledge",
				"setKnowledgeAlwaysInclude",
				"setReacts",
				"setClassifierRouting",
				"setUnavailableDefault",
				"setPlace",
				"addView",
				"setView",
				"removeView",
				"setRoles",
				"usePiRoles",
				"setThreadLimit",
				"setExecutingLimit",
				"reviewThread",
				"setProjectSkill",
				"setPulse",
				"pausePulse",
				"runPulseNow",
				"addPulseCard",
				"setPulseCard",
				"removePulseCard",
			],
		}),
);

/** A project's id. */
export type ProjectId = IdOf<typeof ProjectKind>;

/**
 * The Pi-level general settings, version 1 (`apo.project-orchestrator.settings`): one seeded configuration thing in Pi,
 * fixed there, holding the default model roles projects that use Pi defaults follow. Empty until a person saves
 * roles, so seeding changes no project's routing. Version 2 adds the Pi-wide default for classifier routing new
 * projects start with (`classifierRouting`, default off) and the people-only `setClassifierRouting` method; the saved
 * default roles are untouched (the stored roles value keeps its version 1 shape). Version 3 evolves the roles state
 * and `setRoles` to `ModelRole` with its complexity level (the stored `default-roles` value becomes version 2). Both
 * ticks stay people-only. Read by people (Viewer), edited with Edit; projects resolve the live values on the server.
 * No agent tool changes it.
 */
export const ProjectSettingsKindV1 = projectsPlugin.thing("settings", {
	version: 1,
	state: { roles: RolesV4 },
	methods: {
		/** Replaces Pi's default model roles. */
		setRoles: method(obj({ roles: RolesV4 }), nul()),
	},
	ticks: {
		// Both ticks are people-only: no agent (a session's worker, even granted a role on the seed) can read or edit
		// Pi's default roles; projects resolve them on the server through the root.
		read: {
			label: messages.message("tickRead"),
			for: "people",
			gives: ["roles"],
			atLeast: viewer,
		},
		edit: {
			label: messages.message("tickEdit"),
			for: "people",
			gives: ["read", "setRoles"],
			atLeast: editor,
		},
	},
	input: obj({}),
	seed: { name: "Project Orchestrator", input: {} },
});

export const ProjectSettingsKindV2 = ProjectSettingsKindV1.evolve((e) =>
	e
		.addState("classifierRouting", bool())
		.addMethod("setClassifierRouting", obj({ classifierRouting: bool() }), nul())
		.changeTick("read", { gives: ["roles", "classifierRouting"] })
		.changeTick("edit", { gives: ["read", "setRoles", "setClassifierRouting"] }),
);

/** Version 3 evolves the saved default roles to `ModelRole` with its complexity level; version 2 keeps its fingerprint. */
export const ProjectSettingsKind = ProjectSettingsKindV2.evolve((e) =>
	e.state("roles", Roles).args("setRoles", obj({ roles: Roles })),
);

/** A Pi-level settings thing's id. */
export type ProjectSettingsId = IdOf<typeof ProjectSettingsKind>;

/** A thread's assigned model role family by its conversation. */
export const ThreadRolesMap = map(RoleName);
export type ThreadRolesMap = Static<typeof ThreadRolesMap>;

/** The complexity level of each thread's assigned role by its conversation (missing means standard). */
export const ThreadRoleLevelsMap = map(Complexity);
export type ThreadRoleLevelsMap = Static<typeof ThreadRoleLevelsMap>;

/**
 * The project's assigned model roles per thread, keyed by session: what the worker records when it spawns or updates a
 * thread with a role, and what the composer's profile field reads for that conversation. Version 2 adds each
 * thread's role complexity level (`levels`) and the optional `level` on `setRole`, so a later-turn role reminder and
 * the intercom roster keep a non-standard level such as `coding/minimal`; version 1 holders read `roles` unchanged.
 * Served on the server; the canonical declaration, with agent-profiles keeping a local copy to read it.
 */
export const ThreadRoles = projectsPlugin.remote("thread-roles", {
	version: 2,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { roles: ThreadRolesMap, levels: ThreadRoleLevelsMap },
	methods: {
		/** Assigns the model role `role` and its `level` to `conversation`, or clears it when `role` is left out. */
		setRole: method(obj({ conversation: ConversationKey, role: opt(RoleName), level: opt(Complexity) }), nul()),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["roles", "levels"] },
		write: { label: messages.message("tickRead"), gives: ["read", "setRole"] },
	},
});

/**
 * The session's peer intercom (agent-only, server-served): bounded one-way follow-ups between a project's threads and
 * the orchestrator's roster. The server keeps the durable per-recipient outbox in a server-private, session-keyed
 * document (never in project state or its broad read tick); only a session's own worker may call it, and every call
 * checks sender and recipient membership against the session's agent thing. Delivery is a queued/admitted input, not a
 * read receipt; no broadcast or wildcard audience exists.
 */
export const Intercom = projectsPlugin.remote("intercom", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		/** One-time binding of this session worker incarnation to a server-issued intercom secret. */
		bind: method(obj({}), IntercomBindResult),
		/** Persists one logical follow-up batch for explicit thread names, with per-recipient admission receipts. */
		send: method(IntercomSendArgs, IntercomSendResult),
		/** Marks a pending recipient row admitted by Pi after its direct submission succeeded. */
		ack: method(IntercomAckArgs, nul()),
		/** Records a failed direct submission (retry with backoff, or dead-letter). */
		fail: method(IntercomFailArgs, nul()),
		/** Reads the calling sender's own bounded delivery status (never another sender's; never a body). */
		status: method(IntercomStatusArgs, IntercomStatusResult),
		/** Due pending rows of this session's project, only for the authenticated worker retry path. */
		due: method(IntercomDueArgs, arr(IntercomMessage, { max: 50 })),
		/** Atomically rechecks wake eligibility and reserves an idle slot for one due retry row. */
		claimRetry: method(IntercomRetryArgs, IntercomRetryResult),
		/** Revalidates current full wake eligibility and reserves atomically before the worker submits a queued/replayed row. */
		claimDelivery: method(IntercomClaimDeliveryArgs, IntercomRetryResult),
	},
});

/** Whether a person lists a session under Project Orchestrator in their sidebar. */
export const Listed = projectsPlugin.mark("listed", bool(), false);

/** The sessions a person lists as projects, the newest activity first. */
export const ProjectSessions = projectsPlugin.selection("sessions", {
	kinds: [SessionWorkspace],
	depth: "below",
	where: marked(Listed, true),
	sort: [{ by: "touchedAt", dir: "desc" }],
});

/** Every project of the Pi: what the server's watch of pull requests goes through. */
export const Projects = projectsPlugin.selection("projects", {
	kinds: [ProjectKind],
	depth: "everything",
	sort: [{ by: "touchedAt", dir: "desc" }],
});

/** Everything living in a session, the newest first: the page picks what people open (documents, widgets, boards). */
export const SessionItems = projectsPlugin.selection("session-items", {
	kinds: "all",
	depth: "here",
	sort: [{ by: "touchedAt", dir: "desc" }],
});
