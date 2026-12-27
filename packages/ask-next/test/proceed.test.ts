// The Proceed button's detector and prompt: a reply that offers one action in words gets one proposal paragraph;
// menus, lists, code and negated or two-action paragraphs stay alone; the approval prompt carries the paragraph.

import assert from "node:assert/strict";
import { it } from "node:test";
import { alternativePrompt, oneActionProposal, proceedPrompt } from "../proceed.ts";

const PROPOSALS: readonly (readonly [string, string])[] = [
	["say the word and I’ll get Wrench or the WSL side to install beautifulsoup4", "install beautifulsoup4"],
	["Want me to trigger that now?", "trigger that"],
	["your call on bef82566", "bef82566"],
	["Ready when you are", "Ready when you are"],
	["say so and I stop committing", "stop committing"],
	["just say yes or no", "just say yes or no"],
	["Next, at your word: I can take the first polish item", "first polish item"],
	["They’re still sitting there unstaged; say the word and I’ll restore all six, one branch each.", "restore all six"],
	["If you want, I can open the PR with the two commits we just made.", "open the PR"],
	["Se quiser, eu rodo a suíte e te mando o resultado.", "rodo a suíte"],
	["Só dizer que eu fecho os seis cards.", "fecho os seis cards"],
	["Quando você quiser, eu reviso o PR.", "reviso o PR"],
	["Wenn du willst, öffne ich die PR.", "öffne ich"],
	["Soll ich das jetzt starten?", "Soll ich"],
];

const NOT_PROPOSALS: readonly string[] = [
	"Instalei beautifulsoup4 e rodei os testes.",
	"Want me to trigger that now? Also, want me to reopen the PR?",
	"If you want, I can restore the six branches and I’ll also reopen the PR.",
	"Say the word and I’ll do the first item. At your word, I’ll do the second.",
	"Here are the branches:\n- one\n- two\nSay the word and I’ll restore them.",
	"```\nsay the word and I will run it\n```",
	"Você decide: assino a liberação ou espero mais uma noite.",
	"Your call on bef82566, but I will not change it.",
	"Whenever you are ready, I can open the PR.",
	"You have the word: I can open the PR.",
	"Wenn du willst, starte ich den Build und öffne die Seite.",
	"Wenn du willst, öffne ich die PR oder schließe sie.",
];

it("finds the one-action proposal in a finished reply", () => {
	for (const [reply, needle] of PROPOSALS) {
		const proposal = oneActionProposal(reply);
		assert.ok(proposal !== undefined, `proposal found in: ${reply}`);
		assert.ok(proposal.paragraph.includes(needle), `"${proposal.paragraph}" names ${needle}`);
	}
});

it("leaves replies without one action alone", () => {
	for (const reply of NOT_PROPOSALS) {
		assert.equal(oneActionProposal(reply), undefined, reply);
	}
});

it("does not use a paragraph when the same reply offers two actions", () => {
	assert.equal(
		oneActionProposal("Pronto. Se quiser, eu rodo a suíte.\n\nSó dizer que eu abro a PR também."),
		undefined,
	);
});

it("keeps the paragraph that carries the proposal, not the surrounding reply", () => {
	const reply =
		"Revisei os quatro commits e deixei a nota de lançamento pronta.\n\nSe quiser, eu abro a PR agora.\n\nO resto segue amanhã.";
	assert.equal(oneActionProposal(reply)?.paragraph, "Se quiser, eu abro a PR agora.");
});

it("sends the proposal with the approval as the task", () => {
	assert.equal(
		proceedPrompt("Say the word and I’ll restore all six."),
		"The person approved the proposal below and asked you to go ahead. Carry out only this action and bring back the result.\n\nSay the word and I’ll restore all six.",
	);
});

it("asks for a different solution when the person proposes an alternative", () => {
	assert.equal(
		alternativePrompt("Say the word and I’ll restore all six."),
		"The person did not accept the proposal below and asked for a different solution to the same problem. Do not carry out that proposal. Propose one different solution and end your reply with exactly one next action offered in words, so the person can approve it.\n\nSay the word and I’ll restore all six.",
	);
});
