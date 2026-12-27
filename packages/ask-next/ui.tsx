// The pieces both cards share: one option row (a checkbox or radio button, its check, label, pills, tag, subtitle and
// number) and the settled block that shows the person's answer once the request resolved. One look for Ask and Next
// Steps; Elanor's icons and tokens only.

import { CheckIcon } from "@earendil-works/pi-roam/v1/web";
import type { ReactNode } from "react";
import styles from "./ask-next.module.css";

/** Props of one selectable option row. */
export type OptionRowProps = {
	/** Several may be picked (a checkbox); else one of the group (a radio). */
	readonly multiple: boolean;
	readonly selected: boolean;
	/** Excluded by another picked option: shown disabled and never picked. */
	readonly blocked?: boolean;
	/** Not answerable now (a pending send, a reader who may not answer). */
	readonly disabled?: boolean;
	readonly label: string;
	/** The dim second line: a description or a subtitle. */
	readonly meta?: string;
	/** A display-only tag beside the label. */
	readonly tag?: string;
	/** The shortcut number at the end, where the card takes number keys. */
	readonly number?: number;
	/** Pills beside the label (Recommended, Risky). */
	readonly pills?: ReactNode;
	readonly ariaLabel?: string;
	/** Test hooks (`data-ask-choice`, `data-next-steps-option`). */
	readonly attrs?: Readonly<Record<`data-${string}`, string | undefined>>;
	readonly onSelect: () => void;
};

/** One selectable option: the same row in both cards, with the same check, hover, selected and blocked look. */
export function OptionRow({
	multiple,
	selected,
	blocked = false,
	disabled = false,
	label,
	meta,
	tag,
	number,
	pills,
	ariaLabel,
	attrs,
	onSelect,
}: OptionRowProps) {
	return (
		// biome-ignore lint/a11y/useAriaPropsSupportedByRole: a checkbox or radio button; the role and aria-checked are set together
		<button
			type="button"
			role={multiple ? "checkbox" : "radio"}
			aria-checked={selected}
			aria-disabled={blocked || undefined}
			aria-label={ariaLabel}
			disabled={disabled}
			className={styles.option}
			data-selected={selected ? "" : undefined}
			data-blocked={blocked ? "" : undefined}
			data-multiple={multiple ? "" : undefined}
			onClick={() => {
				if (!blocked && !disabled) onSelect();
			}}
			{...attrs}
		>
			<span className={styles.check} aria-hidden="true" data-on={selected ? "" : undefined}>
				{selected ? <CheckIcon /> : null}
			</span>
			<span className={styles.body}>
				<span className={styles.line}>
					<span className={styles.label}>{label}</span>
					{pills}
					{tag === undefined || tag === "" ? null : <span className={styles.tag}>{tag}</span>}
				</span>
				{meta === undefined || meta === "" ? null : <span className={styles.meta}>{meta}</span>}
			</span>
			{number === undefined ? null : (
				<span className={styles.number} aria-hidden="true">
					{number}
				</span>
			)}
		</button>
	);
}

/** The answer once the request settled: a small caps label and the text sent (words as written). */
export function SettledAnswer({
	label,
	text,
	attrs,
}: {
	readonly label: string;
	readonly text: string;
	readonly attrs?: Readonly<Record<`data-${string}`, string | undefined>>;
}) {
	return (
		<div className={styles.settled} {...attrs}>
			<span className={styles.settledLabel}>{label}</span>
			<span className={styles.settledText}>{text}</span>
		</div>
	);
}
