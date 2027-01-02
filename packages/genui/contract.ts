// The genui tools kind (`apo.genui.tools`, seeded in Pi) and the agents' board request (`apo.genui.board`): a card
// of visual blocks drawn in the reply. What the person sends from the card arrives in the conversation as their next
// message (the form submits it through the conversation, as the composer does); the request keeps the board's card,
// its answer and its settled state. Data only: every facet imports it.

import {
	admin,
	arr,
	bool,
	editor,
	type IdOf,
	int,
	invalid,
	method,
	nul,
	obj,
	oneOf,
	opt,
	participant,
	Server,
	type Static,
	str,
	unknown,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { AgentTools } from "@earendil-works/pi-roam/v1/harness";
import {
	BLOCK_GROUP_IDS,
	BLOCK_KINDS,
	describeBoard,
	FOLLOW_UPS_MAX,
	MAX_BLOCKS,
	SURFACE_SWITCHES,
	TOOL_GROUP_IDS,
	TOOL_SWITCHES,
} from "./blocks.ts";
import { messages } from "./messages.ts";
import { genuiPlugin } from "./plugin.ts";
import { maskFor, PRESET_NAMES } from "./presets.ts";

/** The plugin's message catalog, for translations. */
export { messages } from "./messages.ts";

/** The blocks the settings switch on and off: every block kind the board draws. */
export const GenuiBlock = oneOf(...BLOCK_KINDS);
/** A block kind, as the switches name it. */
export type GenuiBlock = Static<typeof GenuiBlock>;

/**
 * The genui switches, in the order Settings lists them: the surface switches (`show` — the agent draws boards here at
 * all; `ideas` — the ✦ prompt ideas chip in the composer; `advancedCharts` — the 14 advanced chart kinds), then every
 * block kind (the kinds a board may use here), then every agent tool beside show. A switch absent is on.
 */
export const GENUI_SWITCHES = [...SURFACE_SWITCHES, ...BLOCK_KINDS, ...TOOL_SWITCHES] as const;

/** One genui switch's name: `show` or a block kind. */
export const GenuiSwitch = oneOf(...GENUI_SWITCHES);
/** A genui switch's name (see `GenuiSwitch`). */
export type GenuiSwitch = Static<typeof GenuiSwitch>;

/** The switches switched off at a place (absent: on). */
export const Disabled = arr(GenuiSwitch);
/** The switches switched off (see `Disabled`). */
export type Disabled = Static<typeof Disabled>;

/** A switch group (a block group, or a tool group), as `switchGroup` names it. */
export const BlockGroupName = oneOf(...BLOCK_GROUP_IDS, ...TOOL_GROUP_IDS);
/** A block group's id (see `BlockGroupName`). */
export type BlockGroupName = Static<typeof BlockGroupName>;

/**
 * The genui tools kind: `show` and each block kind as a switch, seeded in Pi ("GenUI") and overridden per place.
 * A place's copy decides there and below what the agents may draw: `show` off takes the tool away, a block off is
 * refused and left out of the catalog, so a project keeps only the blocks it needs (fewer choices, a shorter guide).
 * Edit gives Read and the switch methods; Use gives the agents Read and the tool (one place's thing, nearest wins).
 */
export const GenuiToolsKind = genuiPlugin.thing("tools", {
	implements: AgentTools,
	version: 6,
	make: { atLeast: { people: editor, agents: admin } },
	override: true,
	state: { disabled: Disabled },
	methods: {
		/** Switches one switch on or off (its block kind, `show` or `ideas`); the others stay. Answers `disabled` then. */
		switchTool: method(obj({ tool: GenuiSwitch, on: bool() }), Disabled),
		/** Switches a whole group (of block kinds, or of agent tools) on or off; the rest stay. Answers `disabled` then. */
		switchGroup: method(obj({ group: BlockGroupName, on: bool() }), Disabled),
		/** Sets the switches to exactly one preset (off, minimal, standard, infographic, full); answers `disabled` then. */
		setPreset: method(obj({ preset: oneOf(...PRESET_NAMES) }), Disabled),
		/** Deletes this place's override, so the one above applies again (Use project setting); answers true. */
		inherit: method(obj({}), bool()),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["disabled"], atLeast: viewer },
		use: { label: messages.message("tickUse"), for: "agents", gives: ["read"], atLeast: viewer },
		edit: {
			label: messages.message("tickEdit"),
			gives: ["read", "switchTool", "switchGroup", "setPreset", "inherit"],
			atLeast: { people: editor, agents: admin },
		},
	},
	input: obj({ disabled: Disabled }),
	seed: { name: "GenUI", input: { disabled: maskFor("standard") as Disabled } },
});

/** A genui tools thing's id. */
export type GenuiToolsId = IdOf<typeof GenuiToolsKind>;
export const GenuiToolsId = str<GenuiToolsId>();

/** One follow-up button under a board: its label and the message a tap sends. */
export const GenuiFollowUp = obj({
	label: str({ min: 1, max: 60 }),
	run: str({ min: 1, max: 1000 }),
});
export type GenuiFollowUp = Static<typeof GenuiFollowUp>;

/** Where a block sits across its column, or how its words read. */
export const GenuiAlign = oneOf("left", "center", "right");
export type GenuiAlign = Static<typeof GenuiAlign>;

/**
 * What a board holds: its card title ("" for one read off its blocks), its blocks (the canonical blocks `readBoard`
 * wrote), the optional follow-up buttons under them, and the board's default placement (`align`) and word reading
 * (`text_align`), each block's own overriding them.
 */
export const GenuiInput = obj({
	title: str({ max: 120 }),
	blocks: arr(unknown(), { min: 1, max: MAX_BLOCKS }),
	follow_ups: arr(GenuiFollowUp, { max: FOLLOW_UPS_MAX }),
	align: opt(GenuiAlign),
	text_align: opt(GenuiAlign),
});
export type GenuiInput = Static<typeof GenuiInput>;

/**
 * What the person's response holds: the message sent to the conversation (the prompt response) and, for a board that
 * collected answers, the interaction state that made it (ticks, field values, slider positions).
 */
export const GenuiAnswer = obj({
	text: str({ min: 1, max: 24000 }),
	state: opt(unknown()),
});
export type GenuiAnswer = Static<typeof GenuiAnswer>;

/**
 * The agents' board (`apo.genui.board`): a visual card under the reply drawn from the blocks, whose controls collect a
 * response or send a message at once. The person's response arrives in the conversation as their next message (the
 * card sends it through the conversation, as the composer does); the first answer settles the request. No status
 * notice is placed on settlement (`notice: false`), so the agent hears the person's response alone.
 */
export const GenuiRequest = genuiPlugin.request("board", {
	version: 2,
	input: GenuiInput,
	answer: GenuiAnswer,
	migrate: {
		// Both version 1 input schemas fit version 2; retain any alignment fields already stored.
		input: (old, from) => {
			if (from !== 1) throw new Error(`genui: cannot migrate board input version ${from}`);
			return old as GenuiInput;
		},
		answer: (old, from) => {
			if (from !== 1) throw new Error(`genui: cannot migrate board answer version ${from}`);
			return old as GenuiAnswer;
		},
	},
	title: messages.message("requestLabel"),
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	answeredBy: { atLeast: participant },
	describe: ({ title, blocks }) => describeBoard(blocks, title),
	waiting: "Waiting for your response",
	validateAnswer: (_input, answer) => {
		if (answer.text.trim() === "") throw invalid("args", "genui: the response is empty");
	},
});

/** A photo a search found: its https url, a caption, the credit line and its licence ("" when unknown). */
export const FoundPhoto = obj({ url: str(), caption: str(), source: str(), licence: str() });
export type FoundPhoto = Static<typeof FoundPhoto>;

/** The photos a search found, in the order to show them. */
export const FoundPhotos = arr(FoundPhoto, { max: 12 });
export type FoundPhotos = Static<typeof FoundPhotos>;

/**
 * The photo search's settings (kind "photos", seeded in Pi as "GenUI"): the keys that let the agents' photo search
 * ask more of its providers. Wikimedia Commons needs no key; Unsplash needs an Access Key. Openverse can be searched
 * anonymously or with optional app credentials. Searches and token exchanges require their respective connections.
 * Keys are kept in Pi's vault (Secrets), never in the thing's state: the state carries only whether each is set and
 * the last 4 characters as a hint.
 */
export const GenuiPhotosKind = genuiPlugin.thing("photos", {
	version: 2,
	make: { atLeast: { people: editor, agents: admin } },
	state: { unsplashKeySet: bool(), unsplashKeyHint: str(), openverseKeySet: bool(), openverseKeyHint: str() },
	methods: {
		/** Saves the Unsplash access key (trimmed) in Pi's vault; a key set before is replaced. */
		setUnsplashKey: method(obj({ key: str({ min: 8, max: 400 }) }), nul()),
		/** Forgets the Unsplash access key and its vault value. */
		removeUnsplashKey: method(obj({}), nul()),
		/** Saves an Openverse OAuth app's client ID and secret (both trimmed) in Pi's vault; older ones are replaced. */
		setOpenverseKey: method(obj({ id: str({ min: 4, max: 200 }), secret: str({ min: 8, max: 400 }) }), nul()),
		/** Forgets the Openverse app credentials and their vault value. */
		removeOpenverseKey: method(obj({}), nul()),
	},
	ticks: {
		read: {
			label: messages.message("photosTickRead"),
			gives: ["unsplashKeySet", "unsplashKeyHint", "openverseKeySet", "openverseKeyHint"],
			atLeast: viewer,
		},
		edit: {
			label: messages.message("photosTickEdit"),
			gives: ["read", "setUnsplashKey", "removeUnsplashKey", "setOpenverseKey", "removeOpenverseKey"],
			atLeast: { people: admin, agents: admin },
		},
	},
	input: obj({}),
	seed: { name: "GenUI", input: {} },
});

/** A genui photos settings thing's id. */
export type GenuiPhotosId = IdOf<typeof GenuiPhotosKind>;
export const GenuiPhotosId = str<GenuiPhotosId>();

/**
 * The photo search the find_photos tool asks, on the server (held for one call by a session's worker): "find"
 * searches Wikimedia Commons and Unsplash when an access key is set in Settings; answers only photos
 * on trusted provider image hosts without probing their URLs.
 */
export const PhotosSearch = genuiPlugin.remote("photo-search", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		find: method(obj({ query: str({ min: 1, max: 120 }), limit: int({ min: 1, max: 12 }) }), FoundPhotos),
	},
});
