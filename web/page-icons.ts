import { IconArrowsRepeat, IconBell, IconBubbles, IconInboxEmpty, IconKanbanView, IconPullRequest, IconSettingsGear1, IconShip } from "central-icons";
import type { IconComponent } from "@/lib/icon-context";

/** The icon of each page of the core: its sidebar tab shows it, and so does every link that opens something on it. A module's tab names its own. */
export const PAGE_ICON = {
	inbox: IconInboxEmpty,
	board: IconKanbanView,
	pipeline: IconShip,
	"pull-requests": IconPullRequest,
	routines: IconArrowsRepeat,
	sessions: IconBubbles,
	notifications: IconBell,
	settings: IconSettingsGear1,
} as const satisfies Record<string, IconComponent>;
