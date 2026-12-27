// The photo search's Settings part (the GenUI Photos thing): the Unsplash access key entered once and kept in Pi's
// vault, the key's ending when one is set, and the button that removes it. The search asks Wikimedia Commons and
// Openverse with or without a key; with one it asks Unsplash too.

import { Button, Stack } from "@earendil-works/elanor-react";
import {
	ErrorLine,
	InputRow,
	RowHeading,
	RowList,
	RowNote,
	type ThingSettingsProps,
	useAction,
	useMessages,
	useWatch,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { GenuiPhotosKind } from "./contract.ts";
import { messages } from "./messages.ts";

/** What the part reads: its registration's `read` (`web.tsx`). */
export const PHOTOS_READ = ["unsplashKeySet", "unsplashKeyHint"] as const;

/** How short an Unsplash access key can be and still be a key (real ones are 43 characters). */
const MIN_KEY = 8;

/** The GenUI Photos Settings part: the Unsplash access key, saved into Pi's vault. */
export function GenuiPhotosSettings({
	held,
	readOnly,
}: ThingSettingsProps<typeof GenuiPhotosKind, typeof PHOTOS_READ>) {
	const { t } = useMessages(messages);
	const set = useWatch(held.can.read?.unsplashKeySet) ?? false;
	const hint = useWatch(held.can.read?.unsplashKeyHint) ?? "";
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	const [typed, setTyped] = useState("");
	const [problem, setProblem] = useState<string | undefined>(undefined);
	const clean = typed.trim();
	const save = () => {
		if (edit === undefined || action.pending) return;
		if (clean.length < MIN_KEY) {
			setProblem(t("photosUnsplashTooShort"));
			return;
		}
		setProblem(undefined);
		void action
			.run((ctx) => edit.setUnsplashKey({ key: clean }, ctx))
			.then((result) => {
				if (result.kind === "done") setTyped("");
			});
	};
	const remove = () => {
		if (edit === undefined || action.pending) return;
		setProblem(undefined);
		void action.run((ctx) => edit.removeUnsplashKey({}, ctx));
	};
	return (
		<Stack aria-busy={action.pending} data-genui-photos-settings="" gap="xxSmall">
			<RowNote>{t("photosSearchNote")}</RowNote>
			<RowHeading>{t("photosUnsplashHeading")}</RowHeading>
			<RowList>
				<ValueRow
					data={{ "data-genui-unsplash-state": "" }}
					description={t("photosUnsplashDescription")}
					label={t("photosUnsplashLabel")}
					value={set ? t("photosUnsplashSaved", hint) : t("photosUnsplashNotSet")}
				/>
				{edit === undefined ? null : (
					<InputRow
						data={{ "data-genui-unsplash-key": "" }}
						end={
							<Button
								data-genui-unsplash-save=""
								disabled={clean.length < MIN_KEY}
								hierarchy="secondary"
								onClick={save}
								pending={action.pending}
							>
								{t("photosSaveKey")}
							</Button>
						}
						label={t("photosUnsplashLabel")}
						onChange={(value) => {
							setTyped(value);
							setProblem(undefined);
						}}
						onSubmit={save}
						placeholder={t("photosUnsplashPlaceholder")}
						secret
						value={typed}
					/>
				)}
			</RowList>
			{set && edit !== undefined ? (
				<RowList>
					<ValueRow
						data={{ "data-genui-unsplash-remove-row": "" }}
						label={t("photosUnsplashSet")}
						more={{
							label: t("photosRemoveKey"),
							onChoose: remove,
						}}
						value={t("photosUnsplashSaved", hint)}
					/>
				</RowList>
			) : null}
			<ErrorLine text={problem ?? action.error} />
		</Stack>
	);
}
