// Threads that share a folder share their work: who works where, what the orchestrator is told to give each thread a
// worktree of its own, what a thread sharing its folder is told, and what a new thread's task gains.
import assert from "node:assert/strict";
import { it } from "node:test";
import {
	type OpenThread,
	openThreads,
	placeOf,
	resolveThread,
	sharedWorkPrompt,
	sharingWith,
	spawnedPlace,
	spawnTask,
	type WorkSettings,
} from "../src/agents/shared-work.ts";

const place = (machine: string, folder: string) => ({ machine, folder });

/** Settings of a session working in `/w/films` on machine `m`, with the conversations given. */
const settingsOf = (
	conversations: readonly (readonly [string, { name?: string; archived?: true; location?: object | null }])[],
): WorkSettings =>
	({
		main: "1",
		location: place("m", "/w/films"),
		conversations: new Map(conversations.map(([key, one]) => [key, one])),
	}) as unknown as WorkSettings;

const ask = { conversation: "2", makeWorktree: "make_worktree", bindWorktree: "bind_worktree" };
const names = (threads: readonly OpenThread[]) => threads.map(({ name }) => name);

it("takes a conversation's own place, else the main one's, else the session's", () => {
	const settings = settingsOf([
		["1", { location: place("m", "/w/films") }],
		["2", { name: "Cut trailers", location: place("m", "/home/pi/.pi-projects/films/cut-trailers") }],
		["3", { name: "Nowhere", location: null }],
	]);
	assert.deepEqual(placeOf(settings, "2"), place("m", "/home/pi/.pi-projects/films/cut-trailers"));
	assert.equal(placeOf(settings, "3"), undefined, "nowhere on purpose");
	assert.deepEqual(placeOf(settings, "4"), place("m", "/w/films"), "the main conversation's");
	assert.deepEqual(placeOf(settingsOf([]), "2"), place("m", "/w/films"), "the session's");
});

it("finds the open threads in one place, and nobody else", () => {
	const settings = settingsOf([
		["2", { name: "Fix login" }],
		["3", { name: "Export comments", location: place("m", "/w/films/") }],
		["4", { name: "Cut trailers", location: place("m", "/home/pi/.pi-projects/films/cut-trailers") }],
		["5", { name: "Resolved one", archived: true }],
		["6", { location: place("m", "/w/films") }],
		["7", { name: "Elsewhere", location: place("h", "/w/films") }],
	]);
	assert.deepEqual(names(openThreads(settings)), ["Fix login", "Export comments", "Cut trailers", "Elsewhere"]);
	const shared = sharingWith(settings, place("m", "/w/films"), { key: "2" });
	assert.deepEqual(names(shared), ["Export comments"], "the same folder, whatever its trailing separator");
	assert.deepEqual(names(sharingWith(settings, place("m", "/w/films"))), ["Fix login", "Export comments"]);
	assert.deepEqual(names(sharingWith(settings, place("m", "/elsewhere"))), []);
	assert.deepEqual(names(sharingWith(settings, undefined)), []);
	// A thread spawned into the shared folder is not one of the threads it would share with by that name already.
	assert.deepEqual(names(sharingWith(settings, place("m", "/w/films"), { name: "Fix login" })), ["Export comments"]);
});

it("tells the orchestrator to hand each thread a worktree, and where the open threads work now", () => {
	const alone = sharedWorkPrompt("orchestrator", settingsOf([]), ask) ?? "";
	assert.match(alone, /give each a worktree of its own/);
	assert.match(alone, /call make_worktree for its branch/);
	assert.match(alone, /`location: \{ folder \}`/);
	assert.match(alone, /bind_worktree/);
	assert.match(alone, /you stay where you work/);
	assert.match(alone, /Never move yourself into a worktree/);
	assert.doesNotMatch(alone, /Threads open now/);
	const busy =
		sharedWorkPrompt(
			"orchestrator",
			settingsOf([
				["2", { name: "Fix login" }],
				["3", { name: "Export comments" }],
				["4", { name: "Cut trailers", location: place("m", "/home/pi/.pi-projects/films/cut-trailers") }],
			]),
			ask,
		) ?? "";
	assert.match(
		busy,
		/Threads open now, and the folder each works in:\n- Fix login: \/w\/films \(shared with "Export comments"\)/,
	);
	assert.match(busy, /- Cut trailers: \/home\/pi\/\.pi-projects\/films\/cut-trailers$/m);
});

it("tells a thread sharing its folder to make a worktree before it changes code there", () => {
	const shared = settingsOf([
		["2", { name: "Fix login" }],
		["3", { name: "Export comments" }],
	]);
	const told = sharedWorkPrompt("thread", shared, ask) ?? "";
	assert.match(told, /You work in \/w\/films, where other open threads work too: "Export comments"\./);
	assert.match(told, /Before you change code there, call make_worktree/);
	assert.match(told, /then call bind_worktree with the folder it answers/);
	assert.doesNotMatch(told, /Fix login/, "not itself");
	const own = sharedWorkPrompt(
		"thread",
		settingsOf([
			["2", { name: "Fix login", location: place("m", "/home/pi/.pi-projects/films/fix-login") }],
			["3", { name: "Export comments" }],
		]),
		ask,
	);
	assert.equal(own, undefined, "a worktree of its own is none of another thread's business");
	const resolved = settingsOf([
		["2", { name: "Fix login" }],
		["3", { name: "Old one", archived: true }],
	]);
	assert.equal(sharedWorkPrompt("thread", resolved, ask), undefined, "a resolved thread works nowhere");
});

it("adds a note to the task of a thread that would start where another open thread works", () => {
	const others: OpenThread[] = [{ key: "3", name: "Export comments", place: place("m", "/w/films") }];
	const noted = spawnTask(
		"Send comments to the agent.",
		others,
		place("m", "/w/films"),
		"make_worktree",
		"bind_worktree",
	);
	assert.ok(noted.startsWith("Send comments to the agent.\n\n"));
	assert.match(noted, /"Export comments" also works in \/w\/films right now/);
	assert.match(noted, /first call make_worktree with the repository and a branch named after your work/);
	assert.match(noted, /then call bind_worktree with the folder it answers/);
	assert.equal(
		spawnTask("Send comments.", [], place("m", "/w/films"), "make_worktree", "bind_worktree"),
		"Send comments.",
	);
});

it("resolves a thread by its conversation key or unique name, never the orchestrator or an archived thread", () => {
	const settings = settingsOf([
		["1", { name: "Orchestrator" }],
		["2", { name: "Cut trailers" }],
		["3", { name: "Export comments" }],
		["4", { name: "Cut trailers", archived: true }],
		["5", { name: "Old cut", archived: true }],
	]);
	assert.deepEqual(resolveThread(settings, "2"), { key: "2", name: "Cut trailers" });
	assert.deepEqual(resolveThread(settings, "Export comments"), { key: "3", name: "Export comments" });
	assert.deepEqual(resolveThread(settings, "1"), { problem: "main" });
	assert.deepEqual(resolveThread(settings, ""), { problem: "main" });
	assert.deepEqual(resolveThread(settings, "Nobody"), { problem: "unknown" });
	// An archived thread is never a target, by its key or by its name.
	assert.deepEqual(resolveThread(settings, "5"), { problem: "archived" });
	assert.deepEqual(resolveThread(settings, "Old cut"), { problem: "archived" });
	// An open and an archived thread sharing a name stay ambiguous: the key names the open one.
	assert.deepEqual(resolveThread(settings, "Cut trailers"), { problem: "ambiguous" });
	const duplicated = settingsOf([
		["2", { name: "Dup" }],
		["3", { name: "Dup" }],
	]);
	assert.deepEqual(resolveThread(duplicated, "Dup"), { problem: "ambiguous" });
});

it("reads where a spawned thread would work, from its location", () => {
	const settings = settingsOf([["1", { location: place("m", "/w/films") }]]);
	const machineOf = (given: string) => (given === "hornet" ? "h" : undefined);
	const caller = "1";
	assert.deepEqual(spawnedPlace(settings, caller, undefined, machineOf), place("m", "/w/films"), "the caller's own");
	assert.deepEqual(spawnedPlace(settings, caller, null, machineOf), place("m", "/w/films"), "null too");
	assert.deepEqual(spawnedPlace(settings, caller, { folder: "/home/pi/.p/films/x" }, machineOf), {
		machine: "m",
		folder: "/home/pi/.p/films/x",
	});
	assert.deepEqual(spawnedPlace(settings, caller, { machine: "m", folder: "/x" }, machineOf), place("m", "/x"));
	assert.deepEqual(spawnedPlace(settings, caller, { machine: "hornet", folder: "/x" }, machineOf), place("h", "/x"));
	assert.equal(spawnedPlace(settings, caller, { machine: "unknown", folder: "/x" }, machineOf), undefined);
	assert.equal(spawnedPlace(settings, caller, { folder: "" }, machineOf), undefined);
	assert.equal(spawnedPlace(settings, caller, "somewhere", machineOf), undefined);
});
