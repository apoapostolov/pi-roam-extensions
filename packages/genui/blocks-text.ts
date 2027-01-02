// Text fallback for boards: every block written as Markdown, so a surface that does not draw the card (a terminal, a
// plain reply, a log, a screen reader) still gets what the board says, in the board's order.

import type { Block } from "./blocks.ts";

type Row = Record<string, unknown>;

const asRow = (block: Block): Row => block as unknown as Row;
const strOf = (row: Row, key: string): string => (typeof row[key] === "string" ? (row[key] as string) : "");
const numOf = (row: Row, key: string): number | null => (typeof row[key] === "number" ? (row[key] as number) : null);
const listOf = (row: Row, key: string): unknown[] => (Array.isArray(row[key]) ? (row[key] as unknown[]) : []);
const rowOf = (value: unknown): Row =>
	value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Row) : {};
const fmt = (value: unknown): string => {
	if (typeof value === "number")
		return Number.isInteger(value) ? String(value) : String(Math.round(value * 100) / 100);
	if (typeof value === "string") return value;
	if (typeof value === "boolean") return value ? "yes" : "no";
	return "";
};
const headOf = (title: string): string => (title === "" ? "" : `**${title}**\n`);
const quoteLine = (text: string): string =>
	text
		.split("\n")
		.map((line) => `> ${line}`)
		.join("\n");
const _bulletsOf = (lines: readonly string[]): string => headOf("") + lines.join("\n");

/** One block as Markdown lines (joined with newlines). */
function describeBlockBody(block: Block): string {
	const r = asRow(block);
	const title = strOf(r, "title");
	const head = headOf(title);
	switch (block.type) {
		case "heading":
			return `## ${strOf(r, "text")}`;
		case "text":
			return strOf(r, "text");
		case "badge":
			return `[${strOf(r, "text")}]`;
		case "divider":
			return "---";
		case "link":
			return `[${strOf(r, "text")}](${strOf(r, "url")})`;
		case "button": {
			const url = strOf(r, "url");
			return `[${strOf(r, "label")}]${url === "" ? `(press: ${strOf(r, "run")})` : `(${url})`}`;
		}
		case "chart": {
			const value = (n: number | null): string => (n === null ? "–" : String(n));
			const series = block.series.map((s) => {
				let body: string;
				if (s.points !== undefined && s.points.length > 0) {
					body = s.points
						.map(
							(p) =>
								`${p.label === "" ? "" : `${p.label}: `}${value(p.x)} → ${value(p.y)}${p.size === null ? "" : ` (size ${value(p.size)})`}`,
						)
						.join(", ");
				} else if (s.spans !== undefined && s.spans.length > 0) {
					body = s.spans
						.map(
							(span, i) =>
								`${block.x[i] || i + 1}: ${value(span.low)}–${value(span.high)} (now ${value(span.now)})`,
						)
						.join(", ");
				} else {
					body = `[${s.data.map(value).join(", ")}]`;
				}
				return (s.name === "" ? "" : `${s.name}: `) + body;
			});
			return `${head}Chart (${block.kind})${block.x.length > 0 ? ` — ${block.x.join(", ")}` : ""}${series.length > 0 ? `: ${series.join("; ")}` : ""}${block.caveat ? `\n${block.caveat}` : ""}`;
		}
		case "kpis": {
			const items = listOf(r, "items").map((item) => {
				const it = rowOf(item);
				return `- ${strOf(it, "label")}: ${fmt(it.value)}${strOf(it, "unit") === "" ? "" : ` ${strOf(it, "unit")}`}`;
			});
			return head + items.join("\n");
		}
		case "stat": {
			return `**${strOf(r, "label")}**: ${fmt(r.value)}${strOf(r, "unit") === "" ? "" : ` ${strOf(r, "unit")}`}`;
		}
		case "table": {
			const columns = listOf(r, "columns").map((c) => strOf(rowOf(c), "label"));
			const rows = listOf(r, "rows").map((row) =>
				Array.isArray(row)
					? row.map((cell) => (typeof cell === "object" && cell !== null ? fmt(rowOf(cell).text) : fmt(cell)))
					: [],
			);
			const line = (cells: string[]) => (columns.length === 1 ? `| ${cells.join(" | ")} |` : cells.join(" | "));
			return head + [line(columns), line(columns.map(() => "---")), ...rows.map(line)].join("\n");
		}
		case "list": {
			const items = listOf(r, "items").map((item) => {
				const it = rowOf(item);
				const sub = [strOf(it, "subtitle"), strOf(it, "value")].filter((p) => p !== "").join(" · ");
				return `- ${strOf(it, "title")}${sub === "" ? "" : ` — ${sub}`}`;
			});
			return head + items.join("\n");
		}
		case "bar":
		case "progress": {
			const num = numOf(r, "value");
			const goal = numOf(r, "max") ?? numOf(r, "goal") ?? 100;
			const pct = num === null || goal === 0 ? 0 : Math.round((num / goal) * 100);
			const label = block.type === "bar" ? strOf(r, "label") : title;
			return `${(label === "" ? "" : `**${label}**: `) + pct}%${num === null ? "" : ` (${num}${strOf(r, "unit") === "" ? "" : ` ${strOf(r, "unit")}`})`}`;
		}
		case "callout":
			return quoteLine(strOf(r, "text") || title);
		case "quote": {
			const by = strOf(r, "author") || strOf(r, "source");
			return quoteLine(strOf(r, "text")) + (by === "" ? "" : `\n— ${by}`);
		}
		case "steps": {
			const steps = listOf(r, "items").map((step, i) => {
				const sr = rowOf(step);
				const text = strOf(sr, "text");
				return `${i + 1}. ${strOf(sr, "title")}${text === "" ? "" : ` — ${text}`}`;
			});
			return head + steps.join("\n");
		}
		case "timeline": {
			const lines: string[] = [];
			for (const group of listOf(r, "groups")) {
				const gr = rowOf(group);
				if (strOf(gr, "label") !== "") lines.push(`**${strOf(gr, "label")}**`);
				for (const stop of listOf(gr, "items")) {
					const sr = rowOf(stop);
					const parts = [strOf(sr, "time"), strOf(sr, "title"), strOf(sr, "place"), strOf(sr, "note")].filter(
						(p) => p !== "",
					);
					lines.push(`- ${parts.join(" — ")}`);
				}
			}
			return head + lines.join("\n");
		}
		case "flip": {
			const cards = listOf(r, "cards").map((card) => {
				const cr = rowOf(card);
				return `- ${strOf(cr, "front")} → ${strOf(cr, "back")}`;
			});
			return head + cards.join("\n");
		}
		case "source":
			return `[${strOf(r, "text")}](${strOf(r, "url")})`;
		case "calendar": {
			const events = listOf(r, "events").map((event) => {
				const er = rowOf(event);
				return `- ${[strOf(er, "start"), strOf(er, "title"), strOf(er, "place")].filter((p) => p !== "").join(" — ")}`;
			});
			return head + events.join("\n");
		}
		case "calendar_add":
			return `Add to calendar: ${[title, strOf(r, "start"), strOf(r, "place")].filter((p) => p !== "").join(" — ")}`;
		case "person":
			return [strOf(r, "name"), strOf(r, "role")].filter((p) => p !== "").join(", ");
		case "tasks": {
			const items = listOf(r, "items").map((item) => {
				const it = rowOf(item);
				const mark = it.status === "done" ? "[x]" : "[ ]";
				const meta = [strOf(it, "owner"), strOf(it, "due"), strOf(it, "status")].filter((p) => p !== "").join(", ");
				return `- ${mark} ${strOf(it, "title")}${meta === "" ? "" : ` (${meta})`}`;
			});
			return head + items.join("\n");
		}
		case "checklist": {
			const items = listOf(r, "items").map((item) => {
				const it = rowOf(item);
				return (it.done === true ? "- [x] " : "- [ ] ") + strOf(it, "text");
			});
			return head + items.join("\n");
		}
		case "images": {
			const pics = listOf(r, "images").map((img) => {
				const ir = rowOf(img);
				return `- ${strOf(ir, "url")}${strOf(ir, "caption") === "" ? "" : ` — ${strOf(ir, "caption")}`}`;
			});
			return head + pics.join("\n");
		}
		case "image":
			return `![${strOf(r, "caption")}](${strOf(r, "url")})`;
		case "video": {
			const link = rowOf(r.video);
			return `${head + strOf(r, "caption") + (strOf(r, "caption") === "" ? "" : " ")}(video: ${strOf(link, "page")})`;
		}
		case "notes":
			return [
				`# ${block.title}`,
				block.intro,
				block.by,
				block.cover ? describeBlock(block.cover) : "",
				...block.sections.map((section) =>
					[
						`## ${section.title}\n${section.paragraphs.join("\n\n")}`,
						section.rule,
						...section.figures.map(describeBlock),
					]
						.filter(Boolean)
						.join("\n\n"),
				),
			]
				.filter(Boolean)
				.join("\n\n");
		case "story":
			return [
				title === "" ? "" : `# ${title}`,
				...block.slides.map((slide, i) =>
					[
						`${i + 1}. ${slide.title}`,
						slide.text,
						slide.by,
						...slide.points.map((point) => `- ${point.head}${point.detail ? ` — ${point.detail}` : ""}`),
						...slide.children.map(describeBlock),
						slide.button ? slide.button.label : "",
					]
						.filter(Boolean)
						.join("\n"),
				),
			]
				.filter(Boolean)
				.join("\n");
		case "drawing":
			return `${head + strOf(r, "caption") + (strOf(r, "caption") === "" ? "" : " ")}(drawing)`;
		case "motion":
			return `${head}Motion (${strOf(r, "kind")}): ${listOf(r, "items").map(fmt).join(", ")}, ${listOf(r, "frames").length} frames`;
		case "weather": {
			const place = strOf(r, "place");
			const temp = numOf(r, "temp");
			return (
				head +
				(place === "" ? "" : `${place}: `) +
				(temp === null ? "" : `${temp}°`) +
				(strOf(r, "condition") === "" ? "" : ` ${strOf(r, "condition")}`)
			);
		}
		case "streak":
			return `${numOf(r, "count")} ${strOf(r, "unit") || strOf(r, "label")}`;
		case "heatmap":
			return `${head + strOf(r, "title")} (${listOf(r, "rows").length} × ${listOf(r, "cols").length})`;
		case "tiles": {
			const items = listOf(r, "items").map((item) => {
				const it = rowOf(item);
				const value = [strOf(it, "value"), strOf(it, "subtitle")].filter((p) => p !== "").join(" · ");
				return `- ${strOf(it, "title")}${value === "" ? "" : ` — ${value}`}`;
			});
			return items.join("\n");
		}
		case "cards": {
			const items: string[] = [];
			for (const shelf of listOf(r, "shelves")) {
				const sr = rowOf(shelf);
				if (strOf(sr, "label") !== "") items.push(`**${strOf(sr, "label")}**`);
				for (const card of listOf(sr, "items")) {
					const cr = rowOf(card);
					items.push(`- ${[strOf(cr, "title"), strOf(cr, "status")].filter((p) => p !== "").join(" — ")}`);
				}
			}
			return items.join("\n");
		}
		case "result":
			return head + strOf(r, "body");
		case "upnext": {
			const items = listOf(r, "items").map((item) => {
				const it = rowOf(item);
				return `- ${[strOf(it, "time"), strOf(it, "title"), strOf(it, "amount")].filter((p) => p !== "").join(" — ")}`;
			});
			return head + items.join("\n");
		}
		case "flow": {
			const nodes = listOf(r, "nodes").map((node) => strOf(rowOf(node), "label"));
			return head + nodes.join(" → ");
		}
		case "layers": {
			const layers = listOf(r, "layers").map((layer) => {
				const lr = rowOf(layer);
				const note = strOf(lr, "note");
				return `- ${strOf(lr, "label")}${note === "" ? "" : ` — ${note}`}`;
			});
			return head + layers.join("\n");
		}
		case "tabs":
			return block.tabs
				.map((tab) => [`**${tab.label}**`, ...tab.children.map(describeBlock)].join("\n\n"))
				.join("\n\n");
		case "row":
		case "grid":
		case "columns":
		case "section": {
			const children: unknown[] = [];
			const direct = listOf(r, "blocks").length > 0 ? listOf(r, "blocks") : listOf(r, "children");
			for (const child of direct) children.push(child);
			for (const column of listOf(r, "columns")) {
				if (Array.isArray(column)) for (const child of column) children.push(child);
				else for (const child of listOf(rowOf(column), "children")) children.push(child);
			}
			if (children.length === 0) {
				for (const tab of listOf(r, "tabs"))
					for (const child of listOf(rowOf(tab), "children")) children.push(child);
			}
			const parts = children.map((child) => describeBlock(child as Block)).filter((part) => part !== "");
			return head + parts.join("\n\n");
		}
		default: {
			const bits = [title, strOf(r, "text"), strOf(r, "label"), strOf(r, "caption")].filter((p) => p !== "");
			return head + (bits.length > 0 ? bits.slice(1).join("\n") : `(${block.type})`);
		}
	}
}

/** Include the details attached to blocks, their items and chart points. */
export function describeBlock(block: Block): string {
	const details: string[] = [];
	const addInfo = (row: Row) => {
		const info = listOf(row, "info");
		if (info.length > 0) {
			const label = strOf(row, "info_title") || strOf(row, "label") || strOf(row, "title") || strOf(row, "text");
			details.push(
				[label ? `**${label}**` : "", ...info.map((child) => describeBlock(child as Block))]
					.filter(Boolean)
					.join("\n\n"),
			);
		}
	};
	const visitItems = (value: unknown) => {
		if (Array.isArray(value)) {
			for (const item of value) visitItems(item);
			return;
		}
		const row = rowOf(value);
		if (typeof row.type === "string") return;
		addInfo(row);
		for (const [key, child] of Object.entries(row)) if (key !== "info" && key !== "point_info") visitItems(child);
	};
	addInfo(asRow(block));
	for (const [key, value] of Object.entries(asRow(block)))
		if (key !== "info" && key !== "point_info") visitItems(value);
	if (block.type === "chart" && block.point_info) {
		for (const [label, children] of Object.entries(block.point_info))
			details.push([`**${label}**`, ...children.map(describeBlock)].join("\n\n"));
	}
	return [describeBlockBody(block), ...details].filter(Boolean).join("\n\n");
}

/** A whole board as one Markdown string: its title as a heading, then every block, then the follow-ups as bullets. */
export function boardMarkdown(board: {
	readonly title?: string;
	readonly blocks: readonly Block[];
	readonly follow_ups?: readonly { readonly label: string; readonly run?: string }[];
}): string {
	const parts: string[] = [];
	if (board.title !== undefined && board.title !== "") parts.push(`# ${board.title}`);
	for (const block of board.blocks) {
		const text = describeBlock(block);
		if (text !== "") parts.push(text);
	}
	const follow = board.follow_ups ?? [];
	if (follow.length > 0) parts.push(follow.map((item) => `- ${item.label}`).join("\n"));
	return parts.join("\n\n");
}
