// The rule engine, ported from Voice Gate 1.5.0 (rules.py): the phrase families, the shape patterns, the thresholds
// and the register relaxations. A hit is a prompt to look, not an authorship test. The word lists are the ones the
// humanizer reference calls out; the settings' own list (banned_words) replaces nothing and adds to them.

import * as mechanics from "./mechanics.ts";
import * as sanitize from "./sanitize.ts";

const { SPECS } = mechanics;
type Detail = mechanics.Detail;
type Hit = mechanics.Hit;
type Position = mechanics.Position;

const MD_EMPHASIS = /[*_`]+/g;
const SENTENCE_SPLIT = /(?<=[.!?])\s+/;
const WORD = /\b[\w'-]+\b/g;
const PARAGRAPH_SPLIT = /\n\s*\n/;

const NEGATION_TRIAD = /\b(?:not|isn't|wasn't) (?:just|only|merely)\b[^.!?]{0,90}\bbut\b/gi;
const NEG_POSITIVE = /\b(?:is|was)\s+not\s+(?:about|the)\b[^.!?]{0,60}[.;]\s*(?:it|this|that)\s+(?:is|was|means)\b/gi;
const WHOLE_LINE_BOLD = /^\s*\*\*[^*\n]{2,80}\*\*\s*:?\s*$/gm;
const BOLD_LEAD_BULLET = /^\s*[-*+]\s+\*\*[^*\n]{2,60}\*\*/gm;
const BULLET = /^\s*[-*+]\s+\S/gm;
const EM_DASH = /\u2014/g;
const BULLET_SEPARATOR = /^\s*(?:[-*+]|\d+[.)])\s+[^\u2014.!?\n]+?\s+\u2014\s+/;
const GERUND_OPENING =
	/^\s*(?:Having|Knowing|Feeling|Realising|Realizing|Understanding|Recognising|Recognizing|Being|Wanting|Trying)\b/gm;

// --- shape patterns: a sentence skeleton, not a word -----------------------

const WH_OPENER =
	/(?:^|[.!?]\s+)\s*(?:what|when|where|which|who|why|how)\s+(?!(?:is|was|are)\b)[^.!?\n]{1,60}\b(?:is|was|are)\b/gim;
const HEDGE_STACKED =
	/\b(?:could|may|might|would|can)\s+(?:potentially|possibly|eventually|ultimately|conceivably)\b|\b(?:potentially|possibly)\s+(?:could|may|might|would)\b/gi;
const PARENTHETICAL_HEDGE =
	/\([^)\n]{0,60}\b(?:increasingly|arguably|to some extent|as ever|in some ways)\b[^)\n]{0,30}\)/gi;
const FUTURE_NARRATIVE =
	/\b(?:will|would|could|is set to|are set to)\s+(?:become|be|remain)\s+(?:one of\s+)?the (?:most|next|defining)\s+(?:important|significant|influential|defining|transformative|critical)\b/gi;
const NEG_LISTING =
	/(?:^|[.!?]\s+|^[-*+>]\s+)(?:not\s+(?:a|an|the|just|only|about)\b|it\s+(?:wasn't|isn't|was not|is not)\b)/gim;
const NUMBER_INFLATION =
	/\b(?:three|four|five|six|seven|eight|nine|ten)\s+(?:key\s+|main\s+|simple\s+|little\s+)?(?:things|ways|takeaways|lessons|steps|reasons|tips|rules|habits|signs|mistakes|questions|secrets)\b/gi;
const HASHTAG = /(?<![\w#])#[A-Za-z][A-Za-z0-9_]{1,30}\b/g;
const OVER_COMPRESSION = /\u2192|=>/g;
const TOOL_FINGERPRINT =
	/(?:[?&]utm_source=(?:chatgpt|openai|claude|perplexity|gemini|copilot)|[?&]referrer=(?:gpt|claude|ai|chatgpt)|[?&]utm_medium=ai)\b/gi;
const TEMPLATE_RESIDUE =
	/\[(?:insert|your|name|company|topic|add|xx)[^\]\n]{0,40}\]|\b[Tt][Bb][Dd]\b|\blorem ipsum\b|<(?:placeholder|your[-_ ]name|insert[^>\n]{0,30})>|\bxxx+\b/g;
// A three-item series of short, parallel items: 'fast, cheap and safe'.
const RULE_OF_THREE = /\b[\w'-]+(?:\s+[\w'-]+)?\s*,\s*[\w'-]+(?:\s+[\w'-]+)?\s*,?\s+and\s+[\w'-]+(?:\s+[\w'-]+)?\b/gi;
const ASSISTANT_RESIDUE =
	/\b(?:as an ai|as a language model|i'm just an ai|my knowledge cutoff|as of my last (?:update|training)|i cannot browse|i don't have access to real-time|great question|you're absolutely right|i hope this helps|let me know if you)\b/gi;
const LAUNCH_COPY = /\b(?:say hello to|meet [A-Z][\w-]*,? your new|think [A-Z][\w-]* meets [A-Z][\w-]*)\b/gi;
const VAGUE_AUTHORITY =
	/\b(?:experts (?:say|agree|believe)|critics (?:argue|say)|analysts (?:agree|say|predict)|reports suggest|studies (?:show|suggest|confirm)|research (?:shows|suggests)|it is widely (?:believed|known)|many (?:believe|argue)|industry experts|independent testing confirms)\b/gi;
const REAL_ACTUAL =
	/\b(?:real|actual|genuine|true)\s+(?:utility|value|impact|difference|problem|work|cost|risk|change|story|tokenomics)\b/gi;
const ENDORSEMENT_CLOSER =
	/\b(?:worth your time|bookmark this|don't miss this|thank me later|you won't regret it|trust me on this|save this for later|give it a read)\b/gi;

const STACCATO_MAX_WORDS = 5;
const SAME_OPENER_RUN = 3;
const QUESTION_RUN = 2;
const BARE_BULLET_RUN = 5;

/** The phrase families: each list is matched case-insensitively as whole words and counted by occurrence. */
export const BASE_RULES = {
	/** A reply that announces its own verdict before the subject. */
	verdict_openers: [
		"the real question",
		"the honest headline",
		"the honest answer",
		"the truth is",
		"the bottom line",
		"let's be clear",
		"make no mistake",
		"here's the thing",
		"the short answer",
		"the key takeaway",
		"what nobody tells you",
		"the uncomfortable truth",
		"the hard truth",
		"the good news is",
		"the bad news is",
		"spoiler alert",
	],
	/** A reply that ends by offering more work. */
	closing_offers: [
		"let me know if",
		"would you like me to",
		"i hope this helps",
		"happy to help",
		"feel free to ask",
		"say the word",
		"i can also",
		"just let me know",
		"hope this helps",
		"don't hesitate to",
		"reach out if",
	],
	cliche_openers: [
		"in today's",
		"in the ever-evolving",
		"let's dive in",
		"let's unpack",
		"it's worth noting",
		"in the fast-paced",
		"we live in a world",
		"in an era of",
		"in recent years",
		"in the realm of",
		"when it comes to",
		"as we all know",
		"it goes without saying",
	],
	conclusion_signposts: [
		"in conclusion",
		"to sum up",
		"all in all",
		"at the end of the day",
		"in summary",
		"to wrap up",
		"the bottom line is",
		"ultimately,",
		"overall,",
		"in the end,",
		"to conclude",
	],
	/** Vocabulary tiers 1A and 2: metaphors and inflators that carry no content. */
	buzzwords: [
		"delve",
		"tapestry",
		"testament",
		"realm",
		"pivotal",
		"underscore",
		"underscores",
		"underscoring",
		"meticulous",
		"meticulously",
		"seamless",
		"seamlessly",
		"game-changer",
		"game-changing",
		"watershed",
		"nestled",
		"bustling",
		"intricate",
		"intricacies",
		"ever-evolving",
		"holistic",
		"impactful",
		"learnings",
		"thought leader",
		"synergy",
		"myriad",
		"plethora",
		"multifaceted",
		"transformative",
		"cornerstone",
		"paramount",
		"burgeoning",
		"nascent",
		"quintessential",
		"overarching",
		"catalyze",
		"catalyse",
		"galvanize",
		"galvanise",
		"revolutionize",
		"revolutionise",
		"elucidate",
		"juxtapose",
		"reimagine",
		"paradigm",
		"embark",
		"beacon",
		"navigate",
		"navigating",
		"foster",
		"elevate",
		"unleash",
		"streamline",
		"empower",
		"bolster",
		"spearhead",
		"resonate",
		"facilitate",
		"underpin",
		"underpinnings",
		"nuanced",
		"ecosystem",
		"encompass",
		"augment",
		"cultivate",
		"illuminate",
		"flywheel",
		"north star",
		"substrate",
		"nexus",
		"bedrock",
		"at its core",
		"lean into",
		"double down",
		"circle back",
		"deep dive",
		"unpack",
		"showcasing",
	],
	marketing_adjectives: [
		"robust",
		"cutting-edge",
		"world-class",
		"best-in-class",
		"revolutionary",
		"stunning",
		"groundbreaking",
		"renowned",
		"powerful",
		"vibrant",
		"thriving",
		"unmatched",
		"unparalleled",
		"effortless",
		"premium",
		"next-generation",
		"state-of-the-art",
		"future-proof",
		"game changing",
		"top-tier",
	],
	banned_words: [] as readonly string[],
	/** Language that inflates an ordinary detail into a turning point. */
	significance_inflation: [
		"plays a crucial role",
		"plays a pivotal role",
		"plays a vital role",
		"plays a key role",
		"pivotal moment",
		"turning point",
		"speaks volumes",
		"leaves a lasting",
		"a reminder that",
		"is more than just",
		"marks a significant",
		"cements its",
		"solidifies its",
		"ushering in",
		"paving the way",
	],
	/** 'serves as', 'boasts', 'offers' where 'is' or 'has' would do. */
	copula_avoidance: [
		"serves as a",
		"serves as the",
		"stands as a",
		"stands as the",
		"functions as a",
		"functions as the",
		"represents a",
		"represents the",
		"boasts a",
		"boasts an",
		"offers a",
		"offers an",
		"presents a",
		"presents an",
		"features a",
		"features an",
	],
	/** Uncertainty stacked until the sentence claims nothing. */
	hedges: [
		"perhaps",
		"arguably",
		"somewhat",
		"in some ways",
		"to an extent",
		"it could be argued",
		"may well",
		"presumably",
		"ostensibly",
		"seemingly",
		"it seems",
		"more or less",
		"fairly",
	],
	/** Throat clearing before the point arrives. */
	signposting: [
		"let's break",
		"here's what you need to know",
		"before we dive",
		"in this article",
		"in this section",
		"as we'll see",
		"let's explore",
		"let's take a look",
		"buckle up",
		"first things first",
		"without further ado",
		"let's get started",
		"let me walk you through",
		"i want to explore",
		"the rest of this essay",
		"heads up",
		"quick note",
		"before i forget",
	],
	/** Wordy constructions with a shorter honest form. */
	filler: [
		"in order to",
		"due to the fact that",
		"at this point in time",
		"it is important to note",
		"needless to say",
		"the fact that",
		"in terms of",
		"for the purpose of",
		"with regard to",
		"in the event that",
		"a number of",
		"in light of",
	],
	/** Transitions that announce structure instead of carrying it. */
	transitions: [
		"moreover",
		"furthermore",
		"additionally",
		"in addition",
		"that said,",
		"with that in mind",
		"on the other hand,",
		"having said that",
		"to that end",
	],
	/** Qualification tacked onto the end where it dilutes the claim. */
	trailing_qualifiers: [
		"for the most part",
		"to a degree",
		"where possible",
		"as best they could",
		"in many ways",
		"when possible",
		"as much as possible",
	],
	/** Announcing the disclosure instead of disclosing (catalog 73). */
	candor_frames: [
		"to be fully transparent",
		"to be completely honest",
		"i want to be upfront",
		"let's be honest",
		"let's be real",
		"real talk",
		"if i'm being honest",
		"to be candid",
		"i'll say it plainly",
		"rather than bury this",
		"being honest about the limitations",
		"i would rather flag",
		"i could have left this out",
		"two caveats i would rather",
	],
	/** Answering an objection nobody raised (catalog 79). */
	objection_frames: [
		"this isn't mainly about",
		"this is not mainly about",
		"i'm not arguing that",
		"i am not arguing that",
		"don't get me wrong",
		"some might say",
		"you might think",
		"you could argue",
		"one could argue",
		"critics might say",
		"it might seem like",
		"it would be easy to think",
	],
	/** Scaffolding that stages a point instead of making it (catalog 81, 86). */
	rhetorical_setup: [
		"here's what i mean",
		"think about it",
		"and that's okay",
		"the catch is",
		"plot twist",
		"let that sink in",
		"full stop",
		"that's not nothing",
		"sit with that",
		"that's the whole point",
		"the punchline is",
		"worth naming",
		"don't take my word for it",
		"that's the part nobody mentions",
		"the only metric that matters",
	],
	/** Empty emphasis and announcement phrases (tier notes, throat clearing). */
	emphasis_crutches: [
		"this matters because",
		"here's why that matters",
		"i promise",
		"is a feature, not a bug",
		"dressed up as",
		"the stakes are high",
		"the consequences are real",
		"the implications are significant",
		"the reasons are structural",
		"this is the deepest problem",
	],
	/** Slogans that substitute for a demonstrable property (catalog 88). */
	dev_slogans: [
		"batteries included",
		"it just works",
		"zero config",
		"sane defaults",
		"small enough to fit in your head",
		"works out of the box",
	],
	/** Slot-fill template phrases from the vocabulary tiers. */
	template_phrases: ["whether you're a", "i recently had the pleasure", "the world of", "in the world of"],
};

/** One of the phrase families. */
export type RuleKey = keyof typeof BASE_RULES;

const BASE_THRESHOLDS: Record<string, number> = {
	min_words: 200,
	conclusion_signposts: 2,
	negation_triads: 2,
	bold_pseudo_headings: 2,
	bold_lead_bullets: 3,
	bold_lead_ratio: 0.6,
	buzzwords_floor: 5,
	buzzwords_per_150_words: 1,
	significance_inflation: 2,
	copula_avoidance: 2,
	hedges: 4,
	signposting: 1,
	filler: 3,
	transitions: 3,
	trailing_qualifiers: 2,
	gerund_openings: 2,
	em_dashes: 4,
	candor_frames: 1,
	objection_frames: 1,
	rhetorical_setup: 2,
	emphasis_crutches: 2,
	dev_slogans: 2,
	template_phrases: 2,
	wh_openers: 2,
	hedge_stacked: 2,
	parenthetical_hedge: 2,
	future_narrative: 1,
	negative_listing: 3,
	number_inflation: 1,
	hashtag_stuffing: 6,
	over_compression: 6,
	rule_of_three: 10,
	same_openers: 1,
	staccato_runs: 1,
	question_runs: 1,
	bare_bullet_runs: 1,
	vague_authority: 1,
	real_actual: 2,
	endorsement_closers: 1,
	launch_copy: 1,
	assistant_residue: 1,
	template_residue: 1,
	tool_fingerprints: 1,
};
for (const [key, spec] of Object.entries(SPECS)) BASE_THRESHOLDS[key] = spec.floor;

/** A file exception: the rule waived (a family name, or `all`) and the file globs it is waived for. */
export type ExceptionRow = {
	readonly rule: string;
	readonly globs: readonly string[];
};

/** The writing settings the engine reads: the context, the owner's own words, the em dash rule and thresholds. */
export type Profile = {
	readonly name?: string;
	/** The register by name, or "" to take it from the path. */
	readonly context?: string;
	readonly rules?: Readonly<Record<string, readonly string[]>>;
	readonly thresholds?: Readonly<Record<string, number>>;
	readonly preferences?: { readonly no_em_dash?: boolean };
	/** Families switched off here, whatever the file. */
	readonly off?: readonly string[];
	/** File exceptions: rules waived for matching files. */
	readonly exceptions?: readonly ExceptionRow[];
};

/** A profile laid over the base lists and thresholds, with every field checked. */
export type Merged = {
	readonly rules: Readonly<Record<RuleKey, readonly string[]>>;
	readonly thresholds: Readonly<Record<string, number>>;
	readonly preferences: { readonly no_em_dash?: boolean };
	readonly context: string;
	readonly name: string;
	readonly off: readonly string[];
	readonly exceptions: readonly ExceptionRow[];
};

function coerceThreshold(value: unknown): number {
	if (typeof value === "boolean" || typeof value !== "number") throw new Error("not a number");
	if (!Number.isFinite(value) || value < 0) throw new Error("not a finite nonnegative number");
	return value;
}

/** A threshold mapping checked once: booleans, NaN, infinities and negatives fall back to the default. */
export function validateThresholds(raw: unknown): { thresholds: Record<string, number>; issues: string[] } {
	const thresholds: Record<string, number> = { ...BASE_THRESHOLDS };
	const issues: string[] = [];
	if (raw === undefined || raw === null) return { thresholds, issues };
	if (typeof raw !== "object" || Array.isArray(raw)) return { thresholds, issues: ["thresholds must be a mapping"] };
	for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
		if (!(key in thresholds)) {
			issues.push(`unknown threshold ${JSON.stringify(key)}`);
			continue;
		}
		try {
			thresholds[key] = coerceThreshold(value);
		} catch {
			issues.push(`threshold ${JSON.stringify(key)} must be a finite nonnegative number`);
		}
	}
	return { thresholds, issues };
}

/** The occurrence floor a family fires at: zero is defined as one, so a zero never silences a family. */
export function thresholdFloor(thresholds: Readonly<Record<string, number>>, key: string, fallback = 1): number {
	const raw = thresholds[key] ?? fallback;
	const number = Number(raw);
	if (!Number.isFinite(number) || number < 0) return Math.max(1, Math.trunc(Number(fallback)));
	return Math.max(1, Math.trunc(number));
}

export function thresholdRatio(thresholds: Readonly<Record<string, number>>, key: string, fallback = 0): number {
	const raw = thresholds[key] ?? fallback;
	const number = Number(raw);
	return Number.isFinite(number) && number >= 0 ? number : fallback;
}

/** Registers where a family is a house convention rather than a tell. */
export const CONTEXT_RELAXED: Readonly<Record<string, readonly string[]>> = {
	docs: [
		"bold_lead_bullets",
		"bold_pseudo_headings",
		"em_dashes",
		"over_compression",
		"rule_of_three",
		"staccato_runs",
		"number_inflation",
		"template_phrases",
		"dev_slogans",
		"launch_copy",
		"bare_bullet_runs",
		"question_runs",
	],
	"technical-blog": [
		"bold_lead_bullets",
		"em_dashes",
		"over_compression",
		"rule_of_three",
		"number_inflation",
		"dev_slogans",
	],
	blog: [],
	casual: [
		"bold_lead_bullets",
		"bold_pseudo_headings",
		"em_dashes",
		"over_compression",
		"rule_of_three",
		"staccato_runs",
		"question_runs",
		"same_openers",
		"wh_openers",
		"number_inflation",
		"template_phrases",
		"transitions",
	],
	linkedin: ["em_dashes", "staccato_runs", "bold_lead_bullets", "rule_of_three", "hashtag_stuffing"],
	"investor-email": [],
};

/** The registers the settings offer. `auto` is not a register: it reads the path. */
export const CONTEXTS = ["auto", "docs", "technical-blog", "blog", "casual", "linkedin", "investor-email"] as const;
export type ContextChoice = (typeof CONTEXTS)[number];

/** Base rules with a profile laid over them: a profile's list replaces the base list for that family. */
export function merge(profile?: Profile): Merged {
	const given = profile ?? {};
	const rules: Record<string, readonly string[]> = {};
	for (const [key, list] of Object.entries(BASE_RULES)) rules[key] = list;
	if (given.rules !== undefined) {
		for (const [key, list] of Object.entries(given.rules)) {
			if (key in rules && Array.isArray(list)) rules[key] = list.map((item) => String(item).toLowerCase());
		}
	}
	const { thresholds } = validateThresholds(given.thresholds);
	const preferences = given.preferences ?? {};
	const context = typeof given.context === "string" ? given.context.trim().toLowerCase() : "";
	const name = typeof given.name === "string" && given.name.trim() !== "" ? given.name.trim() : "base";
	const off = [
		...new Set((given.off ?? []).map((rule) => String(rule).trim().toLowerCase()).filter((rule) => rule !== "")),
	];
	const exceptions: ExceptionRow[] = [];
	for (const row of given.exceptions ?? []) {
		if (row === null || typeof row !== "object") continue;
		const rule = String(row.rule ?? "")
			.trim()
			.toLowerCase();
		const globs = (row.globs ?? []).map((glob) => String(glob).trim().toLowerCase()).filter((glob) => glob !== "");
		if (rule !== "" && globs.length > 0) exceptions.push({ rule, globs });
	}
	return {
		rules: rules as Record<RuleKey, readonly string[]>,
		thresholds,
		preferences,
		context,
		name,
		off,
		exceptions,
	};
}

/** Whether `name` matches a file glob: `*` spans folders, `?` one character, everything else is literal. */
export function fnmatch(name: string, glob: string): boolean {
	let out = "^";
	for (const ch of glob) {
		if (ch === "*") out += ".*";
		else if (ch === "?") out += ".";
		else out += ch.replace(/[.+^${}()|[\]\\]/g, "\\$&");
	}
	return new RegExp(`${out}$`).test(name);
}

const WILDCARD_RULES = new Set(["*", "all", "any", "everything"]);

/**
 * The rules the exceptions waive for `path`: matched on the file's name, its whole path, or any folder suffix of it
 * (`docs/**` covers that tree). A row with `all` covers every family, answered as `["all"]`. Without a path only the
 * wildcard rows apply: bare text cannot know which file it is, so a named row waives nothing for it.
 */
export function exceptionSuppressed(exceptions: readonly ExceptionRow[], path?: string | null): string[] {
	if (exceptions.length === 0) return [];
	const posix = (path ?? "").replace(/\\/g, "/").toLowerCase();
	if (posix === "") return [];
	const base = posix.slice(posix.lastIndexOf("/") + 1);
	const suffixes: string[] = [];
	for (let at = 0; at < posix.length; at++) if (posix.charAt(at) === "/") suffixes.push(posix.slice(at + 1));
	const hit: string[] = [];
	for (const row of exceptions) {
		const rule = WILDCARD_RULES.has(row.rule) ? "all" : row.rule;
		for (const glob of row.globs) {
			const relative =
				!WILDCARD_RULES.has(glob) &&
				!glob.startsWith("/") &&
				!/^[a-z]:/.test(glob) &&
				suffixes.some((suffix) => fnmatch(suffix, glob));
			if (WILDCARD_RULES.has(glob) || fnmatch(base, glob) || fnmatch(posix, glob) || relative) {
				hit.push(rule);
				break;
			}
		}
	}
	return hit;
}

/** The sentences of a text, trimmed and without empties. */
export function sentences(text: string): string[] {
	return text
		.split(SENTENCE_SPLIT)
		.map((part) => part.trim())
		.filter((part) => part.length > 0);
}

/** The paragraphs of a text, trimmed and without empties. */
export function paragraphs(text: string): string[] {
	return text
		.split(PARAGRAPH_SPLIT)
		.map((part) => part.trim())
		.filter((part) => part.length > 0);
}

/** The first body sentences: no fenced code, no blank lines, no headings, no table rows. */
export function firstBodySentences(text: string, limit = 2): string[] {
	const out: string[] = [];
	let inFence = false;
	for (const raw of text.split("\n")) {
		const line = raw.trim();
		if (line.startsWith("```")) {
			inFence = !inFence;
			continue;
		}
		if (inFence || !line || line.startsWith("#") || line.startsWith("|")) continue;
		for (const sentence of sentences(line.replace(MD_EMPHASIS, ""))) {
			out.push(sentence);
			if (out.length >= limit) return out;
		}
	}
	return out;
}

function present(haystack: string, needles: readonly string[]): string[] {
	return needles.filter((needle) => needle.length > 0 && mechanics.phraseMatches(haystack, [needle]).length > 0);
}

function startsWithNeedle(haystack: string, needles: readonly string[]): string[] {
	return needles.filter(
		(needle) => needle.length > 0 && mechanics.phraseMatches(haystack, [needle]).some((hit) => hit.index === 0),
	);
}

/**
 * Prose em dashes: a bullet's first spaced separator is formatting and stays allowed; tables and headings are masked
 * before this scan. Further dashes in the item's body still count.
 */
export function proseEmDashes(text: string): Detail {
	let count = 0;
	const samples: string[] = [];
	for (const line of text.split("\n")) {
		if (/^#{1,6}\s+\[\d+(?:\.\d+){1,3}(?:[-+][\w.-]+)?\]\s+\u2014\s+\d{4}-\d{2}-\d{2}\s*$/.test(line)) continue;
		const separator = BULLET_SEPARATOR.exec(line);
		const sentenceLabel =
			separator !== null &&
			/\b(?:is|are|was|were|has|have|had|will|would|should|can|could|did|does|must)\b/i.test(separator[0]);
		let body = sentenceLabel ? line : line.replace(BULLET_SEPARATOR, (match) => match.replace("\u2014", " "));
		if (body.includes("|")) {
			body = body
				.split(/(?<!\\)\|/)
				.map((cell) => (cell.replace(MD_EMPHASIS, "").trim() === "\u2014" ? " " : cell))
				.join("|");
		}
		const hits = (body.match(EM_DASH) ?? []).length;
		count += hits;
		if (hits > 0 && samples.length < 6) samples.push(line.trim().slice(0, 160));
	}
	return { count, samples };
}

/** How many runs of `least`-or-more consecutive items pass `same`. */
function runs<T>(items: readonly T[], same: (previous: T, current: T) => boolean, least: number): number {
	let count = 0;
	let run = 1;
	for (let at = 1; at < items.length; at++) {
		if (same(items[at - 1] as T, items[at] as T)) {
			run++;
			if (run === least) count++;
		} else {
			run = 1;
		}
	}
	return count;
}

function wordCount(sentence: string): number {
	return (sentence.replace(MD_EMPHASIS, "").match(WORD) ?? []).length;
}

const OPENER_STOPWORDS = new Set([
	"a",
	"an",
	"the",
	"it",
	"its",
	"it's",
	"this",
	"that",
	"these",
	"those",
	"there",
	"and",
	"but",
	"so",
	"if",
	"or",
	"not",
	"no",
	"in",
	"on",
	"at",
	"by",
	"for",
	"to",
	"of",
	"with",
	"from",
	"as",
	"we",
	"you",
	"they",
	"i",
	"he",
	"she",
	"is",
	"was",
]);

/** The word a sentence opens on, ignoring the ones every sentence uses. */
function opener(sentence: string): string {
	const words = sentence.replace(MD_EMPHASIS, "").toLowerCase().match(WORD) ?? [];
	const first = words[0];
	if (first === undefined || OPENER_STOPWORDS.has(first)) return "";
	return first;
}

/**
 * The families that read a paragraph's shape rather than its words. Lists are not paragraphs: a block that is mostly
 * bullets is skipped, because prose repeated that way is the tell and a table of field labels is not.
 */
function shapeTells(text: string): Record<string, Detail> {
	let questionRuns = 0;
	let sameOpenerRuns = 0;
	let staccatoRuns = 0;
	for (const paragraph of paragraphs(text)) {
		if (/^[|#>]/.test(paragraph)) continue;
		const lines = paragraph.split("\n").filter((line) => line.trim().length > 0);
		if (lines.some((line) => new RegExp(BULLET.source).test(line))) continue;
		const parts = sentences(paragraph.replace(MD_EMPHASIS, "")).filter((part) => part.length > 0);
		if (parts.length < 2) continue;
		const questions = parts.map((part) => part.trimEnd().endsWith("?"));
		questionRuns += runs(questions, (a, b) => a && b, QUESTION_RUN);
		if (parts.length < 3) continue;
		const openers = parts.map(opener);
		sameOpenerRuns += runs(openers, (a, b) => a.length > 0 && a === b, SAME_OPENER_RUN);
		const shorts = parts.map((part) => wordCount(part) <= STACCATO_MAX_WORDS);
		staccatoRuns += runs(shorts, (a, b) => a && b, 3);
	}

	let bareRuns = 0;
	let run = 0;
	for (const line of text.split("\n")) {
		if (!/^\s*[-*+]\s+\S/.test(line)) {
			run = 0;
			continue;
		}
		const body = line.trim().replace(/^[-*+]\s+/, "");
		const short = wordCount(body) <= 4 && !body.trimEnd().endsWith(".");
		if (short) {
			run++;
			if (run === BARE_BULLET_RUN) bareRuns++;
		} else {
			run = 0;
		}
	}

	return {
		question_runs: { count: questionRuns, samples: [] },
		same_openers: { count: sameOpenerRuns, samples: [] },
		staccato_runs: { count: staccatoRuns, samples: [] },
		bare_bullet_runs: { count: bareRuns, samples: [] },
	};
}

/** Everything the engine counted on one text: its words, its register and one entry per family. */
export type LintResult = {
	readonly words: number;
	readonly context: string;
	readonly tells: Record<string, Detail>;
};

/** The register a file's kind implies, when the settings name none. */
export function contextForPath(path?: string | null): string {
	if (!path) return "";
	const posix = path.replace(/\\/g, "/").toLowerCase();
	const parts = posix.split("/");
	const base = parts[parts.length - 1] ?? "";
	if (DOC_BASENAMES.has(base)) return "docs";
	if (parts.slice(0, -1).some((part) => DOC_PARTS.has(part))) return "docs";
	return "";
}

const DOC_BASENAMES = new Set([
	"readme.md",
	"readme.markdown",
	"agents.md",
	"changelog.md",
	"contributing.md",
	"limitations.md",
	"audit.md",
	"proposal.md",
	"security.md",
	"code_of_conduct.md",
	"skill.md",
	"index.md",
]);
const DOC_PARTS = new Set(["docs", "doc", "documentation", "guides", "guide", "manual", ".github"]);

/** Run every family over a text; `path` only picks the register when the profile names none. */
export function lint(text: string, profile?: Profile, path?: string | null): LintResult {
	const merged = merge(profile);
	const rules = merged.rules;
	const raw = text;
	const dashText = sanitize.prose(raw);
	const headings = sanitize.prose(raw, { keepHeadings: true });
	const body = sanitize.prose(raw);
	const words = (body.match(WORD) ?? []).length;
	const opening = firstBodySentences(body).join(" ").toLowerCase();
	const firstLine = (firstBodySentences(body, 1)[0] ?? "").toLowerCase();

	const allSentences = sentences(body.replace(MD_EMPHASIS, "")).map((sentence) => sentence.toLowerCase());
	const signposts = allSentences.flatMap((sentence) =>
		rules.conclusion_signposts.filter((needle) => sentence.startsWith(needle)).map(() => sentence),
	);

	const bullets = body.match(BULLET) ?? [];
	const boldBullets = body.match(BOLD_LEAD_BULLET) ?? [];
	const ratio = bullets.length > 0 ? boldBullets.length / bullets.length : 0;

	const counted = (key: RuleKey): Detail => {
		let hits: Hit[] = mechanics.phraseMatches(body, rules[key]);
		if (key === "trailing_qualifiers") {
			hits = hits.filter((hit) => /^\s*(?:[.!?]|$)/.test(body.slice(hit.end)));
		}
		const result = mechanics.detail(body, hits);
		return { ...result, matches: new Set(hits.map((hit) => hit.text.toLowerCase())).size };
	};

	const shaped = (pattern: RegExp): Detail => {
		const hits = mechanics.hitsOf(pattern, body);
		return { count: hits.length, samples: hits.slice(0, 6).map((hit) => hit.text) };
	};

	const hashtags = mechanics
		.hitsOf(HASHTAG, body)
		.filter((hit) => !(/^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(hit.text) && /\d/.test(hit.text)))
		.filter((hit) => !["#include", "#define", "#pragma"].includes(hit.text));

	const verdict = present(opening, rules.verdict_openers);
	const closing = present(allSentences.slice(-2).join(" "), rules.closing_offers);
	const cliche = startsWithNeedle(firstLine, rules.cliche_openers);

	const tells: Record<string, Detail> = {
		verdict_openers: { count: verdict.length > 0 ? 1 : 0, samples: verdict },
		closing_offers: { count: closing.length, samples: closing },
		cliche_openers: { count: cliche.length > 0 ? 1 : 0, samples: cliche },
		conclusion_signposts: { count: signposts.length, samples: signposts.slice(0, 3) },
		buzzwords: counted("buzzwords"),
		marketing_adjectives: counted("marketing_adjectives"),
		banned_words: counted("banned_words"),
		significance_inflation: counted("significance_inflation"),
		copula_avoidance: counted("copula_avoidance"),
		hedges: counted("hedges"),
		signposting: counted("signposting"),
		filler: counted("filler"),
		transitions: counted("transitions"),
		trailing_qualifiers: counted("trailing_qualifiers"),
		candor_frames: counted("candor_frames"),
		objection_frames: counted("objection_frames"),
		rhetorical_setup: counted("rhetorical_setup"),
		emphasis_crutches: counted("emphasis_crutches"),
		dev_slogans: counted("dev_slogans"),
		template_phrases: counted("template_phrases"),
		negation_triads: { count: mechanics.hitsOf(NEGATION_TRIAD, body).length, samples: [] },
		negation_positive: { count: mechanics.hitsOf(NEG_POSITIVE, body).length, samples: [] },
		gerund_openings: { count: mechanics.hitsOf(GERUND_OPENING, body).length, samples: [] },
		bold_pseudo_headings: { count: mechanics.hitsOf(WHOLE_LINE_BOLD, body).length, samples: [] },
		bold_lead_bullets: { count: boldBullets.length, samples: [], ratio: Math.round(ratio * 100) / 100 },
		em_dashes: proseEmDashes(dashText),
		wh_openers: shaped(WH_OPENER),
		hedge_stacked: shaped(HEDGE_STACKED),
		parenthetical_hedge: shaped(PARENTHETICAL_HEDGE),
		future_narrative: shaped(FUTURE_NARRATIVE),
		negative_listing: shaped(NEG_LISTING),
		number_inflation: shaped(NUMBER_INFLATION),
		over_compression: shaped(OVER_COMPRESSION),
		tool_fingerprints: mechanics.detail(
			raw,
			mechanics.hitsOf(TOOL_FINGERPRINT, sanitize.prose(raw, { keepUrls: true })),
		),
		template_residue: shaped(TEMPLATE_RESIDUE),
		rule_of_three: shaped(RULE_OF_THREE),
		assistant_residue: shaped(ASSISTANT_RESIDUE),
		launch_copy: shaped(LAUNCH_COPY),
		vague_authority: shaped(VAGUE_AUTHORITY),
		real_actual: shaped(REAL_ACTUAL),
		endorsement_closers: shaped(ENDORSEMENT_CLOSER),
		hashtag_stuffing: { count: hashtags.length, samples: hashtags.slice(0, 8).map((hit) => hit.text) },
	};
	Object.assign(tells, shapeTells(body));
	const templateHits = mechanics.hitsOf(
		/\ba (?:major|crucial|significant|pivotal|transformative|groundbreaking) step (?:towards?|forward for)\b/gi,
		body,
	);
	const phrases = tells.template_phrases ?? { count: 0, samples: [] };
	tells.template_phrases = {
		...phrases,
		count: phrases.count + templateHits.length,
		samples: [...phrases.samples, ...templateHits.slice(0, 3).map((hit) => hit.text)],
	};
	const context = merged.context || contextForPath(path);
	Object.assign(tells, mechanics.lint(body, headings, context));
	// Publication residue: its raw tokens must survive URL masking.
	const residueText = sanitize.prose(raw, { keepTables: true, keepHeadings: true });
	const residue = SPECS.citation_residue?.pattern;
	if (residue !== undefined && residue !== null) {
		tells.citation_residue = mechanics.detail(residueText, mechanics.hitsOf(residue, residueText));
	}
	return { words, context, tells };
}

/** Every family the engine can count, in the order the reports list them. */
export const TELL_KEYS: readonly string[] = [
	"closing_offers",
	"significance_inflation",
	"copula_avoidance",
	"hedges",
	"signposting",
	"filler",
	"transitions",
	"trailing_qualifiers",
	"gerund_openings",
	"negation_positive",
	"negation_triads",
	"verdict_openers",
	"cliche_openers",
	"conclusion_signposts",
	"bold_pseudo_headings",
	"bold_lead_bullets",
	"buzzwords",
	"marketing_adjectives",
	"banned_words",
	"em_dashes",
	"candor_frames",
	"objection_frames",
	"rhetorical_setup",
	"emphasis_crutches",
	"dev_slogans",
	"template_phrases",
	"wh_openers",
	"hedge_stacked",
	"parenthetical_hedge",
	"future_narrative",
	"negative_listing",
	"number_inflation",
	"hashtag_stuffing",
	"over_compression",
	"rule_of_three",
	"same_openers",
	"staccato_runs",
	"question_runs",
	"bare_bullet_runs",
	"vague_authority",
	"real_actual",
	"endorsement_closers",
	"launch_copy",
	"assistant_residue",
	"template_residue",
	"tool_fingerprints",
	...Object.keys(SPECS),
	"title_case_headings",
	"parallel_reasons",
	"tier1a",
	"tier1b",
	"tier2",
	"tier3",
	"tier3_phrases",
];

/** The families a register treats as convention, so nothing is reported for them. */
export function relaxed(context: string): readonly string[] {
	return (
		CONTEXT_RELAXED[
			String(context ?? "")
				.trim()
				.toLowerCase()
		] ?? []
	);
}

/** One finding, as a person or the agent reads it. */
export type Finding = {
	readonly rule: string;
	/** `P0` publication residue, `P1` wording, `P2` shape. */
	readonly severity: "P0" | "P1" | "P2";
	readonly band: string;
	readonly count: number;
	/** One line saying what fired and how often, with up to 80 characters of samples. */
	readonly message: string;
	readonly samples: readonly string[];
	readonly positions: readonly Position[];
	/** False for the rules whose repair is mechanical (em dashes, citation tokens). */
	readonly requiresReview: boolean;
	/** What to do about it, when the rule carries its own repair text. */
	readonly repair?: string;
};

/**
 * A compiled per-file policy: the register it reads under, the families the register relaxes, the families switched
 * off or waived for this file, and whether a wildcard row waives every family.
 */
export type Policy = {
	readonly path: string | null;
	readonly register: string;
	/** Families the register treats as convention. */
	readonly relaxed: readonly string[];
	/** Families switched off in the settings or waived by an exception for this file; `all` when a row covers all. */
	readonly suppressed: readonly string[];
	/** A wildcard exception row covers every family for this file. */
	readonly skipAll: boolean;
};

/**
 * Compile the policy for one call: the register and the families it relaxes (fewer when prose em dashes are strict),
 * the families switched off, and the exceptions that match the file.
 */
export function filePolicy(profile: Profile | undefined, path?: string | null): Policy {
	const merged = merge(profile);
	const register = merged.context || contextForPath(path);
	const skip = new Set(relaxed(register));
	if (merged.preferences.no_em_dash === true) skip.delete("em_dashes");
	const hits = exceptionSuppressed(merged.exceptions, path);
	const skipAll = hits.includes("all");
	const suppressed = new Set<string>(merged.off);
	for (const rule of hits) suppressed.add(rule);
	if (skipAll) suppressed.add("all");
	return {
		path: path ?? null,
		register,
		relaxed: [...skip].sort(),
		suppressed: [...suppressed].sort(),
		skipAll,
	};
}

const P2_RULES = new Set(["transitions", "copula_avoidance", "conclusion_signposts", "rule_of_three"]);
const P0_RULES = new Set([
	"assistant_residue",
	"tool_fingerprints",
	"template_residue",
	"vague_authority",
	"significance_inflation",
]);
const MECHANICAL_RULES = new Set(["em_dashes", "citation_residue"]);

function severityOf(key: string): "P0" | "P1" | "P2" {
	if (P0_RULES.has(key)) return "P0";
	if (P2_RULES.has(key)) return "P2";
	return SPECS[key]?.severity ?? "P1";
}

/**
 * The findings worth asking for another pass over. A single hit is ordinary writing: each family fires at the density
 * where a reader starts to notice the pattern rather than the words. `path` picks the register, which relaxes the
 * families a kind of document treats as convention.
 */
export function findings(result: LintResult, profile?: Profile, path?: string | null): Finding[] {
	const merged = merge(profile);
	const thresholds = merged.thresholds;
	const tells = result.tells;
	const words = result.words;
	const policy = filePolicy(profile, path);
	const skip = new Set([...policy.relaxed, ...policy.suppressed]);
	const found: Finding[] = [];

	const emit = (key: string, message: string): void => {
		if (policy.skipAll || skip.has(key)) return;
		const detail = tells[key] ?? { count: 0, samples: [] };
		const repair = SPECS[key]?.repair;
		found.push({
			rule: key,
			severity: severityOf(key),
			band: key.startsWith("tier") ? key : "style",
			count: detail.count,
			message,
			samples: detail.samples,
			positions: detail.positions ?? [],
			requiresReview: !MECHANICAL_RULES.has(key),
			...(repair === undefined ? {} : { repair }),
		});
	};
	const count = (key: string): number => tells[key]?.count ?? 0;
	const samples = (key: string): string => (tells[key]?.samples ?? []).join(", ").slice(0, 80);
	const floor = (key: string, fallback = 1): number => thresholdFloor(thresholds, key, fallback);
	const ratio = (key: string, fallback = 0): number => thresholdRatio(thresholds, key, fallback);

	const simple: readonly (readonly [string, string, number])[] = [
		["closing_offers", "closing offer", 1],
		["significance_inflation", "significance inflation", floor("significance_inflation")],
		["copula_avoidance", "copula avoidance", floor("copula_avoidance")],
		["hedges", "hedge", floor("hedges")],
		["signposting", "signposting", floor("signposting")],
		["filler", "wordy construction", floor("filler")],
		["transitions", "chained transition", floor("transitions")],
		["trailing_qualifiers", "trailing qualifier", floor("trailing_qualifiers")],
		["gerund_openings", "gerund opening", floor("gerund_openings")],
		["negation_positive", "negation-then-positive", 1],
		["candor_frames", "narrated candor", floor("candor_frames")],
		["objection_frames", "objection nobody raised", floor("objection_frames")],
		["rhetorical_setup", "rhetorical setup", floor("rhetorical_setup")],
		["emphasis_crutches", "emphasis crutch", floor("emphasis_crutches")],
		["dev_slogans", "slogan instead of a property", floor("dev_slogans")],
		["template_phrases", "template phrase", floor("template_phrases")],
		["wh_openers", "wh- opener", floor("wh_openers")],
		["hedge_stacked", "stacked hedge", floor("hedge_stacked")],
		["parenthetical_hedge", "parenthetical hedge", floor("parenthetical_hedge")],
		["future_narrative", "future-narrative closer", floor("future_narrative")],
		["negative_listing", "negative listing", floor("negative_listing")],
		["number_inflation", "numbered-list inflation", floor("number_inflation")],
		["hashtag_stuffing", "hashtag block", floor("hashtag_stuffing")],
		[
			"over_compression",
			"over-compressed shorthand",
			Math.max(floor("over_compression"), Math.trunc(words / 400), 1),
		],
		["vague_authority", "vague attribution", floor("vague_authority")],
		["real_actual", "real/actual inflation", floor("real_actual")],
		["endorsement_closers", "endorsement closer", floor("endorsement_closers")],
		["launch_copy", "launch-copy introduction", floor("launch_copy")],
		["assistant_residue", "assistant residue", floor("assistant_residue")],
		["template_residue", "template residue", floor("template_residue")],
		["tool_fingerprints", "tool fingerprint in a URL", floor("tool_fingerprints")],
		["question_runs", "stacked questions", floor("question_runs")],
		["same_openers", "same-opener run", floor("same_openers")],
		["staccato_runs", "staccato run", floor("staccato_runs")],
		["bare_bullet_runs", "bare noun-phrase bullets", floor("bare_bullet_runs")],
	];
	for (const [key, label, minimum] of simple) {
		if (count(key) >= Math.max(minimum, 1)) {
			const sample = samples(key);
			emit(key, `${label} ${count(key)}${sample ? ` (${sample})` : ""}`);
		}
	}

	if (count("verdict_openers") > 0) emit("verdict_openers", `verdict opener ${count("verdict_openers")}`);
	if (count("cliche_openers") > 0) emit("cliche_openers", `cliche opener ${count("cliche_openers")}`);
	if (count("conclusion_signposts") >= floor("conclusion_signposts")) {
		emit("conclusion_signposts", `conclusion signpost ${count("conclusion_signposts")}`);
	}
	if (count("negation_triads") >= floor("negation_triads")) {
		emit("negation_triads", `negation triad ${count("negation_triads")}`);
	}
	if (count("bold_pseudo_headings") >= floor("bold_pseudo_headings")) {
		emit("bold_pseudo_headings", `bold pseudo-heading ${count("bold_pseudo_headings")}`);
	}

	const bold = tells.bold_lead_bullets;
	const boldRatio = bold?.ratio ?? 0;
	if ((bold?.count ?? 0) >= floor("bold_lead_bullets") && boldRatio >= ratio("bold_lead_ratio")) {
		emit("bold_lead_bullets", `bold lead-in bullets ${bold?.count ?? 0}`);
	}

	const triads = count("rule_of_three");
	if (triads >= Math.max(floor("rule_of_three"), Math.trunc(words / 120), 1)) {
		emit("rule_of_three", `rule-of-three series ${triads}`);
	}

	const buzzThreshold = Math.max(
		floor("buzzwords_floor"),
		Math.trunc((words / 150) * ratio("buzzwords_per_150_words")),
		1,
	);
	if (count("buzzwords") >= buzzThreshold) {
		emit("buzzwords", `AI vocabulary ${count("buzzwords")} (${samples("buzzwords")})`);
	}
	if (count("marketing_adjectives") >= Math.max(3, Math.trunc(words / 400), 1)) {
		emit(
			"marketing_adjectives",
			`promotional adjective ${count("marketing_adjectives")} (${samples("marketing_adjectives")})`,
		);
	}
	if (count("banned_words") > 0) {
		emit("banned_words", `banned word ${count("banned_words")} (${samples("banned_words")})`);
	}
	if (merged.preferences.no_em_dash === true && count("em_dashes") > 0) {
		emit("em_dashes", `prose em dash ${count("em_dashes")}`);
	} else if (count("em_dashes") >= floor("em_dashes")) {
		emit("em_dashes", `em dash cluster ${count("em_dashes")}`);
	}

	for (const [key, spec] of Object.entries(SPECS)) {
		if (count(key) >= floor(key, spec.floor)) {
			emit(key, `${key.replace(/_/g, " ")} ${count(key)} (${samples(key)}). ${spec.repair}`);
		}
	}
	const tiers: readonly (readonly [string, number, string])[] = [
		["tier1a", 1, "Tier 1A marker; review meaning"],
		["tier1b", 1, "Tier 1B clarity; not authorship evidence"],
		["tier2", 2, "Tier 2 paragraph cluster"],
		["tier3", 3, "Tier 3 repeated-word density"],
		["tier3_phrases", 2, "Tier 3 phrase cluster"],
	];
	for (const [key, minimum, label] of tiers) {
		if (count(key) >= Math.max(minimum, 1)) emit(key, `${label} ${count(key)} (${samples(key)})`);
	}
	return found;
}
