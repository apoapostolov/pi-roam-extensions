// The texts people read: the drag badge, the what-if confirmation, the toasts and the modal's buttons.

import { dragToMovePlugin } from "./plugin.ts";

export const messages = dragToMovePlugin.messages({
	en: {
		moveTo: (name: string) => `Move to ${name}`,
		moveOut: "Move out of project",
		topLevel: "the top level",
		checkingMove: "Checking where it can go…",
		alreadyIn: (name: string) => `Already in ${name}`,
		alreadyRoot: "Already at the top level",
		cannotItself: "A session can't move into itself",
		cannotIntoSession: "A session can't hold another session",
		cannotDrop: "Can't drop here",
		notAllowed: "You can't move this session here",
		moving: (to: string) => `Moving to ${to}…`,
		movingOut: "Moving out of the project…",
		losesThings: "Some things won't move with it — drop to review",
		moved: (name: string, to: string) => `Moved ${name} to ${to}`,
		movedOut: (name: string) => `Moved ${name} out of its project`,
		movedWarn: (name: string, to: string) => `Moved ${name} to ${to}. Some things stayed behind.`,
		movedOutWarn: (name: string) => `Moved ${name} out of its project. Some things stayed behind.`,
		movedWithProblem: (moved: string, error: string) => `${moved}. A follow-up step failed: ${error}`,
		moveFailed: (error: string) => `Couldn't move: ${error}`,
		busy: "Another change was still running",
		confirmTitle: (name: string, to: string) => `Move ${name} to ${to}?`,
		confirmNote: "What is inherited here and who is here change:",
		move: "Move",
		cancel: "Cancel",
		offerLabel: "After moving",
		lossThings: (names: string) => `Stops coming here: ${names}`,
		lossUnseenThings: (count: number) =>
			count === 1 ? "1 more thing you can't see" : `${count} more things you can't see`,
		lossPeople: (names: string) => `No longer here: ${names}`,
		lossUnseenPeople: (count: number) => (count === 1 ? "1 more person" : `${count} more people`),
		lossGroups: (count: number) =>
			count === 1
				? "1 use of a group that can't be used there is removed"
				: `${count} uses of groups that can't be used there are removed`,
		lossChoices: (count: number, what: string, thing: string) => `${what}: ${count} here use ${thing}`,
		lossUnseenThing: "a thing you can't see",
		lossArchived: "Archived places below aren't counted.",
		anAgent: "an agent",
		losesThingsDirect: "Some things won't move with it",
		tickRead: "Read",
		tickEdit: "Edit",
		kindTitle: "Drag to Move",
		settingsNote: "Drag to Move's behavior in the coding sidebar.",
		skipConfirmLabel: "Move without confirmation",
		skipConfirmDescription:
			"Drop moves the session straight away even when something stays behind. Off by default: a move that loses something asks first.",
	},
});
