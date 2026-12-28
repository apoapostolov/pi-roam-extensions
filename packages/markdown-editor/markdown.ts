// The Markdown toolbar's actions on the source (editor.tsx): each takes the text and the selection ([start, end) in
// UTF-16 code units) and answers the text with the selection after it, so the person keeps typing where the action
// left them. Pure: no page, no store, tested without either.

/** The source and the selection an action acts on. */
export type Source = {
	readonly text: string;
	readonly start: number;
	readonly end: number;
};

/** A Markdown control of the toolbar. */
export type Action =
	| "heading1"
	| "heading2"
	| "heading3"
	| "bold"
	| "italic"
	| "strikethrough"
	| "code"
	| "codeBlock"
	| "quote"
	| "bullets"
	| "numbers"
	| "tasks"
	| "link"
	| "image"
	| "table"
	| "rule";

/** Every control of the toolbar, in the order the groups show them. */
export const ACTIONS: readonly Action[] = [
	"heading1",
	"heading2",
	"heading3",
	"bold",
	"italic",
	"strikethrough",
	"code",
	"codeBlock",
	"quote",
	"bullets",
	"numbers",
	"tasks",
	"link",
	"image",
	"table",
	"rule",
];

/** `source` with `action` applied: the text after it and the selection it leaves. */
export function act(action: Action, source: Source): Source {
	switch (action) {
		case "heading1":
			return heading(source, 1);
		case "heading2":
			return heading(source, 2);
		case "heading3":
			return heading(source, 3);
		case "bold":
			return wrap(source, "**", "bold");
		case "italic":
			return wrap(source, "*", "italic");
		case "strikethrough":
			return wrap(source, "~~", "strikethrough");
		case "code":
			return wrap(source, "`", "code");
		case "codeBlock":
			return codeBlock(source);
		case "quote":
			return prefixLines(source, "quote");
		case "bullets":
			return prefixLines(source, "bullets");
		case "numbers":
			return prefixLines(source, "numbers");
		case "tasks":
			return prefixLines(source, "tasks");
		case "link":
			return link(source, false);
		case "image":
			return link(source, true);
		case "table":
			return table(source);
		case "rule":
			return rule(source);
	}
}

/** `start` and `end` within the text, in order. */
function bounds(source: Source): readonly [number, number] {
	const a = Math.max(0, Math.min(source.start, source.text.length));
	const b = Math.max(0, Math.min(source.end, source.text.length));
	return a <= b ? [a, b] : [b, a];
}

/** Wraps the selection in `marker`s (or takes them off); an empty selection takes `placeholder`, selected. */
function wrap(source: Source, marker: string, placeholder: string): Source {
	const { text } = source;
	const [start, end] = bounds(source);
	const selected = text.slice(start, end);
	const size = marker.length;
	// The marks just outside the selection, or the selection's own: a toggle takes them off. An italic's `*` never
	// takes half of a bold `**` away.
	const outside =
		start >= size && text.slice(start - size, start) === marker && text.slice(end, end + size) === marker;
	const inside = selected.length >= size * 2 && selected.startsWith(marker) && selected.endsWith(marker);
	const doubled =
		marker === "*" &&
		(text[start - 2] === "*" || text[end + 1] === "*" || selected.startsWith("**") || selected.endsWith("**"));
	if (!doubled && outside)
		return {
			text: text.slice(0, start - size) + selected + text.slice(end + size),
			start: start - size,
			end: start - size + selected.length,
		};
	if (!doubled && inside) {
		const inner = selected.slice(size, selected.length - size);
		return { text: text.slice(0, start) + inner + text.slice(end), start, end: start + inner.length };
	}
	const body = selected === "" ? placeholder : selected;
	return {
		text: text.slice(0, start) + marker + body + marker + text.slice(end),
		start: start + size,
		end: start + size + body.length,
	};
}

/** A fenced code block around the selection (or `code`, selected), on lines of its own. */
function codeBlock(source: Source): Source {
	const { text } = source;
	const [start, end] = bounds(source);
	const selected = text.slice(start, end);
	const body = selected === "" ? "code" : selected;
	const before = text.slice(0, start);
	const after = text.slice(end);
	const lead = before === "" || before.endsWith("\n") ? "" : "\n";
	const tail = after === "" || after.startsWith("\n") ? "" : "\n";
	const inserted = `${lead}\`\`\`\n${body}\n\`\`\`${tail}`;
	const inner = start + lead.length + 4;
	return { text: before + inserted + after, start: inner, end: inner + body.length };
}

/** A link or an image: `[words](url)` or `![alt](url)`; the placeholder is selected, or the address of a selection. */
function link(source: Source, image: boolean): Source {
	const { text } = source;
	const [start, end] = bounds(source);
	const selected = text.slice(start, end);
	const open = image ? "![" : "[";
	const placeholder = image ? "alt" : "link";
	const words = selected === "" ? placeholder : selected;
	const inserted = `${open}${words}](url)`;
	const next = text.slice(0, start) + inserted + text.slice(end);
	if (selected === "") {
		const from = start + open.length;
		return { text: next, start: from, end: from + words.length };
	}
	const url = start + open.length + words.length + 2;
	return { text: next, start: url, end: url + 3 };
}

/** The table's first line, its delimiter and a row; the first column title is selected to type over. */
function table(source: Source): Source {
	const { text } = source;
	const [start, end] = bounds(source);
	const before = text.slice(0, start);
	const after = text.slice(end);
	const lead = before === "" || before.endsWith("\n") ? "" : "\n";
	const block = "| Column | Column |\n| --- | --- |\n| Cell | Cell |\n";
	const from = start + lead.length + 2;
	return { text: before + lead + block + after, start: from, end: from + 6 };
}

/** A horizontal rule on lines of its own, a blank line around it where the text goes on. */
function rule(source: Source): Source {
	const { text } = source;
	const [start, end] = bounds(source);
	const before = text.slice(0, start);
	const after = text.slice(end);
	const lead = before === "" ? "" : before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
	// The block ends on a line of its own; one more newline makes the blank line before what follows.
	const tail = after === "" || after.startsWith("\n\n") ? "" : "\n";
	const block = "---\n";
	const caret = start + lead.length + block.length;
	return { text: before + lead + block + tail + after, start: caret, end: caret };
}

/** The heading of `level` on the selected lines: the same level already there is taken off, another replaced. */
function heading(source: Source, level: 1 | 2 | 3): Source {
	const { text } = source;
	const [start, end] = bounds(source);
	const { from, to, lines } = linesOf(text, start, end);
	const marker = `${"#".repeat(level)} `;
	const written = lines.filter((line) => line.trim() !== "");
	const targets = written.length === 0 ? lines : written;
	const same = targets.every((line) => line.startsWith(marker));
	const next = lines.map((line) => {
		if (line.trim() === "" && written.length > 0) return line;
		if (same) return line.slice(marker.length);
		return marker + line.replace(/^#{1,6} /, "");
	});
	const replaced = next.join("\n");
	return { text: text.slice(0, from) + replaced + text.slice(to), start: from, end: from + replaced.length };
}

/** The line marks of the block controls (a quote, a list): what each adds, what it takes off and any it replaces. */
const MARKS: Readonly<
	Record<
		"quote" | "bullets" | "numbers" | "tasks",
		{ readonly add: string | ((n: number) => string); readonly removable: RegExp }
	>
> = {
	quote: { add: "> ", removable: /^> / },
	bullets: { add: "- ", removable: /^[-*+] (?!\[[ xX]\] )/ },
	numbers: { add: (n) => `${n}. `, removable: /^\d+\. / },
	tasks: { add: "- [ ] ", removable: /^[-*+] \[[ xX]\] / },
};

/** Any block mark a line may carry: replaced by the mark a control adds. */
const ANY_MARK = /^(?:> |[-*+] (?:\[[ xX]\] )?|\d+\. )/;

/** A quote or a list on the selected lines: the same kind already on every one is taken off, another replaced. */
function prefixLines(source: Source, kind: "quote" | "bullets" | "numbers" | "tasks"): Source {
	const { text } = source;
	const [start, end] = bounds(source);
	const { from, to, lines } = linesOf(text, start, end);
	const marks = MARKS[kind];
	const written = lines.filter((line) => line.trim() !== "");
	const targets = written.length === 0 ? lines : written;
	const same = targets.every((line) => marks.removable.test(line));
	let n = 0;
	const next = lines.map((line) => {
		if (line.trim() === "" && written.length > 0) return line;
		n += 1;
		if (same) return line.replace(marks.removable, "");
		const bare = line.replace(ANY_MARK, "");
		return (typeof marks.add === "function" ? marks.add(n) : marks.add) + bare;
	});
	const replaced = next.join("\n");
	return { text: text.slice(0, from) + replaced + text.slice(to), start: from, end: from + replaced.length };
}

/** The lines the selection covers: from the start of the first to the end of the last (no trailing newline). */
function linesOf(text: string, start: number, end: number): { from: number; to: number; lines: readonly string[] } {
	const from = text.lastIndexOf("\n", start - 1) + 1;
	const last = end > start ? end - 1 : start;
	const newline = text.indexOf("\n", last);
	const to = newline === -1 ? text.length : newline;
	return { from, to, lines: text.slice(from, to).split("\n") };
}
