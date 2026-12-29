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
		sessions: "Sitzungen",
		new: "Neu",
	},
});
