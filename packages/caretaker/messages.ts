// The texts people read: the Caretaker Settings part, its ticks and the rail's Sessions heading.

import { caretakerPlugin } from "./plugin.ts";

export const messages = caretakerPlugin.messages({
	en: {
		kindTitle: "Caretaker",
		tickRead: "Read",
		tickEdit: "Edit",
		settingsNote:
			"Caretaker's small polishes for Pi Roam. Archived sessions older than the chosen age are deleted for good while automatic cleanup is on and Pi's page is open.",
		cleanupLabel: "Automatically Clean Archived Threads",
		cleanupDescription: "Delete archived sessions older than the chosen age. A deleted session cannot be restored.",
		daysLabel: "Delete archived sessions older than",
		daysDescription: "Archived sessions older than this are deleted for good.",
		days: (days: number) => `${days} days`,
		sendKeysLabel: "Enter and Option+Enter",
		sendKeysDescription:
			"Which key steers a working agent (the message reaches it at its next step) and which queues it until its run ends. Option+Enter is Alt+Enter on other keyboards; Cmd/Ctrl+Enter is chat mode's key and stays as it is. Pi Roam's Send menu keeps its own key hints.",
		sendKeysDefault: "Enter steers · Option+Enter queues (default)",
		sendKeysSwapped: "Enter queues · Option+Enter steers",
		sessions: "Sessions",
		new: "New",
	},
	de: {
		kindTitle: "Caretaker",
		tickRead: "Lesen",
		tickEdit: "Bearbeiten",
		settingsNote:
			"Die kleinen Verbesserungen von Caretaker für Pi Roam. Archivierte Sitzungen, die älter sind als das gewählte Alter, werden endgültig gelöscht, solange die automatische Bereinigung an ist und die Seite von Pi geöffnet ist.",
		cleanupLabel: "Archivierte Threads automatisch bereinigen",
		cleanupDescription:
			"Archivierte Sitzungen löschen, die älter sind als das gewählte Alter. Eine gelöschte Sitzung lässt sich nicht wiederherstellen.",
		daysLabel: "Archivierte Sitzungen löschen, die älter sind als",
		daysDescription: "Archivierte Sitzungen, die älter sind, werden endgültig gelöscht.",
		days: (days: number) => `${days} Tage`,
		sendKeysLabel: "Enter und Option+Enter",
		sendKeysDescription:
			"Welche Taste einen arbeitenden Agenten steuert (die Nachricht erreicht ihn an seinem nächsten Schritt) und welche sie bis zum Ende seines Laufs in die Warteschlange stellt. Option+Enter ist auf anderen Tastaturen Alt+Enter; Cmd/Ctrl+Enter ist die Taste des Chat-Modus und bleibt, wie sie ist. Pi Roams Senden-Menü behält seine eigenen Tastenhinweise.",
		sendKeysDefault: "Enter steuert · Option+Enter stellt in die Warteschlange (Standard)",
		sendKeysSwapped: "Enter stellt in die Warteschlange · Option+Enter steuert",
		sessions: "Sitzungen",
		new: "Neu",
	},
});
