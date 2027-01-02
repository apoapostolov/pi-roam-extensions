// The entry a reminder is stored as. A module of its own: the page draws it, the worker writes it.

import { thisPlugin } from "./plugin.ts";
import type { ReminderData } from "./reminder.ts";

export const ReminderEntry = thisPlugin.entry<ReminderData>("said");
