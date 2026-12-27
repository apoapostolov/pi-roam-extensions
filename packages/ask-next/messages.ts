// The plugin's texts people read: the tools kind, the questions and next-steps cards and their controls.

import { askNextPlugin } from "./plugin.ts";

export const messages = askNextPlugin.messages({
	en: {
		kindTitle: "Ask & Next Steps",
		// The tools kind's Settings page.
		toolsNote:
			"Ask and Next Steps give the agents two tools in the conversation: questions or a handoff in a card, and " +
			"next-step options under a reply. A place may override these settings for the places below it.",
		toolsHidden: "Ask & Next Steps is off here: agents here and below get neither tool.",
		settingsHeadTools: "Tools",
		askSwitch: "Ask",
		askSwitchLine: "Questions with choices, own words, comments, rephrase, and handoffs for manual steps.",
		stepsSwitch: "Next steps",
		stepsSwitchLine: "Selectable options under a reply, sent back as the next message.",
		settingsHeadSteps: "Next steps",
		settingRecommended: "Recommended options",
		settingRecommendedLine:
			"Show the Recommended pill on options the agent marks recommended and start them picked. Off leaves every " +
			"option unmarked and nothing picked.",
		settingRisky: "Mark risky options",
		settingRiskyLine: "Show a Risky pill on options that could damage files, a build or money. Off hides the mark.",
		settingProceed: "Proceed button",
		settingProceedLine:
			'Show a one-click Proceed button under a finished reply that offers a single action in words ("say the word ' +
			"and I'll…\"): a click sends the approval and asks the agent to carry out that action.",
		settingsHeadAsk: "Ask",
		settingAskOther: "Own answers on choice questions",
		settingAskOtherLine:
			"Let people answer a question with choices in their own words, under the choices. Off: choice questions are " +
			"answered from the list only.",
		settingAskComments: "Comments on questions",
		settingAskCommentsLine: "Let people add an optional comment to each question.",
		settingAskRephrase: "Ask to rephrase",
		settingAskRephraseLine: "Let people ask the agent to put a choice question another way.",
		// The questions card.
		askLabel: "Ask",
		askQuestionsCount: (count: number) => `${count} ${count === 1 ? "question" : "questions"}`,
		askQuestion: (number: number) => `Question ${number}`,
		askReview: "Review",
		askAnswered: "answered",
		askYourOwn: "Other…",
		askOtherLabel: (title: string) => `Your own answer for ${title}`,
		askRephrase: "Rephrase",
		askComment: "Comment (optional)",
		askCommentLabel: (title: string) => `Comment on ${title}`,
		askUnanswered: "Unanswered",
		askNoSelection: "No selection",
		askRephraseLine: "Rephrase the question.",
		askYourOwnShort: "Other:",
		askCommentShort: "Comment",
		askReviewTitle: "Your answers",
		askReviewHint: "Select a question to change its answer.",
		askUnansweredHint: "Answer or leave a comment for every question first.",
		askSubmit: "Send answers",
		askNotNow: "Not now",
		askFailed: "The answers weren't sent. Try again.",
		// The handoff card.
		askHandoffTitle: "Human action needed",
		askHandoffBody: "The agent is waiting for you to do this yourself.",
		askNote: "Add a note (optional)",
		askNoteLabel: "Note",
		askDone: "Mark done",
		askUnable: "Unable to complete",
		// The ask tool's line in the transcript.
		askAsking: "Asking",
		askAsked: "Asked",
		askHandoffAsking: "Waiting for a person",
		askHandoffAsked: "Asked a person to do it",
		// The next-steps card and tool.
		stepsLabel: "Next steps",
		stepsRecommended: "Recommended",
		stepsRisky: "Risky",
		stepsOther: "Something else…",
		stepsOtherLabel: "Something else",
		stepsSend: "Send",
		stepsSendCount: (count: number) => `Send ${count}`,
		stepsConfirm: "Confirm",
		stepsExplain: "Explain options",
		stepsNotNow: "Not now",
		stepsYourChoice: "Your choice",
		stepsHint: "Press 1–9 to toggle an option and Enter to send.",
		stepsFailed: "The choice wasn't sent. Try again.",
		stepsOptionLabel: (label: string, recommended: boolean, risky: boolean) =>
			`${label}${recommended ? " (recommended)" : ""}${risky ? " (risky)" : ""}`,
		stepsOffering: "Offering next steps",
		stepsOffered: "Offered next steps",
		// The Proceed button under a reply that offers one action in words.
		proceed: "Proceed",
		proceedAria: "Approve the proposed next step",
		proceedApproved: "Approved",
	},
	de: {
		kindTitle: "Fragen & nächste Schritte",
		toolsNote:
			"Fragen & nächste Schritte geben den Agenten zwei Werkzeuge im Gespräch: Fragen oder eine Übergabe in " +
			"einer Karte und nächste Schritte unter einer Antwort. Ein Ort kann diese Einstellungen für sich überschreiben.",
		toolsHidden:
			"Fragen & nächste Schritte ist hier aus: Agenten hier und darunter bekommen keines der beiden Werkzeuge.",
		settingsHeadTools: "Werkzeuge",
		askSwitch: "Fragen",
		askSwitchLine:
			"Fragen mit Auswahl, eigenen Worten, Kommentaren, Neu formulieren und Übergaben für manuelle Schritte.",
		stepsSwitch: "Nächste Schritte",
		stepsSwitchLine: "Wählbare Optionen unter einer Antwort, als nächste Nachricht zurückgesendet.",
		settingsHeadSteps: "Nächste Schritte",
		settingRecommended: "Empfohlene Optionen",
		settingRecommendedLine:
			"Zeigt die Marke „Empfohlen“ an vom Agenten empfohlenen Optionen und wählt sie vor. Aus lässt jede Option " +
			"ohne Marke und nichts vorgewählt.",
		settingRisky: "Riskante Optionen markieren",
		settingRiskyLine:
			"Zeigt die Marke „Riskant“ an Optionen, die Dateien, ein Build oder Geld gefährden könnten. Aus verbirgt die Marke.",
		settingProceed: "Fortfahren-Schaltfläche",
		settingProceedLine:
			"Zeigt eine Ein-Klick-Schaltfläche „Fortfahren“ unter einer fertigen Antwort, die eine einzelne Aktion in " +
			"Worten anbietet („Sag Bescheid und ich …“): Ein Klick sendet die Zustimmung und bittet den Agenten, die " +
			"Aktion auszuführen.",
		settingsHeadAsk: "Fragen",
		settingAskOther: "Eigene Antworten bei Auswahlfragen",
		settingAskOtherLine:
			"Lässt Fragen mit Auswahl in eigenen Worten unter der Auswahl beantworten. Aus: Auswahlfragen werden nur aus " +
			"der Liste beantwortet.",
		settingAskComments: "Kommentare zu Fragen",
		settingAskCommentsLine: "Lässt zu jeder Frage einen optionalen Kommentar zu.",
		settingAskRephrase: "Neu formulieren anbieten",
		settingAskRephraseLine: "Lässt den Agenten bitten, eine Auswahlfrage anders zu stellen.",
		askLabel: "Fragen",
		askQuestionsCount: (count: number) => `${count} ${count === 1 ? "Frage" : "Fragen"}`,
		askQuestion: (number: number) => `Frage ${number}`,
		askReview: "Übersicht",
		askAnswered: "beantwortet",
		askYourOwn: "Andere Antwort …",
		askOtherLabel: (title: string) => `Eigene Antwort auf ${title}`,
		askRephrase: "Neu formulieren",
		askComment: "Kommentar (optional)",
		askCommentLabel: (title: string) => `Kommentar zu ${title}`,
		askUnanswered: "Unbeantwortet",
		askNoSelection: "Keine Auswahl",
		askRephraseLine: "Formuliere die Frage neu.",
		askYourOwnShort: "Andere:",
		askCommentShort: "Kommentar",
		askReviewTitle: "Deine Antworten",
		askReviewHint: "Wähle eine Frage, um ihre Antwort zu ändern.",
		askUnansweredHint: "Beantworte zuerst jede Frage oder hinterlasse einen Kommentar.",
		askSubmit: "Antworten senden",
		askNotNow: "Nicht jetzt",
		askFailed: "Die Antworten wurden nicht gesendet. Versuch es noch einmal.",
		askHandoffTitle: "Menschliche Handlung nötig",
		askHandoffBody: "Der Agent wartet darauf, dass du das selbst erledigst.",
		askNote: "Notiz hinzufügen (optional)",
		askNoteLabel: "Notiz",
		askDone: "Als erledigt markieren",
		askUnable: "Nicht machbar",
		askAsking: "Fragt",
		askAsked: "Gefragt",
		askHandoffAsking: "Wartet auf eine Person",
		askHandoffAsked: "Um eine Handlung gebeten",
		stepsLabel: "Nächste Schritte",
		stepsRecommended: "Empfohlen",
		stepsRisky: "Riskant",
		stepsOther: "Etwas anderes …",
		stepsOtherLabel: "Etwas anderes",
		stepsSend: "Senden",
		stepsSendCount: (count: number) => `Senden (${count})`,
		stepsConfirm: "Bestätigen",
		stepsExplain: "Optionen erklären",
		stepsNotNow: "Nicht jetzt",
		stepsYourChoice: "Deine Wahl",
		stepsHint: "Tasten 1–9 wählen eine Option, Enter sendet.",
		stepsFailed: "Die Wahl wurde nicht gesendet. Versuch es noch einmal.",
		stepsOptionLabel: (label: string, recommended: boolean, risky: boolean) =>
			`${label}${recommended ? " (empfohlen)" : ""}${risky ? " (riskant)" : ""}`,
		stepsOffering: "Nächste Schritte anbieten",
		stepsOffered: "Nächste Schritte angeboten",
		proceed: "Fortfahren",
		proceedAria: "Den vorgeschlagenen nächsten Schritt genehmigen",
		proceedApproved: "Genehmigt",
	},
});
