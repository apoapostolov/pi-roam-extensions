// Making Pi's OpenCode Go model provider use a key: the provider's `signInAgain` adopts a finished sign-in held for
// the owner (an API-key credential, as a person's sign-in would), so the next request is authorized with the key given.

import {
	type Context,
	type Ctx,
	callerKeyOf,
	type KindName,
	type PiRoamPrincipal,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { flowOf } from "@earendil-works/pi-roam/v1/auth";
import type { ModelProvider, ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { Gives, Things, type thingAs } from "@earendil-works/pi-roam/v1/server";
import { CredentialSignIns } from "@earendil-works/pi-roam/v1/server/auth";

/** The built-in model provider kind whose key the pool rotates: pi-ai's OpenCode Go. */
export const OPENCODE_GO_KIND = "pi.providers.opencode-go";

/** Its sign-in flow, named as the kind (where the model provider kinds contribute their flows). */
const FLOW = flowOf({ name: OPENCODE_GO_KIND as KindName });

/** What rotating came to: the provider now using the key, or why none does. */
export type Rotation =
	| { readonly ok: true; readonly provider: ThingId }
	| { readonly ok: false; readonly error: string };

/** Holds model providers as their interface, from an object factory's `thingAs(self, ModelProvider)`. */
export type Providers = ReturnType<typeof thingAs<typeof ModelProvider>>;

/** What a server host gives here: `ServerRuntime.host`'s root scope (`host.root`), run as the principal given. */
export type RootHost = {
	root<T>(
		fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
		context: Context,
		options?: { readonly principal?: PiRoamPrincipal },
	): Promise<T>;
};

/**
 * The model providers of kind `pi.providers.opencode-go` living in Pi itself (never one in a project or another
 * workspace below it), as the owner's answers name them.
 */
export async function opencodeGoProviders(ctx: Ctx<PiRoamPrincipal>): Promise<readonly ThingId[]> {
	const things = await ctx.get(Things, {});
	const workspace = await things.pi({}, ctx);
	const owner = await things.owner({}, ctx);
	const gives = await ctx.get(Gives, { workspace, callerKey: callerKeyOf({ kind: "person", person: owner }) });
	const answers = gives.answers.value;
	return Object.entries(answers)
		.filter(([, answer]) => answer.depth === 0 && answer.kind === (OPENCODE_GO_KIND as KindName))
		.map(([thing]) => thing as ThingId)
		.sort();
}

/** A refusal's words, never carrying `key`. */
function reasonOf(error: unknown, key: string): string {
	const text = error instanceof Error ? error.message : "";
	const safe = (text === "" ? "The provider refused the key." : text).split(key).join("[key]");
	return safe.length > 200 ? `${safe.slice(0, 197)}…` : safe;
}

/**
 * Makes one model provider in Pi use `key`: a finished API-key sign-in is held for the owner (CredentialSignIns) and
 * the provider's `signInAgain` adopts it. A model provider takes a new key from a person only, so the call runs in a
 * root scope acting as the machine's owner (host.root with the owner principal), whichever caller asked for the
 * rotation: a person's page or the background check.
 */
export async function applyKey(
	providers: Providers,
	host: RootHost,
	key: string,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Rotation> {
	const candidates = await opencodeGoProviders(ctx);
	if (candidates.length === 0) {
		return { ok: false, error: "No OpenCode Go model provider in Pi: add one in Settings → Model providers." };
	}
	const things = await ctx.get(Things, {});
	const workspace = (await things.pi({}, ctx)) as WorkspaceId;
	const owner = await things.owner({}, ctx);
	const signIns = await ctx.get(CredentialSignIns, { person: owner });
	const asOwner = { kind: "person", person: owner } as PiRoamPrincipal;
	let lastError = "The OpenCode Go model provider refused the key.";
	for (const provider of candidates) {
		const attempt = await signIns.hold({ flow: FLOW, credential: { type: "api_key", key } }, ctx);
		const outcome = await host.root<{ error?: string; used?: boolean }>(
			async (root) => {
				const held = await providers({ workspace, thing: provider as unknown as ProviderId }, root);
				try {
					const signInAgain = held.signInAgain;
					if (signInAgain === undefined)
						return { error: "Not allowed to sign in the OpenCode Go model provider." };
					await signInAgain({ attempt }, root);
					return { used: true };
				} catch (error) {
					return { error: reasonOf(error, key) };
				} finally {
					held.release();
				}
			},
			ctx,
			{ principal: asOwner },
		);
		if (outcome.used) return { ok: true, provider };
		if (outcome.error !== undefined) lastError = outcome.error;
	}
	return { ok: false, error: lastError };
}
