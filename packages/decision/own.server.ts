// Server-only helpers shared by the store, the service and the server facet: what a provider make's input resolves
// to (device policy's prepared value: its connection plus the URL it runs), what that prepared value runs, and whether
// a provider has what it needs to be called (its key, Cloudflare's account id, a known preset).

import { invalid, obj, type Static, str } from "@earendil-works/pi-roam/v1";
import type { ProviderInput } from "./contract.ts";
import { adapterOf } from "./protocols/index.ts";
import { presetOf } from "./protocols/presets.ts";

/** A provider's connection as device policy prepared and judged it: the make input resolved, its endpoint included. */
export const ProviderPrepared = obj({
	name: str(),
	preset: str(),
	protocol: str(),
	baseUrl: str(),
	accountId: str(),
	endpoint: str(),
});
/** A provider's prepared connection (see ProviderPrepared). */
export type ProviderPrepared = Static<typeof ProviderPrepared>;

/** Resolves and checks a provider's input: known preset, a name, an http(s) endpoint, account id when the preset needs one and a long-enough key when one is typed; answers the prepared connection (never the key). */
export function prepareProvider(input: ProviderInput): ProviderPrepared {
	const preset = presetOf(input.preset);
	if (preset === undefined) throw invalid("args", `decision: unknown provider preset "${input.preset}"`);
	const name = input.name.trim();
	if (name === "") throw invalid("args", "decision: the provider needs a name");
	const baseUrl = input.baseUrl.trim() === "" ? preset.baseUrl : input.baseUrl.trim();
	if (baseUrl === "") throw invalid("args", "decision: the provider needs an http(s) endpoint");
	let parsed: URL;
	try {
		parsed = new URL(baseUrl);
	} catch {
		throw invalid("args", `decision: "${baseUrl}" is not a valid URL`);
	}
	if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
		throw invalid("args", "decision: the endpoint must start with http:// or https://");
	}
	const accountId = preset.needsAccountId ? input.accountId.trim() : "";
	if (preset.needsAccountId && accountId === "") {
		throw invalid("args", "decision: Cloudflare Workers AI needs an account id");
	}
	const key = input.key.trim();
	if (key !== "" && key.length < 8) throw invalid("args", "decision: the key is too short");
	const adapter = adapterOf(preset.protocol);
	if (adapter === undefined) throw invalid("args", `decision: unknown protocol "${preset.protocol}"`);
	const connection = { preset: preset.id, protocol: preset.protocol, baseUrl, accountId };
	return {
		name,
		preset: preset.id,
		protocol: preset.protocol,
		baseUrl,
		accountId,
		endpoint: adapter.endpoint(connection),
	};
}

/** What a prepared provider runs, as device policy judges it (its endpoint URL). */
export function runsOfProvider(prepared: ProviderPrepared): { readonly kind: "url"; readonly url: string } {
	return { kind: "url", url: prepared.endpoint };
}

/** Whether a provider with preset `preset`, key state `hasKey` and account id `accountId` can be called. */
export function providerReady(presetId: string, hasKey: boolean, accountId: string): boolean {
	const preset = presetOf(presetId);
	if (preset === undefined) return false;
	if (preset.requiresKey && !hasKey) return false;
	if (preset.needsAccountId && accountId === "") return false;
	return true;
}
