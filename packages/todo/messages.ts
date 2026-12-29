// The texts people read: the todo pill and its panel, and the tools' lines.

import { todoPlugin } from "./plugin.ts";

export const messages = todoPlugin.messages({
	en: {
		kindTitle: "Todo",
		toolsTitle: "Todo tools",
		tickRead: "Read",
		tickEdit: "Edit",
		settingsNote: "General settings for Todo.",
		settingsHeadGeneral: "General",
		commandsTitle: "Todo command",
		todoCommandHint: "Build the todo list of the non-completed planned parts from this session's context",
		todoClearHint: "Clear completed tasks from this session's todo list",
		todoRemoveHint: "Remove all tasks (completed and incomplete) from this session's todo list",
		rowActionsLabel: "Row actions",
		rowActionsDescription:
			"Show the steer (important) and status icon columns — start, complete, cancel and reopen — on each task row; on by default.",
		markdownLabel: "Markdown",
		markdownDescription:
			"Keep a checkbox TODO.md in the session's working folder in step with this todo list, for handing the work to another session or harness.",
		projectManagementLabel: "Project Management",
		projectManagementDescription:
			"Let the AI tag tasks and set story-point tag weights (for example epic ×5) that drive the weighted progress bar; off by default.",
		// The tools kind's Settings page.
		toolsNote:
			"Todo gives the agents a task list for each conversation: the session's list in the main conversation and a " +
			"list of its own for each subagent, ten tools, the todo pill above the chat and the panel its hover opens. A " +
			"place may override these switches for the places below it.",
		toolsHidden: "Todo is off here: agents here and below get no todo tools.",
		settingsHeadTools: "Tools",
		createSwitch: "Create tasks",
		createSwitchLine:
			"Add one task or a batch of independent tasks to the conversation's list (the session's in the main conversation).",
		updateSwitch: "Update tasks",
		updateSwitchLine: "Change a task's status, fields or dependencies; invalid transitions and cycles are refused.",
		reorderSwitch: "Reorder tasks",
		reorderSwitchLine: "Set the order of every non-deleted task atomically in tree pre-order.",
		listSwitch: "List tasks",
		listSwitchLine: "Read the conversation's tasks in tree pre-order, with optional status and deleted-task filters.",
		nextSwitch: "Read next task",
		nextSwitchLine:
			"Read the first unblocked task, important first then tree pre-order; cancelled and deleted are skipped.",
		getSwitch: "Read a task",
		getSwitchLine: "Read one task with what it waits on and the tasks that wait on it.",
		bulkSwitch: "Bulk edit tasks",
		bulkSwitchLine:
			"Change status, reason, importance or delete a subtree, or move several tasks atomically under a parent.",
		cleanupSwitch: "Clear completed tasks",
		cleanupSwitchLine:
			"Remove completed tasks (or cancelled/deleted ones), reparenting surviving children, so long sessions stay small.",
		deleteSwitch: "Delete a task",
		deleteSwitchLine:
			"Keep a task and its subtree as hidden tombstones so historic blockedBy references still resolve.",
		clearSwitch: "Clear the list",
		clearSwitchLine: "Empty the conversation's list; ids start again at 1.",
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
		statusCancelled: "Cancelled",
		statusDeleted: "Deleted",
		blockedBy: (ids: string) => `Blocked by ${ids}`,
		owner: (name: string) => `For ${name}`,
		cancelReason: (reason: string) => `Reason: ${reason}`,
		priorityMark: (subject: string) => `Mark “${subject}” as important`,
		priorityUnmark: (subject: string) => `Remove the important mark from “${subject}”`,
		priorityMessage: (id: number, subject: string) =>
			`Priority: todo #${id} “${subject}” is marked important. Complete it as quickly as possible, before ` +
			"following the rest of the list's order.",
		startTask: (subject: string) => `Start “${subject}”`,
		completeTask: (subject: string) => `Complete “${subject}”`,
		cancelTask: (subject: string) => `Cancel “${subject}”`,
		reopenTask: (subject: string) => `Reopen “${subject}”`,
		cleanupCompleted: (count: number) => `Clear ${count} completed`,
		progressLabel: (percent: number) => `Progress: ${percent}%`,
		subtaskCount: (done: number, total: number) => `${done}/${total}`,
		subtaskProgress: (done: number, total: number, percent: number) =>
			`Subtasks: ${done} of ${total} done, ${percent}%`,
		subtaskProgressPoints: (done: number, total: number, percent: number) =>
			`Subtask story points: ${done} of ${total} done, ${percent}%`,
		// The tools' lines in a run.
		creating: "Adding todos",
		created: "Added todos",
		taskCount: (count: number) => `${count} ${count === 1 ? "task" : "tasks"}`,
		updating: "Updating a todo",
		updated: "Updated a todo",
		reordering: "Reordering todos",
		reordered: "Reordered todos",
		listing: "Listing todos",
		listed: "Listed todos",
		readingNext: "Reading the next todo",
		readNext: "Read the next todo",
		reading: "Reading a todo",
		read: "Read a todo",
		bulkUpdating: "Updating todos in bulk",
		bulkUpdated: "Updated todos in bulk",
		cleaningUp: "Cleaning up todos",
		cleanedUp: "Cleaned up todos",
		deleting: "Deleting a todo",
		deleted: "Deleted a todo",
		clearing: "Clearing todos",
		cleared: "Cleared todos",
	},
	de: {
		kindTitle: "Aufgaben",
		toolsTitle: "Aufgaben-Werkzeuge",
		tickRead: "Lesen",
		tickEdit: "Bearbeiten",
		settingsNote: "Allgemeine Einstellungen für Aufgaben.",
		settingsHeadGeneral: "Allgemein",
		commandsTitle: "Todo-Befehl",
		todoCommandHint:
			"Die Aufgabenliste der noch nicht erledigten geplanten Teile aus dem Kontext dieser Sitzung erstellen",
		todoClearHint: "Erledigte Aufgaben aus der Aufgabenliste dieser Sitzung entfernen",
		todoRemoveHint: "Alle Aufgaben (erledigte und offene) aus der Aufgabenliste dieser Sitzung entfernen",
		rowActionsLabel: "Zeilenaktionen",
		rowActionsDescription:
			"Die Spalten für Steuern (wichtig) und Status — starten, erledigen, abbrechen und wieder öffnen — an jeder Aufgabenzeile zeigen; standardmäßig an.",
		markdownLabel: "Markdown",
		markdownDescription:
			"Eine TODO.md mit Kästchen im Arbeitsordner der Sitzung mit dieser Aufgabenliste abgleichen, um die Arbeit an eine andere Sitzung oder ein anderes Werkzeug zu übergeben.",
		projectManagementLabel: "Projektverwaltung",
		projectManagementDescription:
			"Die KI darf Aufgaben mit Schlagworten und Story-Point-Gewichten (z. B. epic ×5) versehen, die den gewichteten Fortschrittsbalken steuern; standardmäßig aus.",
		toolsNote:
			"Todo gibt den Agenten eine Aufgabenliste je Gespräch: die Liste der Sitzung im Hauptgespräch und eine eigene " +
			"Liste für jeden Subagenten, zehn Werkzeuge, die Aufgaben-Pille über dem Chat und das Panel, das beim " +
			"Überfahren aufgeht. Ein Ort kann diese Schalter für die Orte darunter überschreiben.",
		toolsHidden: "Todo ist hier aus: Agenten hier und darunter bekommen keine Todo-Werkzeuge.",
		settingsHeadTools: "Werkzeuge",
		createSwitch: "Aufgaben anlegen",
		createSwitchLine:
			"Eine Aufgabe oder mehrere unabhängige Aufgaben zur Liste des Gesprächs hinzufügen (im Hauptgespräch die der Sitzung).",
		updateSwitch: "Aufgaben aktualisieren",
		updateSwitchLine:
			"Status, Felder oder Abhängigkeiten einer Aufgabe ändern; ungültige Übergänge und Zyklen werden abgelehnt.",
		reorderSwitch: "Aufgaben umsortieren",
		reorderSwitchLine: "Die Reihenfolge aller nicht gelöschten Aufgaben atomar in Baum-Vorordnung setzen.",
		listSwitch: "Aufgaben auflisten",
		listSwitchLine:
			"Die Aufgaben des Gesprächs in Baum-Vorordnung lesen, wahlweise nach Status und gelöschten Aufgaben gefiltert.",
		nextSwitch: "Nächste Aufgabe lesen",
		nextSwitchLine:
			"Die erste freie Aufgabe lesen, Wichtiges zuerst, dann Baum-Vorordnung; Abgebrochenes und Gelöschtes wird übersprungen.",
		getSwitch: "Aufgabe lesen",
		getSwitchLine: "Eine Aufgabe mit ihren Abhängigkeiten und den Aufgaben, die auf sie warten, lesen.",
		bulkSwitch: "Aufgaben gebündelt ändern",
		bulkSwitchLine:
			"Status, Grund, Wichtigkeit oder einen Teilbaum löschen ändern oder mehrere Aufgaben atomar unter einen Elternteil verschieben.",
		cleanupSwitch: "Erledigte Aufgaben entfernen",
		cleanupSwitchLine:
			"Erledigte Aufgaben (oder abgebrochene/gelöschte) entfernen und überlebende Kinder umhängen, damit lange Sitzungen klein bleiben.",
		deleteSwitch: "Aufgabe löschen",
		deleteSwitchLine:
			"Eine Aufgabe mit ihrem Teilbaum als versteckte Grabsteine behalten, damit ältere blockedBy-Verweise gültig bleiben.",
		clearSwitch: "Liste leeren",
		clearSwitchLine: "Die Liste des Gesprächs leeren; IDs beginnen wieder bei 1.",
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
		statusCancelled: "Abgebrochen",
		statusDeleted: "Gelöscht",
		blockedBy: (ids: string) => `Wartet auf ${ids}`,
		owner: (name: string) => `Für ${name}`,
		cancelReason: (reason: string) => `Grund: ${reason}`,
		priorityMark: (subject: string) => `„${subject}“ als wichtig markieren`,
		priorityUnmark: (subject: string) => `Wichtig-Markierung von „${subject}“ entfernen`,
		priorityMessage: (id: number, subject: string) =>
			`Priorität: Aufgabe #${id} „${subject}“ ist als wichtig markiert. Erledige sie so schnell wie möglich, ` +
			"bevor du der übrigen Reihenfolge der Liste folgst.",
		startTask: (subject: string) => `„${subject}“ starten`,
		completeTask: (subject: string) => `„${subject}“ erledigen`,
		cancelTask: (subject: string) => `„${subject}“ abbrechen`,
		reopenTask: (subject: string) => `„${subject}“ wieder öffnen`,
		cleanupCompleted: (count: number) => `${count} erledigte löschen`,
		progressLabel: (percent: number) => `Fortschritt: ${percent}%`,
		subtaskCount: (done: number, total: number) => `${done}/${total}`,
		subtaskProgress: (done: number, total: number, percent: number) =>
			`Unteraufgaben: ${done} von ${total} erledigt, ${percent}%`,
		subtaskProgressPoints: (done: number, total: number, percent: number) =>
			`Unteraufgaben-Story-Points: ${done} von ${total} erledigt, ${percent}%`,
		creating: "Fügt Aufgaben hinzu",
		created: "Aufgaben hinzugefügt",
		taskCount: (count: number) => `${count} ${count === 1 ? "Aufgabe" : "Aufgaben"}`,
		updating: "Aktualisiert eine Aufgabe",
		updated: "Aufgabe aktualisiert",
		reordering: "Sortiert Aufgaben um",
		reordered: "Aufgaben umsortiert",
		listing: "Listet Aufgaben",
		listed: "Aufgaben aufgelistet",
		readingNext: "Liest die nächste Aufgabe",
		readNext: "Nächste Aufgabe gelesen",
		reading: "Liest eine Aufgabe",
		read: "Aufgabe gelesen",
		bulkUpdating: "Aktualisiert Aufgaben gebündelt",
		bulkUpdated: "Aufgaben gebündelt aktualisiert",
		cleaningUp: "Bereinigt Aufgaben",
		cleanedUp: "Aufgaben bereinigt",
		deleting: "Löscht eine Aufgabe",
		deleted: "Aufgabe gelöscht",
		clearing: "Leert die Aufgabenliste",
		cleared: "Aufgabenliste geleert",
	},
});
