// The Proceed button's rules: a finished reply that offers one action in words ("say the word and I'll…") gets a
// one-click approval button under it. Ported from Tucano's one-action detector, with German invitations beside its
// English and Portuguese. Pure: no React, no storage.

// The family the agent actually writes, in its languages. One match per paragraph and one action clause: two
// invitations or two things it offers to do are a menu, not one proposal.
const INVITATION = new RegExp(
	[
		"say the word",
		"at your word",
		"just say (?:yes|so|yes or no)",
		"if you want",
		"if you['’]d like",
		"if you would like",
		"want me to",
		"do you want me to",
		"would you like me to",
		"your call",
		"if you say so",
		"just tell me to",
		"tell me to",
		"let me know if",
		"shall i",
		"say so and i",
		"se quiser",
		"se você quiser",
		"se quiseres",
		"quando quiser",
		"quando você quiser",
		"quando você mandar",
		"só me avisar",
		"só me dizer",
		"só dizer",
		"só pedir",
		"é só dizer",
		"diga sim",
		"me avise",
		"você decide",
		"fico no aguardo",
		"se permitir",
		"se eu puder",
		"posso eu",
		"quer que eu",
		"no seu tempo",
		"ready when you are",
		"sag(?: einfach)? bescheid",
		"sag mir bescheid",
		"gib mir bescheid",
		"lass es mich wissen",
		"wenn du (?:möchtest|willst)",
		"soll ich",
		"willst du, dass ich",
		"überlasse ich dir",
		"ganz wie du (?:möchtest|willst)",
		"auf dein wort",
		"sag nur",
	].join("|"),
	"gi",
);

// Action starters, including the English questions that offer one concrete step, the German verb forms and the verbs
// the agent writes without a modal. A second bare verb after and/ou/und is a second action, not decoration.
const ACTION =
	/(?:i(?:['’]ll| will| can| could| would)|let me|tell me to|shall i|do you want me to|would you like me to|want me to|vou|posso|faço|faria|deixo|leio|abro|escrevo|rode|trago|monto|preparo|instalo|configuro|checo|fecho|reviso|rodo|instalar|soll ich|(?<![\p{L}])(?:starte|öffne|schreibe|prüfe|teste|setze|sende|baue|installiere|aktualisiere|committe|pushe|erledige|übernehme|korrigiere|repariere|behebe|fixe)(?![\p{L}]))(?!\w)/giu;
const BARE_ACTION =
	/\b(?:and|ou|und)\s+(?:i\s+)?(?:fix|install|restore|open|close|resend|restart|post|take|do|stop|trigger|send|read|write|run|check|review|port|flip|delete|create|update|merge|push|commit|assino|espero|starte|öffne|schreibe|prüfe|setze|sende|baue|installiere|aktualisiere|committe|pushe|erledige)\b/gi;
const NO_ACTION =
	/\b(?:i(?:['’]ll| will| can| could| would)\s+(?:not|never)|(?:won['’]t|can['’]t|couldn['’]t|wouldn['’]t|shouldn['’]t))\b|\b(?:não|never)\s+(?:vou|posso|faço)\b|\b(?:werde|würde|kann)\s+(?:ich\s+)?(?:nicht|nie)\b|\bnicht\s+(?:jetzt|so)\b/i;
const OPTIONS = /\?[\s\S]*\bor\b|\bor\b[\s\S]*\?/i;
const PT_OPTIONS = /\bou\b|\boder\b/i;
const GENERIC_OFFER = /\b(?:anything else|if you need anything)\b|\b(?:sonst noch etwas|noch etwas)\b/i;
const IDIOM_CALL = /\bwas\s+(?:a\s+)?your call\b/i;
const SELF_SUFFICIENT =
	/\b(?:just say (?:yes|so|yes or no)|your call|ready when you are|at your word|say the word|sag(?: einfach)? bescheid|auf dein wort)\b/i;
const LIST = /(?:^|\n)\s*(?:[-*•]|\d+[.)])\s/;
const MARKUP = /(?:^|\n)\s*(?:#{1,6}\s|\||>|\d+\.\s|[-*•]\s)|```/;

/** The one proposal paragraph in a finished reply, when it offers a single action in words. */
export function oneActionProposal(reply: string): { paragraph: string } | undefined {
	const blocks = reply
		.split(/\n\s*\n/)
		.map((block) => block.trim())
		.filter(Boolean);
	const proposals = blocks.filter((block) => {
		if (block.length > 400 || MARKUP.test(block) || LIST.test(block) || NO_ACTION.test(block)) return false;
		if (OPTIONS.test(block) || GENERIC_OFFER.test(block) || IDIOM_CALL.test(block)) return false;
		const flat = block.replace(/\s+/g, " ");
		const invitations = [...flat.matchAll(INVITATION)];
		if (invitations.length !== 1) return false;
		if (PT_OPTIONS.test(flat.slice(invitations[0]!.index ?? 0))) return false;
		const actions = [...flat.matchAll(ACTION)];
		const count = actions.length + [...flat.matchAll(BARE_ACTION)].length;
		if (count > 1 || (count === 0 && !SELF_SUFFICIENT.test(flat))) return false;
		// An action written before the invitation is a status with a wish, not a proposal to approve.
		return !actions.length || (invitations[0]!.index ?? 0) <= (actions[0]!.index ?? 0);
	});
	return proposals.length === 1 ? { paragraph: proposals[0]! } : undefined;
}

/** What the Proceed click sends the agent: the approval, with the proposal paragraph as the task. */
export function proceedPrompt(proposal: string): string {
	return (
		"The person approved the proposal below and asked you to go ahead. Carry out only this action and bring back " +
		`the result.\n\n${proposal}`
	);
}

/** What the Propose alternative click sends the agent: decline this proposal and offer a different solution. */
export function alternativePrompt(proposal: string): string {
	return (
		"The person did not accept the proposal below and asked for a different solution to the same problem. Do not " +
		"carry out that proposal. Propose one different solution and end your reply with exactly one next action offered " +
		`in words, so the person can approve it.\n\n${proposal}`
	);
}
