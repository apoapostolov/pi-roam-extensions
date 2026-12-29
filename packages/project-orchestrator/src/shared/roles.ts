// The project's model roles: each names a kind of delegated work and the model a thread given that role runs on.
// Pure: the server validates with it, the worker's model hook resolves through it, the prompt and panel share it, and
// the classifier routing turns a classifier's answer back into a role name without any I/O of its own.

import type { ClassifyInput } from "@apoapostolov/pi-roam-decision/contract";
import type { ModelChoice, ThinkingLevel } from "@earendil-works/pi-roam/v1/harness";
import type { ModelInfo, ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import type { ModelRole } from "../../contract.ts";

/** Thinking levels, cheapest first: what a model's offered levels and a role's asked one are compared in. */
const THINKING: readonly ThinkingLevel[] = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];

/** A role name's pattern (as `RoleName` in the contract). */
const ROLE_NAME = /^[a-z][a-z0-9_-]*$/;

/**
 * What is wrong with `roles` as a project's model roles, or none: each name a role name and unique, each description
 * given, at most one default, at most twelve. Said in words the person reading the settings can act on.
 */
export function roleProblem(roles: readonly ModelRole[]): string | undefined {
	if (roles.length > 12) return "projects: a project keeps at most 12 model roles";
	const seen = new Set<string>();
	for (const role of roles) {
		const name = role.name.trim();
		if (!ROLE_NAME.test(name)) return `projects: "${name}" is not a role name (lowercase letters, digits, - and _)`;
		const key = name.toLowerCase();
		if (seen.has(key)) return `projects: two model roles are called "${name}"`;
		seen.add(key);
		if (role.description.trim() === "") return `projects: the model role "${name}" needs a description`;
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
 * `role`'s model as `rows` offer it: its choice with the thinking clamped to a level the model has, and the model's
 * own record; none when no offered provider offers that model.
 */
export function offeredRole(
	rows: readonly ProviderRows[],
	role: ModelRole,
): { readonly model: ModelChoice; readonly info: ModelInfo } | undefined {
	const info = rows
		.find(({ provider }) => provider === role.model.provider)
		?.models.find(({ model }) => model === role.model.model);
	if (info === undefined) return undefined;
	return { model: { ...role.model, thinking: nearestThinking(info.thinkingLevels, role.model.thinking) }, info };
}

/** The classifier question's id: the one question a role classification asks. */
export const CLASSIFY_QUESTION = "role";
/** The option meaning no configured role fits: the spawn keeps today's default or cheapest model. */
export const CLASSIFY_OTHER = "other";
/** How long one classification may take: short, because role routing is advisory and must not hold a spawn. */
export const CLASSIFY_TIMEOUT_MS = 2_000;
/** The lowest confidence a classification needs to move a spawn to a role. */
export const CLASSIFY_MIN_CONFIDENCE = 0.55;
/** How far ahead of the next option the chosen role's probability must be. */
export const CLASSIFY_MIN_LEAD = 0.1;

/** What a classification is asked about: the smallest useful state, never the transcript or the person's message. */
export type ClassifySubject = {
	readonly task: string;
	readonly name?: string;
	readonly goal?: string;
	readonly roles: readonly ModelRole[];
};

/**
 * The `Classifiers.classify` request for `subject`: one `choice` question over the project's configured roles plus
 * `other`, a short timeout, and the task, thread name, project goal and role descriptions as its state.
 */
export function classifierRequest(subject: ClassifySubject): ClassifyInput {
	const { task, name = "", goal = "", roles } = subject;
	const criteria: Record<string, string> = {};
	for (const role of roles) criteria[role.name] = role.description;
	criteria[CLASSIFY_OTHER] = "No suitable role, ordinary conversation, or insufficient information.";
	return {
		state: {
			task,
			threadName: name,
			projectGoal: goal,
			roles: roles.map(({ name: roleName, description }) => ({ name: roleName, description })),
		},
		questions: {
			[CLASSIFY_QUESTION]: {
				type: "choice",
				instructions:
					"Which configured role best fits the delegated task? Choose other for chitchat, unclear, or no suitable role.",
				criteria,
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

/**
 * The configured role a classification picked, or `undefined` for no override: one the provider answered (`stop`),
 * a `choice` naming a configured role in any case, confidence at least `minConfidence`, and its probability at
 * least `minLead` above the next-highest option's. `other`, an unknown label, a missing probability, a tie or a
 * failed call all mean none: the spawn keeps the default role or the cheapest model.
 */
export function classifiedRole(
	result: Classification | undefined,
	roles: readonly ModelRole[],
	tolerance: ClassifyTolerance = {},
): string | undefined {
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
		if (label === answer.choice) winner = value;
		else runnerUp = Math.max(runnerUp, value);
	}
	if (winner === undefined || winner - runnerUp < minLead) return undefined;
	return role.name;
}

/** A role as the prompt lists it: its name, what it is for, its model and thinking, and whether it is the default. */
export function roleLine(role: ModelRole): string {
	return `${role.name} — ${role.description} — model ${role.model.model} (thinking ${role.model.thinking})${role.default === true ? " — default" : ""}`;
}

/** One suggested role: its name and description, the model id and thinking, and whether it is the default. */
const SUGGESTED: readonly {
	readonly name: string;
	readonly description: string;
	readonly model: string;
	readonly thinking: ThinkingLevel;
	readonly default?: true;
}[] = [
	{
		name: "coding",
		description: "Write, change and fix code",
		model: "deepseek-v4.1-flash",
		thinking: "high",
		default: true,
	},
	{
		name: "research",
		description: "Read code and docs, investigate, find out",
		model: "gpt-5.6-luna",
		thinking: "medium",
	},
	{
		name: "review",
		description: "Check another thread's work and evidence",
		model: "deepseek-v4-pro",
		thinking: "high",
	},
	{ name: "writing", description: "Docs, summaries, reports", model: "hy4-flash", thinking: "off" },
	{ name: "testing", description: "Write and run tests", model: "qwen3.8-flash", thinking: "low" },
];

/**
 * The roles to start from, built from the models `rows` offer: coding on DeepSeek V4.1 Flash 1214 (the default),
 * research on GPT-5.6 Luna, review on DeepSeek V4 Pro, writing on Hy4.1 Flash, testing on Qwen3.8 Flash. A role whose
 * model no offered provider lists is left out.
 */
export function suggestedRoles(rows: readonly ProviderRows[]): ModelRole[] {
	const roles: ModelRole[] = [];
	for (const want of SUGGESTED) {
		for (const row of rows) {
			const info = row.models.find(({ model }) => model === want.model);
			if (info === undefined) continue;
			roles.push({
				name: want.name,
				description: want.description,
				model: {
					provider: row.provider,
					model: info.model,
					thinking: nearestThinking(info.thinkingLevels, want.thinking),
				},
				...(want.default === true ? { default: true } : {}),
			});
			break;
		}
	}
	return roles;
}
