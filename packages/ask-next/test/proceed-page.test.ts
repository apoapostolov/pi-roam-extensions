import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	DESKTOP,
	ids,
	type OpenedPage,
	openPage,
	owner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	targetPath,
	testModelProvider,
	within,
} from "@earendil-works/pi-roam/v1/testing";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const PROPOSAL = "They’re still sitting there unstaged; say the word and I’ll restore all six, one branch each.";

let opened: OpenedPage | undefined;
afterEach(async () => {
	await opened?.close(context);
	opened = undefined;
});

async function mainOf(session: SessionId, ctx: Ctx<PiRoamPrincipal>) {
	const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
	const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent's row", ctx))).rows;
	const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
	const main = (await until(agent.main, (key) => key !== null, within("the main conversation", ctx)))!;
	return ctx.get(AgentConversation, { session, conversation: main });
}

it("shows Proceed under a reply offering one action, and clicking sends the approval", async () => {
	let session: SessionId | undefined;
	let pi: WorkspaceId | undefined;
	let person: PagePerson | undefined;
	opened = await openPage(
		{
			plugins: [ROOT, TEST_MODEL_PROVIDER],
			viewport: DESKTOP,
			as: async (server, ctx) => {
				person = await owner(server, ctx);
				const own = person;
				pi = await server.host.root(async (c) => (await c.get(Things, {})).pi({}, c), ctx);
				const provider = await testModelProvider(
					server,
					{
						workspace: pi,
						by: { kind: "person", person: own.person, name: own.name },
						script: [PROPOSAL, "I restored all six."],
					},
					ctx,
				);
				const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
				const made = await server.host.root(
					async (c) =>
						makeWorkspace(
							await c.get(Things, {}),
							SessionWorkspace,
							{
								workspace: pi!,
								name: "Proceed demo",
								input: { model },
								by: { kind: "person", person: own.person },
							},
							c,
						),
					ctx,
				);
				session = sessionOf(made.workspace);
				return own;
			},
		},
		context,
	);
	const page = opened;
	await page.open(targetPath([pi!, session!], { kind: "workspace", workspace: session! }));
	// Send Go as the owner, as the composer would.
	const client = await page.server.client(person!, context);
	await client.root(async (c) => {
		const feed = await mainOf(session!, c);
		await withTicks(feed, "send")!.submit({ parts: ["Go."], whenBusy: "steer", requestId: uuidv7() }, c);
	}, context);
	const browser = page.browser;
	await browser.wait("document.body.innerText.includes('say the word')");
	await browser.wait("document.querySelector('[data-proceed-button]') !== null");
	assert.equal(await browser.text("[data-proceed-button]"), "Proceed");
	await browser.click("[data-proceed-button]");
	await browser.wait("document.querySelector('[data-proceed-button]')?.disabled === true");
	assert.equal(await browser.text("[data-proceed-button]"), "Approved");
	await browser.wait("document.body.innerText.includes('I restored all six.')");
	await browser.wait("document.body.innerText.includes('The person approved the proposal below')");
	assert.deepEqual(browser.errors, []);
	assert.ok(person !== undefined);
});

it("offers Propose alternative beside Proceed, and clicking it asks the agent for a different solution", async () => {
	let session: SessionId | undefined;
	let pi: WorkspaceId | undefined;
	let person: PagePerson | undefined;
	opened = await openPage(
		{
			plugins: [ROOT, TEST_MODEL_PROVIDER],
			viewport: DESKTOP,
			as: async (server, ctx) => {
				person = await owner(server, ctx);
				const own = person;
				pi = await server.host.root(async (c) => (await c.get(Things, {})).pi({}, c), ctx);
				const provider = await testModelProvider(
					server,
					{
						workspace: pi,
						by: { kind: "person", person: own.person, name: own.name },
						script: [PROPOSAL, "I left the six branches alone."],
					},
					ctx,
				);
				const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
				const made = await server.host.root(
					async (c) =>
						makeWorkspace(
							await c.get(Things, {}),
							SessionWorkspace,
							{
								workspace: pi!,
								name: "Proceed alternative demo",
								input: { model },
								by: { kind: "person", person: own.person },
							},
							c,
						),
					ctx,
				);
				session = sessionOf(made.workspace);
				return own;
			},
		},
		context,
	);
	const page = opened;
	await page.open(targetPath([pi!, session!], { kind: "workspace", workspace: session! }));
	const client = await page.server.client(person!, context);
	await client.root(async (c) => {
		const feed = await mainOf(session!, c);
		await withTicks(feed, "send")!.submit({ parts: ["Go."], whenBusy: "steer", requestId: uuidv7() }, c);
	}, context);
	const browser = page.browser;
	await browser.wait("document.querySelector('[data-propose-alternative]') !== null");
	assert.equal(await browser.text("[data-propose-alternative]"), "Propose alternative");
	await browser.click("[data-propose-alternative]");
	await browser.wait("document.querySelector('[data-proceed-button]')?.disabled === true");
	assert.equal(await browser.text("[data-proceed-button]"), "Alternative proposed");
	await browser.wait("document.body.innerText.includes('I left the six branches alone.') ");
	await browser.wait("document.body.innerText.includes('The person did not accept the proposal below')");
	assert.deepEqual(browser.errors, []);
	assert.ok(person !== undefined);
});
