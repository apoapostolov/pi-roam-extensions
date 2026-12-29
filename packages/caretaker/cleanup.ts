// What the automatic cleanup deletes, as pure functions of the archive list Pi's page reads: the archived sessions
// whose archive is at least the chosen number of days old, grouped by the live workspace right above them (where
// removing one is asked, through the parent's Move).

import type { ArchivedRow, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";

/** Milliseconds in a day. */
export const DAY_MS = 24 * 60 * 60 * 1000;

/** The archived sessions of `rows` whose archive is at least `days` days old at `now`. */
export function dueArchivedSessions(rows: readonly ArchivedRow[], days: number, now: number): readonly ArchivedRow[] {
	const cutoff = now - days * DAY_MS;
	return rows.filter((row) => row.kind === SessionWorkspace.name && row.archivedAt <= cutoff);
}

/**
 * The due archived sessions of `rows` at `now`, by the live workspace right above each (`parent`: where Move removes
 * it), the sessions in the list's order.
 */
export function dueArchivedByParent(
	rows: readonly ArchivedRow[],
	days: number,
	now: number,
): ReadonlyMap<WorkspaceId, readonly WorkspaceId[]> {
	const groups = new Map<WorkspaceId, WorkspaceId[]>();
	for (const row of dueArchivedSessions(rows, days, now)) {
		const group = groups.get(row.parent);
		if (group === undefined) groups.set(row.parent, [row.workspace]);
		else group.push(row.workspace);
	}
	return groups;
}
