// The texts people read. English alone, on a page in another language too.

import { thisPlugin } from "./plugin.ts";

/** 250_000 as "250K", 1_000_000 as "1M". */
const short = (tokens: number) =>
	tokens >= 1_000_000 ? `${Number((tokens / 1_000_000).toFixed(2))}M` : `${Math.round(tokens / 1000)}K`;

export const messages = thisPlugin.messages({
	en: {
		title: "Context Reminder",
		hidden: "Switched off here: agents here and below get no reminders.",
		tickRead: "See when agents are reminded",
		tickEdit: "Switch reminders on and off, and change when they come",
		note: "Asks agents, and subagents you forgot about, to wrap up instead of growing their context forever.",
		on: "Remind agents",
		when: "When",
		early: "Early",
		balanced: "Balanced",
		late: "Late",
		large: "Large models",
		small: "Standard models",
		window: (tokens: number) => `${short(tokens)} window`,
		first: "first reminder",
		step: "step to the next reminders",
		firstValue: (tokens: number) => `${short(tokens)} tokens`,
		stepValue: (tokens: number) => `then every ${short(tokens)} tokens`,
		tokens: short,
		compacts: (tokens: number) => `Pi compacts at ${short(tokens)}`,
		rule: (first: number, step: number) => `First at ${short(first)}, then every ${short(step)}.`,
		count: (reminders: number) =>
			reminders === 0
				? "No reminders before Pi compacts."
				: reminders === 1
					? "One reminder before Pi compacts."
					: `${reminders} reminders before Pi compacts.`,
		handoff: "Main agent",
		self: "Hands off by itself",
		ask: "Asks me first",
		handoffNote:
			"The agent is asked to write down where it stopped. Then “Hands off by itself” moves to a fresh context, on your permission in advance; “Asks me first” ends its turn and waits for you. A subagent whose task isn’t done does the same with “Hands off by itself”; with “Asks me first” it hands in its report and ends.",
		ownerOnly: "Only an owner of this Pi can change this.",
		reads: "What the agent reads",
		said: (tokens: number) => `Reminded the agent: its context holds ${Math.floor(tokens / 1000)}K tokens`,
	},
});
