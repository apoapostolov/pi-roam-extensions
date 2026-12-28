// The secret ask tool's pure input rules: what a secret request asks for (name, description, replace) and the usage
// text for `secret({})`. The secret value itself never passes through here.

import type { SecretInput } from "./contract.ts";

/** The usage text `secret({})` answers with. */
export const SECRET_USAGE =
	"secret({ name, description?, replace? }) asks a person for a secret (a token, key or password) in a masked " +
	"card. The value is stored directly in Pi's vault on the server and never reaches the request, answer, draft, " +
	"transcript or model; the call resolves to a reference (`secret_…`) and the last characters of the value. " +
	"`replace: true` allows overwriting a secret already stored for the same request; without it a second store is refused.";

/** The parsed secret arguments: usage, the request input, or why they were refused. */
export type SecretParse =
	| { readonly kind: "ok"; readonly input: SecretInput }
	| { readonly kind: "usage" }
	| { readonly kind: "refused"; readonly problem: string };

/** Checks `args` and fills the secret input's defaults. */
export function toSecretInput(args: unknown): SecretParse {
	if (typeof args !== "object" || args === null || Array.isArray(args)) {
		return { kind: "refused", problem: "expected an object" };
	}
	const record = args as { readonly name?: unknown; readonly description?: unknown; readonly replace?: unknown };
	if (record.name === undefined) return { kind: "usage" };
	if (typeof record.name !== "string" || record.name.trim() === "") {
		return { kind: "refused", problem: "name must be a non-empty string" };
	}
	const name = record.name.trim();
	if (name.length > 200) return { kind: "refused", problem: "name must be at most 200 characters" };
	const description = typeof record.description === "string" ? record.description.trim() : "";
	if (description.length > 1000) return { kind: "refused", problem: "description must be at most 1000 characters" };
	const replace = record.replace === true;
	return { kind: "ok", input: { name, description, replace } };
}
