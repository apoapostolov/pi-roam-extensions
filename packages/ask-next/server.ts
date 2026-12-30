// The plugin on the server: its two request types (questions and handoffs, next-step options), which the agents raise
// from their session and a person answers in the transcript's cards, and its tools kind (one switch per tool plus the
// cards' and the reply's settings, seeded in Pi): the switches live in the kind's switches value, the settings in its
// settings value, and its state and methods read and write both.

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { pluginFile } from "@earendil-works/chord/plugins";
import {
	type Ctx,
	contribute,
	defineFacet,
	type FacetHost,
	num,
	obj,
	type PiRoamPrincipal,
	query,
	Request as RequestContract,
	type RequestId,
	str,
	type ThingId,
} from "@earendil-works/pi-roam/v1";
import { MANAGE, switchesValue } from "@earendil-works/pi-roam/v1/harness";
import {
	admitOwner,
	Http,
	type HttpResponse,
	serveRequestTypes,
	Things,
	thingServer,
} from "@earendil-works/pi-roam/v1/server";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { consentActionKey, grantAllows, grantId, PLACE_GRANT_MS, validateConsentAnswer } from "./consent.ts";
import {
	ArtifactsRequest,
	ASK_NEXT_SETTINGS_DEFAULTS,
	ASK_NEXT_SWITCHES,
	AskNextAlerts,
	AskNextConsent,
	AskNextSecrets,
	type AskNextSettingName,
	AskNextSettings,
	type AskNextToolsId,
	AskNextToolsKind,
	AskRequest,
	CONSENT_STORE_PATH,
	type ConsentAnswer,
	type ConsentInput,
	ConsentRequest,
	GrillRequest,
	NextStepsRequest,
	PointRequest,
	PreferRequest,
	PrioritizeRequest,
	ProceedRequest,
	RedlineRequest,
	SECRET_STORE_PATH,
	SecretHolderKind,
	SecretRequest,
	TargetRequest,
	VoteRequest,
} from "./contract.ts";
import { notifierArgs, notifyArgs } from "./mac-notify.ts";
import { askNextPlugin } from "./plugin.ts";

/** A stored value of an older version as the switches: known names kept, unknown ones dropped. */
export function migrateSwitches(old: unknown): string[] {
	if (!Array.isArray(old)) return [];
	const known = new Set<string>([...ASK_NEXT_SWITCHES, MANAGE]);
	const kept = old.filter((name): name is string => typeof name === "string" && known.has(name));
	return [...new Set(kept)];
}

/** The tools' switches, a value per thing: none off until written; version 2 adds `artifacts`, version 3 the plugin tools, version 4 prioritize and point, version 5 proceed. */
const Switches = askNextPlugin.thingValue(AskNextToolsKind, "switches", {
	...switchesValue(ASK_NEXT_SWITCHES),
	version: 5,
	migrate: migrateSwitches,
});

/**
 * The cards' and the reply's settings, a value per thing: `ASK_NEXT_SETTINGS_DEFAULTS` until written. Version 2 adds
 * `proceed`; a version 1 value (the five card settings) is read with its default filled in.
 */
const Settings = askNextPlugin.thingValue(AskNextToolsKind, "settings", {
	version: 2,
	schema: AskNextSettings,
	empty: ASK_NEXT_SETTINGS_DEFAULTS,
	migrate: (old) => {
		const prior =
			typeof old === "object" && old !== null && !Array.isArray(old) ? (old as Partial<AskNextSettings>) : {};
		return filled(prior);
	},
});

/** The settings with defaults filled in for any field a stored value lacks. */
function filled(settings: Partial<AskNextSettings>): AskNextSettings {
	return {
		recommended: settings.recommended ?? ASK_NEXT_SETTINGS_DEFAULTS.recommended,
		risky: settings.risky ?? ASK_NEXT_SETTINGS_DEFAULTS.risky,
		askOther: settings.askOther ?? ASK_NEXT_SETTINGS_DEFAULTS.askOther,
		askComments: settings.askComments ?? ASK_NEXT_SETTINGS_DEFAULTS.askComments,
		askRephrase: settings.askRephrase ?? ASK_NEXT_SETTINGS_DEFAULTS.askRephrase,
		proceed: settings.proceed ?? ASK_NEXT_SETTINGS_DEFAULTS.proceed,
	};
}

/** The five card settings `setSetting` changes (version 2's schema; `proceed` has `setProceed`). */
type CardSettingName = Exclude<AskNextSettingName, "proceed">;

/** A switch the kind knows: a tool's or `manage`. */
type SwitchName = (typeof ASK_NEXT_SWITCHES)[number] | typeof MANAGE;

/** The switch names the kind knows, in its order: the tools then `manage`. */
const KNOWN: readonly SwitchName[] = [...ASK_NEXT_SWITCHES, MANAGE];

/** `names` as switches in the kind's order, each once. */
function inOrder(names: readonly string[]): SwitchName[] {
	return KNOWN.filter((name) => names.includes(name));
}

/** The five card settings as `setSetting` answers them (version 2's schema: no `proceed`). */
function cardSettings(settings: AskNextSettings) {
	return {
		recommended: settings.recommended,
		risky: settings.risky,
		askOther: settings.askOther,
		askComments: settings.askComments,
		askRephrase: settings.askRephrase,
	};
}

/**
 * Serves the tools kind: the switches value behind `disabled` (Read, Viewer) and `switchTool` (Edit, people at Editor,
 * agents at Admin), the settings value behind the six settings state members, `setSetting` (the five card settings)
 * and `setProceed` (Edit), and `making` starting a made thing's switches from its input's `disabled`. The kind is
 * seeded by `seed` with every switch on and the default settings.
 */
function serveTools(host: FacetHost<PiRoamPrincipal>): void {
	thingServer(host, AskNextToolsKind, {
		values: [Switches, Settings],
		implement: ({ thing, self }) => {
			const switches = Switches.at(self, thing as AskNextToolsId);
			const settings = Settings.at(self, thing as AskNextToolsId);
			const setting = (name: AskNextSettingName) => () =>
				self.derive([settings.value], ([stored]) => filled(stored)[name]);
			return {
				disabled: () => self.derive([switches.value], ([off]) => inOrder(off)),
				recommended: setting("recommended"),
				risky: setting("risky"),
				askOther: setting("askOther"),
				askComments: setting("askComments"),
				askRephrase: setting("askRephrase"),
				proceed: setting("proceed"),
				switchTool: async ({ tool, on }, ctx) => {
					// The switches as this flip wrote them, the others as the value held them then.
					let written: SwitchName[] = [];
					await switches.update((off) => {
						written = inOrder(on ? off.filter((name) => name !== tool) : [...off, tool]);
						return written;
					}, ctx);
					return written;
				},
				setSetting: async ({ name, on }, ctx) => {
					let next: AskNextSettings = filled({});
					await settings.update((current) => {
						next = { ...filled(current), [name as CardSettingName]: on };
						return next;
					}, ctx);
					return cardSettings(next);
				},
				setProceed: async ({ on }, ctx) => {
					await settings.update((current) => ({ ...filled(current), proceed: on }), ctx);
					return on;
				},
			};
		},
		making: async ({ thing, input }, ctx) => {
			await Switches.start(thing as AskNextToolsId, inOrder(input.disabled), ctx);
		},
	});
}

/** The server's table of stored secrets: the vault token and holder thing only, keyed by the opaque reference. */
const SecretRows = askNextPlugin.table("secrets", {
	version: 1,
	columns: {
		ref: str(),
		request: str(),
		name: str(),
		description: str(),
		hint: str(),
		token: str(),
		holder: str(),
		at: num(),
		replaced: num(),
	},
	key: ["ref"],
});

/** A secret holder thing's metadata: the request it answers, the asked name and description, and when it was set. */
const HolderMeta = askNextPlugin.thingValue(SecretHolderKind, "meta", {
	version: 1,
	schema: obj({ requestId: str(), label: str(), description: str(), setAt: num() }),
	empty: { requestId: "", label: "", description: "", setAt: 0 },
});

/** The opaque reference for a secret request: naming only the request, never the secret. */
function secretRef(request: string): string {
	return `secret_${createHash("sha256").update(request).digest("hex").slice(0, 24)}`;
}

/** The last four characters of a secret as a hint, or dots for a short one. */
function secretHint(value: string): string {
	return value.length <= 4 ? "••••" : value.slice(-4);
}

/** Serves the secret holder kind's metadata, the server-only AskNextSecrets API and the card's vault store route. */
function serveSecrets(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(AskNextSecrets, (_params, self) => {
		const rows = self.table(SecretRows);
		const rowOf = async (ref: string, ctx: Ctx<PiRoamPrincipal>) =>
			(await self.tx((tx) => tx.get(rows, { ref }), ctx)) as
				| {
						readonly ref: string;
						readonly request: string;
						readonly name: string;
						readonly description: string;
						readonly hint: string;
						readonly token: string;
						readonly holder: string;
						readonly at: number;
						readonly replaced: number;
				  }
				| null
				| undefined;
		return {
			lookup: async ({ ref }, ctx) => {
				const row = await rowOf(ref, ctx);
				return {
					found: row !== undefined && row !== null,
					name: row?.name ?? "",
					description: row?.description ?? "",
					hint: row?.hint ?? "",
					request: row?.request ?? "",
				};
			},
			row: async ({ ref }, ctx) => {
				const row = await rowOf(ref, ctx);
				return {
					found: row !== undefined && row !== null,
					holder: row?.holder ?? "",
					token: row?.token ?? "",
					hint: row?.hint ?? "",
					replaced: row?.replaced ?? 0,
				};
			},
			save: async (value, ctx) => {
				await self.tx(async (tx) => {
					tx.put(rows, value);
				}, ctx);
				return null;
			},
			read: async ({ ref }, ctx) => {
				const row = await rowOf(ref, ctx);
				if (row === undefined || row === null) throw invalidSecret("no secret for that reference", ctx);
				const secrets = await ctx.get(Secrets, {});
				return await secrets.get({ thing: row.holder as ThingId, token: row.token }, ctx);
			},
		};
	});

	thingServer(host, SecretHolderKind, {
		values: [HolderMeta],
		implement: ({ thing, self }) => {
			const meta = HolderMeta.at(self, thing);
			return {
				requestId: () => self.derive([meta.value], ([m]) => m.requestId),
				label: () => self.derive([meta.value], ([m]) => m.label),
				description: () => self.derive([meta.value], ([m]) => m.description),
				setAt: () => self.derive([meta.value], ([m]) => m.setAt),
			};
		},
		making: async ({ thing, input }, ctx) => {
			await HolderMeta.start(
				thing,
				{ requestId: input.request, label: input.name, description: input.description, setAt: Date.now() },
				ctx,
			);
		},
	});

	contributeSecretRoute(host);
}

/** A refusal for AskNextSecrets when no row exists. */
function invalidSecret(message: string, _ctx: Ctx<PiRoamPrincipal>): Error {
	return new Error(`ask-next: ${message}`);
}

/** Serves the card's POST route: stores the posted secret in Pi's vault for a fresh holder thing and answers its ref. */
function contributeSecretRoute(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, askNextPlugin.id("secret-store"), (self) => {
		self.contribute(Http, {
			routes: {
				[`POST ${SECRET_STORE_PATH}`]: {
					handler: async (request, ctx): Promise<HttpResponse> => {
						const principal = ctx.principal as PiRoamPrincipal | undefined;
						if (principal?.kind !== "person") {
							return { kind: "error", status: 403, message: "ask-next: only a person can store a secret" };
						}
						let body: unknown;
						try {
							body = await request.json(70 * 1024);
						} catch {
							return { kind: "error", status: 400, message: "ask-next: malformed secret store request" };
						}
						const record =
							typeof body === "object" && body !== null && !Array.isArray(body)
								? (body as Record<string, unknown>)
								: {};
						const requestId = typeof record.request === "string" ? record.request : "";
						const name = typeof record.name === "string" ? record.name.trim() : "";
						const description = typeof record.description === "string" ? record.description.trim() : "";
						const value = typeof record.value === "string" ? record.value : "";
						const replace = record.replace === true;
						if (
							requestId === "" ||
							requestId.length > 200 ||
							name === "" ||
							name.length > 200 ||
							description.length > 1000
						) {
							return { kind: "error", status: 400, message: "ask-next: invalid secret request fields" };
						}
						if (value.length === 0 || new TextEncoder().encode(value).length > 64 * 1024) {
							return { kind: "error", status: 400, message: "ask-next: invalid secret value" };
						}
						try {
							const handle = await ctx.get(RequestContract, { request: requestId as RequestId });
							if (handle.read === undefined) {
								return { kind: "error", status: 404, message: "ask-next: no such secret request" };
							}
							const view = await handle.read({}, ctx);
							if (view.type !== "apo.ask-next.secret") {
								return { kind: "error", status: 400, message: "ask-next: not a secret request" };
							}
							if (view.outcome !== null) {
								return { kind: "error", status: 409, message: "ask-next: the request has ended" };
							}
							if (!view.canAnswer) {
								return {
									kind: "error",
									status: 403,
									message: "ask-next: this person cannot answer the request",
								};
							}
						} catch {
							return { kind: "error", status: 404, message: "ask-next: no such secret request" };
						}
						const ref = secretRef(requestId);
						const store = await ctx.get(AskNextSecrets, {});
						const existingRow = await store.row({ ref }, ctx);
						const existing = existingRow.found
							? {
									holder: existingRow.holder,
									token: existingRow.token,
									hint: existingRow.hint,
									replaced: existingRow.replaced,
								}
							: undefined;
						if (existing !== undefined && existing !== null && !replace) {
							return {
								kind: "json",
								status: 409,
								value: { error: "exists", hint: existing.hint },
							};
						}
						const things = await ctx.get(Things, {});
						const pi = await things.pi({}, ctx);
						const made = await things.make(
							{
								kind: SecretHolderKind.name,
								workspace: pi,
								name: `Secret: ${name}`,
								input: { request: requestId, name, description },
								by: { kind: "plugin", plugin: askNextPlugin.name },
							},
							ctx,
						);
						const holder = made.thing;
						const secrets = await ctx.get(Secrets, {});
						const bytes = new TextEncoder().encode(value);
						let token = "";
						try {
							token = await secrets.put({ thing: holder, value: bytes }, ctx);
						} finally {
							bytes.fill(0);
						}
						const at = Date.now();
						const replaced = existing === undefined || existing === null ? 0 : existing.replaced + 1;
						await store.save(
							{
								ref,
								request: requestId,
								name,
								description,
								hint: secretHint(value),
								token,
								holder,
								at,
								replaced,
							},
							ctx,
						);
						if (existing !== undefined && existing !== null) {
							await secrets.remove({ thing: existing.holder as ThingId, token: existing.token }, ctx);
						}
						return {
							kind: "json",
							value: { ref, name, hint: secretHint(value) },
						};
					},
				},
			},
		});
	});
}

/** The server's table of consent grants: session- and place-scoped approvals keyed by their deterministic id. */
const ConsentGrants = askNextPlugin.table("consent-grants", {
	version: 1,
	columns: {
		id: str(),
		actionKey: str(),
		kind: str(),
		summary: str(),
		scope: str(),
		session: str(),
		place: str(),
		createdAt: num(),
		expiresAt: num(),
	},
	key: ["id"],
});

/** One stored consent grant row. */
type ConsentGrant = {
	readonly id: string;
	readonly actionKey: string;
	readonly kind: string;
	readonly summary: string;
	readonly scope: "session" | "place";
	readonly session: string;
	readonly place: string;
	readonly createdAt: number;
	readonly expiresAt: number;
};

/** Serves the server-only consent grants API and the card's decision route. */
function serveConsent(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(AskNextConsent, (_params, self) => {
		const rows = self.table(ConsentGrants);
		const getRow = async (id: string, ctx: Ctx<PiRoamPrincipal>) =>
			(await rows.get({ id }, ctx)) as ConsentGrant | undefined;
		const decide = async (
			actionKey: string,
			session: string,
			place: string,
			ctx: Ctx<PiRoamPrincipal>,
			remove: boolean,
		) => {
			const sessionId = grantId("session", actionKey, session, place);
			const placeId = grantId("place", actionKey, session, place);
			const sessionRow = await getRow(sessionId, ctx);
			const placeRow = await getRow(placeId, ctx);
			const matched = grantAllows(
				[sessionRow, placeRow].filter((row): row is ConsentGrant => row !== undefined),
				actionKey,
				session,
				place,
				Date.now(),
			);
			if (matched === undefined) {
				const expired =
					(placeRow !== undefined && placeRow.expiresAt > 0 && placeRow.expiresAt <= Date.now()) ||
					(sessionRow === undefined && placeRow === undefined && false);
				return {
					allowed: false,
					scope: "",
					reason: expired ? "grant expired" : "no live grant for this action",
				};
			}
			if (remove && matched.scope === "session") {
				await self.tx(async (tx) => {
					tx.delete(rows, { id: matched.id });
				}, ctx);
			}
			return { allowed: true, scope: matched.scope, reason: "" };
		};
		return {
			grant: async (value, ctx) => {
				const id = grantId(value.scope, value.actionKey, value.session, value.place);
				const row = {
					id,
					actionKey: value.actionKey,
					kind: value.kind,
					summary: value.summary,
					scope: value.scope,
					session: value.session,
					place: value.place,
					createdAt: Date.now(),
					expiresAt: value.expiresAt,
				};
				await self.tx(async (tx) => {
					tx.put(rows, row);
				}, ctx);
				return { id };
			},
			check: async ({ actionKey, session, place }, ctx) => await decide(actionKey, session, place, ctx, false),
			consume: async ({ actionKey, session, place }, ctx) => await decide(actionKey, session, place, ctx, true),
			list: async ({ session, place }, ctx) => {
				const found: ConsentGrant[] = [];
				for await (const row of rows.rows(
					query(ConsentGrants).orderBy((entry) => entry.id, "asc"),
					ctx,
				)) {
					const grant = row as ConsentGrant;
					if (grant.session === session || grant.place === place) found.push(grant);
				}
				return found.map((row) => ({
					id: row.id,
					actionKey: row.actionKey,
					kind: row.kind,
					summary: row.summary,
					scope: row.scope,
					session: row.session,
					place: row.place,
					createdAt: row.createdAt,
					expiresAt: row.expiresAt,
				}));
			},
			revoke: async ({ id }, ctx) => {
				const row = await getRow(id, ctx);
				if (row === undefined) return false;
				await self.tx(async (tx) => {
					tx.delete(rows, { id });
				}, ctx);
				return true;
			},
		};
	});
	contribute(host, askNextPlugin.id("consent-decision"), (self) => {
		self.contribute(Http, {
			routes: {
				[`POST ${CONSENT_STORE_PATH}`]: {
					handler: async (request, ctx): Promise<HttpResponse> => {
						const principal = ctx.principal as PiRoamPrincipal | undefined;
						if (principal?.kind !== "person") {
							return { kind: "error", status: 403, message: "ask-next: only a person can decide consent" };
						}
						let body: unknown;
						try {
							body = await request.json(16 * 1024);
						} catch {
							return { kind: "error", status: 400, message: "ask-next: malformed consent decision" };
						}
						const raw =
							typeof body === "object" && body !== null && !Array.isArray(body)
								? (body as Record<string, unknown>)
								: {};
						const requestId = typeof raw.request === "string" ? raw.request : "";
						const decision = raw.decision === "allow" ? "allow" : raw.decision === "deny" ? "deny" : "";
						const scope =
							raw.scope === "once" || raw.scope === "session" || raw.scope === "place" ? raw.scope : "";
						const typed = typeof raw.typed === "string" ? raw.typed : "";
						const reason = typeof raw.reason === "string" ? raw.reason : "";
						if (
							requestId === "" ||
							requestId.length > 200 ||
							decision === "" ||
							scope === "" ||
							reason.length > 1000
						) {
							return { kind: "error", status: 400, message: "ask-next: invalid consent decision fields" };
						}
						try {
							const handle = await ctx.get(RequestContract, { request: requestId as RequestId });
							if (handle.read === undefined || handle.answer === undefined) {
								return { kind: "error", status: 404, message: "ask-next: no such consent request" };
							}
							const view = await handle.read({}, ctx);
							if (view.type !== "apo.ask-next.consent") {
								return { kind: "error", status: 400, message: "ask-next: not a consent request" };
							}
							if (view.outcome !== null) {
								return { kind: "error", status: 409, message: "ask-next: the request has ended" };
							}
							if (!view.canAnswer) {
								return {
									kind: "error",
									status: 403,
									message: "ask-next: this person cannot answer the request",
								};
							}
							const input = view.input as ConsentInput;
							const answer: ConsentAnswer = { decision, scope, typed, reason };
							try {
								validateConsentAnswer(input, answer);
							} catch (error) {
								const message = error instanceof Error ? error.message : "invalid consent answer";
								return { kind: "error", status: 400, message: `ask-next: ${message}` };
							}
							if (decision === "allow" && (scope === "session" || scope === "place")) {
								const actionKey = consentActionKey(input.action);
								const grants = await ctx.get(AskNextConsent, {});
								await grants.grant(
									{
										actionKey,
										kind: input.action.kind,
										summary: input.action.summary,
										scope,
										session: view.workspace,
										place: view.place,
										expiresAt: scope === "place" ? Date.now() + PLACE_GRANT_MS : 0,
									},
									ctx,
								);
							}
							await handle.answer({ answer }, ctx);
							return { kind: "json", value: { ok: true } };
						} catch {
							return { kind: "error", status: 404, message: "ask-next: no such consent request" };
						}
					},
				},
			},
		});
	});
}

/** How long the macOS banner program may run before it is stopped. */
const NOTIFY_TIMEOUT_MS = 10_000;

function runProgram(program: string, args: readonly string[]): Promise<void> {
	return new Promise<void>((resolve, reject) => {
		execFile(program, args, { timeout: NOTIFY_TIMEOUT_MS }, (error) => (error === null ? resolve() : reject(error)));
	});
}

/** Serves the owner-only alert API: a macOS banner with the Ask & Next icon and Glass sound on this machine. */
function serveAlerts(host: FacetHost<PiRoamPrincipal>): void {
	// Resolved by the plugin runtime: plugin scripts have no import.meta.url of their own.
	const notifier = pluginFile("mac-notifier/AskNextNotifier.app/Contents/MacOS/AskNextNotifier");
	const icon = pluginFile("icons/ask-next-notification.png");
	host.serve(
		AskNextAlerts,
		() => ({
			notify: async ({ title, body }) => {
				try {
					await runProgram(notifier, notifierArgs(title, body, icon));
				} catch {
					await runProgram("osascript", notifyArgs(title, body));
				}
				return null;
			},
		}),
		{ admit: admitOwner },
	);
}

export default defineFacet((host, self) => {
	serveRequestTypes(self, [
		AskRequest,
		NextStepsRequest,
		ArtifactsRequest,
		VoteRequest,
		SecretRequest,
		ConsentRequest,
		TargetRequest,
		RedlineRequest,
		GrillRequest,
		PreferRequest,
		PrioritizeRequest,
		PointRequest,
		ProceedRequest,
	]);
	serveTools(host);
	serveSecrets(host);
	serveConsent(host);
	serveAlerts(host);
});
