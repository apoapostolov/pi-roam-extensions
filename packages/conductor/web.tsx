// The plugin on the page: the Conductor tools kind's Settings page — its eighteen tool switches in four groups
// (Plan & track, Delegate, Durability, Quality & records), the manage row, and the place policy below them
// (`ConductorPolicySettings`). The settings are the thing's own; a place may override or lock it in pi.json.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CallSplitIcon } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { ConductorPillMount } from "./conductor-pill.tsx";
import { CONDUCTOR_SWITCHES, ConductorToolsKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { ConductorPolicySettings } from "./settings.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	switchesPage(self, ConductorToolsKind, {
		title: messages.message("kindTitle"),
		icon: CallSplitIcon,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		switches: CONDUCTOR_SWITCHES,
		more: ConductorPolicySettings,
		labels: {
			init: {
				heading: messages.message("groupPlan"),
				label: messages.message("initLabel"),
				line: messages.message("initLine"),
			},
			status: { label: messages.message("statusLabel"), line: messages.message("statusLine") },
			task_add: { label: messages.message("taskAddLabel"), line: messages.message("taskAddLine") },
			task_update: { label: messages.message("taskUpdateLabel"), line: messages.message("taskUpdateLine") },
			task_list: { label: messages.message("taskListLabel"), line: messages.message("taskListLine") },
			next_tasks: { label: messages.message("nextTasksLabel"), line: messages.message("nextTasksLine") },
			task_invalidate: {
				label: messages.message("taskInvalidateLabel"),
				line: messages.message("taskInvalidateLine"),
			},
			delegate: {
				heading: messages.message("groupDelegate"),
				label: messages.message("delegateLabel"),
				line: messages.message("delegateLine"),
			},
			agents: { label: messages.message("agentsLabel"), line: messages.message("agentsLine") },
			agent_send: { label: messages.message("agentSendLabel"), line: messages.message("agentSendLine") },
			agent_stop: { label: messages.message("agentStopLabel"), line: messages.message("agentStopLine") },
			compact: {
				heading: messages.message("groupDurability"),
				label: messages.message("compactLabel"),
				line: messages.message("compactLine"),
			},
			checkpoint: { label: messages.message("checkpointLabel"), line: messages.message("checkpointLine") },
			recover: { label: messages.message("recoverLabel"), line: messages.message("recoverLine") },
			validate: {
				heading: messages.message("groupQuality"),
				label: messages.message("validateLabel"),
				line: messages.message("validateLine"),
			},
			knowledge: { label: messages.message("knowledgeLabel"), line: messages.message("knowledgeLine") },
			budget: { label: messages.message("budgetLabel"), line: messages.message("budgetLine") },
			configure: { label: messages.message("configureLabel"), line: messages.message("configureLine") },
		},
	});
	// The session's Conductor pill and panel: mounted in the composer slot so it exists only while a session shows.
	composerPart(self, { slot: "below", part: "apo.conductor.pill", component: ConductorPillMount });
});
