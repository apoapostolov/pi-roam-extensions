// The wrap of the subagents' spawn and update tools: their `model` parameter also takes a model role's name (a string),
// which the worker's model hook swaps for the role's model; a string no hook swapped is refused with a plain message.
import assert from "node:assert/strict";
import { it } from "node:test";
import {
	roleModelWrap,
	spawnRoleModelWrap,
	withRoleModel,
	wrapRoleModel,
	wrapSpawnRoleModel,
} from "../src/agents/role-model-args.ts";

/** A tool as a wrap sees it: its parameter schema and an `execute` that records what it was called with. */
function tool(parameters: unknown) {
	const calls: unknown[] = [];
	return {
		calls,
		name: "pi__subagents__tools__spawn",
		description: "Starts a subagent.",
		parameters,
		execute: async (args: unknown, _api: unknown, _context: unknown) => {
			calls.push(args);
			return { output: [{ type: "text", text: "ran" }], structuredOutput: { ok: true } };
		},
	};
}

const modelSchema = { anyOf: [{ type: "object", properties: { provider: { type: "string" } } }, { type: "null" }] };
const parameters = {
	type: "object",
	properties: { name: { type: "string" }, task: { type: "string" }, model: modelSchema },
	required: ["name", "task"],
	additionalProperties: false,
};

it("widens a model parameter to also take a role's name, leaving the other parameters and schemas alone", () => {
	const widened = withRoleModel(parameters) as {
		readonly properties: { readonly model: { readonly anyOf: readonly { readonly type?: string }[] } };
		readonly required: readonly string[];
	};
	const branches = widened.properties.model.anyOf;
	assert.equal(branches.length, 3, "the model choice, null, and a role's name");
	assert.deepEqual(branches[0], modelSchema.anyOf[0]);
	assert.deepEqual(branches[1], modelSchema.anyOf[1]);
	assert.equal(branches[2]?.type, "string");
	assert.deepEqual(widened.required, ["name", "task"], "nothing else of the schema changed");
	// A schema with no model parameter, or none that is an object, is left as it is.
	const noModel = { type: "object", properties: { name: { type: "string" } } };
	assert.equal(withRoleModel(noModel), noModel, "the very schema, unchanged");
	assert.equal(withRoleModel(null), null);
	assert.equal(withRoleModel("model"), "model");
});

it("wraps the tool so its model parameter takes a role's name and a name no hook resolved is refused", async () => {
	const base = tool(parameters);
	const wrapped = wrapRoleModel(base as never);
	assert.equal(wrapped.name, base.name);
	assert.notEqual(wrapped.parameters, base.parameters, "the parameter schema is widened");
	// A model object runs the tool as it is.
	const model = { provider: "p", model: "m", thinking: "high" };
	const ran = await wrapped.execute({ name: "Coder", task: "Fix it", model } as never, {} as never, {} as never);
	assert.deepEqual(ran, { output: [{ type: "text", text: "ran" }], structuredOutput: { ok: true } });
	assert.deepEqual(base.calls, [{ name: "Coder", task: "Fix it", model }]);
	// A role's name still there (no hook resolved it) is refused, the tool not run.
	const refused = (await wrapped.execute(
		{ name: "Coder", task: "Fix it", model: "coding" } as never,
		{} as never,
		{} as never,
	)) as {
		readonly isError?: boolean;
		readonly output: readonly { readonly text: string }[];
	};
	assert.equal(refused.isError, true);
	assert.match(refused.output[0]?.text ?? "", /"coding" is not a model here.*project's orchestrator/);
	assert.equal(base.calls.length, 1, "the tool did not run");
	// A tool whose parameters have no model comes back as it is.
	const other = tool({ type: "object", properties: { name: { type: "string" } } });
	assert.equal(wrapRoleModel(other as never), other);
});

it("names the wrap of a tool for the always-installed extension", () => {
	assert.deepEqual(roleModelWrap("pi__subagents__tools__spawn"), {
		kind: "tool",
		tool: "pi__subagents__tools__spawn",
		wrap: wrapRoleModel,
	});
	assert.deepEqual(spawnRoleModelWrap("pi__subagents__tools__spawn"), {
		kind: "tool",
		tool: "pi__subagents__tools__spawn",
		wrap: wrapSpawnRoleModel,
	});
});

it("adds the optional admission arguments priority and after to the spawn tool's parameters only", async () => {
	const spawn = withRoleModel(parameters, true) as {
		readonly properties: {
			readonly model: { readonly anyOf: readonly unknown[] };
			readonly priority: { readonly type: string; readonly minimum: number; readonly maximum: number };
			readonly after: {
				readonly type: string;
				readonly maxItems: number;
				readonly items: { readonly type: string; readonly minLength: number; readonly maxLength: number };
			};
		};
	};
	assert.equal(spawn.properties.model.anyOf.length, 3, "the role-name widening stays");
	assert.equal(spawn.properties.priority.type, "integer");
	assert.equal(spawn.properties.priority.minimum, -10);
	assert.equal(spawn.properties.priority.maximum, 10);
	assert.equal(spawn.properties.after.type, "array");
	assert.equal(spawn.properties.after.maxItems, 8);
	assert.deepEqual(spawn.properties.after.items, { type: "string", minLength: 1, maxLength: 200 });
	// The update wrap (no admission arguments) leaves the schema without them.
	const update = withRoleModel(parameters) as { readonly properties: Record<string, unknown> };
	assert.equal(update.properties.priority, undefined);
	assert.equal(update.properties.after, undefined);
	// The spawn wrap runs the tool with both extra arguments passed through, and still refuses an unresolved role name.
	const base = tool(parameters);
	const wrapped = wrapSpawnRoleModel(base as never);
	const widened = wrapped.parameters as { readonly properties: Record<string, unknown> };
	assert.notEqual(widened.properties.priority, undefined);
	assert.notEqual(widened.properties.after, undefined);
	const args = { name: "Cut it", task: "Start.", priority: 4, after: ["Build"] };
	const ran = await wrapped.execute(args as never, {} as never, {} as never);
	assert.deepEqual(ran, { output: [{ type: "text", text: "ran" }], structuredOutput: { ok: true } });
	assert.deepEqual(base.calls, [args], "the hook strips them; the wrap itself does not");
});
