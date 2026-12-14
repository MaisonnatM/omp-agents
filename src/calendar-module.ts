/** The Calendar module's server half: none but its id, since its page draws the routines and scheduled sends the core already sends. */
import type { ServerModule } from "./modules";

export const CALENDAR_MODULE: ServerModule<"calendar"> = { id: "calendar" };
