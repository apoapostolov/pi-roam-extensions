// The texts people read: the Service Manager panel, its tools kind's Settings page, the tools' lines and the tool
// descriptions.

import { servicePlugin } from "./plugin.ts";

export const messages = servicePlugin.messages({
	en: {
		title: "Service Manager",
		kindTitle: "Service Manager tools",
		toolsNote:
			"Service Manager gives the agents tools for a project's .pi-service.json: registering the services detected in the " +
			"project (Vite, Next, Astro, SvelteKit, Nuxt, React, Vue, Angular, Remix, Gatsby, plain servers, Django and " +
			"workspace monorepos) and adding, changing or removing a service. A place may override these switches below it.",
		toolsHidden: "Service Manager is off here: agents here and below get no service tools.",
		settingsHeadTools: "Tools",
		registerSwitch: "Register services",
		registerSwitchLine: "Detect the project's web services and write or extend its .pi-service.json.",
		modifySwitch: "Modify a service",
		modifySwitchLine: "Add, change or remove one service in the project's .pi-service.json.",
		listSwitch: "List services",
		listSwitchLine: "Read the service file and what detection finds in the project.",
		// Tool lines in the transcript.
		registering: "Registering services",
		registered: "Registered services",
		modifying: "Modifying a service",
		modified: "Modified a service",
		listing: "Listing services",
		listed: "Listed services",
		// The panel.
		loading: "Loading…",
		nowhere: "This conversation has no folder to run a service from.",
		unavailable: "The service file isn't available here.",
		failedLoad: "Could not load the service file.",
		fileMissingTitle: "No service file in this project.",
		fileMissingBody:
			"A web service project keeps its commands in .pi-service.json at its root. Register the services found here, or " +
			"ask the agent to add one with the service tools.",
		register: "Register services",
		nothingFound:
			"No web service was found in this project. Ask the agent to add one with the service tools, or write " +
			".pi-service.json yourself.",
		fileInvalidTitle: "The service file isn't valid.",
		tickRead: "View the service's browser",
		viewTitle: "Browser",
		noServices: "The service file lists no services.",
		reload: "Reload the service file",
		start: "Start service",
		stop: "Stop service",
		restart: "Restart service",
		openTab: "Open in a new tab",
		chooseService: "Choose a service",
		serviceList: "Services",
		version: (version: number) => `Version ${version}`,
		statusStopped: "Stopped",
		statusStarting: "Starting",
		statusRunning: "Running",
		statusFailed: "Failed",
		starting: (name: string) => `Starting ${name}…`,
		stopped: "Stopped.",
		failed: "The service failed to start.",
		log: "Output",
		frameTitle: (name: string) => `${name} preview`,
		port: (port: number) => `Port ${port}`,
	},
	de: {
		title: "Service Manager",
		kindTitle: "Service-Manager-Werkzeuge",
		toolsNote:
			"Service Manager gibt den Agenten Werkzeuge für die .pi-service.json eines Projekts: die im Projekt gefundenen Dienste " +
			"eintragen (Vite, Next, Astro, SvelteKit, Nuxt, React, Vue, Angular, Remix, Gatsby, einfache Server, Django und " +
			"Workspace-Monorepos) und einen Dienst hinzufügen, ändern oder entfernen. Ein Ort kann diese Schalter darunter " +
			"überschreiben.",
		toolsHidden: "Service Manager ist hier aus: Agenten hier und darunter bekommen keine Dienst-Werkzeuge.",
		settingsHeadTools: "Werkzeuge",
		registerSwitch: "Dienste eintragen",
		registerSwitchLine: "Die Web-Dienste des Projekts finden und seine .pi-service.json schreiben oder erweitern.",
		modifySwitch: "Dienst ändern",
		modifySwitchLine: "Einen Dienst in der .pi-service.json des Projekts hinzufügen, ändern oder entfernen.",
		listSwitch: "Dienste auflisten",
		listSwitchLine: "Die Dienstdatei lesen und zeigen, was die Erkennung im Projekt findet.",
		registering: "Trägt Dienste ein",
		registered: "Dienste eingetragen",
		modifying: "Ändert einen Dienst",
		modified: "Dienst geändert",
		listing: "Listet Dienste",
		listed: "Dienste aufgelistet",
		loading: "Lädt …",
		nowhere: "Diese Unterhaltung hat keinen Ordner, um einen Dienst zu starten.",
		unavailable: "Die Dienstdatei ist hier nicht verfügbar.",
		failedLoad: "Die Dienstdatei konnte nicht geladen werden.",
		fileMissingTitle: "Keine Dienstdatei in diesem Projekt.",
		fileMissingBody:
			"Ein Web-Dienst-Projekt hält seine Befehle in der .pi-service.json in seinem Wurzelordner. Trage die hier " +
			"gefundenen Dienste ein oder bitte den Agenten, mit den Dienst-Werkzeugen einen hinzuzufügen.",
		register: "Dienste eintragen",
		nothingFound:
			"Kein Web-Dienst in diesem Projekt gefunden. Bitte den Agenten, mit den Dienst-Werkzeugen einen hinzuzufügen, " +
			"oder schreibe die .pi-service.json selbst.",
		fileInvalidTitle: "Die Dienstdatei ist ungültig.",
		tickRead: "Den Browser des Dienstes ansehen",
		viewTitle: "Browser",
		noServices: "Die Dienstdatei listet keine Dienste.",
		reload: "Dienstdatei neu laden",
		start: "Dienst starten",
		stop: "Dienst stoppen",
		restart: "Dienst neu starten",
		openTab: "In neuem Tab öffnen",
		chooseService: "Dienst wählen",
		serviceList: "Dienste",
		version: (version: number) => `Version ${version}`,
		statusStopped: "Gestoppt",
		statusStarting: "Startet",
		statusRunning: "Läuft",
		statusFailed: "Fehlgeschlagen",
		starting: (name: string) => `${name} startet …`,
		stopped: "Gestoppt.",
		failed: "Der Dienst konnte nicht starten.",
		log: "Ausgabe",
		frameTitle: (name: string) => `${name}-Vorschau`,
		port: (port: number) => `Port ${port}`,
	},
});
