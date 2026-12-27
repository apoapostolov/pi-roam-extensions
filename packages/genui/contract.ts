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
	invalid,
	method,
	obj,
	oneOf,
	opt,
	participant,
	type Static,
	str,
	unknown,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { AgentTools } from "@earendil-works/pi-roam/v1/harness";
import { BLOCK_GROUP_IDS, BLOCK_KINDS, describeBoard, FOLLOW_UPS_MAX, MAX_BLOCKS } from "./blocks.ts";
import { messages } from "./messages.ts";
import { genuiPlugin } from "./plugin.ts";

/** The plugin's message catalog, for translations. */
export { messages } from "./messages.ts";

/** The blocks the settings switch on and off: every block kind the board draws. */
export const GenuiBlock = oneOf(...BLOCK_KINDS);
/** A block kind, as the switches name it. */
export type GenuiBlock = Static<typeof GenuiBlock>;

/**
 * The genui switches, in the order Settings lists them: `show` (the agent draws boards here at all), then every
 * block kind (the kinds a board may use here). A switch absent is on.
 */
export const GENUI_SWITCHES = ["show", ...BLOCK_KINDS] as const;

/** One genui switch's name: `show` or a block kind. */
export const GenuiSwitch = oneOf(...GENUI_SWITCHES);
/** A genui switch's name (see `GenuiSwitch`). */
export type GenuiSwitch = Static<typeof GenuiSwitch>;

/** The switches switched off at a place (absent: on). */
export const Disabled = arr(GenuiSwitch);
/** The switches switched off (see `Disabled`). */
export type Disabled = Static<typeof Disabled>;

/** A block group, as `switchGroup` names it. */
export const BlockGroupName = oneOf(...BLOCK_GROUP_IDS);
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
	version: 1,
	make: { atLeast: { people: editor, agents: admin } },
	override: true,
	state: { disabled: Disabled },
	methods: {
		/** Switches one switch on or off (its block kind, or `show`); the others stay. Answers `disabled` then. */
		switchTool: method(obj({ tool: GenuiSwitch, on: bool() }), Disabled),
		/** Switches a whole group of block kinds on or off; the rest stay. Answers `disabled` then. */
		switchGroup: method(obj({ group: BlockGroupName, on: bool() }), Disabled),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["disabled"], atLeast: viewer },
		use: { label: messages.message("tickUse"), for: "agents", gives: ["read"], atLeast: viewer },
		edit: {
			label: messages.message("tickEdit"),
			gives: ["read", "switchTool", "switchGroup"],
			atLeast: { people: editor, agents: admin },
		},
	},
	input: obj({ disabled: Disabled }),
	seed: { name: "GenUI", input: { disabled: [] } },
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

/**
 * What a board holds: its card title ("" for one read off its blocks), its blocks (the canonical blocks `readBoard`
 * wrote) and the optional follow-up buttons under them.
 */
export const GenuiInput = obj({
	title: str({ max: 120 }),
	blocks: arr(unknown(), { min: 1, max: MAX_BLOCKS }),
	follow_ups: arr(GenuiFollowUp, { max: FOLLOW_UPS_MAX }),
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
	version: 1,
	input: GenuiInput,
	answer: GenuiAnswer,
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
