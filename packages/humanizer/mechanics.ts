// Narrow, inspectable humanizer checks, ported from Voice Gate 1.5.0 (mechanics.py). A match is a signal to look,
// never a verdict: contextual matches still need a reader.

import { VOCABULARY } from "./words.ts";

/** One mechanical rule: the catalog patterns it carries, its severity, the pattern, its default floor and the repair. */
export type Spec = {
	/** The catalog pattern numbers the rule carries, if any. */
	readonly patterns: readonly number[];
	/** `P0` publication residue, `P1` wording, `P2` shape. */
	readonly severity: "P0" | "P1" | "P2";
	/** The pattern; null for rules counted by structure (title case, parallel reasons). */
	readonly pattern: RegExp | null;
	/** Occurrences the rule fires at by default. */
	readonly floor: number;
	/** What to do about a hit, once a reader agrees it is one. */
	readonly repair: string;
};

/** key: (catalog patterns, severity, pattern, minimum occurrences, repair). */
export const SPECS: Readonly<Record<string, Spec>> = {
	citation_residue: {
		patterns: [],
		severity: "P0",
		pattern:
			/\ue200(?:cite|filecite|filenav|i)[^\n]*?\ue201|\b(?:cite)?turn\d+(?:search|view|file)\d+\b|\b(?:oaicite|contentReference)\[[^\]\n]+\]|\u3010\d+\u2020[^\u3011\n]+\u3011/gim,
		floor: 1,
		repair: "Replace internal tokens with a verifiable reference; do not invent a citation.",
	},
	reasoning_residue: {
		patterns: [],
		severity: "P0",
		pattern:
			/\b(?:let me think (?:this through|step by step)|let us think step by step|my chain of thought|i need to (?:analyze|analyse) this step by step)\b/gim,
		floor: 1,
		repair: "Remove exposed reasoning scaffolding from published prose.",
	},
	load_bearing_metaphor: {
		patterns: [72],
		severity: "P1",
		pattern:
			/\bload-bearing\s+(?:assumptions?|claims?|invariants?|premises?|constraints?|dependencies|dependency|arguments?|abstractions?)\b/gim,
		floor: 1,
		repair: "Name the dependency; keep literal structural terminology.",
	},
	unnecessary_hyphenation: {
		patterns: [78],
		severity: "P2",
		pattern: /\b(?:code-base|data-set|web-site)s?\b|\bin real-time\b/gim,
		floor: 1,
		repair: "Use the established spelling; retain correct attributive technical compounds.",
	},
	fake_casual_props: {
		patterns: [94],
		severity: "P1",
		pattern:
			/\b(?:checks notes|chef.s kiss|mic drop|record scratch|narrator voice|spoiler alert)\b|\((?:yes, really|yes, seriously|no, really|let that sink in)\)/gim,
		floor: 1,
		repair: "Remove imposed stage business; keep a supported playful voice.",
	},
	crowd_contrast: {
		patterns: [95],
		severity: "P1",
		pattern:
			/\bwhile (?:everyone else|the (?:industry|world)) (?:was |were )?still (?:debating|arguing|writing|talking)\b|\bwhile (?:everyone else|the industry) (?:wrote think-pieces|played catch-up)\b/gim,
		floor: 1,
		repair: "Name the actual comparison or retain the supported fact alone.",
	},
	participial_reframe: {
		patterns: [105],
		severity: "P2",
		pattern: /^(?:laid out that way|seen this way|put differently)\b/gim,
		floor: 1,
		repair: "Start at the claim unless the reframe supplies a real distinction.",
	},
	hedged_enumeration: {
		patterns: [106],
		severity: "P2",
		pattern: /\b(?:there are several ways to|a few things to consider|it is generally a good idea to)\b/gim,
		floor: 1,
		repair: "Answer first; keep actual scope and alternatives.",
	},
	significance_adverbs: {
		patterns: [102],
		severity: "P2",
		pattern: /\b(?:notably|interestingly|importantly|significantly)\b/gim,
		floor: 3,
		repair: "Review the density; retain a qualification or distinction that carries meaning.",
	},
	scar_tissue: {
		patterns: [80],
		severity: "P1",
		pattern:
			/\b(?:a tempting approach would be|one might be tempted to|an obvious approach would be|it would be easy to just|some would suggest)\b/gim,
		floor: 2,
		repair: "Keep real alternatives; remove rejected drafting options that add no information.",
	},
	lingering_attention: {
		patterns: [61],
		severity: "P1",
		pattern: /\b(?:the line i keep coming back to|can.t stop thinking about this|i keep returning to)\b/gim,
		floor: 1,
		repair: "Keep the claim only if its reason and speaker perspective are supported.",
	},
	moral_category: {
		patterns: [58],
		severity: "P1",
		pattern: /\b(?:honest (?:shape|architecture|abstraction|interface)|flagged honestly)\b/gim,
		floor: 1,
		repair: "Name the concrete property rather than a moral quality.",
	},
	announced_significance: {
		patterns: [83],
		severity: "P1",
		pattern: /\b(?:this is genuinely hard|this is what [^.!?\n]{1,45} actually looks like|actually matters)\b/gim,
		floor: 2,
		repair: "Show the supplied difficulty or consequence; do not invent evidence.",
	},
	parallel_reasons: {
		patterns: [103],
		severity: "P2",
		pattern: null,
		floor: 1,
		repair: "Review three consecutive because/when constructions; preserve the actual causal relationships.",
	},
	title_case_headings: {
		patterns: [68],
		severity: "P2",
		pattern: null,
		floor: 2,
		repair: "Match the surrounding heading style; keep proper titles and explicit house style.",
	},
	decorative_headers: {
		patterns: [],
		severity: "P1",
		pattern:
			/^\s*(?:#{1,6}\s+|[-*+]\s+)?[\ud83d\ude80\ud83d\udca1\u2705\ud83d\udd25\ud83c\udfaf\ud83c\udf1f\u2728\ud83d\udccc]\s*(?:\*\*)?[^\n]+/gimu,
		floor: 2,
		repair: "Use useful structure in formal prose; sparse social decoration can be deliberate.",
	},
	label_periods: {
		patterns: [],
		severity: "P2",
		pattern: /^\s*[-*+]\s+\*\*[^*.\n]{1,35}\.\*\*\s+\S/gim,
		floor: 2,
		repair: "Inspect the label punctuation; do not change full-sentence bullets.",
	},
	stranded_auxiliary: {
		patterns: [91],
		severity: "P2",
		pattern: /[,;]\s+(?:the [\w-]+|it|they|we|you)\s+(?:didn.t|doesn.t|wasn.t|isn.t|can.t|won.t)\s*[.!?]/gim,
		floor: 2,
		repair: "Keep deliberate contrast; review a repeated clipped auxiliary rhythm.",
	},
	colon_triples: {
		patterns: [92],
		severity: "P2",
		pattern: /:\s+[^,:.!?\n]+,\s+[^,:.!?\n]+,?\s+and\s+[^,:.!?\n]+/gim,
		floor: 3,
		repair: "Audit whether the three items form a real set; do not alter true technical lists.",
	},
	self_labeling_significance: {
		patterns: [65],
		severity: "P1",
		pattern: /\bthat last (?:move|point|step) is (?:the )?(?:contrarian|clever|real story)\b/gim,
		floor: 1,
		repair: "Let the supported consequence carry importance instead of labeling it.",
	},
	negation_chain: {
		patterns: [87],
		severity: "P2",
		pattern: /\bno fluff,?\s+no filler,?\s+(?:and )?no jargon\b/gim,
		floor: 1,
		repair: "Keep factual constraint inventories; inspect a rhetorical negation drumroll.",
	},
	empty_concession: {
		patterns: [101],
		severity: "P2",
		pattern: /\bwhile [^.!?\n]{1,80}\b(?:impressive|promising|remarkable),[^.!?\n]{1,80}\bremains? a challenge\b/gim,
		floor: 2,
		repair: "Retain both supplied assessments; ask for missing scope instead of inventing a failure.",
	},
	intensifier_opposition: {
		patterns: [104],
		severity: "P2",
		pattern: /\bobsessively\b[^.!?\n]{0,100}\bbarely at all\b/gim,
		floor: 1,
		repair: "State the supported difference without manufactured poles.",
	},
	stock_reaction_frame: {
		patterns: [110],
		severity: "P2",
		pattern: /\b(?:what surprised me most was|the most interesting part|what i love about this is)\b/gim,
		floor: 2,
		repair: "Preserve the stated reaction, preference, and ranking; never invent its reason.",
	},
};

/** A phrase or pattern match: where it starts, where it ends, and its text. */
export type Hit = {
	readonly index: number;
	readonly end: number;
	readonly text: string;
};

/** Where a hit sits in a text, the column counted from the last newline as a reader counts it (one-based). */
export type Position = { readonly line: number; readonly column: number; readonly match: string };

/** What one family counted: how many, the first few samples, and up to 20 positions. */
export type Detail = {
	readonly count: number;
	readonly samples: readonly string[];
	readonly positions?: readonly Position[];
	/** Distinct matched phrases, on the families counted from a word list. */
	readonly matches?: number;
	/** On the bold lead bullet family: the share of bullets that start with a bold label, two decimals. */
	readonly ratio?: number;
};

const PHRASE_CACHE = new Map<string, RegExp | null>();
const CACHE_LIMIT = 400;

function regexEscape(literal: string): string {
	return literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** One alternation over `phrases`, longest first, on whole words, case-insensitive; null when there are none. */
function phraseRegex(phrases: readonly string[]): RegExp | null {
	const wanted = [...new Set(phrases)].filter((phrase) => phrase.length > 0);
	if (wanted.length === 0) return null;
	wanted.sort((a, b) => b.length - a.length);
	const key = wanted.join("\u0000");
	const cached = PHRASE_CACHE.get(key);
	if (cached !== undefined) return cached;
	const escaped = wanted.map((phrase) => regexEscape(phrase).replace(/ /g, "\\s+"));
	const made = new RegExp(`(?<!\\w)(?:${escaped.join("|")})(?!\\w)`, "gi");
	if (PHRASE_CACHE.size >= CACHE_LIMIT) PHRASE_CACHE.clear();
	PHRASE_CACHE.set(key, made);
	return made;
}

/** Every match of `phrases` in `text`, as whole words, case-insensitive. */
export function phraseMatches(text: string, phrases: readonly string[]): Hit[] {
	const pattern = phraseRegex(phrases);
	if (pattern === null) return [];
	// A typographic apostrophe reads as the plain one, so "don't" in a phrase meets "don’t" in the text.
	const body = text.replace(/\u2019/g, "'");
	return [...body.matchAll(pattern)].map((found) => {
		const index = found.index ?? 0;
		return { index, end: index + found[0].length, text: found[0] };
	});
}

/** Every match of a global pattern in `text`, as hits. */
export function hitsOf(pattern: RegExp, text: string): Hit[] {
	return [...text.matchAll(pattern)].map((found) => {
		const index = found.index ?? 0;
		return { index, end: index + found[0].length, text: found[0] };
	});
}

function positionOf(text: string, hit: Hit): Position {
	let line = 1;
	for (let at = 0; at < hit.index && at < text.length; at++) if (text.charAt(at) === "\n") line++;
	return { line, column: hit.index - text.lastIndexOf("\n", hit.index - 1), match: hit.text };
}

/** How many hits, the first six samples and the first twenty positions of `matches` in `text`. */
export function detail(text: string, matches: readonly Hit[]): Detail {
	return {
		count: matches.length,
		samples: matches.slice(0, 6).map((hit) => hit.text),
		positions: matches.slice(0, 20).map((hit) => positionOf(text, hit)),
	};
}

/** The words the docs and technical-blog registers keep: house vocabulary, not a tell. */
const REGISTER_KEEPS = new Set([
	"robust",
	"comprehensive",
	"seamless",
	"ecosystem",
	"leverage",
	"facilitate",
	"underpin",
	"streamline",
	"verbatim",
]);

/** The phrase patterns that carry the Tier 3 phrase cluster check. */
const PHRASE_PATTERNS: readonly RegExp[] = [
	/\bemerging (?:sector|space|category)\b/gi,
	/\bthe (?:integration|intersection) of [^.!?\n]{1,70}? (?:with|and) [^.!?\n]{1,40}/gi,
	/\bcommunity-driven\b/gi,
	/\blong-term sustainability\b/gi,
	/\buser engagement\b/gi,
	/\bdecentralized compute\b/gi,
	/\b(?:sustainable )?reward emissions\b/gi,
	/\btokenized incentive structures\b/gi,
	/\bdesigned for long-term [\w-]+/gi,
];

const TITLE_WORDS = new Set(["And", "Of", "For", "To", "With"]);

/**
 * The mechanical families: the SPECS patterns, heading title case, parallel reasons, the vocabulary tiers and the
 * Tier 3 phrase clusters. `headings` is the text with its headings kept and everything else blanked.
 */
export function lint(text: string, headings: string, context = ""): Record<string, Detail> {
	const out: Record<string, Detail> = {};
	for (const [key, spec] of Object.entries(SPECS)) {
		if (spec.pattern !== null) out[key] = detail(text, hitsOf(spec.pattern, text));
	}

	const headingHits: Hit[] = [];
	for (const found of headings.matchAll(/^#{1,6}\s+(.+)$/gm)) {
		const words = (found[1] ?? "").match(/[A-Za-z][A-Za-z'-]*/g) ?? [];
		const titleCase =
			words.length >= 4 &&
			words[0] !== "The" &&
			words.every((word) => /^[A-Z]/.test(word)) &&
			words.slice(1, -1).some((word) => TITLE_WORDS.has(word));
		if (!titleCase) continue;
		const index = found.index ?? 0;
		headingHits.push({ index, end: index + found[0].length, text: found[0] });
	}
	out.title_case_headings = detail(headings, headingHits);

	const sentences = text.split(/(?<=[.!?])\s+/);
	let run = 0;
	const reasons: string[] = [];
	for (const sentence of sentences) {
		run = /\b(?:because|when)\b/i.test(sentence) ? run + 1 : 0;
		if (run === 3) reasons.push(sentence);
	}
	out.parallel_reasons = { count: reasons.length, samples: reasons.slice(0, 6) };

	const words = text.split(/\s+/).filter((word) => word.length > 0).length;
	for (const [tier, band] of Object.entries(VOCABULARY)) {
		let terms: readonly string[] = band;
		if (context === "docs" || context === "technical-blog") {
			terms = band.filter((term) => !REGISTER_KEEPS.has(term));
		}
		if (tier === "tier2") {
			// Two occurrences in one paragraph, never a document-wide tally.
			const matched: Hit[] = [];
			const positions: Position[] = [];
			for (const paragraph of text.matchAll(/\S[\s\S]*?(?=\n\s*\n|$)/g)) {
				const local = phraseMatches(paragraph[0], terms);
				if (local.length < 2) continue;
				matched.push(...local);
				const base = paragraph.index ?? 0;
				for (const hit of local.slice(0, 20)) {
					const at = base + hit.index;
					positions.push({
						line: text.slice(0, at).split("\n").length,
						column: at - text.lastIndexOf("\n", at - 1),
						match: hit.text,
					});
				}
			}
			out[tier] = {
				count: matched.length,
				samples: matched.slice(0, 6).map((hit) => hit.text),
				positions: positions.slice(0, 20),
			};
		} else if (tier === "tier3") {
			const floor = Math.max(3, Math.floor(words * 0.03));
			const accepted = terms.filter((term) => phraseMatches(text, [term]).length >= floor);
			out[tier] = detail(text, phraseMatches(text, accepted));
		} else {
			out[tier] = detail(text, phraseMatches(text, terms));
		}
	}

	const groups = PHRASE_PATTERNS.map((pattern) => hitsOf(pattern, text));
	const distinct = new Set(groups.flat().map((hit) => hit.text.toLowerCase()));
	const repeated = new Set(
		[...distinct].filter((phrase) => groups.flat().filter((hit) => hit.text.toLowerCase() === phrase).length >= 2),
	);
	const selected = groups.flat().filter((hit) => distinct.size >= 3 || repeated.has(hit.text.toLowerCase()));
	selected.sort((a, b) => a.index - b.index);
	out.tier3_phrases = detail(text, selected);
	return out;
}
