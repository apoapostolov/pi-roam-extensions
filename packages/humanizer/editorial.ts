// The editorial contract, ported from Voice Gate 1.5.0 (editorial.py): what a mechanical rule cannot judge, the reader
// checks the calling agent does itself, and the one instruction that goes with them.

/** The reader checks a rule cannot make; the calling agent answers them over its own text. */
export const REVIEW_CHECKS = {
	meaning:
		"Preserve claims, attribution, quantities, dates, ranges, conditions, causality, negation, uncertainty, and obligation strength. Do not invent facts, sources, actors, memories, or reactions.",
	reader:
		"Lead with the needed capability, decision, or consequence. Keep consequential limits and exhaustive coverage when required; omit immaterial inventory.",
	voice: "Apply the explicit brief, approved profile, reader and genre, then tone. Preserve supported warmth, stance, dialect, deliberate rhetoric, and stable technical terms.",
	claims:
		"Check evidence strength, vague authority, false completeness, novelty, speculative gap filling, borrowed prestige, and inflated significance against the source.",
	movement:
		"Inspect contrasts, causal order, modifier trains, lists, sentence continuity, and paragraph dependency. Keep real distinctions and inventories.",
	narrative:
		"For fiction and dialogue, check plausible knowledge, motivation, emotion, distinct speech, backstory, setting autonomy, and earned endings. Invent only when fiction is the brief.",
	delivery:
		"Resolve real placeholders, unfinished lists, citation/attachment residue, cutoff text, response chatter, voice shifts, and accidental hard wraps. Preserve functional URLs and syntax.",
	overcorrection:
		"Do not manufacture first person, specifics, slang, typos, contrarianism, stakes, short fragments, cadence variation, or detector-score targets. Prefer a justified no-op.",
	preservation:
		"Do not rewrite code, frontmatter, quotations, attributed excerpts, tables, URLs, paths, identifiers, or headings during ordinary cleanup. Flag protected issues separately.",
	completion:
		"Use at most two editing passes including preservation repairs. After a failed repair stop and report residuals. Never treat a scan as proof of quality, truth, voice fidelity, or authorship.",
} as const;

/** The line that goes with the checks, in every plan answer. */
export const PLAN_INSTRUCTION =
	"Apply pass conditions and carve-outs. A lexical match alone does not authorize editing. The current brief wins over a generic catalog preference.";
