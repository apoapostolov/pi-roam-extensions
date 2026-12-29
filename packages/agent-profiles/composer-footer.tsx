// The agent profile selector in the session composer's footer, before the model picker
// (ComposerParts' `footer` slot, drawn inside Composer.Footer ahead of ComposerFooterView).

import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { SessionPicker } from "./session-picker.tsx";

/** Shown in a working session's composer footer; no picker outside a session. */
export function ComposerProfile({ where }: ComposerButtonProps) {
	return where.session === undefined || where.conversation === undefined ? null : (
		<SessionPicker conversation={where.conversation} session={where.session} />
	);
}
