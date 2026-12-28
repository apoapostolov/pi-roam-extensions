// The preference card: pairs of images or style cards compared one at a time. A/B/Tie/Neither can be picked with
// buttons or keys 1–4, each pair takes an optional comment, and every pair is sent as one preference profile answer.

import { Button, TextArea } from "@earendil-works/elanor-react";
import { type Context, idOf, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Machine, type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { Files } from "@earendil-works/pi-roam/v1/files";
import type { RequestFormProps } from "@earendil-works/pi-roam/v1/web";
import { ErrorLine, useAction, useHeld, useMessages, useThings } from "@earendil-works/pi-roam/v1/web";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import styles from "./ask-next.module.css";
import type { PreferAnswer, PreferInput, PreferItem } from "./contract.ts";
import { messages } from "./messages.ts";
import { type PreferChoice, preferComplete, preferSummary } from "./prefer.ts";
import { SettledAnswer } from "./ui.tsx";

type Props = RequestFormProps<PreferInput, PreferAnswer>;
const NO_READ = [] as const;

type FilesCalls = {
	download(
		args: { readonly path: string; readonly lasts?: "once" | "hour" | "day" },
		ctx: Context,
	): Promise<{ url: string }>;
};

function useThisDevice(workspace: WorkspaceId): MachineId | undefined {
	const devices = useThings(workspace, { kind: ThisDevice });
	if (devices.kind !== "ready") return undefined;
	const row = devices.rows.at(-1);
	if (row === undefined) return undefined;
	return idOf(Machine, row) as MachineId | undefined;
}

function PreferWithoutSession(props: Props) {
	return <PreferCard {...props} machine={useThisDevice(props.workspace)} />;
}

function PreferWithSession(props: Props & { readonly session: SessionId }) {
	const location = useConversationLocation(props.session, undefined);
	const device = useThisDevice(props.workspace);
	const machine = location.kind === "ready" && location.chosen ? location.chosen.machine : device;
	return <PreferCard {...props} machine={machine} />;
}

export function PreferForm(props: Props) {
	if (props.session === undefined) return <PreferWithoutSession {...props} />;
	return <PreferWithSession {...props} session={props.session} />;
}

function PreferCard({
	workspace,
	input,
	status,
	canAnswer,
	pending,
	failed,
	answer,
	mine,
	machine,
}: Props & { readonly machine: MachineId | undefined }) {
	const { t } = useMessages(messages);
	const [current, setCurrent] = useState(0);
	const [choices, setChoices] = useState<Record<number, { choice: PreferChoice | ""; comment: string }>>({});
	const [urls, setUrls] = useState<Readonly<Record<string, string>>>({});
	const [failedPaths, setFailedPaths] = useState<Readonly<Record<string, boolean>>>({});
	const requested = useRef(new Set<string>());
	const hold = useHeld(Files, machine === undefined ? undefined : { workspace, machine }, NO_READ);
	const files = hold.kind === "ready" ? (hold.held.plain as unknown as FilesCalls) : undefined;
	const action = useAction(hold.kind === "ready" ? hold.held : undefined);

	const items: PreferItem[] = [];
	for (const pair of input.pairs) {
		for (const item of [pair.a, pair.b]) {
			if (item.path !== "" && !items.some((one) => one.path === item.path)) items.push(item);
		}
	}
	// biome-ignore lint/correctness/useExhaustiveDependencies: guarded per path by the ref; follows the Files hold
	useEffect(() => {
		if (files === undefined) return;
		for (const item of items) {
			if (requested.current.has(item.path)) continue;
			requested.current.add(item.path);
			const path = item.path;
			void action
				.overlap(async (ctx) => (await files.download({ path, lasts: "hour" }, ctx)).url)
				.then((result) => {
					if (result.kind === "done") setUrls((before) => ({ ...before, [path]: result.value }));
					else setFailedPaths((before) => ({ ...before, [path]: true }));
				});
		}
	}, [files, action, items, urls]);

	if (status !== "open") {
		let text = "";
		if (typeof mine === "object" && mine !== null && Array.isArray((mine as PreferAnswer).picks)) {
			try {
				text = preferSummary(input, mine as PreferAnswer);
			} catch {
				text = "";
			}
		}
		return <SettledAnswer attrs={{ "data-prefer-settled": "" }} label={t("preferSettled")} text={text} />;
	}

	const total = input.pairs.length;
	const pair = input.pairs[current] ?? input.pairs[0]!;
	const state = choices[current] ?? { choice: "" as const, comment: "" };
	const disabled = !canAnswer || pending;
	const pick = (choice: PreferChoice) => {
		if (disabled) return;
		setChoices((before) => ({ ...before, [current]: { choice, comment: before[current]?.comment ?? "" } }));
	};
	const comment = (text: string) => {
		setChoices((before) => ({
			...before,
			[current]: { choice: before[current]?.choice ?? "", comment: text },
		}));
	};
	const list = input.pairs.flatMap((_, index) => {
		const one = choices[index];
		return one === undefined || one.choice === "" ? [] : [{ index, choice: one.choice, comment: one.comment.trim() }];
	});
	const complete = preferComplete(list, total);
	const submit = () => {
		if (disabled || !complete) return;
		void Promise.resolve(answer({ picks: list })).catch(() => undefined);
	};
	const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
		const target = event.target as HTMLElement | null;
		if (target !== null && (target.tagName === "TEXTAREA" || target.tagName === "INPUT")) return;
		if (event.key === "1") pick("a");
		else if (event.key === "2") pick("b");
		else if (event.key === "3") pick("tie");
		else if (event.key === "4") pick("neither");
	};
	const option = (choice: PreferChoice, label: string, keyLabel: string) => (
		<Button
			data-prefer-choice={choice}
			disabled={disabled}
			hierarchy={state.choice === choice ? "secondary" : "tertiary"}
			onClick={() => pick(choice)}
			type="button"
		>
			{`${keyLabel} · ${label}`}
		</Button>
	);
	const renderItem = (item: PreferItem) => (
		<div className={styles.preferCard} data-prefer-item={item.label}>
			{item.path === "" ? null : urls[item.path] !== undefined ? (
				<img alt={item.label} className={styles.preferImage} src={urls[item.path]} />
			) : (
				<div className={styles.preferPlaceholder}>
					{failedPaths[item.path] === true ? t("preferUnavailable") : item.label}
				</div>
			)}
			<span className={styles.preferLabel}>{item.label}</span>
			{item.description === "" ? null : <span className={styles.preferDescription}>{item.description}</span>}
		</div>
	);

	return (
		<fieldset
			className={styles.root}
			data-prefer-form=""
			aria-label={input.title}
			onKeyDown={onKeyDown}
			tabIndex={-1}
		>
			<legend className={styles.legend}>{input.title}</legend>
			{input.intro === "" ? null : <p className={styles.hint}>{input.intro}</p>}
			<span className={styles.artifactsStatusLine} data-prefer-progress="">
				{t("preferProgress", current + 1, total)}
			</span>
			<p className={styles.hint}>{t("preferIntro")}</p>
			<div className={styles.preferCards} data-prefer-pair={current}>
				{renderItem(pair.a)}
				{renderItem(pair.b)}
			</div>
			<fieldset className={styles.preferChoices} aria-label={input.title}>
				{option("a", pair.a.label, "1")}
				{option("b", pair.b.label, "2")}
				{option("tie", t("preferTie"), "3")}
				{option("neither", t("preferNeither"), "4")}
			</fieldset>
			<TextArea
				aria-label={t("preferComment")}
				className={styles.otherInput}
				data-prefer-comment=""
				disabled={disabled}
				onValueChange={comment}
				placeholder={t("preferCommentPlaceholder")}
				rows={2}
				value={state.comment}
			/>
			{failed ? <ErrorLine text={t("preferFailed")} /> : null}
			<div className={styles.actions}>
				<p className={styles.artifactSummary}>{t("preferProgress", current + 1, total)}</p>
				<div className={styles.actionButtons}>
					<Button
						data-prefer-back=""
						disabled={disabled || current === 0}
						hierarchy="tertiary"
						onClick={() => setCurrent((at) => Math.max(0, at - 1))}
						type="button"
					>
						{t("preferBack")}
					</Button>
					{current < total - 1 ? (
						<Button
							data-prefer-next=""
							disabled={disabled || state.choice === ""}
							onClick={() => setCurrent((at) => Math.min(total - 1, at + 1))}
							type="button"
						>
							{t("preferNext")}
						</Button>
					) : (
						<Button
							data-prefer-submit=""
							disabled={disabled || !complete}
							onClick={submit}
							pending={pending}
							type="button"
						>
							{t("preferSubmit")}
						</Button>
					)}
				</div>
			</div>
		</fieldset>
	);
}
