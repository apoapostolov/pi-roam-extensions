// A checkbox with its name, one line of the project's machines or settings.

import { Checkbox } from "@earendil-works/elanor-react";
import styles from "../shared/projects.module.css";

export function Tick({
	checked,
	disabled,
	label,
	onChange,
	hideLabel = false,
	hint,
	className,
}: {
	readonly checked: boolean;
	readonly disabled: boolean;
	readonly label: string;
	readonly onChange: (checked: boolean) => void;
	/** `true`: the text isn't drawn (the checkbox carries it as its accessible name and as its hover hint). */
	readonly hideLabel?: boolean;
	/** The native hover hint (a `title`) when the text isn't drawn; left out, `label` is the hint. */
	readonly hint?: string;
	/** An extra class from a caller's CSS module (the checkboxes of the shared roles editor size themselves). */
	readonly className?: string;
}) {
	return (
		// biome-ignore lint/a11y/noLabelWithoutControl: Elanor's checkbox is the control.
		<label
			className={className === undefined ? styles.tick : `${styles.tick} ${className}`}
			title={hideLabel ? (hint ?? label) : undefined}
		>
			<Checkbox.Root
				aria-label={hideLabel ? label : undefined}
				checked={checked}
				disabled={disabled}
				onCheckedChange={(on) => onChange(on === true)}
			>
				<Checkbox.Indicator />
			</Checkbox.Root>
			{hideLabel ? null : <span className={styles.itemName}>{label}</span>}
		</label>
	);
}
