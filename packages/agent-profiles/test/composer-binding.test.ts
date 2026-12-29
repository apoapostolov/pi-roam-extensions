// What the composer footer shows for a conversation: explicit profile, project role, or the main conversation's picker.
import assert from "node:assert/strict";
import { it } from "node:test";
import { composerBinding } from "../composer-binding.ts";
import type { Profile } from "../profile.ts";

const reviewer: Profile = {
	id: "reviewer",
	name: "Reviewer",
	description: "Checks work",
	rolePrompt: "You are a reviewer.",
	main: true,
	subagent: true,
	context: "fresh",
	policy: "allow-switch",
	enabled: true,
};

it("prefers an explicit agent-profile binding over a project role", () => {
	assert.deepEqual(composerBinding(reviewer, "coding", false), { kind: "profile", value: reviewer });
	assert.deepEqual(composerBinding(reviewer, "coding", true), { kind: "profile", value: reviewer });
});

it("shows a project role when the conversation has no profile binding", () => {
	assert.deepEqual(composerBinding(null, "review", false), { kind: "role", name: "review" });
	assert.deepEqual(composerBinding(undefined, "coding", true), { kind: "role", name: "coding" });
});

it("shows the picker on the main conversation, and nothing on a subagent without a role", () => {
	assert.deepEqual(composerBinding(null, undefined, true), { kind: "profile", value: null });
	assert.deepEqual(composerBinding(undefined, undefined, false), { kind: "none" });
});
