// The project model role shown in the composer footer when the conversation has no agent-profile binding.

import { PersonIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import styles from "./picker.module.css";

export function RoleLabel({ name }: { name: string }) {
	const { t } = useMessages(messages);
	return (
		<span
			className={`${styles.trigger} ${styles.role}`}
			data-project-role={name}
			title={t("pickerProjectRole", name)}
		>
			<PersonIcon />
			<span className={styles.name}>{name}</span>
		</span>
	);
}
