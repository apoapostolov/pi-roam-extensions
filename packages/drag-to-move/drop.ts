// The pure rules of a drop target: where a dragged session would go, and whether the move preview allows it.
// No DOM and no React: the rail resolves a pointer to a destination, the move's own preview answers, and this judges.

/** The session being dragged and the place it lives in now. */
export type MoveSource = {
	readonly workspace: string;
	readonly parent: string;
};

/**
 * The destination under the pointer: `known: false` while a pinned row's own place is still being read (it names its
 * parent, not its own workspace); otherwise its workspace id, whether it is a leaf (a session, which never holds a
 * workspace) and whether it is the rail's root.
 */
export type DropDestination =
	| { readonly known: false }
	| {
			readonly known: true;
			readonly workspace: string;
			readonly leaf: boolean;
			readonly root: boolean;
	  };

/** What the move preview (`useMoveRead`) has answered for the destination, as this rule reads it. */
export type PreviewSummary =
	| { readonly kind: "loading" }
	| { readonly kind: "unavailable"; readonly why: string | undefined }
	| { readonly kind: "failed"; readonly error: string }
	| { readonly kind: "ready"; readonly takesNothing: boolean };

/** What a drop on the destination would do. */
export type Verdict =
	| { readonly kind: "pending" }
	| {
			readonly kind: "invalid";
			readonly reason: "same" | "already" | "leaf" | "refused";
			readonly error?: string;
	  }
	| { readonly kind: "valid"; readonly warn: boolean };

/**
 * Judges the destination: no destination yet (or its parent unread) is pending; a session cannot hold a workspace; a
 * workspace cannot move into itself or where it already is; the preview's refusal is the server's answer; otherwise it
 * is valid, with `warn` where the report says something stays behind.
 */
export function judge(source: MoveSource, destination: DropDestination | null, preview: PreviewSummary): Verdict {
	if (destination === null || !destination.known) return { kind: "pending" };
	if (destination.leaf) return { kind: "invalid", reason: "leaf" };
	if (destination.workspace === source.workspace) return { kind: "invalid", reason: "same" };
	if (destination.workspace === source.parent) return { kind: "invalid", reason: "already" };
	switch (preview.kind) {
		case "loading":
			return { kind: "pending" };
		case "unavailable":
			return { kind: "invalid", reason: "refused", error: preview.why };
		case "failed":
			return { kind: "invalid", reason: "refused", error: preview.error };
		case "ready":
			return { kind: "valid", warn: !preview.takesNothing };
	}
}

/** Whether a verdict lets the browser accept the drop (pending goes through, to resolve once the preview answers). */
export function accepts(verdict: Verdict | undefined): boolean {
	return verdict !== undefined && verdict.kind !== "invalid";
}
