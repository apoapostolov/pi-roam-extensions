import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CalendarMonthIcon, CheckRow, plugin, requestForm, thingPage } from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { modalRouteView } from "@earendil-works/pi-roam/v1/web/kit";
import { entryRenderer, SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { RoutinesKind, RoutinesRoute, RoutinesSettingsKind, Suggestion, SWITCHES } from "./contract.ts";
import { messages } from "./messages.ts";
import { RoutinesPageView } from "./page.tsx";
import { RoutinesPane } from "./pane/pane.tsx";
import { Post } from "./pane/post.tsx";
import { SuggestionDescription, SuggestionForm } from "./pane/suggestion-form.tsx";
import { RoutinePost, routinesPlugin } from "./plugin.ts";
import { routinesSection } from "./rail.tsx";
import { RoutinesSettings } from "./settings.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	self.contribute(CodingRailSections, [routinesSection]);
	// The routines page: drawn in the coding app's content area beside the rail, which stays in use.
	modalRouteView(self, { id: RoutinesRoute, component: RoutinesPageView });
	entryRenderer(self, RoutinePost, ({ entry }) => <Post {...entry.data} />);
	self.contribute(SessionParts, [
		sidePart({
			token: plugin(routinesPlugin.name).sidePart<undefined>("pane"),
			title: messages.message("title"),
			icon: CalendarMonthIcon,
			component: RoutinesPane,
		}),
	]);
	requestForm(self, Suggestion, SuggestionForm, {
		title: messages.message("suggestion"),
		icon: CalendarMonthIcon,
		description: SuggestionDescription,
	});
	// The seeded Routines settings thing: its Settings face edits how many hours of runs the line under each routine
	// lists.
	thingPage(self, RoutinesSettingsKind, {
		title: messages.message("title"),
		icon: CalendarMonthIcon,
		views: [],
		configuration: true,
		settings: { component: RoutinesSettings },
	});
	switchesPage(self, RoutinesKind, {
		makeRow: CheckRow,
		title: messages.message("title"),
		icon: CalendarMonthIcon,
		switches: SWITCHES,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		labels: {
			save: { label: messages.message("save") },
			list: { label: messages.message("list") },
			pause: { label: messages.message("pause") },
			resume: { label: messages.message("resume") },
			run: { label: messages.message("run") },
			remove: { label: messages.message("remove") },
		},
	});
});
