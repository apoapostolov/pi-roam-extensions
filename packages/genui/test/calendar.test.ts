// calendar and calendar_add: what they read (a real date, timed events in order, details, the week strip; a real
// start, an end after it) and the .ics file a calendar_add offers.

import assert from "node:assert/strict";
import { it } from "node:test";
import { type Block, type CalendarAddBlock, readBoard } from "../blocks.ts";
import { dayParts, icsFor, whenText } from "../calendar.ts";

it("reads a calendar: real date, timed events in order with details, the week strip", () => {
	const read = readBoard([
		{
			type: "calendar",
			day: "2026-11-14",
			title: "Saturday",
			items: [
				{
					name: "Dentist",
					start: "2026-11-14T15:00:00",
					place: "Centre",
					info: [{ type: "text", text: "Bring the card" }],
				},
				{ title: "Run", start: "9:30", end: "10:15" },
			],
			week: [
				{ date: "2026-11-12", count: 2 },
				{ date: "not a date", count: 1 },
				{ date: "2026-11-14", count: -1 },
			],
			ask: "Ask me about the day",
		},
	]);
	assert.deepEqual(read.problems, []);
	const chart = read.blocks[0] as Extract<Block, { type: "calendar" }>;
	assert.deepEqual(readBoard(read.blocks).blocks, read.blocks);
	// An event without a title and a start is refused, naming where.
	const bad = readBoard([{ type: "calendar", date: "2026-11-14", events: [{ title: "No start" }] }]);
	assert.equal(bad.problems[0], "0.events.0: event needs a title and a start");
	assert.equal(chart.date, "2026-11-14");
	assert.deepEqual(
		chart.events.map((event) => [event.title, event.start, event.end, event.place]),
		[
			["Run", "09:30", "10:15", ""],
			["Dentist", "15:00", "", "Centre"],
		],
	);
	assert.equal(chart.events[1]?.info?.[0]?.type, "text");
	assert.deepEqual(chart.week, [
		{ date: "2026-11-12", count: 2 },
		{ date: "2026-11-14", count: 0 },
	]);
	assert.equal(chart.ask, "Ask me about the day");
	const clean = readBoard([{ type: "calendar", date: "2026-02-30" }]);
	assert.match(clean.problems[0] ?? "", /calendar needs date as YYYY-MM-DD/);
});

it("reads a calendar_add: a title and a real start, an end that is real and after it", () => {
	const read = readBoard([
		{
			type: "calendar_add",
			name: "Keynote",
			starts: "2027-03-12T10:00",
			ends: "2027-03-12T11:30",
			location: "Hall A",
			description: "Bring slides",
		},
	]);
	assert.deepEqual(read.problems, []);
	const add = read.blocks[0] as Extract<Block, { type: "calendar_add" }>;
	assert.deepEqual(add, {
		type: "calendar_add",
		title: "Keynote",
		start: "2027-03-12T10:00",
		end: "2027-03-12T11:30",
		place: "Hall A",
		note: "Bring slides",
	});
	assert.deepEqual(readBoard(read.blocks).blocks, read.blocks);
	assert.match(
		readBoard([{ type: "calendar_add", title: "X", start: "next Friday" }]).problems[0] ?? "",
		/start must be YYYY-MM-DD or YYYY-MM-DDTHH:MM/,
	);
	assert.match(
		readBoard([{ type: "calendar_add", title: "X", start: "2027-02-30" }]).problems[0] ?? "",
		/start must be/,
	);
	assert.match(
		readBoard([{ type: "calendar_add", title: "X", start: "2027-03-12T10:00", end: "2027-03-12T09:00" }])
			.problems[0] ?? "",
		/end must be YYYY-MM-DD or YYYY-MM-DDTHH:MM after the start/,
	);
	assert.match(
		readBoard([{ type: "calendar_add", start: "2027-03-12" }]).problems[0] ?? "",
		/calendar_add needs a title/,
	);
});

it("writes the event's .ics with the right types, escaping text and skipping a mismatched end", () => {
	const add: CalendarAddBlock = {
		type: "calendar_add",
		title: "Key, note; plan",
		start: "2027-03-12T10:00",
		end: "2027-03-12T11:00",
		place: "Hall A",
		note: "Line one",
	};
	const ics = icsFor(add);
	assert.match(ics, /BEGIN:VEVENT/);
	assert.match(ics, /DTSTART:20270312T100000/);
	assert.match(ics, /DTEND:20270312T110000/);
	assert.match(ics, /SUMMARY:Key\\, note\\; plan/);
	assert.match(ics, /LOCATION:Hall A/);
	assert.match(ics, /DESCRIPTION:Line one/);
	assert.ok(ics.endsWith("END:VCALENDAR\r\n"));
	// The end's kind differs from the start's (a day for a timed start): no DTEND, the calendar picks its length.
	const allDayEnd = icsFor({ ...add, start: "2027-03-12", end: "2027-03-14" });
	assert.match(allDayEnd, /DTSTART:20270312\r\n/);
	assert.doesNotMatch(icsFor({ ...add, end: "" }), /DTEND/);
	assert.match(allDayEnd, /DTEND:20270314\r\n/);
});

it("names a date's parts and an event's time in words", () => {
	const parts = dayParts("2026-11-14");
	assert.equal(parts?.year, 2026);
	assert.equal(parts?.month, 11);
	assert.equal(parts?.day, 14);
	assert.equal(dayParts("2026-11-31"), undefined);
	assert.match(whenText("2027-03-12T10:00"), /2027/);
	assert.match(whenText("2027-03-12T10:00"), /10:00/);
	assert.doesNotMatch(whenText("2027-03-12"), /10:00/);
});
