// The macOS alert rules for Ask & Next interactions: which pending Inbox requests alert, their banner title/body,
// long-text cutting, once-per-request dedupe, Inbox paging and the safe osascript arguments with the Glass sound.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	ArtifactsRequest,
	AskRequest,
	ConsentRequest,
	GrillRequest,
	NextStepsRequest,
	PointRequest,
	PreferRequest,
	PrioritizeRequest,
	ProceedRequest,
	RedlineRequest,
	SecretRequest,
	TargetRequest,
	VoteRequest,
} from "../contract.ts";
import { notifierArgs, notifyArgs, SENDER, SOUND } from "../mac-notify.ts";
import { alertsOf, allWaiting, interactionOf, titleOf } from "../request-alert.ts";

const ALL = [
	[
		AskRequest.name,
		{ handoff: false, prompts: [{ title: "Deploy now?", body: "", multiple: false, choices: [] }] },
		"Deploy now?",
	],
	[
		AskRequest.name,
		{ handoff: true, prompts: [{ title: "Sign in", body: "", multiple: false, choices: [] }] },
		"Human action needed: Sign in",
	],
	[NextStepsRequest.name, { title: "Ship it?", options: [] }, "Ship it?"],
	[ArtifactsRequest.name, { title: "Pick a visual", artifacts: [] }, "Pick a visual"],
	[VoteRequest.name, { title: "Choose lunch", choices: [] }, "Choose lunch"],
	[SecretRequest.name, { name: "API key", description: "for the build" }, "API key — for the build"],
	[ConsentRequest.name, { action: { kind: "command", summary: "Run deploy", details: "" } }, "Run deploy"],
	[TargetRequest.name, { title: "Where should I work?", body: "", parts: ["folder"] }, "Where should I work?"],
	[RedlineRequest.name, { title: "Review the plan", blocks: [] }, "Review the plan"],
	[GrillRequest.name, { title: "Payments migration", questions: [] }, "Payments migration"],
	[PreferRequest.name, { title: "Pick a style", pairs: [] }, "Pick a style"],
	[PrioritizeRequest.name, { title: "Q4 scope", items: [] }, "Q4 scope"],
	[
		PointRequest.name,
		{ title: "Point", question: "Where is the bug?", image: { path: "/tmp/a.png", label: "Shot" } },
		"Where is the bug?",
	],
	[ProceedRequest.name, { action: "Open the PR", detail: "" }, "Open the PR"],
] as const;

describe("Ask & Next interaction alerts", () => {
	it("alerts for every Ask & Next request type with a specific title and useful one-line body", () => {
		for (const [type, input, expected] of ALL) {
			const request = { request: "r", type, input };
			assert.equal(interactionOf(request), expected, `${type} body`);
			const title = titleOf(request);
			assert.ok(title !== undefined && title !== "Ask & Next Steps", `${type} title`);
		}
		assert.equal(
			titleOf({ request: "r", type: AskRequest.name, input: { prompts: [{ title: "A" }, { title: "B" }] } }),
			"2 questions for you",
		);
		assert.equal(
			titleOf({ request: "r", type: AskRequest.name, input: { handoff: true, prompts: [] } }),
			"Action needed",
		);
		assert.equal(titleOf({ request: "r", type: ConsentRequest.name, input: {} }), "Approval needed");
		assert.equal(titleOf({ request: "r", type: "acme.polls.poll", input: {} }), undefined);
	});

	it("falls back to a clear body for empty inputs and ignores other request types", () => {
		assert.equal(
			interactionOf({ request: "r", type: NextStepsRequest.name, input: { title: "", options: ["A", "B"] } }),
			"Pick one of 2 next steps",
		);
		assert.equal(interactionOf({ request: "r", type: SecretRequest.name, input: {} }), "Enter a secret");
		assert.equal(interactionOf({ request: "r", type: ConsentRequest.name, input: {} }), "Approve an action");
		assert.equal(
			interactionOf({ request: "r", type: "pi.question", input: { question: "Built-in question?" } }),
			undefined,
		);
		assert.equal(interactionOf({ request: "r", type: "acme.polls.poll", input: {} }), undefined);
	});

	it("cuts long interaction text to the banner limit and keeps the ellipsis", () => {
		const body = interactionOf({ request: "r", type: NextStepsRequest.name, input: { title: "a ".repeat(200) } });
		assert.ok(body !== undefined && body.length <= 160);
		assert.ok(body.endsWith("…"));
	});

	it("alerts once per request in Inbox order and ignores already-told requests", () => {
		const rows = [
			{ request: "r1", type: AskRequest.name, input: { prompts: [{ title: "First?" }] } },
			{ request: "r2", type: "acme.polls.poll", input: {} },
			{ request: "r3", type: ProceedRequest.name, input: { action: "Open PR", detail: "" } },
			{ request: "r4", type: VoteRequest.name, input: { title: "Already told", choices: [] } },
		];
		assert.deepEqual(alertsOf(rows, new Set(["r4"])), [
			{ request: "r1", title: "Question for you", body: "First?" },
			{ request: "r3", title: "Approve next action", body: "Open PR" },
		]);
		assert.deepEqual(alertsOf(rows, new Set(["r1", "r3", "r4"])), []);
	});
});

describe("the macOS banner", () => {
	it("uses the Glass sound and carries the words as arguments, never inside the script", () => {
		const title = 'He said "now"';
		const body = "$(rm -rf ~) 'quoted' \\";
		const args = notifyArgs(title, body);
		assert.equal(SOUND, "Glass");
		assert.deepEqual(args, ["-e", args[1], "--", title, body]);
		assert.ok(args[1]?.includes('sound name "Glass"'));
		assert.ok(!args[1]?.includes(title));
		assert.ok(!args[1]?.includes(body));
	});

	it("passes the title, body, sender, icon and Glass sound to the bundled notifier", () => {
		const args = notifierArgs("Question for you", "Should I deploy?", "/pkg/icons/ask-next-notification.png");
		assert.equal(SENDER, "com.apple.ScriptEditor2");
		assert.deepEqual(args, [
			"-title",
			"Question for you",
			"-message",
			"Should I deploy?",
			"-sender",
			"com.apple.ScriptEditor2",
			"-appIcon",
			"/pkg/icons/ask-next-notification.png",
			"-sound",
			"Glass",
		]);
	});

	it("escapes leading property-list and option characters for the bundled notifier", () => {
		const args = notifierArgs('"quoted"', "[bracket] $(rm -rf ~)", "/icon.png");
		assert.equal(args[1], '\\"quoted"');
		assert.equal(args[3], "\\[bracket] $(rm -rf ~)");
	});
});

describe("the Inbox's pages", () => {
	it("pages until the Inbox has no more and gives nothing on a failed page or stuck cursor", async () => {
		const asked: (string | undefined)[] = [];
		const rows = await allWaiting<string>(async (after) => {
			asked.push(after);
			return after === undefined
				? { rows: [{ request: "r1", type: AskRequest.name, input: {} }], next: "r1" }
				: { rows: [{ request: "r2", type: AskRequest.name, input: {} }] };
		});
		assert.deepEqual(asked, [undefined, "r1"]);
		assert.deepEqual(
			rows?.map((row) => row.request),
			["r1", "r2"],
		);
		assert.equal(await allWaiting<string>(async () => undefined), undefined);
		assert.deepEqual(await allWaiting<string>(async (after) => ({ rows: [], next: after ?? "stuck" })), []);
	});
});
