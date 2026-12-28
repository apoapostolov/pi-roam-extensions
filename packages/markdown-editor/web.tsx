// The Markdown editor on the page: the document kind's page entry (its title and icon, its one view), a Markdown
// document recommended in a project and a session ("+ New"), and its texts.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { EditSquareIcon, Recommended, thingPage } from "@earendil-works/pi-roam/v1/web";
import { DocumentKind, DocumentView } from "./contract.ts";
import { DOCUMENT_READ, DocumentScreen } from "./editor.tsx";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	thingPage(self, DocumentKind, {
		title: messages.message("kindTitle"),
		icon: EditSquareIcon,
		views: [
			{
				id: DocumentView,
				title: messages.message("viewTitle"),
				area: "main",
				component: DocumentScreen,
				read: DOCUMENT_READ,
				// Drawing it again drops a draft's cursor and scroll: another tab shown keeps the editor open as it was.
				keepMounted: true,
			},
		],
	});
	// "+ New" offers a Markdown document in a project and in a session, after the built-in document.
	self.contribute(Recommended, [
		{ place: Project, kinds: [DocumentKind] },
		{ place: SessionWorkspace, kinds: [DocumentKind] },
	]);
	self.contribute(Translations, messages.translations);
});
