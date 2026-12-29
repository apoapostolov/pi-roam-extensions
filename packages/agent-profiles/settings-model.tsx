import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type ModelChoice, THINKING_LEVELS } from "@earendil-works/pi-roam/v1/harness";
import {
	ActionRow,
	CheckRow,
	ErrorLine,
	PickRow,
	RowHeading,
	RowList,
	RowNote,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { messages } from "./messages.ts";
import type { Profile, Thinking } from "./profile.ts";

/** A model and thinking are independent overrides. Pi's picker requires a concrete level when it has a model. */
export function ModelFields({
	workspace,
	profile,
	patch,
}: {
	workspace: WorkspaceId;
	profile: Profile;
	patch: (change: Partial<Profile>) => void;
}) {
	const { t } = useMessages(messages);
	const held = useSessionModels(workspace, "new");
	const rows = held.kind === "ready" ? held.rows : undefined;
	const { model, thinking, fallbackModel } = profile;
	const provider = rows?.find((row) => row.provider === model?.provider);
	const info = provider?.models.find((item) => item.model === model?.model);
	// Keep a missing choice visible. Never replace a saved provider with the first one offered here.
	const choice = model
		? {
				provider: model.provider as ModelChoice["provider"],
				model: model.model as ModelChoice["model"],
				thinking: thinking ?? "medium",
			}
		: null;
	const fallbackKey = fallbackModel ? JSON.stringify([fallbackModel.provider, fallbackModel.model]) : "";
	const fallbackOptions: { value: string; label: string }[] = [{ value: "", label: t("settingsNoFallback") }];
	for (const row of rows ?? [])
		for (const item of row.models)
			fallbackOptions.push({
				value: JSON.stringify([row.provider, item.model]),
				label: `${row.name} · ${item.name}`,
			});
	if (fallbackModel && !fallbackOptions.some((option) => option.value === fallbackKey))
		fallbackOptions.push({
			value: fallbackKey,
			label: `${fallbackModel.provider} · ${fallbackModel.model}`,
		});
	function pickFallback(key: string) {
		if (!key) {
			patch({ fallbackModel: undefined });
			return;
		}
		const [providerId, modelId] = JSON.parse(key) as [string, string];
		patch({ fallbackModel: { provider: providerId, model: modelId } });
	}
	function pick(next: ModelChoice) {
		const nextInfo = rows
			?.find((row) => row.provider === next.provider)
			?.models.find((item) => item.model === next.model);
		patch({
			model: { provider: next.provider, model: next.model },
			thinking:
				nextInfo?.reasoning === false
					? undefined
					: model?.model === next.model && model.provider === next.provider
						? next.thinking
						: (thinking ?? next.thinking),
		});
	}
	return (
		<div>
			<RowHeading>{t("settingsModelHeading")}</RowHeading>
			<RowList>
				{rows ? (
					<ModelPicker
						variant="rows"
						models={rows}
						value={choice}
						onChange={pick}
						onNone={() => patch({ model: undefined, fallbackModel: undefined })}
					/>
				) : (
					<ValueRow label={t("settingsModel")} value={model?.model ?? t("settingsCurrentModel")} />
				)}
				{model && (!rows || !info) && (
					<ActionRow
						label={t("settingsRemoveModel")}
						onChoose={() => patch({ model: undefined, fallbackModel: undefined })}
					/>
				)}
				{model && rows && info?.reasoning !== false ? (
					<CheckRow
						label={t("settingsCurrentThinking")}
						description={thinking === undefined ? t("settingsThinkingNote") : undefined}
						checked={thinking === undefined}
						onChange={(inherit) => patch({ thinking: inherit ? undefined : "medium" })}
					/>
				) : !model || !rows ? (
					<PickRow<Thinking | "">
						label={t("settingsThinking")}
						presentation="dropdown"
						options={[
							{ value: "", label: t("settingsCurrentThinking") },
							...THINKING_LEVELS.map((level) => ({ value: level, label: level })),
						]}
						value={thinking ?? ""}
						onPick={(value) => patch({ thinking: value || undefined })}
					/>
				) : thinking && thinking !== "off" ? (
					<ActionRow label={t("settingsRemoveThinking")} onChoose={() => patch({ thinking: undefined })} />
				) : null}
			</RowList>
			{!model && <RowNote>{t("settingsNoModelNote")}</RowNote>}
			{model && info?.reasoning === false && <RowNote>{t("settingsUnsupported")}</RowNote>}
			{model && (!info || (info.reasoning === false && thinking && thinking !== "off")) && rows && (
				<RowNote>{t("settingsMissing")}</RowNote>
			)}
			{model && (
				<>
					<RowHeading>{t("settingsFallbackHeading")}</RowHeading>
					<RowList>
						<PickRow
							label={t("settingsFallbackModel")}
							description={t("settingsFallbackNote")}
							presentation="dropdown"
							options={fallbackOptions}
							value={fallbackKey}
							onPick={pickFallback}
						/>
					</RowList>
				</>
			)}
			<ErrorLine text={held.kind === "failed" ? held.error : held.kind === "unavailable" ? held.why : undefined} />
		</div>
	);
}
