// Evidence attachments for an ask answer: pick, drop or paste files; each uploads through Files.attach and the signed
// upload address, showing uploading/ready/failed state with a preview and a remove control.

import { Button } from "@earendil-works/elanor-react";
import { type Context, idOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Machine, type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { Files } from "@earendil-works/pi-roam/v1/files";
import { useAction, useHeld, useMessages, useThings } from "@earendil-works/pi-roam/v1/web";
import { useRef } from "react";
import styles from "./ask-next.module.css";
import { messages } from "./messages.ts";

export type EvidenceItem = {
	readonly id: string;
	readonly name: string;
	readonly path: string;
	readonly preview: string;
	readonly status: "uploading" | "ready" | "failed";
};

type FilesCalls = {
	attach(args: { readonly name: string }, ctx: Context): Promise<{ url: string; path: string }>;
};

const NO_READ = [] as const;

function useThisDevice(workspace: WorkspaceId): MachineId | undefined {
	const devices = useThings(workspace, { kind: ThisDevice });
	if (devices.kind !== "ready") return undefined;
	const row = devices.rows.at(-1);
	if (row === undefined) return undefined;
	return idOf(Machine, row) as MachineId | undefined;
}

type Props = {
	readonly workspace: WorkspaceId;
	readonly disabled: boolean;
	readonly items: readonly EvidenceItem[];
	readonly onChange: (next: readonly EvidenceItem[]) => void;
};

export function EvidencePicker({ workspace, disabled, items, onChange }: Props) {
	const { t } = useMessages(messages);
	const machine = useThisDevice(workspace);
	const hold = useHeld(Files, machine === undefined ? undefined : { workspace, machine }, NO_READ);
	const files = hold.kind === "ready" ? (hold.held.plain as unknown as FilesCalls) : undefined;
	const action = useAction(hold.kind === "ready" ? hold.held : undefined);
	const inputRef = useRef<HTMLInputElement>(null);

	const update = (id: string, patch: Partial<EvidenceItem>) => {
		onChange(items.map((item) => (item.id === id ? { ...item, ...patch } : item)));
	};
	const upload = async (selected: File[]) => {
		if (disabled || selected.length === 0) return;
		for (const file of selected) {
			const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
			const preview = file.type.startsWith("image/") ? URL.createObjectURL(file) : "";
			onChange([...items, { id, name: file.name, path: "", preview, status: "uploading" }]);
			try {
				if (files === undefined) throw new Error("files unavailable");
				const result = await action.overlap(async (ctx) => await files.attach({ name: file.name }, ctx));
				if (result.kind !== "done") throw new Error("attach failed");
				const response = await fetch(result.value.url, { method: "PUT", body: file });
				if (!response.ok) throw new Error("upload failed");
				update(id, { path: result.value.path, status: "ready" });
			} catch {
				update(id, { status: "failed" });
			}
		}
	};
	const remove = (id: string) => {
		const item = items.find((one) => one.id === id);
		if (item?.preview.startsWith("blob:")) URL.revokeObjectURL(item.preview);
		onChange(items.filter((one) => one.id !== id));
	};

	return (
		<fieldset
			aria-label={t("askEvidence")}
			className={styles.evidenceZone}
			data-ask-evidence=""
			onDragOver={(event) => event.preventDefault()}
			onDrop={(event) => {
				event.preventDefault();
				void upload(Array.from(event.dataTransfer.files));
			}}
			onPaste={(event) => {
				const pasted = Array.from(event.clipboardData.files);
				if (pasted.length > 0) {
					event.preventDefault();
					void upload(pasted);
				}
			}}
		>
			<div className={styles.evidenceHead}>
				<span className={styles.sectionLabel}>{t("askEvidence")}</span>
				<Button
					data-ask-evidence-add=""
					disabled={disabled}
					hierarchy="tertiary"
					onClick={() => inputRef.current?.click()}
					type="button"
				>
					{t("askEvidenceAdd")}
				</Button>
			</div>
			<input
				ref={inputRef}
				className={styles.evidenceInput}
				data-ask-evidence-input=""
				disabled={disabled}
				multiple
				onChange={(event) => {
					void upload(Array.from(event.target.files ?? []));
					event.target.value = "";
				}}
				type="file"
			/>
			<span className={styles.hint}>{t("askEvidenceHint")}</span>
			{items.length === 0 ? null : (
				<ul className={styles.evidenceList} data-ask-evidence-list="">
					{items.map((item) => (
						<li key={item.id} className={styles.evidenceItem} data-evidence-status={item.status}>
							{item.preview === "" ? (
								<span className={styles.evidenceIcon} aria-hidden="true">
									📎
								</span>
							) : (
								<img alt="" className={styles.evidenceThumb} src={item.preview} />
							)}
							<span className={styles.evidenceBody}>
								<span className={styles.evidenceName}>{item.name}</span>
								<span className={styles.evidenceStatus}>
									{item.status === "uploading"
										? t("askEvidenceUploading")
										: item.status === "ready"
											? item.path
											: t("askEvidenceFailed")}
								</span>
							</span>
							<Button
								aria-label={`${t("askEvidenceRemove")} ${item.name}`}
								data-ask-evidence-remove={item.id}
								disabled={disabled && item.status === "uploading"}
								hierarchy="tertiary"
								onClick={() => remove(item.id)}
								type="button"
							>
								{t("askEvidenceRemove")}
							</Button>
						</li>
					))}
				</ul>
			)}
		</fieldset>
	);
}
