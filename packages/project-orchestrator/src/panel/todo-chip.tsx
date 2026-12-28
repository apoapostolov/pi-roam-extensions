// A thread's own todo list as the panel shows it: the tasks counted from the todo plugin's board for that conversation
// (`apo.todo`, its `TodoThreadBoard` contract) and drawn as a small borderless chip with a thin bar under the numbers.
// Nothing shows when the plugin isn't installed, denies the hold, or the list holds no task.

import { TodoThreadBoard } from "@apoapostolov/pi-roam-todo/contract";
import { PluginInfo, type PluginName, type SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { TaskAltIcon, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { messages } from "../../messages.ts";
import styles from "../shared/projects.module.css";
import { type TodoTally, todoTally } from "../shared/todos.ts";

/** The todo plugin's name, as its manifest and its contract's namespace have it. */
const TODO_PLUGIN = "apo.todo" as PluginName;

/** What the board is read for: its tasks. */
const ITEMS = ["items"] as const;

/** What the plugin list is read for: whether the todo plugin is installed at all. */
const INFO = ["info"] as const;

/**
 * Thread `conversation`'s own todo list in session `session`, as counted and held live; none while the todo plugin
 * isn't installed, the board isn't there or the list holds no task. The session's own list (the orchestrator's) is
 * another board (`TodoBoard`) and is not read here.
 *
 * The board is held only once `PluginInfo` names the plugin: a hold on a contract no installed plugin serves waits
 * `not_served` and is reported after a while, which an optional plugin must not cause.
 */
export function useTodoTally(session: SessionId, conversation: ConversationKey): TodoTally | undefined {
	const plugin = useHeld(PluginInfo, { name: TODO_PLUGIN }, INFO);
	const installed = plugin.kind === "ready" && plugin.held.data.info !== null;
	const hold = useHeld(TodoThreadBoard, installed ? { session, conversation } : undefined, ITEMS);
	return hold.kind === "ready" ? todoTally(hold.held.data.items) : undefined;
}

/**
 * Tasks done of all, as a small chip without a border: quiet, secondary to the thread it stands beside, the count
 * over a thin soft bar.
 */
export function TodoChip({ done, total }: TodoTally) {
	const { t } = useMessages(messages);
	const percent = total === 0 ? 0 : Math.round((done / total) * 100);
	return (
		<span
			aria-label={t("todoChip", done, total)}
			className={styles.todoChip}
			data-projects-todo=""
			role="img"
			title={t("todoChip", done, total)}
		>
			<span className={styles.todoHead}>
				<TaskAltIcon />
				<span className={styles.todoNumbers}>{`${done}/${total}`}</span>
			</span>
			<span aria-hidden="true" className={styles.todoTrack} data-projects-todo-track="">
				<span className={styles.todoDone} style={{ width: `${percent}%` }} />
			</span>
		</span>
	);
}
