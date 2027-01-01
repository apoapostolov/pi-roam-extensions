// The plugin's texts people read: a picture's name aloud, and the full-screen viewer's controls.

import { inlineImagesPlugin } from "./plugin.ts";

export const messages = inlineImagesPlugin.messages({
	en: {
		attachAnnotated: "Attach annotated PNG to draft",
		attachUnavailable: "This conversation can’t attach files. Download the PNG instead.",
		attachTooLarge: "PNG exceeds the 20 MiB agent image limit. Download it instead.",
		attachFailed:
			"Couldn’t confirm the image was attached. Check the draft before trying again, or download the PNG.",
		exportFailed: "Could not export the image.",
		place: "Conversation",
		show: (name: string) => `Show ${name} full screen`,
		position: (index: number, count: number) => `Image ${index} of ${count}`,
		count: (index: number, count: number) => `${index} of ${count}`,
		more: (count: number) => `Show ${count} more`,
		actions: "Image actions",
		download: "Download",
		downloadOriginal: "Download original",
		close: "Close",
		previous: "Previous image",
		next: "Next image",
	},
	de: {
		attachAnnotated: "Annotiertes PNG an Entwurf anhängen",
		attachUnavailable: "Diese Unterhaltung kann keine Dateien anhängen. Lade stattdessen das PNG herunter.",
		attachTooLarge: "Das PNG überschreitet das Bildlimit von 20 MiB für den Agenten. Lade es stattdessen herunter.",
		attachFailed:
			"Das Anhängen des Bildes konnte nicht bestätigt werden. Prüfe den Entwurf vor einem erneuten Versuch oder lade das PNG herunter.",
		exportFailed: "Das Bild konnte nicht exportiert werden.",
		place: "Unterhaltung",
		show: (name: string) => `${name} im Vollbild zeigen`,
		position: (index: number, count: number) => `Bild ${index} von ${count}`,
		count: (index: number, count: number) => `${index} von ${count}`,
		more: (count: number) => `${count} weitere zeigen`,
		actions: "Bildaktionen",
		download: "Herunterladen",
		downloadOriginal: "Original herunterladen",
		close: "Schließen",
		previous: "Vorheriges Bild",
		next: "Nächstes Bild",
	},
});
