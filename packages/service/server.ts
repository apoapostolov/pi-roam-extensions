// The service plugin on the server: the tools kind's switches, the detector registry with the built-in detector,
// `Services` for the panel and the preview route.

import { dirname } from "node:path";
import { collect, defineFacet } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { serveArtifacts } from "./artifact-kind.ts";
import { SERVICE_SWITCHES, ServiceDetectors, ServiceToolsKind } from "./contract.ts";
import { BUILTIN_DETECTOR, detectServices } from "./detect.ts";
import { ServiceManager } from "./manager.ts";
import { servicePlugin } from "./plugin.ts";
import { servePreview } from "./preview-route.ts";
import { serveServices } from "./services-object.ts";

/** The service tools' switches, a value per thing (`switchesValue`). */
const ServiceSwitches = servicePlugin.thingValue(ServiceToolsKind, "switches", switchesValue(SERVICE_SWITCHES));

export default defineFacet((host, self) => {
	serveToolSwitches(host, ServiceToolsKind, SERVICE_SWITCHES, ServiceSwitches);
	host.serve(ServiceDetectors, {
		compose: (table, { report }) => {
			const seen = new Set<string>();
			const out = [];
			for (const { value, plugin } of table) {
				for (const detector of value) {
					if (seen.has(detector.name)) {
						report({ message: `service: detector "${detector.name}" is contributed twice`, plugins: [plugin] });
						continue;
					}
					seen.add(detector.name);
					out.push(detector);
				}
			}
			return out;
		},
	});
	collect(self, ServiceDetectors, [{ name: BUILTIN_DETECTOR, detect: detectServices }]);
	serveArtifacts(host);
	const manager = new ServiceManager();
	const nodeDir = dirname(process.execPath);
	serveServices(host, manager, nodeDir);
	servePreview(host, manager, nodeDir);
});
