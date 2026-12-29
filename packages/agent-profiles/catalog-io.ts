// Validated JSON export/import of a profile catalog: a fixed format and version, the profile and length limits,
// localized validation messages, and a normalized default profile that exists, is enabled and main.
import { checkValue, lit, obj } from "@earendil-works/pi-roam/v1";
import { DefaultId, Profiles } from "./contract.ts";
import { messages, type Translate } from "./messages.ts";
import { defaultMain, type Profile, validateProfiles } from "./profile.ts";

export const CATALOG_FORMAT = "apo.agent-profiles.catalog";
export const CATALOG_FORMAT_VERSION = 1;
/** Upper bound for one imported catalog document, in characters. */
export const CATALOG_MAX_CHARS = 16_000_000;

export type CatalogData = { profiles: Profile[]; defaultId: string };

/** The JSON document export produces and import accepts (closed: unknown fields are refused). */
export const CatalogFile = obj({
	format: lit(CATALOG_FORMAT),
	version: lit(CATALOG_FORMAT_VERSION),
	profiles: Profiles,
	defaultId: DefaultId,
});

/** A validated, pretty-printed JSON document holding the whole list, its default and every profile field. */
export function exportCatalog(data: CatalogData, t: Translate = messages.in(undefined)): string {
	const profiles = validateProfiles(data.profiles, t);
	const defaultId = defaultMain(profiles, data.defaultId)?.id ?? "";
	return JSON.stringify({ format: CATALOG_FORMAT, version: CATALOG_FORMAT_VERSION, profiles, defaultId }, null, 2);
}

/** Parses and validates an exported catalog document into the list and default to save. */
export function importCatalog(json: string, t: Translate = messages.in(undefined)): CatalogData {
	if (typeof json !== "string" || json.length > CATALOG_MAX_CHARS)
		throw new Error(t("catalogTooLong", CATALOG_MAX_CHARS));
	let parsed: unknown;
	try {
		parsed = JSON.parse(json);
	} catch {
		throw new Error(t("catalogInvalidJson"));
	}
	if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
		throw new Error(t("catalogInvalidFormat", "the document must be a JSON object"));
	const record = parsed as Record<string, unknown>;
	if (record.format !== CATALOG_FORMAT)
		throw new Error(t("catalogInvalidFormat", `format must be "${CATALOG_FORMAT}"`));
	if (record.version !== CATALOG_FORMAT_VERSION)
		throw new Error(t("catalogUnsupportedVersion", String(record.version)));
	const problem = checkValue(CatalogFile, parsed);
	if (problem !== undefined) throw new Error(t("catalogInvalidFormat", problem));
	const { profiles: input, defaultId: wanted } = parsed as CatalogData;
	const profiles = validateProfiles(input, t);
	return { profiles, defaultId: defaultMain(profiles, wanted)?.id ?? "" };
}
