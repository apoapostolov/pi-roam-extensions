// The tools the agent calls: check (run the editorial rules over text or files) and plan (the reader checks and the
// catalog patterns). Both are reads: replay is safe, nothing is written anywhere.

import {
	agentTool,
	arr,
	bool,
	type Context,
	described,
	int,
	num,
	obj,
	oneOf,
	opt,
	str,
} from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import { answered, type CodeModeTool, defineTool } from "@earendil-works/pi-roam/v1/worker/harness";
import { CATALOG } from "./catalog.ts";
import {
	CONTEXTS,
	DEFAULT_PROFILE,
	HemmingwayRewrite,
	HumanizerConfig,
	type HumanizerProfile,
	HumanizerToolsKind,
	type RewriteAnswer,
} from "./contract.ts";
import { PLAN_INSTRUCTION, REVIEW_CHECKS } from "./editorial.ts";
import { type Finding, filePolicy, findings, lint, type Profile } from "./rules.ts";
import { CHECK, CONTEXT, IDS, NAME, NOTE, PATHS, PLAN, REWRITE, REWRITE_TEXT, TEXT } from "./tool-copy.ts";

const MAX_FILE_BYTES = 400_000;
const MAX_PATHS = 24;

/** Where the check tool's name comes from, as `agentTool` spells it: `apo__humanizer__tools__check`. */
export const CHECK_TOOL = agentTool(HumanizerToolsKind.name, "check");
export const PLAN_TOOL = agentTool(HumanizerToolsKind.name, "plan");
export const REWRITE_TOOL = agentTool(HumanizerToolsKind.name, "rewrite");

const PositionOut = obj({ line: int(), column: int(), match: str() });

const FindingOut = obj({
	rule: str(),
	severity: str(),
	band: str(),
	count: int(),
	message: str(),
	samples: arr(str()),
	positions: arr(PositionOut),
	requiresReview: bool(),
	repair: opt(str()),
});

const SourceOut = obj({
	source: str(),
	words: int(),
	register: str(),
	relaxed: arr(str()),
	suppressed: arr(str()),
	/** Findings before the cap: `findings` holds at most the worst `MAX_FINDINGS` of them. */
	total: int(),
	findings: arr(FindingOut),
});

const CheckOut = obj({
	ok: bool(),
	sources: arr(SourceOut),
	note: str(),
	error: opt(str()),
});

const PlanOut = obj({
	ok: bool(),
	checks: arr(obj({ key: str(), text: str() })),
	patterns: arr(obj({ id: int(), title: str(), guidance: opt(str()) })),
	note: str(),
});

/** The settings the check tool reads, from the server; the defaults while they cannot be read. */
async function readProfile(context: Context): Promise<HumanizerProfile> {
	try {
		return await chord(async (ctx) => (await ctx.get(HumanizerConfig, {})).read({}, ctx), context);
	} catch {
		return DEFAULT_PROFILE;
	}
}

/** The rule engine's profile from the settings, with the call's own register when it names one. */
function profileOf(settings: HumanizerProfile, override: string | undefined): Profile {
	const chosen = override !== undefined && override !== "auto" ? override : settings.context;
	return {
		context: chosen === "auto" ? "" : chosen.trim().toLowerCase(),
		rules: { banned_words: settings.bannedWords },
		preferences: { no_em_dash: settings.proseEmDash },
		off: settings.off,
		exceptions: settings.exceptions.map((row) => ({ rule: row.rule, globs: [...row.globs] })),
	};
}

/** The most findings one source answers; the rest are counted in `total`. */
export const MAX_FINDINGS = 20;

const SEVERITY_ORDER: Readonly<Record<string, number>> = { P0: 0, P1: 1, P2: 2 };

/** The worst findings first (P0, P1, P2), in the engine's order within a severity; at most `most`. */
export function worstFirst(found: readonly Finding[], most = MAX_FINDINGS): Finding[] {
	return [...found]
		.map((finding, at) => ({ finding, at }))
		.sort((a, b) => {
			const bySeverity = (SEVERITY_ORDER[a.finding.severity] ?? 9) - (SEVERITY_ORDER[b.finding.severity] ?? 9);
			return bySeverity !== 0 ? bySeverity : a.at - b.at;
		})
		.slice(0, most)
		.map(({ finding }) => finding);
}

function findingOut(found: Finding): {
	rule: string;
	severity: string;
	band: string;
	count: number;
	message: string;
	samples: string[];
	positions: { line: number; column: number; match: string }[];
	requiresReview: boolean;
	repair?: string;
} {
	return {
		rule: found.rule,
		severity: found.severity,
		band: found.band,
		count: found.count,
		message: found.message,
		samples: [...found.samples],
		positions: found.positions.map((at) => ({ line: at.line, column: at.column, match: at.match })),
		requiresReview: found.requiresReview,
		...(found.repair === undefined ? {} : { repair: found.repair }),
	};
}

/** Runs the rules over one source and answers what the agent reads. */
function checkOne(
	text: string,
	path: string | null,
	profile: Profile,
): {
	source: string;
	words: number;
	register: string;
	relaxed: string[];
	suppressed: string[];
	total: number;
	findings: ReturnType<typeof findingOut>[];
} {
	const result = lint(text, profile, path);
	const policy = filePolicy(profile, path);
	const all = findings(result, profile, path);
	return {
		source: path ?? "text",
		words: result.words,
		register: policy.register === "" ? "strict" : policy.register,
		relaxed: [...policy.relaxed],
		suppressed: policy.suppressed.filter((rule) => !policy.relaxed.includes(rule)),
		total: all.length,
		findings: worstFirst(all).map(findingOut),
	};
}

/** The check tool: `apo__humanizer__tools__check`. */
export function checkTool(): CodeModeTool {
	return defineTool({
		name: CHECK_TOOL,
		description: CHECK,
		parameters: obj({
			text: opt(described(str({ max: 400_000 }), TEXT)),
			name: opt(described(str({ max: 300 }), NAME)),
			paths: opt(described(arr(str({ min: 1, max: 500 }), { max: MAX_PATHS }), PATHS)),
			context: opt(described(oneOf(...CONTEXTS), CONTEXT)),
		}),
		structuredOutputSchema: CheckOut,
		replay: "safe",
		execute: async (args, api, call) => {
			const settings = await readProfile(call);
			const profile = profileOf(settings, typeof args.context === "string" ? args.context : undefined);
			const sources: ReturnType<typeof checkOne>[] = [];
			const failures: string[] = [];

			if (typeof args.text === "string" && args.text.trim() !== "") {
				const named = typeof args.name === "string" && args.name.trim() !== "" ? args.name.trim() : null;
				sources.push(checkOne(args.text, named, profile));
			}

			const paths = args.paths ?? [];
			if (paths.length > 0) {
				const env = api.env;
				if (env === undefined) {
					failures.push(
						"this session has no machine attached to read files from: pass `text` with its `name` instead",
					);
				} else {
					for (const raw of paths.slice(0, MAX_PATHS)) {
						const info = await env.fileInfo(raw, call);
						if (!info.ok) {
							failures.push(`${raw}: ${info.error.message}`);
							continue;
						}
						if (info.value.kind !== "file") {
							failures.push(`${raw}: not a file`);
							continue;
						}
						if (info.value.size > MAX_FILE_BYTES) {
							failures.push(`${raw}: larger than ${MAX_FILE_BYTES} bytes`);
							continue;
						}
						const read = await env.readTextFile(raw, call);
						if (!read.ok) {
							failures.push(`${raw}: ${read.error.message}`);
							continue;
						}
						sources.push(checkOne(read.value, raw, profile));
					}
				}
			}

			if (sources.length === 0 && failures.length === 0) {
				return answered({
					ok: false,
					sources: [],
					note: NOTE,
					error: "nothing to check: pass `text` (with its `name`) or `paths`",
				});
			}
			if (failures.length > 0 && sources.length === 0) {
				return answered({ ok: false, sources: [], note: NOTE, error: failures.join("; ") });
			}
			return answered({
				ok: failures.length === 0,
				sources,
				note: NOTE,
				...(failures.length === 0 ? {} : { error: failures.join("; ") }),
			});
		},
	});
}

/** The plan tool: `apo__humanizer__tools__plan`. */
export function planTool(): CodeModeTool {
	return defineTool({
		name: PLAN_TOOL,
		description: PLAN,
		parameters: obj({ ids: opt(described(arr(int({ min: 1, max: 110 }), { max: 24 }), IDS)) }),
		structuredOutputSchema: PlanOut,
		replay: "safe",
		execute: async (args) => {
			const asked = [...new Set(args.ids ?? [])];
			const chosen = asked.length === 0 ? CATALOG : CATALOG.filter((pattern) => asked.includes(pattern.id));
			const patterns: { id: number; title: string; guidance?: string }[] = [];
			for (const pattern of chosen) {
				patterns.push(
					asked.length === 0
						? { id: pattern.id, title: pattern.title }
						: { id: pattern.id, title: pattern.title, guidance: pattern.guidance },
				);
			}
			return answered({
				ok: true,
				checks: Object.entries(REVIEW_CHECKS).map(([key, text]) => ({ key, text })),
				patterns,
				note: PLAN_INSTRUCTION,
			});
		},
	});
}

/** What the rewrite tool answers: the text, the model and what it cost, or why it did not run. */
const RewriteOut = obj({
	ok: bool(),
	text: str(),
	model: str(),
	promptTokens: int(),
	cachedTokens: int(),
	completionTokens: int(),
	costUsd: num(),
	error: opt(str()),
});

/** The rewrite tool: `apo__humanizer__tools__rewrite`. Not replay-safe: a rerun would spend again. */
export function rewriteTool(): CodeModeTool {
	return defineTool({
		name: REWRITE_TOOL,
		description: REWRITE,
		parameters: obj({ text: described(str({ min: 1, max: 100_000 }), REWRITE_TEXT) }),
		structuredOutputSchema: RewriteOut,
		execute: async ({ text }, _api, call) => {
			try {
				const answer = await chord(
					async (ctx) => (await ctx.get(HemmingwayRewrite, {})).rewrite({ text }, ctx),
					call,
				);
				return answered(answer);
			} catch (error) {
				const why: RewriteAnswer = {
					ok: false,
					text: "",
					model: "",
					promptTokens: 0,
					cachedTokens: 0,
					completionTokens: 0,
					costUsd: 0,
					error: `The Hemmingway rewrite did not run: ${error instanceof Error ? error.message : String(error)}`,
				};
				return answered(why);
			}
		},
	});
}

/** Every tool, as `switchedTools` takes them. */
export function humanizerTools(): readonly CodeModeTool[] {
	return [checkTool(), planTool(), rewriteTool()];
}
