// A board as a standalone HTML page: the text fallback (blocks-text.ts), written out as one self-contained document
// with its own small stylesheet, links cut down to http(s) and mailto, and every block's words escaped.

import type { Block } from "./blocks.ts";
import { boardMarkdown } from "./blocks-text.ts";

export type PageBoard = {
	readonly title?: string;
	readonly blocks: readonly Block[];
	readonly follow_ups?: readonly { readonly label: string; readonly run?: string }[];
};

/** Text safe to put in HTML: &, <, >, " and ' made entities. */
export function escapeHtml(text: string): string {
	return text
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}

/** A link target only when it is http(s) or mailto; anything else (javascript:, data:, relative) becomes null. */
export function safeHref(url: string): string | null {
	const trimmed = url.trim();
	return /^(https?:\/\/|mailto:)/i.test(trimmed) ? trimmed : null;
}

function inline(text: string): string {
	const escaped = escapeHtml(text);
	return escaped
		.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
		.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_whole, alt: string, url: string) => {
			const href = safeHref(url);
			return href === null ? alt : `<img alt="${alt}" src="${href}">`;
		})
		.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_whole, label: string, url: string) => {
			const href = safeHref(url);
			return href === null ? label : `<a href="${href}" rel="noreferrer">${label}</a>`;
		});
}

/** The small Markdown that boardMarkdown writes, as HTML: headings, blockquotes, lists (checks included), pipe tables,
 *  rules and paragraphs. Everything else is one paragraph per line. */
export function markdownToHtml(markdown: string): string {
	const lines = markdown.split("\n");
	const out: string[] = [];
	let i = 0;
	const startsBlock = (line: string) =>
		/^(#{1,6} |&gt; |&gt;|> |- |\d+\. |- \[[ x]\]|---$)/.test(escapeHtml(line)) ||
		line.includes(" | ") ||
		/^\| .* \|$/.test(line);
	while (i < lines.length) {
		const line = lines[i] ?? "";
		if (line.trim() === "") {
			i += 1;
			continue;
		}
		const heading = /^(#{1,6}) (.*)$/.exec(line);
		if (heading !== null) {
			const level = Math.min(6, (heading[1] ?? "#").length);
			out.push(`<h${level}>${inline(heading[2] ?? "")}</h${level}>`);
			i += 1;
			continue;
		}
		if (line.trim() === "---") {
			out.push("<hr>");
			i += 1;
			continue;
		}
		if (line.startsWith("> ") || line === ">") {
			const quoted: string[] = [];
			while (i < lines.length && ((lines[i] ?? "").startsWith("> ") || lines[i] === ">")) {
				quoted.push(inline((lines[i] ?? "").replace(/^> ?/, "")));
				i += 1;
			}
			out.push(`<blockquote><p>${quoted.join("<br>")}</p></blockquote>`);
			continue;
		}
		if (line.startsWith("- ") || /^\d+\. /.test(line)) {
			const ordered = /^\d+\. /.test(line);
			const items: string[] = [];
			while (i < lines.length && (ordered ? /^\d+\. /.test(lines[i] ?? "") : (lines[i] ?? "").startsWith("- "))) {
				const body = (lines[i] ?? "").replace(ordered ? /^\d+\. / : /^- /, "");
				const check = /^\[([ x])\] (.*)$/.exec(body);
				items.push(
					check === null
						? `<li>${inline(body)}</li>`
						: `<li class="check">${check[1] === "x" ? "\u2611" : "\u2610"} ${inline(check[2] ?? "")}</li>`,
				);
				i += 1;
			}
			out.push((ordered ? "<ol>" : "<ul>") + items.join("") + (ordered ? "</ol>" : "</ul>"));
			continue;
		}
		if (
			i + 1 < lines.length &&
			((line.includes(" | ") && /^[- |]+$/.test(lines[i + 1] ?? "")) ||
				(line.startsWith("| ") && /^\| --- \|$/.test(lines[i + 1] ?? "")))
		) {
			const single = line.startsWith("| ");
			const cells = (value: string) => (single ? [value.slice(2, -2)] : value.split(" | "));
			const head = cells(line).map((cell) => `<th>${inline(cell)}</th>`);
			i += 2;
			const rows: string[] = [];
			while (i < lines.length && (single ? /^\| .* \|$/.test(lines[i] ?? "") : (lines[i] ?? "").includes(" | "))) {
				rows.push(
					`<tr>${cells(lines[i] ?? "")
						.map((cell) => `<td>${inline(cell)}</td>`)
						.join("")}</tr>`,
				);
				i += 1;
			}
			out.push(`<table><thead><tr>${head.join("")}</tr></thead><tbody>${rows.join("")}</tbody></table>`);
			continue;
		}
		// A paragraph: lines until a blank line or the start of another block.
		const para: string[] = [inline(line)];
		i += 1;
		while (i < lines.length && (lines[i] ?? "").trim() !== "" && !startsBlock(lines[i] ?? "")) {
			para.push(inline(lines[i] ?? ""));
			i += 1;
		}
		out.push(`<p>${para.join(" ")}</p>`);
	}
	return out.join("\n");
}

const STYLE = `body { margin: 0; font: 16px/1.55 system-ui, -apple-system, "Segoe UI", sans-serif; color: #1b1b1f; background: #fbfbfa; }
main { max-inline-size: 760px; margin: 0 auto; padding: 32px 20px 56px; }
h1 { font-size: 30px; line-height: 1.2; margin: 0 0 20px; }
h2 { font-size: 22px; margin: 28px 0 8px; }
h3, h4 { font-size: 18px; margin: 22px 0 6px; }
p { margin: 8px 0; }
blockquote { margin: 12px 0; padding: 8px 14px; border-inline-start: 3px solid #5a6bff; background: #f0f1f6; }
table { border-collapse: collapse; margin: 12px 0; font-size: 14px; }
th, td { padding: 6px 10px; border: 1px solid #d5d6dd; text-align: start; }
th { background: #f0f1f6; }
img { max-inline-size: 100%; border-radius: 8px; }
ul, ol { margin: 8px 0; padding-inline-start: 22px; }
li.check { list-style: none; margin-inline-start: -18px; }
hr { border: 0; border-block-start: 1px solid #d5d6dd; margin: 20px 0; }
a { color: #3344cc; }
footer { margin-block-start: 40px; font-size: 12px; color: #666a78; }
@media (prefers-color-scheme: dark) { body { color: #e7e7ea; background: #14151a; } blockquote, th { background: #20222c; } th, td, hr { border-color: #343747; } a { color: #9aa8ff; } footer { color: #9a9dab; } }`;

/** A board as one self-contained HTML page: title, the blocks as HTML, the follow-ups as a list. */
export function boardHtml(board: PageBoard): string {
	const title = board.title !== undefined && board.title !== "" ? board.title : "Board";
	const blocks = markdownToHtml(boardMarkdown({ blocks: board.blocks, follow_ups: [] }));
	const titleHtml = `<h1>${escapeHtml(title)}</h1>`;
	const body = titleHtml + blocks;
	const follow = board.follow_ups ?? [];
	const followHtml =
		follow.length === 0
			? ""
			: `<h2>Next</h2><ul>${follow.map((item) => `<li>${escapeHtml(item.label)}</li>`).join("")}</ul>`;
	return (
		'<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>' +
		escapeHtml(title) +
		"</title>\n<style>" +
		STYLE +
		"</style>\n</head>\n<body>\n<main>\n" +
		body +
		followHtml +
		"\n<footer>Made with GenUI</footer>\n</main>\n</body>\n</html>\n"
	);
}
