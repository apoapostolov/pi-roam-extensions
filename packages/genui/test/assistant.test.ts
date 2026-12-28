import assert from "node:assert/strict";
import { it } from "node:test";
import {
	addItem,
	assistantAnswer,
	briefingLines,
	cleanText,
	emptyStore,
	itemLine,
	parseStore,
	recordIdeas,
	reopenItem,
	serializeStore,
	setStatus,
} from "../assistant.ts";
import { GENUI_ASSISTANT } from "../names.ts";
import { assistantTool } from "../tools.ts";

it("adds items with cleaned text and refuses bad input", () => {
	const store = emptyStore();
	const item = addItem(store, {
		title: "  Pay\u0007 the\n bill ",
		pile: "Bills",
		who: "Acme",
		due: "Fri",
		amount: "12 EUR",
	});
	assert.ok(typeof item !== "string");
	if (typeof item === "string") return;
	assert.equal(item.id, "1");
	assert.equal(item.pile, "bills");
	assert.equal(item.title, "Pay the bill");
	assert.equal(item.status, "suggested");
	assert.equal(addItem(store, { title: "  " }), "an item needs a title");
	assert.match(String(addItem(store, { title: "x", pile: "junk" })), /pile must be one of/);
	assert.equal(cleanText("a\u202eb", 10), "a b");
	assert.equal(cleanText("x".repeat(50), 10).length, 10);
});

it("moves states, closes with verb and why, reopens and records up to four ideas", () => {
	const store = emptyStore();
	const first = addItem(store, { title: "Order parcel", pile: "orders" });
	if (typeof first === "string") return;
	assert.equal(typeof setStatus(store, "99", "done", "2024-05-06"), "object");
	assert.match(String(setStatus(store, "1", "nope", "2024-05-06")), /status must be one of/);
	const done = setStatus(store, "1", "done", "2024-05-06", "Paid");
	assert.ok(done !== null && typeof done !== "string");
	if (done === null || typeof done === "string") return;
	assert.equal(done.closedVerb, "Paid");
	assert.equal(done.closedAt, "2024-05-06");
	const dismissed = setStatus(store, "1", "dismissed", "2024-05-07", "not needed");
	assert.ok(dismissed !== null && typeof dismissed !== "string" && dismissed.closedWhy === "not needed");
	assert.equal(reopenItem(store, "1")?.status, "pending");
	assert.equal(reopenItem(store, "99"), null);
	const ideas = recordIdeas(store, "1", [" a ", "b", "a", "", "c", "d", "e"]);
	assert.ok(ideas !== null && typeof ideas !== "string");
	if (ideas === null || typeof ideas === "string") return;
	assert.deepEqual(ideas.ideas, ["a", "b", "c", "d"]);
	assert.equal(recordIdeas(store, "1", ["  "]), "give at least one idea");
	assert.equal(recordIdeas(store, "99", ["x"]), null);
});

it("briefing lines put pending first, hide closed items, and the store round-trips", () => {
	const store = emptyStore();
	addItem(store, { title: "Bill", pile: "bills", due: "Mon" });
	addItem(store, { title: "Parcel", pile: "orders" });
	setStatus(store, "2", "pending", "2024-05-06");
	addItem(store, { title: "Old", pile: "alerts" });
	setStatus(store, "3", "done", "2024-05-06");
	const lines = briefingLines(store.items);
	assert.equal(lines.length, 2);
	assert.match(lines[0] ?? "", /^ORDERS: Parcel \[pending\]$/);
	assert.match(lines[1] ?? "", /^BILLS: Bill — Mon \[suggested\]$/);
	const again = parseStore(serializeStore(store));
	assert.deepEqual(
		again.items.map((i) => i.title),
		["Bill", "Parcel", "Old"],
	);
	assert.equal(again.next, 4);
	assert.equal((addItem(again, { title: "Next" }) as unknown as { id: string }) !== undefined, true);
	assert.equal(parseStore("{bad").items.length, 0);
	assert.match(itemLine(store.items[0] as never), /^#1 Bill \(bills, suggested, Mon\)/);
});

it("assistantAnswer runs each action and names the tool", () => {
	const store = emptyStore();
	assert.match(assistantAnswer(store, { action: "list" }).text, /Nothing waiting/);
	const added = assistantAnswer(store, { action: "add", title: "Parcel", pile: "orders" });
	assert.equal(added.ok, true);
	assert.match(added.text, /^Added #1 Parcel/);
	assert.equal(assistantAnswer(store, { action: "set", id: "1", status: "pending", why: "" }, "2024-05-06").ok, true);
	assert.match(assistantAnswer(store, { action: "list" }).text, /ORDERS: Parcel/);
	assert.equal(assistantAnswer(store, { action: "reopen", id: "1" }).text, "Reopened #1 Parcel (orders, pending)");
	assert.equal(assistantAnswer(store, { action: "reopen", id: "9" }).text, "No item with that id.");
	assert.match(assistantAnswer(store, { action: "ideas", id: "1", ideas: ["a", "b"] }).text, /Recorded 2 idea\(s\)/);
	assert.equal(assistantAnswer(store, { action: "ideas", id: "1", ideas: [] }).ok, false);
	assert.equal(assistantAnswer(store, { action: "zoom" }).text, "action must be list, add, set, reopen or ideas.");
	assert.equal(GENUI_ASSISTANT, "apo__genui__tools__assistant");
	assert.equal(assistantTool().name, GENUI_ASSISTANT);
});
