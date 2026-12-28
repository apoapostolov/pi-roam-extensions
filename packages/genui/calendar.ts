// The calendar blocks' pure parts: a date's words for the big day card (weekday, month, day), how a start/end reads
// and the .ics file a calendar_add button offers (one event, RFC 5545 text).

import type { CalendarAddBlock } from "./blocks.ts";

/** A YYYY-MM-DD date's parts as the day card shows them; undefined for anything that isn't a real date. */
export function dayParts(
	date: string,
): { year: number; month: number; day: number; weekday: string; monthName: string } | undefined {
	const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
	if (m === null) return undefined;
	const year = Number(m[1]);
	const month = Number(m[2]);
	const day = Number(m[3]);
	const at = new Date(Date.UTC(year, month - 1, day));
	if (at.getUTCFullYear() !== year || at.getUTCMonth() !== month - 1 || at.getUTCDate() !== day) return undefined;
	const weekday = new Intl.DateTimeFormat(undefined, { weekday: "short", timeZone: "UTC" }).format(at);
	const monthName = new Intl.DateTimeFormat(undefined, { month: "long", timeZone: "UTC" }).format(at);
	return { year, month, day, weekday, monthName };
}

/** A start or end for a line of words: "2027-03-12T10:00" → "12 Mar 2027, 10:00"; "2027-03-12" → "12 Mar 2027". */
export function whenText(when: string): string {
	const parts = dayParts(when.slice(0, 10));
	if (parts === undefined) return when;
	const date = new Intl.DateTimeFormat(undefined, {
		day: "numeric",
		month: "short",
		year: "numeric",
		timeZone: "UTC",
	}).format(new Date(Date.UTC(parts.year, parts.month - 1, parts.day)));
	const time = /T(\d{2}):(\d{2})/.exec(when);
	return time === null ? date : `${date}, ${time[1] ?? ""}:${time[2] ?? ""}`;
}

/** An ICS date-time value: "2027-03-12" → "20270312"; "2027-03-12T10:00" → "20270312T100000". */
function icsWhen(when: string): string {
	const date = when.slice(0, 10).replace(/-/g, "");
	const time = /T(\d{2}):(\d{2})/.exec(when);
	return time === null ? date : `${date}T${time[1] ?? ""}${time[2] ?? ""}00`;
}

/** One event as an iCalendar (RFC 5545) document: the fields the event carries, CRLF line ends. */
export function icsFor(block: CalendarAddBlock): string {
	const lines = [
		"BEGIN:VCALENDAR",
		"VERSION:2.0",
		"PRODID:-//Pi Roam//GenUI//EN",
		"BEGIN:VEVENT",
		`UID:${block.start.replace(/[^0-9T]/g, "")}-genui@pi.roam`,
		`DTSTAMP:${icsWhen(block.start)}00Z`,
		`SUMMARY:${icsText(block.title)}`,
		`DTSTART:${icsWhen(block.start)}`,
	];
	// An end written in the other form than the start (a date after a date-time or the other way round) is left to the
	// calendar's default length.
	if (block.end !== "" && block.end.includes("T") === block.start.includes("T")) {
		lines.push(`DTEND:${icsWhen(block.end)}`);
	}
	if (block.place !== "") lines.push(`LOCATION:${icsText(block.place)}`);
	if (block.note !== "") lines.push(`DESCRIPTION:${icsText(block.note)}`);
	lines.push("END:VEVENT", "END:VCALENDAR");
	return `${lines.join("\r\n")}\r\n`;
}

/** Text for an ICS value: commas, semicolons, backslashes and new lines escaped. */
function icsText(text: string): string {
	return text.replace(/\\/g, "\\\\").replace(/,/g, "\\,").replace(/;/g, "\\;").replace(/\r?\n/g, "\\n");
}

/** The event's .ics as a download href. */
export function icsHref(block: CalendarAddBlock): string {
	return `data:text/calendar;charset=utf-8,${encodeURIComponent(icsFor(block))}`;
}
