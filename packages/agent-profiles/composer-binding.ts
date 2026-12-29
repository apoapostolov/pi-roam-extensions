// Which agent profile or project role the composer footer shows for one conversation.

import type { Profile } from "./profile.ts";

export type ComposerBinding =
	| { readonly kind: "profile"; readonly value: Profile | null }
	| { readonly kind: "role"; readonly name: string }
	| { readonly kind: "none" };

/**
 * An explicit agent-profile binding wins over a project role for the same conversation. With neither, only the main
 * conversation shows the profile picker: subagent conversations cannot switch agent profiles, so they show no field
 * rather than a picker that would refuse the change.
 */
export function composerBinding(
	saved: Profile | null | undefined,
	role: string | undefined,
	isMain: boolean,
): ComposerBinding {
	if (saved !== undefined && saved !== null) return { kind: "profile", value: saved };
	if (role !== undefined) return { kind: "role", name: role };
	return isMain ? { kind: "profile", value: null } : { kind: "none" };
}
