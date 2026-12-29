// The plugin on the page: the Project Orchestrator section of the coding app's sidebar and its rows' "Remove from
// Projects", the project panel of a session's area, what opens that panel the first time a project shows, and the
// threads' lines in the conversation.

import { contribute, defineFacet, MyMarks, Translations } from "@earendil-works/pi-roam/v1";
import { KeepOffIcon, thingPage, ViewAgendaIcon } from "@earendil-works/pi-roam/v1/web";
import { CodingRailActions, CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { composerPart, SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { Listed, ProjectKind, ProjectSettingsKind } from "./contract.ts";
import { ThreadsPane } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { projectsPlugin } from "./plugin.ts";
import { Starters } from "./src/chat/starters.tsx";
import { threadLines } from "./src/chat/thread-lines.tsx";
import { OpenThreads } from "./src/panel/open-threads.tsx";
import { RolesSettings } from "./src/panel/roles-settings.tsx";
import { threadsRoute } from "./src/panel/route.ts";
import { ThreadsPaneView } from "./src/panel/threads-pane.tsx";
import { ProjectsHead, ProjectsSection } from "./src/rail.tsx";
import { listedChange } from "./src/shared/project-hold.ts";

export default defineFacet((host, self) => {
	thingPage(self, ProjectKind, {
		title: messages.message("kindTitle"),
		icon: ViewAgendaIcon,
		configuration: true,
		views: [],
	});
	// Pi's Project Orchestrator defaults: the seeded settings thing's standard face, in Pi Settings (no separate
	// PiSettings row, route or title bar).
	thingPage(self, ProjectSettingsKind, {
		title: messages.message("settingsKindTitle"),
		icon: ViewAgendaIcon,
		configuration: true,
		views: [],
		settings: { component: RolesSettings },
	});
	self.contribute(CodingRailSections, [
		{ slot: "header", part: projectsPlugin.id("projects-head"), order: 4, component: ProjectsHead },
		{ slot: "body", part: projectsPlugin.id("projects"), order: 20, component: ProjectsSection },
	]);
	// The menu item writes the reader's mark, so it is contributed by an object that holds their marks.
	contribute(host, projectsPlugin.id("rail-actions"), (own) => {
		const marks = own.get(MyMarks, {});
		own.contribute(CodingRailActions, [
			{
				id: projectsPlugin.id("remove"),
				title: messages.message("removeFromProjects"),
				icon: KeepOffIcon,
				order: 75,
				appliesTo: (row) =>
					row.kind === "workspace" && row.presence.kind === "present" && row.presence.marks[Listed.name] === true,
				run: async (row, context) => {
					await marks.set(listedChange(row.workspace, false), context);
				},
			},
		]);
		return {};
	});
	self.contribute(SessionParts, [
		sidePart({
			token: ThreadsPane,
			title: messages.message("projectPane"),
			icon: ViewAgendaIcon,
			component: ThreadsPaneView,
			route: threadsRoute,
		}),
	]);
	composerPart(self, { slot: "below", part: projectsPlugin.id("open-threads"), component: OpenThreads });
	composerPart(self, { slot: "below", part: projectsPlugin.id("starters"), component: Starters });
	threadLines(host, self);
	self.contribute(Translations, messages.translations);
});
