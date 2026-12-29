// A stand-in for the Decision plugin's `Classifiers` remote: answers the role question with `review`, so the thread's
// role recording can be tested on a real worker with classifier routing on without provider credentials or network.
import { allow, constant, defineFacet, epochNow } from "@earendil-works/pi-roam/v1";
import { Classifiers } from "../../src/shared/decision-contract.ts";

export default defineFacet((host) => {
	host.serve(
		Classifiers,
		() => ({
			models: async () => [],
			selected: async () => ({ provider: "", model: "", timeoutMs: 2_000 }),
			classify: async (input) => {
				const probabilities: Record<string, number> = { review: 0.9 };
				for (const key of Object.keys(input.questions.role?.criteria ?? {}))
					if (key !== "review") probabilities[key] = 0.05;
				return {
					provider: "fixture",
					providerName: "Fixture",
					protocol: "fixture",
					model: "fixture",
					answers: {
						role: { type: "choice", choice: "review", probabilities, confidence: 0.9 },
					},
					latencyMs: 1,
					stopReason: "stop",
					timestamp: epochNow(),
				};
			},
		}),
		{ admit: () => constant(allow({})) },
	);
});
