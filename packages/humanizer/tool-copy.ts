// What the agent reads: the namespace line, the instructions, the standing nudge and each argument's own text. Say
// each thing once; the tool's own description says what it does.

/** The namespace's one line in every request, while the tools are on. */
export const DESCRIPTION =
	"Humanizer: checks prose you write for people (READMEs, CHANGELOGs, docs) for stock phrases, inflated claims and leftover template text.";

/** Shown by api("apo__humanizer__tools"): how to work with the findings. */
export const INSTRUCTIONS = [
	"Before you finish a document a person will read (a README, a CHANGELOG heading, a docs page, release notes), call check on it: text with the file's name, or the paths themselves.",
	"A finding is a signal to look, not a verdict on authorship. Fix what a reader would stumble on; keep what carries meaning and say why you kept it.",
	"P0 is publication residue (placeholders, assistant chatter, tracking parameters, inflated significance): always fix. P1 is wording, P2 is shape.",
	"The register follows the file name: README.md, CHANGELOG.md and anything under docs/ read as docs, and `relaxed` lists the families docs treat as convention.",
	"plan() lists the 110 editorial patterns; plan({ ids }) says what each one means and how to repair it.",
	"The findings are mechanical. Meaning, evidence and the reader's needs are yours to judge: docs/patterns.md holds the contract.",
].join("\n");

/** Always in the prompt while the check tool is given: without it the agent never thinks to look. */
export const STANDING =
	"docs you write for people (README, CHANGELOG, docs/)→humanizer check on the files before you finish; fix P0/P1 or say why you kept it";

/** The check tool's own description. */
export const CHECK =
	"Checks prose for stock phrases, inflated claims, shape patterns and leftover template text. Pass `text` with its file `name`, or `paths` on this session's machine. Answers one entry per source: its words, register, the relaxed families, and the findings each with severity, count, samples and line positions.";

/** The plan tool's own description. */
export const PLAN =
	"Reads Humanizer's editorial contract: the reader checks a mechanical rule cannot do, and the 110 catalog patterns. With `ids`, those patterns' Tell, Repair and Boundary.";

/** What a report answers, repeated in every answer so an old answer still reads right. */
export const NOTE =
	"A finding is an editorial signal, not a verdict on authorship. Fix P0 always; fix P1 and P2 unless the passage carries meaning a reader needs, and say why you kept it.";

export const TEXT = "The prose to check: the Markdown you are about to write to a file, or a passage you wrote.";
export const NAME =
	"The file name `text` stands for (README.md, docs/guide.md), so the register and its relaxations apply.";
export const PATHS = "Files to check instead of text, read from the machine this session works on.";
export const CONTEXT =
	"The register to read it in instead of the one the file name gives: auto (the file name), docs, technical-blog, blog, casual, linkedin, investor-email.";
export const IDS = "Catalog pattern numbers, 1 to 110. With none, every pattern's number and title.";

/** The rewrite tool's own description. */
export const REWRITE =
	"Rewrites one piece of prose once with the Hemmingway writing model (hemmingway-1, thinking off) and answers the rewritten text with the model it came from and what it cost in dollars. Only works when the owner saved a Hemmingway API key and turned rewriting on in Settings, Plugins, Humanizer, Hemmingway; each call spends money.";

export const REWRITE_TEXT =
	"The prose to rewrite: one passage, not a whole document. Keep the facts of the rewrite it answers; the model preserves them.";
