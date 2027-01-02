// The panel's piece of the address, read back as it was written, including the Skills and Files tabs; a removed
// custom-view piece is refused as malformed so an old address lands on the panel's start, the threads.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { ThreadsSpot } from "../contract.web.ts";
import { threadsRoute } from "../src/panel/route.ts";

const ROUTES: readonly ThreadsSpot[] = [
	undefined,
	{ kind: "context" },
	{ kind: "skills" },
	{ kind: "files" },
	{ kind: "pulse" },
	{ kind: "machines" },
	{ kind: "settings" },
	{ kind: "thread", conversation: "2" as ConversationKey },
];

describe("the project panel route", () => {
	it("reads back what it writes", () => {
		for (const route of ROUTES) {
			assert.deepEqual(threadsRoute.parse(threadsRoute.format(route)), { value: route, inner: [] });
		}
	});

	it("names the Skills tab as skills, alone", () => {
		assert.deepEqual(threadsRoute.parse(["skills"]), { value: { kind: "skills" }, inner: [] });
		assert.deepEqual(threadsRoute.format({ kind: "skills" }), ["skills"]);
		assert.equal(threadsRoute.parse(["skills", "extra"]), undefined);
	});

	it("names the Files tab as files, alone", () => {
		assert.deepEqual(threadsRoute.parse(["files"]), { value: { kind: "files" }, inner: [] });
		assert.deepEqual(threadsRoute.format({ kind: "files" }), ["files"]);
		assert.equal(threadsRoute.parse(["files", "extra"]), undefined);
	});

	it("refuses what it doesn't know of its own, including removed custom-view addresses", () => {
		assert.equal(threadsRoute.parse(["unknown"]), undefined);
		assert.equal(threadsRoute.parse(["view", "0123abcd"]), undefined);
		assert.equal(threadsRoute.parse(["view", "0123abcd", "inner"]), undefined);
	});
});
