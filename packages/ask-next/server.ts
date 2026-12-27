// The plugin on the server: its two request types (questions and handoffs, next-step options), which the agents raise
// from their session and a person answers in the transcript's cards, and its tools kind (one switch per tool, seeded
// in Pi).

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveRequestTypes } from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { ASK_NEXT_SWITCHES, AskNextToolsKind, AskRequest, NextStepsRequest } from "./contract.ts";
import { askNextPlugin } from "./plugin.ts";

/** The tools' switches, a value per thing: none off until written. */
const Switches = askNextPlugin.thingValue(AskNextToolsKind, "switches", switchesValue(ASK_NEXT_SWITCHES));

export default defineFacet((host, self) => {
	serveRequestTypes(self, [AskRequest, NextStepsRequest]);
	serveToolSwitches(host, AskNextToolsKind, ASK_NEXT_SWITCHES, Switches);
});
