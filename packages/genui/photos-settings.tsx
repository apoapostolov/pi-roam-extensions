// The photo search's Settings part (the thing seeded as "GenUI"): the Unsplash access key (needed to ask Unsplash at
// all) and the optional Openverse OAuth app's client ID and secret (Openverse is asked anonymously without them;
// with them it gets its own token and higher limits), each kept in Pi's vault, its ending when set, and the button
// that removes it. Wikimedia Commons needs no key.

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
export const PHOTOS_READ = ["unsplashKeySet", "unsplashKeyHint", "openverseKeySet", "openverseKeyHint"] as const;

/** How short an Unsplash access key can be and still be a key (real ones are 43 characters). */
const MIN_KEY = 8;
/** How short an Openverse app's client ID can be. */
const MIN_ID = 4;

/** The GenUI settings part: the Unsplash access key and the optional Openverse app credentials, saved in Pi's vault. */
export function GenuiPhotosSettings({
	held,
	readOnly,
}: ThingSettingsProps<typeof GenuiPhotosKind, typeof PHOTOS_READ>) {
	const { t } = useMessages(messages);
	const set = useWatch(held.can.read?.unsplashKeySet) ?? false;
	const hint = useWatch(held.can.read?.unsplashKeyHint) ?? "";
	const ovSet = useWatch(held.can.read?.openverseKeySet) ?? false;
	const ovHint = useWatch(held.can.read?.openverseKeyHint) ?? "";
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	const [typed, setTyped] = useState("");
	const [ovId, setOvId] = useState("");
	const [ovSecret, setOvSecret] = useState("");
	const [problem, setProblem] = useState<string | undefined>(undefined);
	const clean = typed.trim();
	const cleanId = ovId.trim();
	const cleanSecret = ovSecret.trim();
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
	const saveOpenverse = () => {
		if (edit === undefined || action.pending) return;
		if (cleanId.length < MIN_ID || cleanSecret.length < MIN_KEY) {
			setProblem(t("photosOpenverseTooShort"));
			return;
		}
		setProblem(undefined);
		void action
			.run((ctx) => edit.setOpenverseKey({ id: cleanId, secret: cleanSecret }, ctx))
			.then((result) => {
				if (result.kind === "done") {
					setOvId("");
					setOvSecret("");
				}
			});
	};
	const removeOpenverse = () => {
		if (edit === undefined || action.pending) return;
		setProblem(undefined);
		void action.run((ctx) => edit.removeOpenverseKey({}, ctx));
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
			<RowHeading>{t("photosOpenverseHeading")}</RowHeading>
			<RowList>
				<ValueRow
					data={{ "data-genui-openverse-state": "" }}
					description={t("photosOpenverseDescription")}
					label={t("photosOpenverseIdLabel")}
					value={ovSet ? t("photosOpenverseSaved", ovHint) : t("photosOpenverseNotSet")}
				/>
				{edit === undefined ? null : (
					<>
						<InputRow
							data={{ "data-genui-openverse-id": "" }}
							label={t("photosOpenverseIdLabel")}
							onChange={(value) => {
								setOvId(value);
								setProblem(undefined);
							}}
							onSubmit={saveOpenverse}
							value={ovId}
						/>
						<InputRow
							data={{ "data-genui-openverse-secret": "" }}
							end={
								<Button
									data-genui-openverse-save=""
									disabled={cleanId.length < MIN_ID || cleanSecret.length < MIN_KEY}
									hierarchy="secondary"
									onClick={saveOpenverse}
									pending={action.pending}
								>
									{t("photosOpenverseSave")}
								</Button>
							}
							label={t("photosOpenverseSecretLabel")}
							onChange={(value) => {
								setOvSecret(value);
								setProblem(undefined);
							}}
							onSubmit={saveOpenverse}
							secret
							value={ovSecret}
						/>
					</>
				)}
			</RowList>
			{ovSet && edit !== undefined ? (
				<RowList>
					<ValueRow
						data={{ "data-genui-openverse-remove-row": "" }}
						label={t("photosOpenverseSet")}
						more={{
							label: t("photosOpenverseRemove"),
							onChoose: removeOpenverse,
						}}
						value={t("photosOpenverseSaved", ovHint)}
					/>
				</RowList>
			) : null}
			<ErrorLine text={problem ?? action.error} />
		</Stack>
	);
}
