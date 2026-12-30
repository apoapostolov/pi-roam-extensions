// The project's model roles: each names a kind of delegated work, the model a thread given that role runs on, and
// optionally its delegation profile — a playbook, the tools it reaches for and backup models. Pure: the server validates
// with it, the worker's model hook and `resolve_role` resolve through it, the prompt and panel share it, and the
// classifier routing turns a classifier's answer back into a role name without any I/O of its own.

import type { ModelChoice, ThinkingLevel } from "@earendil-works/pi-roam/v1/harness";
import type { ModelInfo, ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import {
	type Complexity,
	type ModelRole,
	ROLE_FALLBACKS_MAX,
	ROLE_PROMPT_MAX,
	ROLE_SKILLS_MAX,
	ROLE_TOOL_MAX,
	ROLE_TOOLS_MAX,
	type RoleDefaultsState,
	type RolesSource,
} from "../../contract.ts";
import type { ClassifyInput } from "./decision-contract.ts";
import { canonicalSkillName, skillNameProblem } from "./skills.ts";
import type { TraceFallback } from "./trace.ts";

/** Thinking levels, cheapest first: what a model's offered levels and a role's asked one are compared in. */
const THINKING: readonly ThinkingLevel[] = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];

/** A role name's pattern (as `RoleName` in the contract). */
const ROLE_NAME = /^[a-z][a-z0-9_-]*$/;

/** The complexity levels a role may carry, in schema order. */
export const COMPLEXITY_LEVELS: readonly Complexity[] = ["minimal", "standard", "high"];

/** How demanding each level is, for floors and comparisons. */
const COMPLEXITY_RANK: Readonly<Record<Complexity, number>> = { minimal: 0, standard: 1, high: 2 };

/** Whether `value` is a known complexity level. */
export function isComplexity(value: unknown): value is Complexity {
	return value === "minimal" || value === "standard" || value === "high";
}

/** A role's complexity level: its stored `level`, or standard when absent or invalid. */
export function roleLevel(role: Pick<ModelRole, "level">): Complexity {
	return isComplexity(role.level) ? role.level : "standard";
}

/** A complexity level from raw stored data: a known level, else standard (fail-open). */
export function complexityOf(value: unknown): Complexity {
	return isComplexity(value) ? value : "standard";
}

/**
 * `roles` as stored: role names and descriptions, playbook, tool names and skill names trimmed; blank playbooks, empty
 * tool or skill lists and empty backup lists left out (so an empty skills list is never saved). A blank skill name stays
 * in the list so `roleProblem` can report it, and duplicates stay so it can flag them.
 */
export function normaliseRole(role: ModelRole): ModelRole {
	const prompt = role.prompt?.trim() ?? "";
	const tools = (role.tools ?? []).map((tool) => tool.trim());
	const fallbacks = role.fallbacks ?? [];
	const skills = (role.skills ?? []).map((skill) => skill.trim());
	return {
		name: role.name.trim(),
		description: role.description.trim(),
		model: role.model,
		level: role.level ?? "standard",
		...(role.default === true ? { default: true } : {}),
		...(prompt === "" ? {} : { prompt }),
		...(tools.length === 0 ? {} : { tools }),
		...(fallbacks.length === 0 ? {} : { fallbacks: [...fallbacks] }),
		...(skills.length === 0 ? {} : { skills }),
	};
}

/** `roles` through `normaliseRole`, a new array (see `normaliseRole`). */
export function normaliseRoles(roles: readonly ModelRole[]): ModelRole[] {
	return roles.map(normaliseRole);
}

/** A role family name and raw level as a role identifier: `coding` for standard, `coding/high` or `coding/minimal` otherwise. */
export function roleIdentity(name: string, level?: unknown): string {
	const normalized = complexityOf(level);
	return normalized === "standard" ? name : `${name}/${normalized}`;
}

/** How a role is named in a prompt, error and `model` string: `coding` for standard, `coding/high` or `coding/minimal` otherwise. */
export function roleIdentifier(role: ModelRole): string {
	return roleIdentity(role.name, role.level);
}

/** A role reference as a person or agent writes it: a base name, or `name/level` for one level. */
export function parseRoleSpec(raw: string): { readonly name: string; readonly level?: Complexity } {
	const text = raw.trim();
	const slash = text.lastIndexOf("/");
	if (slash > 0) {
		const suffix = text
			.slice(slash + 1)
			.trim()
			.toLowerCase();
		if (isComplexity(suffix)) return { name: text.slice(0, slash).trim(), level: suffix };
	}
	return { name: text };
}

/** The order a missing level of a role family falls back in: requested first, then standard, high and minimal. */
export const ROLE_LEVEL_FALLBACK: readonly Complexity[] = ["standard", "high", "minimal"];

/** A role entry resolved from a base name and complexity level. */
export type RoleResolution = {
	readonly role: ModelRole;
	/** The level asked for (standard when none was named). */
	readonly requestedLevel: Complexity;
	/** True when the family had no entry at the requested level and another level of it was used. */
	readonly levelFallback: boolean;
};

/**
 * The role entry of family `name` at `level`, or the first entry of the same family in fallback order (requested,
 * standard, high, minimal); undefined when no role has that name. Case-insensitive on the name.
 */
export function resolveRoleEntry(
	roles: readonly ModelRole[],
	name: string,
	level: Complexity = "standard",
): RoleResolution | undefined {
	const wanted = name.trim().toLowerCase();
	const family = roles.filter((one) => one.name.trim().toLowerCase() === wanted);
	if (family.length === 0) return undefined;
	const exact = family.find((one) => roleLevel(one) === level);
	if (exact !== undefined) return { role: exact, requestedLevel: level, levelFallback: false };
	for (const candidate of ROLE_LEVEL_FALLBACK) {
		if (candidate === level) continue;
		const found = family.find((one) => roleLevel(one) === candidate);
		if (found !== undefined) return { role: found, requestedLevel: level, levelFallback: true };
	}
	return { role: family[0]!, requestedLevel: level, levelFallback: true };
}

/** What is wrong with one of a role's skill names, or none (the shared skill-name rule, worded for a role). */
function roleSkillProblem(role: string, raw: string): string | undefined {
	const problem = skillNameProblem(raw);
	return problem === undefined
		? undefined
		: `projects: the model role "${role}" names the skill "${canonicalSkillName(raw)}": ${problem.replace(/^projects: /, "")}`;
}

/**
 * What is wrong with `roles` as a project's model roles, or none: each name a role name and unique, each description
 * given, at most one default, at most twelve; and each profile within its bounds — a playbook of at most
 * `ROLE_PROMPT_MAX` characters, at most `ROLE_TOOLS_MAX` named tools each at most `ROLE_TOOL_MAX` characters and not
 * blank, at most `ROLE_FALLBACKS_MAX` backups, and at most `ROLE_SKILLS_MAX` exact skill names, each a plain skill name
 * (not a path, no line break or control character), case-sensitively unique. A skill name is never rejected because it
 * is not offered on this machine. Said in words the person reading the settings can act on.
 */
export function roleProblem(roles: readonly ModelRole[]): string | undefined {
	if (roles.length > 12) return "projects: a project keeps at most 12 model roles";
	const seen = new Set<string>();
	for (const role of roles) {
		const name = role.name.trim();
		if (!ROLE_NAME.test(name)) return `projects: "${name}" is not a role name (lowercase letters, digits, - and _)`;
		if (role.level !== undefined && !isComplexity(role.level))
			return `projects: the model role "${name}" has an unknown level "${String(role.level)}" (use minimal, standard or high)`;
		const level = roleLevel(role);
		const key = `${name.toLowerCase()}:${level}`;
		if (seen.has(key)) return `projects: two model roles are called "${name}" at the ${level} level`;
		seen.add(key);
		if (role.description.trim() === "") return `projects: the model role "${name}" needs a description`;
		if ((role.prompt ?? "").length > ROLE_PROMPT_MAX)
			return `projects: the playbook of the model role "${name}" is longer than ${ROLE_PROMPT_MAX} characters`;
		const tools = role.tools ?? [];
		if (tools.length > ROLE_TOOLS_MAX)
			return `projects: the model role "${name}" names more than ${ROLE_TOOLS_MAX} tools`;
		for (const tool of tools) {
			const trimmed = tool.trim();
			if (trimmed === "") return `projects: the model role "${name}" names a tool with no name`;
			if (trimmed.length > ROLE_TOOL_MAX)
				return `projects: the model role "${name}" names a tool longer than ${ROLE_TOOL_MAX} characters`;
		}
		if ((role.fallbacks ?? []).length > ROLE_FALLBACKS_MAX)
			return `projects: the model role "${name}" has more than ${ROLE_FALLBACKS_MAX} backup models`;
		const skills = role.skills ?? [];
		if (skills.length > ROLE_SKILLS_MAX)
			return `projects: the model role "${name}" names more than ${ROLE_SKILLS_MAX} skills`;
		const seenSkills = new Set<string>();
		for (const raw of skills) {
			const skill = raw.trim();
			if (skill === "") return `projects: the model role "${name}" names a skill with no name`;
			const problem = roleSkillProblem(name, skill);
			if (problem !== undefined) return problem;
			if (seenSkills.has(skill)) return `projects: the model role "${name}" names the skill "${skill}" twice`;
			seenSkills.add(skill);
		}
	}
	if (roles.filter((role) => role.default === true).length > 1)
		return "projects: only one model role can be the default";
	return undefined;
}

/** The offered thinking level closest to `wanted`: itself, else the next offered above it, else the highest offered. */
export function nearestThinking(offered: readonly ThinkingLevel[], wanted: ThinkingLevel): ThinkingLevel {
	if (offered.includes(wanted)) return wanted;
	const above = THINKING.slice(THINKING.indexOf(wanted) + 1).find((level) => offered.includes(level));
	if (above !== undefined) return above;
	return [...THINKING].reverse().find((level) => offered.includes(level)) ?? wanted;
}

/**
 * One model choice as `rows` offer it: its thinking clamped to a level the model has, and the model's own record; none
 * when no offered provider offers that model.
 */
export function offeredChoice(
	rows: readonly ProviderRows[],
	choice: ModelChoice,
): { readonly model: ModelChoice; readonly info: ModelInfo } | undefined {
	const info = rows
		.find(({ provider }) => provider === choice.provider)
		?.models.find(({ model }) => model === choice.model);
	if (info === undefined) return undefined;
	return { model: { ...choice, thinking: nearestThinking(info.thinkingLevels, choice.thinking) }, info };
}

/** The choices a role may run on, in the order a spawn tries them: its own model, then each backup. */
export function roleCandidates(role: ModelRole): readonly ModelChoice[] {
	return [role.model, ...(role.fallbacks ?? [])];
}

/**
 * Role `role`'s model as `rows` offer it: its own model when the session offers it, else the first backup the session
 * offers, in order; the choice with the thinking clamped to a level the model has, and the model's own record.
 * `backup` is the backup's place among the role's fallbacks when one is used (absent: the role's own model); none when
 * the session offers none of the role's models.
 */
export function offeredRole(
	rows: readonly ProviderRows[],
	role: ModelRole,
): { readonly model: ModelChoice; readonly info: ModelInfo; readonly backup?: number } | undefined {
	const primary = offeredChoice(rows, role.model);
	if (primary !== undefined) return primary;
	const fallbacks = role.fallbacks ?? [];
	for (let at = 0; at < fallbacks.length; at++) {
		const offered = offeredChoice(rows, fallbacks[at]!);
		if (offered !== undefined) return { ...offered, backup: at };
	}
	return undefined;
}

/** How a project's default role stands against the models a session offers. */
export type DefaultHealth =
	| { readonly state: "none" }
	| { readonly state: "unknown"; readonly role: ModelRole }
	| { readonly state: "healthy"; readonly role: ModelRole; readonly model: ModelChoice }
	| { readonly state: "backup"; readonly role: ModelRole; readonly model: ModelChoice; readonly backup: number }
	| { readonly state: "broken"; readonly role: ModelRole; readonly backups: number };

/**
 * How the default role of `roles` stands against `rows`, the models the session offers: `none` when no role is the
 * default; `unknown` while `rows` is undefined (models not loaded or unknown — no warning); `healthy` when its own
 * model is offered; `backup` when its own model is not offered but a backup is (that backup runs the thread);
 * `broken` when inventory is known and neither its own model nor any backup is offered (`backups`: how many it
 * names).
 */
export function defaultHealth(roles: readonly ModelRole[], rows: readonly ProviderRows[] | undefined): DefaultHealth {
	const role = roles.find((one) => one.default === true);
	if (role === undefined) return { state: "none" };
	if (rows === undefined) return { state: "unknown", role };
	const offered = offeredRole(rows, role);
	if (offered === undefined) return { state: "broken", role, backups: role.fallbacks?.length ?? 0 };
	if (offered.backup === undefined) return { state: "healthy", role, model: offered.model };
	return { state: "backup", role, model: offered.model, backup: offered.backup };
}

/**
 * The model a spawn without `model` gives the default role `role` against `rows`, the models the session offers, or
 * `undefined` when inventory is known and neither its own model nor any backup is offered (the spawn then falls
 * through to the cheapest offered model or is refused, per the project's setting). While `rows` is undefined (models
 * not loaded or unknown) its own model is passed through as configured, never refused.
 */
export function defaultModel(role: ModelRole, rows: readonly ProviderRows[] | undefined): ModelChoice | undefined {
	if (rows === undefined) return role.model;
	return offeredRole(rows, role)?.model;
}

/** A role's delegation profile, resolved against the models a session offers: what `resolve_role` answers. */
export type RoleProfile = {
	/** The role's name (its family name). */
	readonly role: string;
	/** The role entry's complexity level (standard when missing). */
	readonly level: Complexity;
	/** What the role is for. */
	readonly description: string;
	/** Whether it is the project's default role. */
	readonly default: boolean;
	/**
	 * The model a thread given this role would run on now: its own model when offered, else its first offered backup,
	 * with the thinking clamped to a level the model has. Null when the session offers none of the role's models.
	 */
	readonly model: ModelChoice | null;
	/** Whether the session offers at least one of the role's models (`model` is then not null). */
	readonly offered: boolean;
	/** The role's backups, in order, each with its thinking clamped where the session offers that model. */
	readonly fallbacks: readonly ModelChoice[];
	/** The tools the role reaches for (an allowlist), or null to inherit all of the orchestrator's. */
	readonly tools: readonly string[] | null;
	/** The role's playbook: how a thread of this role should work, or null when it has none. */
	readonly prompt: string | null;
	/** The exact skill names the role's threads are told to read first, always present (empty when none). */
	readonly skills: readonly string[];
};

/**
 * `role`'s delegation profile as `rows` offer it; `undefined` while the session's models are not known: then every
 * choice is as configured and `offered` is true, as the worker resolves the role.
 */
export function roleProfile(role: ModelRole, rows: readonly ProviderRows[] | undefined): RoleProfile {
	const prompt = role.prompt?.trim() ?? "";
	const tools = role.tools !== undefined && role.tools.length > 0 ? [...role.tools] : null;
	const skills = (role.skills ?? []).map((skill) => skill.trim()).filter((skill) => skill !== "");
	const fallbacks = role.fallbacks ?? [];
	const base = {
		role: role.name,
		level: roleLevel(role),
		description: role.description,
		default: role.default === true,
		tools,
		prompt: prompt === "" ? null : prompt,
		skills,
	};
	if (rows === undefined) return { ...base, model: role.model, offered: true, fallbacks: [...fallbacks] };
	const offered = offeredRole(rows, role);
	return {
		...base,
		model: offered?.model ?? null,
		offered: offered !== undefined,
		fallbacks: fallbacks.map((fallback) => offeredChoice(rows, fallback)?.model ?? fallback),
	};
}

/** The classifier question's id for the role family. */
export const CLASSIFY_QUESTION = "role";
/** The classifier question's id for the task's complexity level. */
export const CLASSIFY_COMPLEXITY_QUESTION = "complexity";
/** The option meaning no configured role fits: the spawn keeps today's default or cheapest model. */
export const CLASSIFY_OTHER = "other";
/** How long one classification may take: short, because role routing is advisory and must not hold a spawn. */
export const CLASSIFY_TIMEOUT_MS = 2_000;
/** The lowest confidence a classification needs to move a spawn to a role. */
export const CLASSIFY_MIN_CONFIDENCE = 0.55;
/** How far ahead of the next option the chosen role's probability must be. */
export const CLASSIFY_MIN_LEAD = 0.1;

/** What each complexity choice means to the classifier (the criteria descriptions it reads). */
export const CLASSIFY_COMPLEXITY_CRITERIA: Readonly<Record<Complexity, string>> = {
	high: "Deep or risky work: design, multi-file changes, tricky debugging, careful review, planning or a subtle fix.",
	standard: "The usual work: a clear task of moderate size, normal code changes, routine research, docs or tests.",
	minimal: "Small or quick work: a one-line fix, a quick lookup, a simple rename or a short answer.",
};

/** A role family's minimum level: review and planning are never routed below standard. */
const ROLE_COMPLEXITY_FLOOR: Readonly<Record<string, Complexity>> = {
	review: "standard",
	planning: "standard",
	plan: "standard",
};

/** The floor level for role family `role`, or undefined when it has none. */
export function complexityFloor(role: string): Complexity | undefined {
	return ROLE_COMPLEXITY_FLOOR[role.trim().toLowerCase()];
}

/** `level` raised to the role family's floor when it is below it. */
export function applyComplexityFloor(role: string, level: Complexity): Complexity {
	const floor = complexityFloor(role);
	if (floor === undefined) return level;
	return COMPLEXITY_RANK[level] < COMPLEXITY_RANK[floor] ? floor : level;
}

/** What a classification is asked about: the smallest useful state, never the transcript or the person's message. */
export type ClassifySubject = {
	readonly task: string;
	readonly name?: string;
	readonly goal?: string;
	readonly roles: readonly ModelRole[];
};

/**
 * The `Classifiers.classify` request for `subject`: two `choice` questions — the project's configured role families
 * plus `other`, and the task's complexity (high, standard or minimal) — a short timeout, and the task, thread name,
 * project goal and role descriptions (with their configured levels) as its state.
 */
export function classifierRequest(subject: ClassifySubject): ClassifyInput {
	const { task, name = "", goal = "", roles } = subject;
	const families = new Map<
		string,
		{ readonly name: string; readonly description: string; readonly levels: Complexity[] }
	>();
	for (const role of roles) {
		const key = role.name.toLowerCase();
		const level = roleLevel(role);
		const family = families.get(key);
		if (family === undefined) families.set(key, { name: role.name, description: role.description, levels: [level] });
		else if (!family.levels.includes(level)) family.levels.push(level);
	}
	const criteria: Record<string, string> = {};
	for (const family of families.values()) criteria[family.name] = family.description;
	criteria[CLASSIFY_OTHER] = "No suitable role, ordinary conversation, or insufficient information.";
	return {
		state: {
			task,
			threadName: name,
			projectGoal: goal,
			roles: [...families.values()].map(({ name: roleName, description, levels }) => ({
				name: roleName,
				description,
				levels: [...levels],
			})),
		},
		questions: {
			[CLASSIFY_QUESTION]: {
				type: "choice",
				instructions:
					"Which configured role best fits the delegated task? Choose other for chitchat, unclear, or no suitable role.",
				criteria,
			},
			[CLASSIFY_COMPLEXITY_QUESTION]: {
				type: "choice",
				instructions:
					"How demanding is the delegated task? Choose high for deep or risky work, standard for usual work, minimal for small or quick tasks.",
				criteria: {
					high: CLASSIFY_COMPLEXITY_CRITERIA.high,
					standard: CLASSIFY_COMPLEXITY_CRITERIA.standard,
					minimal: CLASSIFY_COMPLEXITY_CRITERIA.minimal,
				},
			},
		},
		timeoutMs: CLASSIFY_TIMEOUT_MS,
	};
}

/** What role routing reads of a classifier result (as `Classifiers.classify` answers it, checked defensively). */
export type Classification = {
	readonly stopReason?: string;
	readonly answers?: Readonly<
		Record<
			string,
			| {
					readonly type?: string;
					readonly choice?: unknown;
					readonly probabilities?: unknown;
					readonly confidence?: unknown;
			  }
			| undefined
		>
	>;
};

/** How sure a classification must be to count: product defaults, adjustable by the caller. */
export type ClassifyTolerance = {
	readonly minConfidence?: number;
	readonly minLead?: number;
};

/** A confident classifier role pick: its base name and complexity level (with the role family's floor applied). */
export type ClassifiedRole = {
	readonly role: string;
	readonly level: Complexity;
};

/** Whether one choice answer is confident enough and ahead enough of its runner-up. */
function confidentChoice(
	answer:
		| {
				readonly type?: string;
				readonly choice?: unknown;
				readonly probabilities?: unknown;
				readonly confidence?: unknown;
		  }
		| undefined,
	minConfidence: number,
	minLead: number,
	match: (label: string, choice: string) => boolean,
): string | undefined {
	if (answer === undefined || answer.type !== "choice") return undefined;
	if (typeof answer.choice !== "string") return undefined;
	const picked = answer.choice.trim();
	if (picked === "") return undefined;
	const confidence = answer.confidence;
	if (typeof confidence !== "number" || !Number.isFinite(confidence) || confidence < minConfidence) return undefined;
	const probabilities = answer.probabilities;
	if (typeof probabilities !== "object" || probabilities === null) return undefined;
	const entries = Object.entries(probabilities as Record<string, unknown>);
	if (entries.length === 0) return undefined;
	let winner: number | undefined;
	let runnerUp = 0;
	for (const [label, value] of entries) {
		if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
		if (match(label, picked)) winner = value;
		else runnerUp = Math.max(runnerUp, value);
	}
	if (winner === undefined || winner - runnerUp < minLead) return undefined;
	return picked;
}

/** The complexity answer, or standard when it is missing, unsure, malformed or unknown (backward compatible, fail-open). */
function chosenComplexity(result: Classification, tolerance: ClassifyTolerance): Complexity {
	const minConfidence = tolerance.minConfidence ?? CLASSIFY_MIN_CONFIDENCE;
	const minLead = tolerance.minLead ?? CLASSIFY_MIN_LEAD;
	const answer = result.answers?.[CLASSIFY_COMPLEXITY_QUESTION];
	const picked = confidentChoice(
		answer,
		minConfidence,
		minLead,
		(label, choice) => label.toLowerCase() === choice.toLowerCase(),
	);
	const level = picked?.toLowerCase();
	return isComplexity(level) ? level : "standard";
}

/**
 * The configured role and complexity a classification picked, or `undefined` for no override: one the provider
 * answered (`stop`), a `choice` naming a configured role family in any case with confidence at least
 * `minConfidence` and its probability at least `minLead` above the next-highest option's. The complexity question is
 * read when present with the same confidence and lead checks; a missing, unsure, malformed or unknown complexity
 * answer falls back to standard, and role families with a floor (review, planning) are raised to it. `other`, an
 * unknown label, a missing probability, a tie or a failed call all mean none: the spawn keeps the default role or the
 * cheapest model.
 */
export function classifiedRole(
	result: Classification | undefined,
	roles: readonly { readonly name: string }[],
	tolerance: ClassifyTolerance = {},
): ClassifiedRole | undefined {
	const minConfidence = tolerance.minConfidence ?? CLASSIFY_MIN_CONFIDENCE;
	const minLead = tolerance.minLead ?? CLASSIFY_MIN_LEAD;
	if (result?.stopReason !== "stop") return undefined;
	const answer = result.answers?.[CLASSIFY_QUESTION];
	if (answer === undefined || answer.type !== "choice") return undefined;
	if (typeof answer.choice !== "string") return undefined;
	const picked = answer.choice.trim();
	if (picked === "" || picked.toLowerCase() === CLASSIFY_OTHER) return undefined;
	const role = roles.find((one) => one.name.toLowerCase() === picked.toLowerCase());
	if (role === undefined) return undefined;
	const choice = confidentChoice(answer, minConfidence, minLead, (label) => label === answer.choice);
	if (choice === undefined) return undefined;
	const level = applyComplexityFloor(role.name, chosenComplexity(result, tolerance));
	return { role: role.name, level };
}

/**
 * The classifier's verdict for a spawn as one bounded fallback category, and the configured role and complexity it
 * picked when it picked one: `none` when a role was chosen, the reason otherwise (`classifier_other`,
 * `classifier_unknown_role`, `classifier_uncertain`), or a failure category when the call did not answer
 * (`classifier_timeout`, `classifier_unconfigured`, `classifier_error`). Pure: the worker's routing and the tests
 * share it.
 */
export function classifierVerdict(
	result: (Classification & { readonly errorKind?: unknown }) | undefined,
	roles: readonly { readonly name: string }[],
	tolerance: ClassifyTolerance = {},
): { readonly role?: string; readonly level?: Complexity; readonly category: TraceFallback } {
	if (result === undefined) return { category: "classifier_timeout" };
	if (result.stopReason !== "stop") {
		if (result.stopReason === "aborted") return { category: "classifier_timeout" };
		const kind = result.errorKind;
		if (kind === "timeout" || kind === "aborted") return { category: "classifier_timeout" };
		if (
			kind === "no-model-selected" ||
			kind === "selection-invalid" ||
			kind === "unknown-model" ||
			kind === "provider-not-ready"
		)
			return { category: "classifier_unconfigured" };
		return { category: "classifier_error" };
	}
	const picked = classifiedRole(result, roles, tolerance);
	if (picked !== undefined) return { role: picked.role, level: picked.level, category: "none" };
	const answer = result.answers?.[CLASSIFY_QUESTION];
	const choice = answer?.type === "choice" && typeof answer.choice === "string" ? answer.choice.trim() : "";
	if (choice === "" || choice.toLowerCase() === CLASSIFY_OTHER) return { category: "classifier_other" };
	if (!roles.some((one) => one.name.toLowerCase() === choice.toLowerCase()))
		return { category: "classifier_unknown_role" };
	return { category: "classifier_uncertain" };
}

/**
 * A role as the prompt lists it: its identifier (name, or name/level when not standard), what it is for, its backups,
 * skills, and whether it is the default.
 */
export function roleLine(role: ModelRole): string {
	const backups = role.fallbacks?.length ?? 0;
	const more = backups === 0 ? "" : ` (+${backups} backup${backups === 1 ? "" : "s"})`;
	const skills = role.skills?.length ?? 0;
	const skillWords = skills === 0 ? "" : ` (+${skills} skill${skills === 1 ? "" : "s"})`;
	const fallback = role.default === true ? " — default" : "";
	// Never the model id here: the orchestrator gives a thread its role by name, and the plugin resolves the model
	// (resolve_role reports it when the orchestrator needs to know). A model id in the prompt could be copied into a
	// spawn and go stale when a person changes the role in Settings.
	return `${roleIdentifier(role)} — ${role.description}${more}${skillWords}${fallback}`;
}

/**
 * The exact skill names as a JSON array of strings: whitespace inside a name (single or repeated spaces, tabs),
 * commas, quotes and backslashes stay exactly as stored, with JSON escaping any quote, backslash or control character.
 * A blank name is left out; no name is collapsed or trimmed, so a prompt reading the array back sees each name as it
 * is. Names are data, never a joined list punctuation could split.
 */
function skillNamesJson(skills: readonly string[]): string {
	return JSON.stringify(skills.filter((skill) => skill.trim() !== ""));
}

/** What a thread told to read skills must do: exact names, missing reporting, no guessed paths or bypassed limits. */
export const ROLE_SKILLS_NOTE =
	"Match each exact name in your available skills and read its SKILL.md at the listed location before starting.\nIf a skill is not listed or cannot be read, tell the orchestrator which skill is missing; do not guess a path or bypass restrictions.";

/**
 * The skills instruction lines for `names`: the exact names as a JSON array (`Skills to load first (JSON array of
 * exact names): ["a","b"]`) and the shared note under them. Empty when there are no names. The JSON keeps every name
 * exact — spaces, commas and quotes included — and escapes line breaks, so a name can never add a line of
 * instructions of its own.
 */
export function roleSkillsLines(names: readonly string[]): readonly string[] {
	const data = skillNamesJson(names);
	if (data === "[]") return [];
	return [`Skills to load first (JSON array of exact names): ${data}`, ...ROLE_SKILLS_NOTE.split("\n")];
}

/**
 * The section a spawn's task gains for `role` when any of its playbook, skills or tools is set: a `---` line, the
 * role's name and what it is for, the playbook, the skills to load first (exact names, the shared instruction) and the
 * tools it reaches for (`---` after). None when the role has none of them.
 */
export function roleTask(role: ModelRole): string | undefined {
	const prompt = role.prompt?.trim() ?? "";
	const skillLines = roleSkillsLines(role.skills ?? []);
	const tools = role.tools === undefined || role.tools.length === 0 ? "" : role.tools.join(", ");
	if (prompt === "" && skillLines.length === 0 && tools === "") return undefined;
	const lines = ["", "", "---", `Your role: ${roleIdentifier(role)} — ${role.description}`];
	if (prompt !== "") lines.push(prompt);
	lines.push(...skillLines);
	if (tools !== "") lines.push(`Tools this role reaches for: ${tools}`);
	lines.push("---");
	return lines.join("\n");
}

/**
 * The prompt section a thread gets on every turn after the spawn for its assigned `role`: the required skills to load
 * first (when the role names any) and the reminder to read any not yet loaded for this assignment and re-check when
 * its location changes. None when the role names no skills. The playbook stays on the spawn task; this only keeps the
 * skills instruction in force for the whole assignment.
 */
export function roleSkillsPrompt(role: ModelRole): string | undefined {
	const data = skillNamesJson(role.skills ?? []);
	if (data === "[]") return undefined;
	return [
		`Your assigned role: ${roleIdentifier(role)} — ${role.description}`,
		`Required skills for this assignment (JSON array of exact names): ${data}`,
		"Read any required skills not yet loaded for this assignment, and re-check when your location changes.",
		...ROLE_SKILLS_NOTE.split("\n"),
	].join("\n");
}

/** `task` with `role`'s playbook section appended when it has one; the task itself is kept as given. */
export function withRoleTask(task: string, role: ModelRole): string {
	const section = roleTask(role);
	return section === undefined ? task : `${task}${section}`;
}

/** One suggested role: its family, level and description, candidate models in order, and whether it is the default. */
const SUGGESTED: readonly {
	readonly name: string;
	readonly level: Complexity;
	readonly description: string;
	readonly models: readonly { readonly model: string; readonly thinking: ThinkingLevel }[];
	readonly default?: true;
}[] = [
	{
		name: "coding",
		level: "high",
		description: "Write, change and fix code: design, multi-file changes and tricky fixes",
		models: [{ model: "deepseek-v4.1-flash", thinking: "high" }],
		default: true,
	},
	{
		name: "coding",
		level: "standard",
		description: "Write, change and fix code",
		models: [
			{ model: "deepseek-v4.1-flash", thinking: "low" },
			{ model: "qwen3.8-flash", thinking: "low" },
		],
	},
	{
		name: "coding",
		level: "minimal",
		description: "Small, simple code changes and quick fixes",
		models: [
			{ model: "qwen3.8-flash", thinking: "minimal" },
			{ model: "hy4-flash", thinking: "off" },
			{ model: "deepseek-v4.1-flash", thinking: "low" },
		],
	},
	{
		name: "research",
		level: "standard",
		description: "Read code and docs, investigate, find out",
		models: [{ model: "gpt-5.6-luna", thinking: "medium" }],
	},
	{
		name: "review",
		level: "standard",
		description: "Check another thread's work and evidence",
		models: [{ model: "deepseek-v4-pro", thinking: "high" }],
	},
	{
		name: "writing",
		level: "standard",
		description: "Docs, summaries, reports",
		models: [{ model: "hy4-flash", thinking: "off" }],
	},
	{
		name: "testing",
		level: "standard",
		description: "Write and run tests",
		models: [{ model: "qwen3.8-flash", thinking: "low" }],
	},
];

/**
 * Whether a project's roles are the automatic suggested defaults: it follows Pi and Pi's saved default list is
 * empty. A person's saved defaults, a project's own list (including an explicit empty one) and unknown Pi defaults
 * are never automatic.
 */
export function usesAutomaticRoles(
	source: RolesSource,
	piRoles: readonly ModelRole[],
	piState: RoleDefaultsState | undefined = "ready",
): boolean {
	return source === "pi" && piRoles.length === 0 && (piState === undefined || piState === "ready");
}

/**
 * The roles a project routes with: its own saved list when it uses its own (including an explicit empty list that
 * disables roles); Pi's saved defaults when it follows Pi and they are nonempty; otherwise, while it follows Pi and
 * the saved list is empty, the suggested roles built from `rows`, the session's offered models (none while the
 * offered models are unknown, or when no suggested model is offered). `piState` is the server's live read of Pi's
 * defaults: while loading or failed the automatic list is not guessed. Derived, never stored.
 */
export function resolveEffectiveRoles(
	source: RolesSource,
	projectRoles: readonly ModelRole[],
	piRoles: readonly ModelRole[],
	piState: RoleDefaultsState | undefined,
	rows: readonly ProviderRows[] | undefined,
): readonly ModelRole[] {
	if (source === "project") return projectRoles;
	if (piRoles.length > 0) return piRoles;
	if (piState !== undefined && piState !== "ready") return [];
	return rows === undefined ? [] : suggestedRoles(rows);
}

/**
 * The roles to start from, built from the models `rows` offer: coding at high (DeepSeek V4.1 Flash, the default when
 * offered), standard and minimal (a free or cheap model when one is offered), research on GPT-5.6 Luna, review on
 * DeepSeek V4 Pro, writing on Hy4.1 Flash and testing on Qwen3.8 Flash. A role whose candidate models no offered
 * provider lists is left out.
 */
export function suggestedRoles(rows: readonly ProviderRows[]): ModelRole[] {
	const roles: ModelRole[] = [];
	for (const want of SUGGESTED) {
		let chosen: ModelRole | undefined;
		for (const candidate of want.models) {
			for (const row of rows) {
				const info = row.models.find(({ model }) => model === candidate.model);
				if (info === undefined) continue;
				chosen = {
					name: want.name,
					description: want.description,
					model: {
						provider: row.provider,
						model: info.model,
						thinking: nearestThinking(info.thinkingLevels, candidate.thinking),
					},
					level: want.level,
					...(want.default === true ? { default: true } : {}),
				};
				break;
			}
			if (chosen !== undefined) break;
		}
		if (chosen !== undefined) roles.push(chosen);
	}
	return roles;
}
