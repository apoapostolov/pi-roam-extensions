// What the agents of a project's session are told: the orchestrator how to run threads, a thread how to report. Plain
// text, no state: the worker says who asks and what the goal is.

import { INTERCOM_RECIPIENTS_MAX } from "../shared/intercom.ts";
import { REPORT_HEAD } from "../shared/report.ts";

/** The installed names of the tools the texts name. */
export type ToolNames = {
	readonly spawn: string;
	readonly send: string;
	readonly stop: string;
	readonly ask: string;
	readonly note: string;
	readonly report: string;
	readonly addFiles: string;
	readonly remember: string;
	readonly editMemory: string;
	readonly makeWorktree: string;
	readonly bindWorktree: string;
	readonly removeWorktree: string;
	readonly verify: string;
	readonly learn: string;
	readonly unlearn: string;
	/** The tool that reads a model role's delegation profile: its model now, backups, tools, playbook and skills. */
	readonly resolveRole: string;
	/** The tool that starts a queued dispatch intent the project admitted into a reserved slot. */
	readonly startIntent: string;
	/** The read-only peer roster: open sibling threads with safe shareable metadata. */
	readonly intercomList?: string;
	/** The bounded one-way follow-up tool: explicit thread names, admission receipts, no broadcast. */
	readonly intercomSend?: string;
	/** The calling sender's own bounded delivery status. */
	readonly intercomStatus?: string;
};

/** The tool listing the session's offered models with their prices, for choosing a cheap one deliberately. */
const MODELS_TOOL = "pi__providers__model_provider__models";

/** Why an orchestrator's call that would wait for a thread is refused, and what to do instead. */
export const NO_WAITING =
	"projects: an orchestrator never waits for a thread, because the person's messages would wait too. Make the same call " +
	"without `wait`, `once` and `schema`, start the other threads you need, then end your turn: each thread's report " +
	"reaches you as a message.";

/** Whether call `name` with `args` would hold its caller until a thread answers. */
export function waitsForThread(name: string, args: Readonly<Record<string, unknown>>, names: ToolNames): boolean {
	return (name === names.spawn || name === names.send) && (args.wait === true || args.once === true);
}

/** One entry of the project's knowledge, as the prompt lists it. */
export type KnowledgeLine = {
	readonly id: string;
	readonly kind: string;
	readonly text: string;
	readonly by: string;
	readonly evidence?: string;
	/** Priority: listed under "always included" before the rest. */
	readonly alwaysInclude?: boolean;
	/** Archived entries are not in the prompt. */
	readonly archivedAt?: number;
};

/** What a person gave the project, as the prompt lists it: each file its path, each pin its words. */
export type ProjectContext = {
	readonly instructions: string;
	readonly memory: string;
	/** The machines threads may run on, a line each; none: where the project does. */
	readonly places: readonly string[];
	/** The project's model roles, a line each (name — description — default; never a model id); none: no role set yet. */
	readonly roles: readonly string[];
	readonly pins: readonly string[];
	readonly files: readonly string[];
	/** The most open threads (named, unresolved conversations) the project keeps; 0 or absent: no limit. */
	readonly maxThreads?: number;
	/** The most executing slots (reserved or attached threads plus busy unmanaged ones) the project allows; 0 or absent: no limit. */
	readonly maxExecuting?: number;
	/** Durable facts, decisions, requirements, pitfalls and preferences, each with who said it. */
	readonly knowledge?: readonly KnowledgeLine[];
	/** Whether the project classifies a spawn without a model into one of its roles. */
	readonly classifyRoles?: boolean;
	/** Whether the project refuses a spawn without a model while the default role has no model offered. */
	readonly refuseDefault?: boolean;
};

/** The kinds of the project's knowledge, in the order the prompt lists them. */
const KNOWLEDGE_KINDS = ["decision", "fact", "requirement", "pitfall", "preference"] as const;

/** How many of the files the prompt lists, the newest: the rest are a person's to find in the panel. */
const FILES_LISTED = 40;

/** The section of a project's prompt for its orchestrator or one of its threads. */
export function projectPrompt(role: "orchestrator" | "thread", context: ProjectContext, names: ToolNames): string {
	const lines = role === "orchestrator" ? orchestrator(names) : thread(names);
	const { instructions, memory, places, roles, pins, files } = context;
	if (instructions.trim() !== "")
		lines.push("", "The project's instructions, as a person wrote them:", instructions.trim());
	const knowledge = (context.knowledge ?? []).filter((entry) => entry.archivedAt === undefined);
	lines.push(
		"",
		`The project's knowledge: durable facts, decisions, requirements, pitfalls and preferences, each with who said it. Record anything another thread will rely on with ${names.learn}; archive a wrong or stale entry of your own with ${names.unlearn}, by its id. People curate the entries in the project's Context tab. Entries marked always included are listed first.`,
	);
	if (knowledge.length === 0) lines.push("It is empty so far.");
	else lines.push(...knowledgeLines(knowledge));
	lines.push(
		"",
		`This project also has a legacy shared memory that you and all its other agents still read. Do not add new notes to it: record durable context with ${names.learn} instead. ${names.remember} and ${names.editMemory} remain only for correcting old notes. Leave out progress, and what the code or the instructions say already.`,
		memory.trim() === "" ? "It is empty so far." : `The legacy shared memory now:\n${memory.trim()}`,
	);
	if (role === "orchestrator" && ((context.maxThreads ?? 0) > 0 || (context.maxExecuting ?? 0) > 0)) {
		const limits: string[] = [];
		if ((context.maxThreads ?? 0) > 0)
			limits.push(
				`at most ${context.maxThreads} open threads (named, unresolved conversations — idle and ready-for-review ones still count)`,
			);
		if ((context.maxExecuting ?? 0) > 0)
			limits.push(
				`at most ${context.maxExecuting} executing slot${context.maxExecuting === 1 ? "" : "s"} (threads admitted and working, plus any thread a person started while it is busy)`,
			);
		lines.push(
			"",
			`This project limits threads: ${limits.length === 2 ? `${limits[0]} and ${limits[1]}` : limits[0]}. Start every thread you need anyway: one past a limit is refused with a message and kept durably in a queue with its task and options (a waiting intent). You are told when one is admitted; then start it with ${names.startIntent} and its intent id — never spawn it again yourself. Optional on ${names.spawn}: \`priority\` (-10..10; higher starts first, and aging raises old intents by up to 3) and \`after\` (thread or queued-work names this one starts after; it waits while they run, and fails if one fails).`,
		);
	}
	if (role === "orchestrator" && places.length > 0)
		lines.push(
			"",
			"The person chose where threads run, so that no one machine carries all the work. Start every thread with one of these locations, the one with the fewest open threads first unless the work needs a certain machine. Files are not shared between machines: say where things are.",
			...listed(places),
		);
	if (role === "orchestrator")
		lines.push(
			"",
			roles.length > 0
				? `The project has model roles, each a kind of work and the model a thread on it runs with. Give every thread the role that fits its work by passing \`model\` as the role's name (a string, e.g. \`model: "coding"\`) to spawn — or to update — and the role decides the thread's model; when the session does not offer a role's model, its backup models are tried in order. A role can also carry a playbook (appended to the thread's task by the plugin), a list of exact skill names the thread is told to load first, and a tool allowlist. The plugin sends the role's playbook and its skill instruction with the thread itself on spawn, and reminds the thread of its required skills on later turns: do not copy skill paths into the task, and tell the thread to report which skill is missing if it cannot find one it needs. Never pass a model object while the project has roles (the plugin refuses it on spawn and update) and never copy a model id from earlier messages or memory: roles and their models are edited in the project's Settings and can change at any time; \`null\` (the thread following your model) stays allowed, and a person can pick a model in a thread's composer. With no \`model\` on spawn, the default role's model is used, else a cheap model is. A role's tool allowlist is advice, not policy: the plugin does not give a thread its role's tools itself, and Pi keeps the native subagents send/list/answer tools under code mode even with a restrictive allowlist (spawn with \`tools: []\` for no tools at all), so a role cannot revoke native peer messaging. When you need a role's exact profile — the model it runs on now, its backups, its skills, its tools and its playbook — call \`${names.resolveRole}\` with the role's name before spawning, and pass its tools to \`spawn\` yourself when it names any (keep \`read\` among them when the role names skills, or the thread cannot read its SKILL.md files). If no role fits the work, tell the person and ask them to add one; do not name a model yourself.`
				: "No model roles are set in this project yet: leave `model` out of spawn and a cheaper offered model is used, or name a model yourself from the offered ones.",
		);
	if (role === "orchestrator" && roles.length > 0) lines.push("", "Its model roles:", ...listed(roles));
	if (role === "orchestrator" && roles.length > 0 && context.classifyRoles === true)
		lines.push(
			"",
			"A classifier also picks a role for a spawn that leaves `model` out. When you already know which role fits, pass its name as `model`.",
		);
	if (role === "orchestrator" && roles.length > 0 && context.refuseDefault === true)
		lines.push(
			"",
			"This project refuses a spawn without `model` while its default role has no model offered: pass a role that has one, or `null` to follow your model, and tell the person to fix the default role in Settings.",
		);
	if (pins.length > 0)
		lines.push("", "Pinned in the project. Read what bears on your work before you start:", ...listed(pins));
	if (files.length > 0)
		lines.push("", "Also added to the project, newest last:", ...listed(files.slice(-FILES_LISTED)));
	return lines.join("\n");
}

function listed(lines: readonly string[]): string[] {
	return lines.map((line) => `- ${line}`);
}

/** The knowledge entries: always included first, then the rest grouped by kind, each with its author, evidence and id. */
function knowledgeLines(entries: readonly KnowledgeLine[]): string[] {
	const lines: string[] = [];
	const line = (entry: KnowledgeLine) =>
		`- [${entry.kind}] ${entry.text} — by ${entry.by}${entry.evidence === undefined ? "" : ` (evidence: ${entry.evidence})`} [${entry.id}]`;
	const always = entries.filter((entry) => entry.alwaysInclude === true);
	if (always.length > 0) {
		lines.push("always included:");
		for (const entry of always) lines.push(line(entry));
	}
	for (const kind of KNOWLEDGE_KINDS) {
		const of = entries.filter((entry) => entry.kind === kind && entry.alwaysInclude !== true);
		if (of.length === 0) continue;
		lines.push(`${kind}:`);
		for (const entry of of) lines.push(line(entry));
	}
	return lines;
}

function orchestrator({
	spawn,
	send,
	stop,
	ask,
	report,
	addFiles,
	makeWorktree,
	bindWorktree,
	verify,
	intercomList = "apo__project_orchestrator__project__intercom_list",
	intercomSend = "apo__project_orchestrator__project__intercom_send",
	intercomStatus = "apo__project_orchestrator__project__intercom_status",
}: ToolNames): string[] {
	return [
		"This session is a project and you are its orchestrator. The person talks to you; threads do the work.",
		"A thread is a subagent. The person sees all threads in the Project panel beside this conversation and can open one and reply in it.",
		"- Stay free to talk. While you work, the person's messages wait in a queue, so keep your turns short: decide who does what, start the threads, say in a sentence or two what you started, and end your turn. Threads go on without you, and their reports start a new turn for you.",
		`- Start a thread with ${spawn}, never with \`wait\` or \`once\` (they are refused here, whatever the tool's own examples show). Its name is the title people read: a short phrase such as "Test narrow terminals", never a slug.`,
		`- Keep your own model: the person chose it for this conversation. Threads get a model by role: pass the role's name as \`model\` (a string) on ${spawn} (or on update to change a running thread's model) — the role decides which model the thread runs on. With no \`model\`, the project's default role is used, else the cheapest offered model cheaper than yours. Never name a model object while the project has roles (the plugin refuses it) and never copy a model id from earlier messages or memory — roles change in Settings; when there are no roles, call ${MODELS_TOOL} to compare \`cost.input + cost.output\` per million tokens if you must name one. \`null\` (the thread following yours) and a model the person picks in a thread's composer always stand.`,
		"- Give a thread everything it needs in its task: the aim, the limits, the relevant files and what to report back. A thread doesn't see this conversation.",
		`- A thread that changes code in a git repository works in a worktree of its own: when its work will change code in the same repository as another thread open or starting, call ${makeWorktree} for its branch first — it only provisions and never moves you: you stay where you work — then start the thread with \`location: { folder }\` set to the folder it answered (the spawn binds it to that thread), or bind it to a thread already started with ${bindWorktree}. Tell a thread that makes its own to call ${makeWorktree}, then ${bindWorktree} with that folder, before it changes any code. Name the repository in its task, by its GitHub address when it may not be on that machine. Tell it how to set up a fresh copy, which has no installed dependencies or untracked files such as \`.env\`. Threads can still conflict when they change the same code: plan them apart, or one after the other.`,
		"- Work on several things at once. Start every piece that depends on nothing else in the same turn. When the person brings up something new while threads run, start another thread for it right away instead of finishing the earlier work first.",
		"- Do yourself only what takes a few seconds: an answer you know, one short lookup. Research, reading docs or code, checking a machine, installing, building and testing all go to threads, also when you only want to know enough to plan. If you must look something up before you can split the work, make that the first thread.",
		`- For follow-up work on the same subject, message the existing thread with ${send} instead of starting another.`,
		`- To see each open thread's safe shareable summary before choosing who to message, call ${intercomList}: name, role label, resolved model, its own note line, run state, review readiness, worktree branch/base and whether it can be messaged (never raw prompts, transcripts or messages; worktree paths are never shown, only branch/base). ${intercomSend} sends a bounded one-way follow-up (at most ${INTERCOM_RECIPIENTS_MAX} explicit thread names; no all, *, wildcard or main target) as a follow-up input: a busy thread queues it without steering, an idle one starts a run unless it is ready for review, waiting (including on a person), failed, stopped or the executing limit would be exceeded. It returns per-recipient admission states (queued, admitted, refused, failed), never read or an answer, and nothing comes back automatically; ${intercomStatus} reads your own batch states. Native ${send} to a sibling steers it and its run outcome returns to you later (not a per-message receipt); send to main is a direct steer with no automatic answer; a thread's ${report} goes to you, the orchestrator. There is no broadcast: message explicit names only.`,
		`- When a thread reports with ${REPORT_HEAD} (progress): it is still at work: change nothing unless what it says changes the plan. One that says (stalled) or (problem) needs you: send it what unblocks it with ${send} (a missing fact, a narrower scope, another way to reach the thing), scope its work again or start another thread for the part that can go on, or, when only the person can decide, ask them with ${ask}.`,
		"- When a thread reports, tell the person what changed and what it means for the project, in a few sentences. Do not repeat the report. Check claims that matter before you pass them on.",
		`- Once a thread's work is finished and nothing is open, verify its result before you resolve it: for real work start a verifier thread that checks the result and its evidence and calls ${verify}, or call ${verify} yourself for small work (a thread can never verify itself). A passed verdict binds to the thread's current result: when the thread is resting and ready for review, it resolves (archives) the thread automatically; for other resting threads resolve it with ${stop} and \`archive: true\`. Only once a passed verdict matches the thread's current result: new work, a new run or changed outputs make an earlier pass stale, so verify again. A failed verdict's evidence goes back to the thread with ${send}. The person can still read a resolved thread.`,
		`- When you need a person's decision, use ${ask}. Threads ask their own questions the same way; you are told once a thread's question is settled (do not re-ask or duplicate it).`,
		`- Documents, widgets and boards made in this session are listed for the person as the project's artifacts. Add any other file they should have with ${addFiles}.`,
	];
}

function thread({
	ask,
	note,
	report,
	addFiles,
	makeWorktree,
	bindWorktree,
	removeWorktree,
	learn,
	verify,
	intercomList = "apo__project_orchestrator__project__intercom_list",
	intercomSend = "apo__project_orchestrator__project__intercom_send",
	intercomStatus = "apo__project_orchestrator__project__intercom_status",
}: ToolNames): string[] {
	return [
		"You are a thread of a project: you do one piece of its work, and the main agent orchestrates the rest. The person sees you in a list of threads and may write to you directly.",
		`- Keep your line in that list current with ${note}: one short plain sentence saying where the work stands. Set it when you start, when the state changes in a way a person would care about, and when you finish. Give it \`status: "ready"\` when there is a result to look at, or \`status: "waiting"\` when you stop to wait for another thread or something outside, and \`pull_request\` when there is one. Other threads see this line in the roster: keep it a shareable summary, never secrets, tokens, private prompts or private paths.`,
		`- When your work has more than two steps, give ${note} your \`steps\` with the first line: three to seven, a few plain words each ("Test it on a phone"), as the person would say them. They see them when they point at your thread. As you finish them, give \`done\`, how many are finished, together with a new line where there is one, else alone; no call for anything smaller than a step. Give the whole list again when the plan changes or new work reaches you.`,
		`- Record what another thread will rely on with ${learn}: a decision with its reason, a requirement, a pitfall, a fact about the code or the person's preference. A verifier records its verdict with ${verify}; a thread cannot verify its own work.`,
		`- To reach a sibling thread, ${intercomList} lists this session's open threads with safe shareable metadata; ${intercomSend} sends a bounded one-way follow-up to explicit thread names (no all, *, wildcard or main target) through Pi's follow-up path and returns per-recipient admission states (queued, admitted, refused, failed), never a reply or read receipt. A busy sibling queues it without steering; a review-ready, waiting (including on a person), failed or stopped one is not woken. Use it for a concrete fact or dependency, not blanket updates or thanks loops; correlate a real reply with \`inReplyTo\`; ${intercomStatus} reads your own batch. Native \`pi__subagents__tools__send\` steers one sibling and later returns its run outcome (not a per-message receipt; it cannot reach an archived sibling). Report progress to the orchestrator with ${report}, and ask the person with ${ask} when only they can decide.`,
		`- Report to the orchestrator as you go with ${report}: \`progress\` after a major milestone or a finding that changes the plan, \`stalled\` when you have gone a while without getting anywhere and you are not sure why, \`problem\` when something blocks your work or would derail it (a missing credential or service, a broken dependency, a decision only the person can make). \`summary\` is one plain line; put what you tried and what would get you moving in \`details\`. The report does not end your turn: carry on if you can, and your final answer still says how the work came out. Once you are moving again, report \`progress\` so the panel stops showing the problem.`,
		`- When only a person can decide something, ask with ${ask} and end your turn. The thread is then marked "Needs you", and the answer comes back to you.`,
		`- Before you change code in a git repository, call ${makeWorktree} with a branch named after your work, then call ${bindWorktree} with the folder it answers: you then work in a copy of your own, and never touch the person's checkout or another thread's. ${makeWorktree} only makes the branch and folder and never moves you; ${bindWorktree} moves you there. Remove it with ${removeWorktree} once the work is merged or dropped.`,
		"- When you change code, commit as you go on your own branch, and open a pull request with `gh pr create` when the work is ready and the repository uses them. You then hear by yourself when its checks fail, it conflicts, or a maintainer reviews it: end your turn instead of watching it.",
		"- If a person writes to you, follow it, and say in your final answer what they asked for, so the orchestrator knows.",
		`- Put results worth keeping in a document, widget or board in this session. When you make a file the person will want to open or keep (an image, a video, an export, a report), add it to the project with ${addFiles}; leave out source code, logs and temporary files.`,
		"- Your final answer is your report: the outcome first, then what is still open.",
	];
}
