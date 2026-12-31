/// <reference lib="esnext.temporal" />

// Runs on the Pi server. The plugin requires Node 26.15.1 or later, which provides Temporal.

export function pulseZone(text: string): string | undefined {
	const trimmed = text.trim();
	if (trimmed === "" || /^[+-]/.test(trimmed)) return undefined;
	try {
		return new Intl.DateTimeFormat("en", { timeZone: trimmed }).resolvedOptions().timeZone;
	} catch (error) {
		if (!(error instanceof RangeError)) throw error;
		return undefined;
	}
}

/** A wall time in a gap is never silently shifted. An overlap chooses its earlier instant for cron. */
export function firstPulseInstant(local: Temporal.PlainDateTime, zone: string): Temporal.ZonedDateTime | undefined {
	const earlier = local.toZonedDateTime(zone, { disambiguation: "earlier" });
	return earlier.toPlainDateTime().equals(local) ? earlier : undefined;
}

/** Distinguish transitions even if the offset later returns to its former value. */
export function pulseOffsetWindow(slot: Temporal.ZonedDateTime): {
	readonly id: string;
	readonly since: number | undefined;
} {
	const since = slot.add({ milliseconds: 1 }).getTimeZoneTransition("previous")?.epochMilliseconds;
	return { id: `${slot.timeZoneId}:${since ?? "origin"}`, since };
}

type DatedOccurrence = { readonly at: number; readonly offset: string };

type PulseDate =
	| { readonly kind: "exact"; readonly occurrence: DatedOccurrence }
	| { readonly kind: "ambiguous"; readonly earlier: DatedOccurrence; readonly later: DatedOccurrence }
	| { readonly kind: "missing" | "invalid" };

/** Resolve a dated run for the server-backed editor. The caller must choose an offset on overlap. */
export function resolvePulseDate(text: string, timeZone: string): PulseDate {
	const zone = pulseZone(timeZone);
	if (zone === undefined || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(text)) return { kind: "invalid" };
	try {
		const local = Temporal.PlainDateTime.from(text, { overflow: "reject" });
		const first = firstPulseInstant(local, zone);
		if (first === undefined) return { kind: "missing" };
		const earlier = { at: first.epochMilliseconds, offset: first.offset };
		const last = local.toZonedDateTime(zone, { disambiguation: "later" });
		return first.equals(last)
			? { kind: "exact", occurrence: earlier }
			: { kind: "ambiguous", earlier, later: { at: last.epochMilliseconds, offset: last.offset } };
	} catch (error) {
		if (!(error instanceof RangeError)) throw error;
		return { kind: "invalid" };
	}
}
