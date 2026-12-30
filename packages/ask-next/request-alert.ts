// Which pending Inbox requests are Ask & Next interactions, and the banner title and body for each. Pure: no React,
// no osascript, no storage.

import {
	ArtifactsRequest,
	AskRequest,
	ConsentRequest,
	GrillRequest,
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

/** A pending request as the Inbox lists it: the fields an alert reads. */
export type WaitingRequest = {
	readonly request: string;
	readonly type: string;
	readonly input: unknown;
};

export type Alert = {
	/** The request it is about, so the Inbox's next read tells nobody twice. */
	readonly request: string;
	readonly title: string;
	readonly body: string;
};

const NO_INPUT = "A session is waiting for your input";
/** How much of an interaction the banner shows. */
const BODY_MAX = 160;

type Fields = Record<string, unknown>;

function fieldsOf(input: unknown): Fields | undefined {
	return typeof input === "object" && input !== null && !Array.isArray(input) ? (input as Fields) : undefined;
}

function textOf(value: unknown): string {
	return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

function countOf(value: unknown): number {
	return Array.isArray(value) ? value.length : 0;
}

function firstText(fields: Fields, keys: readonly string[]): string {
	for (const key of keys) {
		const text = textOf(fields[key]);
		if (text !== "") return text;
	}
	return "";
}

function actionSummary(input: unknown): string {
	const fields = fieldsOf(input);
	if (fields === undefined) return "";
	const action = fieldsOf(fields.action);
	return action === undefined ? "" : firstText(action, ["summary", "details"]);
}

/** The banner title for an Ask & Next request: the kind of interaction waiting, or none for another request type. */
export function titleOf(request: WaitingRequest): string | undefined {
	switch (request.type) {
		case AskRequest.name: {
			const fields = fieldsOf(request.input) ?? {};
			if (fields.handoff === true) return "Action needed";
			const count = Array.isArray(fields.prompts) ? fields.prompts.length : 0;
			return count > 1 ? `${count} questions for you` : "Question for you";
		}
		case NextStepsRequest.name:
			return "Choose a next step";
		case ArtifactsRequest.name:
			return "Choose an artifact";
		case VoteRequest.name:
			return "Vote requested";
		case SecretRequest.name:
			return "Secret requested";
		case ConsentRequest.name:
			return "Approval needed";
		case TargetRequest.name:
			return "Choose a target";
		case RedlineRequest.name:
			return "Review requested";
		case GrillRequest.name:
			return "Plan interview";
		case PreferRequest.name:
			return "Compare options";
		case PrioritizeRequest.name:
			return "Set priorities";
		case PointRequest.name:
			return "Point at the image";
		case ProceedRequest.name:
			return "Approve next action";
		default:
			return undefined;
	}
}

/** The one-line interaction inside an Ask & Next request, cut at `BODY_MAX`: none for another request type. */
export function interactionOf(request: WaitingRequest): string | undefined {
	const fields = fieldsOf(request.input) ?? {};
	let text = "";
	switch (request.type) {
		case AskRequest.name: {
			const prompts = Array.isArray(fields.prompts) ? fields.prompts : [];
			const first = fieldsOf(prompts[0]);
			const title = first === undefined ? "" : textOf(first.title);
			text =
				fields.handoff === true
					? title === ""
						? "Human action needed"
						: `Human action needed: ${title}`
					: prompts.length > 1
						? `${prompts.length} questions${title === "" ? "" : `: ${title}`}`
						: title;
			break;
		}
		case NextStepsRequest.name:
			text = firstText(fields, ["title"]);
			if (text === "") {
				const count = countOf(fields.options);
				text = count > 0 ? `Pick one of ${count} next steps` : "Pick a next step";
			}
			break;
		case ArtifactsRequest.name:
			text = firstText(fields, ["title"]);
			if (text === "") {
				const count = countOf(fields.artifacts);
				text = count > 0 ? `Choose between ${count} artifacts` : "Choose an artifact";
			}
			break;
		case VoteRequest.name:
			text = firstText(fields, ["title"]);
			if (text === "") {
				const count = countOf(fields.choices);
				text = count > 0 ? `Vote on ${count} choices` : "Vote on a question";
			}
			break;
		case SecretRequest.name: {
			const name = firstText(fields, ["name"]);
			const description = firstText(fields, ["description"]);
			text = name === "" ? description : description === "" ? `Enter ${name}` : `${name} — ${description}`;
			if (text === "") text = "Enter a secret";
			break;
		}
		case ConsentRequest.name:
			text = actionSummary(request.input) || "Approve an action";
			break;
		case TargetRequest.name:
			text = firstText(fields, ["title", "body"]);
			if (text === "") {
				const parts = Array.isArray(fields.parts)
					? fields.parts.filter((part): part is string => typeof part === "string")
					: [];
				text = parts.length > 0 ? `Choose ${parts.join(", ")}` : "Choose a target";
			}
			break;
		case RedlineRequest.name:
			text = firstText(fields, ["title"]);
			if (text === "") {
				const count = countOf(fields.blocks);
				text = count > 0 ? `Review ${count} blocks` : "Review a document";
			}
			break;
		case GrillRequest.name:
			text = firstText(fields, ["title"]) || "Answer a plan interview";
			break;
		case PreferRequest.name:
			text = firstText(fields, ["title"]);
			if (text === "") {
				const count = countOf(fields.pairs);
				text = count > 0 ? `Compare ${count} pairs` : "Compare options";
			}
			break;
		case PrioritizeRequest.name:
			text = firstText(fields, ["title"]);
			if (text === "") {
				const count = countOf(fields.items);
				text = count > 0 ? `Prioritize ${count} items` : "Set priorities";
			}
			break;
		case PointRequest.name:
			text = firstText(fields, ["question", "title"]);
			if (text === "") {
				const image = fieldsOf(fields.image);
				const label = image === undefined ? "" : firstText(image, ["label"]);
				text = label === "" ? "Point at an image" : `Point at ${label}`;
			}
			break;
		case ProceedRequest.name:
			text = firstText(fields, ["action", "detail"]) || "Approve the next action";
			break;
		default:
			return undefined;
	}
	const clean = text === "" ? NO_INPUT : text;
	return clean.length <= BODY_MAX ? clean : `${clean.slice(0, BODY_MAX - 1).trimEnd()}…`;
}

/** The alert for every Ask & Next request not yet in `seen`: the Inbox's order, only this plugin's interactions. */
export function alertsOf(requests: readonly WaitingRequest[], seen: ReadonlySet<string>): Alert[] {
	const alerts: Alert[] = [];
	for (const request of requests) {
		if (seen.has(request.request)) continue;
		const title = titleOf(request);
		const interaction = interactionOf(request);
		if (title === undefined || interaction === undefined) continue;
		alerts.push({ request: request.request, title, body: interaction });
	}
	return alerts;
}

/** One page of the Inbox's pending requests. */
export type WaitingPage<Id> = {
	readonly rows: readonly WaitingRequest[];
	readonly next?: Id | undefined;
};

/** Every pending request the Inbox lists, a page after another; undefined when a page could not be read. */
export async function allWaiting<Id>(
	page: (after: Id | undefined) => Promise<WaitingPage<Id> | undefined>,
): Promise<readonly WaitingRequest[] | undefined> {
	const rows: WaitingRequest[] = [];
	let after: Id | undefined;
	for (;;) {
		const reply = await page(after);
		if (reply === undefined) return undefined;
		rows.push(...reply.rows);
		// A cursor that does not move would read the same page forever.
		if (reply.next === undefined || reply.next === after) return rows;
		after = reply.next;
	}
}
