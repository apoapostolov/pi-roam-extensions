// The texts people read: the todo pill and its panel, and the tools' lines.

import { todoPlugin } from "./plugin.ts";

export const messages = todoPlugin.messages({
	en: {
		kindTitle: "Todo",
		// The tools kind's Settings page.
		toolsNote:
			"Todo gives the agents a task list for each session: six tools, the todo pill above the chat and the panel its " +
			"hover opens. A place may override these switches for the places below it.",
		toolsHidden: "Todo is off here: agents here and below get no todo tools.",
		settingsHeadTools: "Tools",
		createSwitch: "Create tasks",
		createSwitchLine: "Add one task or a batch of independent tasks to the session's list.",
		updateSwitch: "Update tasks",
		updateSwitchLine: "Change a task's status, fields or dependencies; invalid transitions and cycles are refused.",
		listSwitch: "List tasks",
		listSwitchLine: "Read the session's tasks in id order, with optional status and deleted-task filters.",
		getSwitch: "Read a task",
		getSwitchLine: "Read one task with what it waits on and the tasks that wait on it.",
		deleteSwitch: "Delete a task",
		deleteSwitchLine: "Keep a task as a hidden tombstone so historic blockedBy references still resolve.",
		clearSwitch: "Clear the list",
		clearSwitchLine: "Empty the session's list; ids start again at 1.",
		panelTitle: "Todos",
		heading: (done: number, total: number) => `Todos (${done}/${total})`,
		empty: "No todos yet. Ask the agent to add some.",
		loading: "Loading…",
		unavailable: "The todo list isn't available here.",
		failed: "Could not load the todo list.",
		summary: (done: number, total: number) => `${done}/${total}`,
		chipLabel: (done: number, total: number, now: string) =>
			`Todos: ${done} of ${total} done${now === "" ? "" : `, now ${now}`}. Opens the todo list.`,
		statusPending: "Pending",
		statusInProgress: "In progress",
		statusCompleted: "Completed",
		statusDeleted: "Deleted",
		blockedBy: (ids: string) => `Blocked by ${ids}`,
		owner: (name: string) => `For ${name}`,
		priorityMark: (subject: string) => `Mark “${subject}” as important`,
		priorityUnmark: (subject: string) => `Remove the important mark from “${subject}”`,
		priorityMessage: (id: number, subject: string) =>
			`Priority: todo #${id} “${subject}” is marked important. Complete it as quickly as possible, before ` +
			"following the rest of the list's order.",
		// The tools' lines in a run.
		creating: "Adding todos",
		created: "Added todos",
		taskCount: (count: number) => `${count} ${count === 1 ? "task" : "tasks"}`,
		updating: "Updating a todo",
		updated: "Updated a todo",
		listing: "Listing todos",
		listed: "Listed todos",
		reading: "Reading a todo",
		read: "Read a todo",
		deleting: "Deleting a todo",
		deleted: "Deleted a todo",
		clearing: "Clearing todos",
		cleared: "Cleared todos",
	},
	de: {
		kindTitle: "Aufgaben",
		toolsNote:
			"Todo gibt den Agenten eine Aufgabenliste je Sitzung: sechs Werkzeuge, die Aufgaben-Pille über dem Chat und das " +
			"Panel, das beim Überfahren aufgeht. Ein Ort kann diese Schalter für die Orte darunter überschreiben.",
		toolsHidden: "Todo ist hier aus: Agenten hier und darunter bekommen keine Todo-Werkzeuge.",
		settingsHeadTools: "Werkzeuge",
		createSwitch: "Aufgaben anlegen",
		createSwitchLine: "Eine Aufgabe oder mehrere unabhängige Aufgaben zur Liste der Sitzung hinzufügen.",
		updateSwitch: "Aufgaben aktualisieren",
		updateSwitchLine:
			"Status, Felder oder Abhängigkeiten einer Aufgabe ändern; ungültige Übergänge und Zyklen werden abgelehnt.",
		listSwitch: "Aufgaben auflisten",
		listSwitchLine:
			"Die Aufgaben der Sitzung nach ID lesen, wahlweise nach Status und gelöschten Aufgaben gefiltert.",
		getSwitch: "Aufgabe lesen",
		getSwitchLine: "Eine Aufgabe mit ihren Abhängigkeiten und den Aufgaben, die auf sie warten, lesen.",
		deleteSwitch: "Aufgabe löschen",
		deleteSwitchLine:
			"Eine Aufgabe als versteckten Grabstein behalten, damit ältere blockedBy-Verweise gültig bleiben.",
		clearSwitch: "Liste leeren",
		clearSwitchLine: "Die Liste der Sitzung leeren; IDs beginnen wieder bei 1.",
		panelTitle: "Aufgaben",
		heading: (done: number, total: number) => `Aufgaben (${done}/${total})`,
		empty: "Noch keine Aufgaben. Bitte den Agenten, welche anzulegen.",
		loading: "Lädt …",
		unavailable: "Die Aufgabenliste ist hier nicht verfügbar.",
		failed: "Die Aufgabenliste konnte nicht geladen werden.",
		summary: (done: number, total: number) => `${done}/${total}`,
		chipLabel: (done: number, total: number, now: string) =>
			`Aufgaben: ${done} von ${total} erledigt${now === "" ? "" : `, jetzt ${now}`}. Öffnet die Aufgabenliste.`,
		statusPending: "Offen",
		statusInProgress: "In Arbeit",
		statusCompleted: "Erledigt",
		statusDeleted: "Gelöscht",
		blockedBy: (ids: string) => `Wartet auf ${ids}`,
		owner: (name: string) => `Für ${name}`,
		priorityMark: (subject: string) => `„${subject}“ als wichtig markieren`,
		priorityUnmark: (subject: string) => `Wichtig-Markierung von „${subject}“ entfernen`,
		priorityMessage: (id: number, subject: string) =>
			`Priorität: Aufgabe #${id} „${subject}“ ist als wichtig markiert. Erledige sie so schnell wie möglich, ` +
			"bevor du der übrigen Reihenfolge der Liste folgst.",
		creating: "Fügt Aufgaben hinzu",
		created: "Aufgaben hinzugefügt",
		taskCount: (count: number) => `${count} ${count === 1 ? "Aufgabe" : "Aufgaben"}`,
		updating: "Aktualisiert eine Aufgabe",
		updated: "Aufgabe aktualisiert",
		listing: "Listet Aufgaben",
		listed: "Aufgaben aufgelistet",
		reading: "Liest eine Aufgabe",
		read: "Aufgabe gelesen",
		deleting: "Löscht eine Aufgabe",
		deleted: "Aufgabe gelöscht",
		clearing: "Leert die Aufgabenliste",
		cleared: "Aufgabenliste geleert",
	},
});
