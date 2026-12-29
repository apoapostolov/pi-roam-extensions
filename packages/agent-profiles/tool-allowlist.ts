// Validates a profile's `tools` allowlist against the tools the session's agent can actually give a subagent:
// direct tools by their own name, whole Code Mode namespaces by namespace name, and the always-kept subagent tools.
import { CODEMODE_TOOL_NAME, namespacesOf } from "@earendil-works/pi-roam/v1/worker";

/** Subagent tools kept for any allowlisted subagent, whatever its allowlist names; the reply tool is always kept too. */
const KEPT = new Set([
	"reply",
	"pi__subagents__tools__send",
	"pi__subagents__tools__answer",
	"pi__subagents__tools__list",
]);

type Tool = {
	readonly name: string;
	readonly callers?: readonly string[];
	readonly scope?: string;
};
type Extension = {
	readonly tools?: readonly Tool[];
	readonly namespace?: unknown;
	readonly namespaces?: readonly { readonly name: string }[];
};
type AgentLike = {
	readonly callable?: readonly Tool[];
	readonly tools?: readonly Tool[];
	readonly deferred?: readonly Tool[];
	readonly extensions?: readonly Extension[];
};

/**
 * The names in `allowlist` that are not available to this agent, or `undefined` when the agent shape carries no
 * tool list to validate against. Names follow the harness: a direct tool by its own name, `codemode`, a whole
 * Code Mode namespace (members behind Code Mode are granted by namespace, never by member name), and kept tools.
 */
export function unknownTools(allowlist: readonly string[] | undefined, agent: unknown): string[] | undefined {
	if (allowlist === undefined || allowlist.length === 0) return [];
	const current = agent as AgentLike | null | undefined;
	if (!current || !Array.isArray(current.callable) || !Array.isArray(current.extensions)) return undefined;
	const namespaces = namespacesOf(current.extensions as never);
	const known = new Set<string>([CODEMODE_TOOL_NAME, ...KEPT]);
	for (const extension of current.extensions)
		for (const namespace of extension.namespaces ?? []) known.add(namespace.name);
	const every = [
		...current.callable,
		...(Array.isArray(current.tools) ? current.tools : []),
		...(Array.isArray(current.deferred) ? current.deferred : []),
	];
	for (const tool of every) {
		if (tool.name.startsWith("pi.codemode.")) continue;
		const namespace = namespaces.get(tool.name);
		if (namespace !== undefined) known.add(namespace.name);
		if (tool.scope === "main") continue;
		const direct = tool.callers === undefined || tool.callers.includes("model");
		if (direct) known.add(tool.name);
	}
	return allowlist.filter((name) => !known.has(name));
}

/** Actionable refusal for names a resolve call cannot grant. */
export function unknownToolsMessage(profileId: string, names: readonly string[]): string {
	const list = names.map((name) => `"${name}"`).join(", ");
	return (
		`Profile "${profileId}" allows tools that are not available in this session: ${list}. ` +
		`Use direct tool names (such as read) or whole Code Mode namespace names (such as pi__things__workspace) ` +
		`shown by api() in Code Mode, or update the profile's tools with apo__agent_profiles__profiles__update.`
	);
}
