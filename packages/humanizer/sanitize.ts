// Masked Markdown spans, ported from Voice Gate 1.5.0 (sanitize.py): code, quotations, tables, URLs, paths, headings
// and frontmatter are protected before anything is counted, so a document that names a rule never trips it.

/** The protected spans of a text, each category's spans as written (a line for tables, blockquotes and headings). */
export type ProtectedGroups = {
	readonly frontmatter: string[];
	readonly fenced_code: string[];
	readonly inline_code: string[];
	readonly blockquotes: string[];
	readonly tables: string[];
	readonly quotes: string[];
	readonly urls: string[];
	readonly paths: string[];
	readonly headings: string[];
};

const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const INLINE = /(`+)(?!`)([^\n]*?)(?<!`)\1(?!`)/g;
const URL_RE = /https?:\/\/[^\s<>\])]+/g;
const PATH_RE = /(?<!\w)(?:[A-Za-z]:[/\\]|(?:\.{0,2}\/|~\/))[\w./-]+/g;
const QUOTES_PARA = /"[^"]{1,400}"|\u201c[^\u201d]{1,400}\u201d/g;
const DELIMITER_CELL = /^:?-{3,}:?$/;
const SPLIT_CELLS = /(?<!\\)\|/;

/** The same text with every character but a newline turned to a space. */
export function blank(text: string): string {
	return text.replace(/[^\n]/g, " ");
}

/** A table row's cells, stripped, with outer pipes dropped. */
function cells(line: string): string[] {
	let stripped = line.trim();
	if (stripped.startsWith("|")) stripped = stripped.slice(1);
	if (stripped.endsWith("|")) stripped = stripped.slice(0, -1);
	return stripped.split(SPLIT_CELLS).map((cell) => cell.trim());
}

function isDelimiter(line: string): boolean {
	const found = cells(line);
	return found.length > 0 && found.every((cell) => DELIMITER_CELL.test(cell));
}

/** Line numbers of real GFM table rows, with or without outer pipes. */
function tableLines(lines: readonly string[]): Set<number> {
	const rows = new Set<number>();
	for (let index = 1; index < lines.length; index++) {
		const delimiter = (lines[index] ?? "").trim();
		const header = (lines[index - 1] ?? "").trim();
		if (!delimiter.includes("|") || !header.includes("|") || !isDelimiter(delimiter)) continue;
		const width = cells(delimiter).length;
		if (cells(header).length !== width) continue;
		rows.add(index - 1);
		rows.add(index);
		let body = index + 1;
		while (body < lines.length && (lines[body] ?? "").trim() && cells(lines[body] ?? "").length === width) {
			rows.add(body);
			body++;
		}
	}
	return rows;
}

/** Splits text into lines, keeping each line's end, as Python's splitlines(keepends=True) does for \n and \r\n. */
function keepLines(text: string): string[] {
	return text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
}

/** The protected spans of a text, grouped by kind. */
export function protectedSpans(text: string): ProtectedGroups {
	const groups = {
		frontmatter: [] as string[],
		fenced_code: [] as string[],
		inline_code: [] as string[],
		blockquotes: [] as string[],
		tables: [] as string[],
		quotes: [] as string[],
		urls: [] as string[],
		paths: [] as string[],
		headings: [] as string[],
	};
	const lines = keepLines(text);
	const tables = tableLines(lines);
	let proseBuffer: string[] = [];
	const flush = () => {
		if (proseBuffer.length === 0) return;
		const joined = proseBuffer.join("");
		for (const found of joined.matchAll(QUOTES_PARA)) groups.quotes.push(found[0]);
		proseBuffer = [];
	};
	let index = 0;
	if (lines.length > 0 && (lines[0] ?? "").trim() === "---") {
		for (let end = 1; end < lines.length; end++) {
			const edge = (lines[end] ?? "").trim();
			if (edge === "---" || edge === "...") {
				groups.frontmatter.push(lines.slice(0, end + 1).join(""));
				index = end + 1;
				break;
			}
		}
	}
	while (index < lines.length) {
		const line = lines[index] ?? "";
		const body = line.replace(/\r?\n$/, "");
		const fence = FENCE.exec(body);
		if (fence !== null) {
			flush();
			const mark = fence[1] ?? "";
			const closing = new RegExp(`^ {0,3}${mark.startsWith("`") ? "`" : "~"}{${mark.length},}\\s*$`);
			let end = index + 1;
			while (end < lines.length && !closing.test((lines[end] ?? "").replace(/\r?\n$/, ""))) end++;
			end = Math.min(end + 1, lines.length);
			groups.fenced_code.push(lines.slice(index, end).join(""));
			index = end;
			continue;
		}
		if (line.trimStart().startsWith(">")) {
			flush();
			groups.blockquotes.push(line);
		} else if (tables.has(index)) {
			flush();
			groups.tables.push(line);
		} else if (/^ {0,3}#{1,6}\s/.test(body)) {
			flush();
			groups.headings.push(line);
		} else if (!line.trim()) {
			flush();
		} else {
			for (const found of line.matchAll(INLINE))
				groups.inline_code.push(`${found[1] ?? ""}${found[2] ?? ""}${found[1] ?? ""}`);
			const masked = line.replace(INLINE, (whole) => blank(whole));
			for (const found of masked.matchAll(URL_RE)) groups.urls.push(found[0]);
			for (const found of masked.matchAll(PATH_RE)) groups.paths.push(found[0]);
			proseBuffer.push(masked);
		}
		index++;
	}
	flush();
	return groups;
}

/** What to keep in the prose: tables, headings and URLs are otherwise masked with the rest. */
export type ProseOptions = {
	readonly keepTables?: boolean;
	readonly keepHeadings?: boolean;
	readonly keepUrls?: boolean;
};

/**
 * The text with its protected spans blanked (newlines kept) and each Markdown link cut to its label. What is left is
 * the prose: everything the rule engine counts.
 */
export function prose(text: string, options: ProseOptions = {}): string {
	const groups = protectedSpans(text);
	const spans: string[] = [];
	for (const [category, group] of Object.entries(groups)) {
		if (category === "tables" && options.keepTables === true) continue;
		if (category === "headings" && options.keepHeadings === true) continue;
		if (category === "urls" && options.keepUrls === true) continue;
		spans.push(...group);
	}
	// Blank outer spans before nested ones. A heading or table row containing inline code or a URL would otherwise be
	// altered by the inner mask first, so the outer span would no longer match and its text would leak into prose.
	spans.sort((a, b) => b.length - a.length);
	let out = text;
	for (const span of spans) out = out.split(span).join(blank(span));
	return out.replace(/\[([^\]\n]+)\]\([^\n)]*\)/g, "$1");
}
