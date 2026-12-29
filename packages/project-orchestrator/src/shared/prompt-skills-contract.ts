// Pi Prompt's `SkillsList` remote (`pi.prompt.skills-list`, version 2) as Project Orchestrator reads it.
//
// A local copy of the declaration (kept in sync with Pi Roam's own `plugins/prompt/skills-list.ts`,
// `listed-location.ts` and `looked.ts`): the prompt plugin is a built-in whose contract files are not exported for
// plugins to import. The name comes from `plugin("pi.prompt")` and the schemas are copied exactly, so the contract
// is `pi.prompt.skills-list` version 2 with the same fingerprint Pi's server serves; the page holds it directly with
// `useHeld` and the end-to-end tests run it against the real prompt plugin. It is read only (`looked`): the skills
// found at one location, and how that look stands.

import {
	arr,
	bool,
	KindName,
	lit,
	obj,
	oneOf,
	PLACED_PATH_PATTERN,
	plugin,
	type Schema,
	Server,
	type Static,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";

const promptPlugin = plugin("pi.prompt");

/** The switch a skill comes by: the user's home folders or the working folder's project folders. */
export const SkillSource = oneOf("user", "project");
export type SkillSource = Static<typeof SkillSource>;

/** A skill: its name and description (its `SKILL.md`'s frontmatter), its file's full path, its source. */
export const Skill = obj({
	name: str(),
	description: str(),
	path: str(),
	source: SkillSource,
	/** `disable-model-invocation: true`: left out of the prompt's list, still offered by `@`. */
	disableModelInvocation: bool(),
});
export type Skill = Static<typeof Skill>;

/** A `SKILL.md` left out for having no description: its full path, its source. */
export const Skipped = obj({ path: str(), source: SkillSource });
export type Skipped = Static<typeof Skipped>;

/** The skills found at a location, in the order they were found (project ones first). */
export const FoundSkills = obj({ kind: lit("found"), skills: arr(Skill), skipped: arr(Skipped) });
export type FoundSkills = Static<typeof FoundSkills>;

/** A location's machine in params: its thing's id. */
export const ListedMachine = MachineId;

/** A location's folder in params: a placed full path, or `""` for the machine's home. */
export const ListedFolder = str({ max: 4096, pattern: `^$|${PLACED_PATH_PATTERN}` });

/** A look's outcome: before the first look, the machine can't be reached now, or what it found. */
export type Looked<F extends { readonly kind: "found" }> =
	| { readonly kind: "reading" }
	| { readonly kind: "failed" }
	| F;

/** The schema of a look whose find is `found` (see `Looked`). */
export function lookedOf<S extends Schema>(found: S) {
	return union([obj({ kind: lit("reading") }), obj({ kind: lit("failed") }), found]);
}

/**
 * The skills found at `machine`'s `folder` (`""`: the machine's home), at `workspace` (a person with Use on the
 * machine there, or Read within a placed folder; a session's agents with Work), else denied with the rule's words.
 */
export const SkillsList = promptPlugin.remote("skills-list", {
	version: 2,
	params: { workspace: WorkspaceId, machine: ListedMachine, folder: ListedFolder },
	hostAddress: () => Server(),
	admission: obj({ kind: KindName, within: oneOf("machine", "place") }),
	state: { looked: lookedOf(FoundSkills) },
});
