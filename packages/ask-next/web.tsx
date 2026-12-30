// The plugin on the page: the tools kind's Settings page (its switches and the cards' settings), every asking card
// (including the proceed approval card), its texts, and the tools' lines in the transcript.

import { defineFacet, type RequestId, RequestInbox, Translations } from "@earendil-works/pi-roam/v1";
import {
	ForumIcon,
	PageConnection,
	pageHold,
	type RequestFormProps,
	requestForm,
	useAction,
	useHeld,
	useMe,
	useRegistry,
} from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { type CardCall, type Label, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useEffectEvent, useRef } from "react";
import { ArtifactsForm } from "./artifacts-form.tsx";
import { AskForm } from "./ask-form.tsx";
import { ConsentForm } from "./consent-form.tsx";
import {
	ArtifactsRequest,
	ASK_NEXT_SWITCHES,
	type AskAnswer,
	type AskInput,
	AskNextAlerts,
	AskNextToolsKind,
	AskRequest,
	ConsentRequest,
	GrillRequest,
	type NextStepsAnswer,
	type NextStepsInput,
	NextStepsRequest,
	PointRequest,
	PreferRequest,
	PrioritizeRequest,
	ProceedRequest,
	RedlineRequest,
	SecretRequest,
	TargetRequest,
	VoteRequest,
} from "./contract.ts";
import { GrillForm } from "./grill-form.tsx";
import { messages } from "./messages.ts";
import {
	ARTIFACTS_TOOL,
	ASK_TOOL,
	CONSENT_TOOL,
	GRILL_TOOL,
	NEXT_STEPS_TOOL,
	POINT_TOOL,
	PREFER_TOOL,
	PRIORITIZE_TOOL,
	PROCEED_TOOL,
	REDLINE_TOOL,
	SECRET_TOOL,
	TARGET_TOOL,
	VOTE_TOOL,
} from "./names.ts";
import { PointForm } from "./point-form.tsx";
import { PreferForm } from "./prefer-form.tsx";
import { PrioritizeForm } from "./prioritize-form.tsx";
import { ProceedForm } from "./proceed-form.tsx";
import { RedlineForm } from "./redline-form.tsx";
import { alertsOf, allWaiting } from "./request-alert.ts";
import { SecretForm } from "./secret-form.tsx";
import { AskNextToolsSettings } from "./settings.tsx";
import { NextStepsForm } from "./steps-form.tsx";
import { TargetForm } from "./target-form.tsx";
import { useAskNextSettings } from "./use-settings.ts";
import { VoteForm } from "./vote-form.tsx";

/** The ask card in a conversation: the settings in effect at the request's place handed to the form as drawn. */
function AskFormWithSettings(props: RequestFormProps<AskInput, AskAnswer>) {
	const settings = useAskNextSettings(props.workspace);
	return settings === undefined ? null : <AskForm {...props} settings={settings} />;
}

/** The next-steps card in a conversation: the settings in effect at the request's place handed to the form as drawn. */
function NextStepsFormWithSettings(props: RequestFormProps<NextStepsInput, NextStepsAnswer>) {
	const settings = useAskNextSettings(props.workspace);
	return settings === undefined ? null : <NextStepsForm {...props} settings={settings} />;
}

/** The ask tool's words in a run: how many questions, or a handoff. */
function askLabel(running: boolean, call: CardCall): Label {
	const args = call.args.kind === "object" ? call.args.value : {};
	if (args.handoff === true) {
		return { kind: "tool", verb: messages.message(running ? "askHandoffAsking" : "askHandoffAsked") };
	}
	const prompts = Array.isArray(args.prompts) ? args.prompts.length : 0;
	return {
		kind: "tool",
		verb: messages.message(running ? "askAsking" : "askAsked"),
		...(prompts > 0 ? { extra: messages.message("askQuestionsCount", prompts) } : {}),
	};
}

const NO_READ = [] as const;
/** How many waiting requests one Inbox read asks for. */
const PAGE = 50;

/** Every Ask & Next interaction told in this page's life, so the Inbox's next read tells nobody twice. */
const told = new Set<string>();

/** Watches the Inbox for pending Ask & Next requests and asks the server for a macOS banner and sound. */
function AskNextAlertWatch(): null {
	const me = useMe();
	const owner = me?.kind === "person" && me.owner;
	const inbox = useHeld(RequestInbox, owner ? {} : undefined, ["revision"]);
	const held = inbox.kind === "ready" ? inbox.held : undefined;
	const revision = held?.data.revision;
	const connection = useRegistry(PageConnection);
	const connected = connection === undefined || connection === "connected";
	const alerts = useHeld(AskNextAlerts, owner ? {} : undefined, NO_READ);
	const notify = alerts.kind === "ready" ? alerts.held.plain : undefined;
	const read = useAction(held).overlap;
	const send = useAction(alerts.kind === "ready" ? alerts.held : undefined).overlap;
	const generation = useRef(0);

	const look = useEffectEvent(async () => {
		if (held === undefined || notify === undefined || !connected) return;
		const mine = ++generation.current;
		if (quiet()) return;
		const rows = await allWaiting<RequestId>((after) =>
			read((ctx) => held.plain.actionablePage({ limit: PAGE, ...(after === undefined ? {} : { after }) }, ctx)).then(
				(reply) => (reply.kind === "done" ? reply.value : undefined),
			),
		);
		// A newer read supersedes this one, and a failed page tells nothing.
		if (rows === undefined || mine !== generation.current) return;
		// A request the Inbox no longer holds is forgotten: it is answered or gone.
		const pending = new Set(rows.map((row) => row.request));
		for (const request of told) if (!pending.has(request)) told.delete(request);
		for (const alert of alertsOf(rows, told)) {
			// The page had the focus back, or the Inbox moved on: the ones left are theirs to tell.
			if (quiet() || mine !== generation.current) return;
			if (told.has(alert.request)) continue;
			told.add(alert.request);
			const sent = await send((ctx) => notify.notify({ title: alert.title, body: alert.body }, ctx));
			// A banner that did not show is not told: the next read tries again.
			if (sent.kind !== "done") told.delete(alert.request);
		}
	});

	// biome-ignore lint/correctness/useExhaustiveDependencies: the Inbox's revision says it moved: read again.
	useEffect(() => {
		void look();
	}, [held, revision, connected, notify]);
	// A request that arrived while the page had the focus is told when the person leaves it: nothing else moves then.
	useEffect(() => {
		const wake = () => void look();
		window.addEventListener("blur", wake);
		window.addEventListener("focus", wake);
		document.addEventListener("visibilitychange", wake);
		return () => {
			window.removeEventListener("blur", wake);
			window.removeEventListener("focus", wake);
			document.removeEventListener("visibilitychange", wake);
		};
	}, []);
	return null;
}

/** Whether the person is looking at Pi Roam now, where the card is already visible. */
function quiet(): boolean {
	return document.hasFocus() && !document.hidden;
}

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	pageHold(self, AskNextAlertWatch);
	// The tools kind's one Settings page: the two tool switches, then the next-steps and ask card settings.
	switchesPage(self, AskNextToolsKind, {
		title: messages.message("kindTitle"),
		icon: ForumIcon,
		switches: ASK_NEXT_SWITCHES,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		labels: {
			ask: {
				heading: messages.message("settingsHeadTools"),
				label: messages.message("askSwitch"),
				line: messages.message("askSwitchLine"),
			},
			next_steps: { label: messages.message("stepsSwitch"), line: messages.message("stepsSwitchLine") },
			artifacts: { label: messages.message("artifactsSwitch"), line: messages.message("artifactsSwitchLine") },
			vote: { label: messages.message("voteSwitch"), line: messages.message("voteSwitchLine") },
			secret: { label: messages.message("secretSwitch"), line: messages.message("secretSwitchLine") },
			consent: { label: messages.message("consentSwitch"), line: messages.message("consentSwitchLine") },
			target: { label: messages.message("targetSwitch"), line: messages.message("targetSwitchLine") },
			redline: { label: messages.message("redlineSwitch"), line: messages.message("redlineSwitchLine") },
			grill: { label: messages.message("grillSwitch"), line: messages.message("grillSwitchLine") },
			prefer: { label: messages.message("preferSwitch"), line: messages.message("preferSwitchLine") },
			prioritize: {
				label: messages.message("prioritizeSwitch"),
				line: messages.message("prioritizeSwitchLine"),
			},
			point: { label: messages.message("pointSwitch"), line: messages.message("pointSwitchLine") },
			proceed: { label: messages.message("proceedSwitch"), line: messages.message("proceedSwitchLine") },
		},
		more: AskNextToolsSettings,
	});
	// The agents' ask: its questions or handoff drawn in the conversation's card.
	requestForm(self, AskRequest, AskFormWithSettings, {
		title: messages.message("askLabel"),
		icon: ForumIcon,
	});
	// The agents' next steps: its options and other row drawn in the conversation's card.
	requestForm(self, NextStepsRequest, NextStepsFormWithSettings, {
		title: messages.message("stepsLabel"),
		// Same glyph as ask: one plugin, one look for both cards.
		icon: ForumIcon,
	});
	// The agents' artifact choice: 2 to 6 artifacts in a card at the end of a reply.
	requestForm(self, ArtifactsRequest, ArtifactsForm, {
		title: messages.message("artifactsLabel"),
		icon: ForumIcon,
	});
	// The agents' vote: a live-tally question card whose options reorder by votes.
	requestForm(self, VoteRequest, VoteForm, {
		title: messages.message("voteLabel"),
		icon: ForumIcon,
	});
	// The agents' secret request: a masked field stored straight in Pi's vault.
	requestForm(self, SecretRequest, SecretForm, {
		title: messages.message("secretLabel"),
		icon: ForumIcon,
	});
	// The agents' consent: allow or deny one exact consequential action.
	requestForm(self, ConsentRequest, ConsentForm, {
		title: messages.message("consentLabel"),
		icon: ForumIcon,
	});
	// The agents' target: pick the machine, folder, branch and/or handoff session.
	requestForm(self, TargetRequest, TargetForm, {
		title: messages.message("targetLabel"),
		icon: ForumIcon,
	});
	// The agents' redline review: markdown sections or diff hunks reviewed block by block.
	requestForm(self, RedlineRequest, RedlineForm, {
		title: messages.message("redlineLabel"),
		icon: ForumIcon,
	});
	// The agents' grill interview: one question at a time with branching and review.
	requestForm(self, GrillRequest, GrillForm, {
		title: messages.message("grillLabel"),
		icon: ForumIcon,
	});
	// The agents' pairwise preference: images or taste cards compared one pair at a time.
	requestForm(self, PreferRequest, PreferForm, {
		title: messages.message("preferLabel"),
		icon: ForumIcon,
	});
	// The agents' prioritize: rank, pairwise, points, budget or weights across items.
	requestForm(self, PrioritizeRequest, PrioritizeForm, {
		title: messages.message("prioritizeLabel"),
		icon: ForumIcon,
	});
	// The agents' point: mark a point, box, lasso or polygon on an image.
	requestForm(self, PointRequest, PointForm, {
		title: messages.message("pointLabel"),
		icon: ForumIcon,
	});
	// The agents' proceed: approve one natural next action or ask for an alternative.
	requestForm(self, ProceedRequest, ProceedForm, {
		title: messages.message("proceedRequestLabel"),
		icon: ForumIcon,
	});
	toolCard(self, ASK_TOOL, {
		describe: (call) => askLabel(false, call),
		running: (call) => askLabel(true, call),
		input: () => null,
		detail: () => null,
		callDetail: () => null,
	});
	toolCard(self, NEXT_STEPS_TOOL, {
		describe: () => ({ kind: "tool", verb: messages.message("stepsOffered") }),
		running: () => ({ kind: "tool", verb: messages.message("stepsOffering") }),
		input: () => null,
		detail: () => null,
		callDetail: () => null,
	});
	toolCard(self, ARTIFACTS_TOOL, {
		describe: () => ({ kind: "tool", verb: messages.message("artifactsOffered") }),
		running: () => ({ kind: "tool", verb: messages.message("artifactsOffering") }),
		input: () => null,
		detail: () => null,
		callDetail: () => null,
	});
	toolCard(self, VOTE_TOOL, {
		describe: () => ({ kind: "tool", verb: messages.message("voteOffered") }),
		running: () => ({ kind: "tool", verb: messages.message("voteOffering") }),
		input: () => null,
		detail: () => null,
		callDetail: () => null,
	});
	toolCard(self, SECRET_TOOL, {
		describe: () => ({ kind: "tool", verb: messages.message("secretOffered") }),
		running: () => ({ kind: "tool", verb: messages.message("secretOffering") }),
		input: () => null,
		detail: () => null,
		callDetail: () => null,
	});
	toolCard(self, CONSENT_TOOL, {
		describe: () => ({ kind: "tool", verb: messages.message("consentOffered") }),
		running: () => ({ kind: "tool", verb: messages.message("consentOffering") }),
		input: () => null,
		detail: () => null,
		callDetail: () => null,
	});
	toolCard(self, TARGET_TOOL, {
		describe: () => ({ kind: "tool", verb: messages.message("targetOffered") }),
		running: () => ({ kind: "tool", verb: messages.message("targetOffering") }),
		input: () => null,
		detail: () => null,
		callDetail: () => null,
	});
	toolCard(self, REDLINE_TOOL, {
		describe: () => ({ kind: "tool", verb: messages.message("redlineOffered") }),
		running: () => ({ kind: "tool", verb: messages.message("redlineOffering") }),
		input: () => null,
		detail: () => null,
		callDetail: () => null,
	});
	toolCard(self, GRILL_TOOL, {
		describe: () => ({ kind: "tool", verb: messages.message("grillOffered") }),
		running: () => ({ kind: "tool", verb: messages.message("grillOffering") }),
		input: () => null,
		detail: () => null,
		callDetail: () => null,
	});
	toolCard(self, PREFER_TOOL, {
		describe: () => ({ kind: "tool", verb: messages.message("preferOffered") }),
		running: () => ({ kind: "tool", verb: messages.message("preferOffering") }),
		input: () => null,
		detail: () => null,
		callDetail: () => null,
	});
	toolCard(self, PRIORITIZE_TOOL, {
		describe: () => ({ kind: "tool", verb: messages.message("prioritizeOffered") }),
		running: () => ({ kind: "tool", verb: messages.message("prioritizeOffering") }),
		input: () => null,
		detail: () => null,
		callDetail: () => null,
	});
	toolCard(self, POINT_TOOL, {
		describe: () => ({ kind: "tool", verb: messages.message("pointOffered") }),
		running: () => ({ kind: "tool", verb: messages.message("pointOffering") }),
		input: () => null,
		detail: () => null,
		callDetail: () => null,
	});
	toolCard(self, PROCEED_TOOL, {
		describe: () => ({ kind: "tool", verb: messages.message("proceedOffered") }),
		running: () => ({ kind: "tool", verb: messages.message("proceedOffering") }),
		input: () => null,
		detail: () => null,
		callDetail: () => null,
	});
});
