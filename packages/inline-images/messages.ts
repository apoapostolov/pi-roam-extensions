// The plugin's texts people read: a picture's name aloud, and the full-screen viewer's controls.

import { inlineImagesPlugin } from "./plugin.ts";

export const messages = inlineImagesPlugin.messages({
	en: {
		attachAnnotated: "Attach annotated PNG to draft",
		attachCropUnavailable: "Crop download only. Clear the area selection to attach the full image and annotations.",
		attachUnavailable: "This conversation can’t attach files. Download the PNG instead.",
		attachTooLarge: "PNG exceeds the 20 MiB agent image limit. Download it instead.",
		attachFailed:
			"Couldn’t confirm both files were attached. Check and remove any partial attachments from the draft before retrying.",
		sidecarTooLarge: "Annotation JSON exceeds 50 KiB. Remove marks or download the PNG instead.",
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
		attachCropUnavailable:
			"Der Ausschnitt kann nur heruntergeladen werden. Hebe die Bereichsauswahl auf, um das ganze Bild und die Annotationen anzuhängen.",
		attachUnavailable: "Diese Unterhaltung kann keine Dateien anhängen. Lade stattdessen das PNG herunter.",
		attachTooLarge: "Das PNG überschreitet das Bildlimit von 20 MiB für den Agenten. Lade es stattdessen herunter.",
		attachFailed:
			"Das Anhängen beider Dateien konnte nicht bestätigt werden. Prüfe den Entwurf und entferne teilweise Anhänge vor einem erneuten Versuch.",
		sidecarTooLarge: "Die Annotations-JSON überschreitet 50 KiB. Entferne Markierungen oder lade das PNG herunter.",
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
