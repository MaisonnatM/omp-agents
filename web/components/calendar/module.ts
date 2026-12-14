/** The Calendar module's page half, which `WEB_MODULES` in `web/modules.ts` lists; its components are in this folder. */
import { IconCalendar1 } from "central-icons";
import { mondayOf } from "../../../src/shared/days";
import type { PageModule } from "../../modules";

/** The Calendar page: the week from Monday `week`, `YYYY-MM-DD`, or this week when `null`. */
export interface CalendarRoute {
	week: string | null;
}

export type CalendarControlId = "calendar.item.open";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const CALENDAR_PAGE: PageModule<"calendar", CalendarRoute, never, CalendarControlId> = {
	id: "calendar",
	tab: { label: "Calendar", icon: IconCalendar1, place: 35 },
	about: "Your week of unattended work: what each routine ran and will run, and the messages, sessions, and continues that wait for their time.",
	listsItself: true,
	home: { week: null },
	/** `#calendar` shows this week, and `#calendar?week=<YYYY-MM-DD>` the week holding that day. */
	address: {
		parse(_rest, query) {
			const week = query.get("week");
			return { week: week && DAY.test(week) && !Number.isNaN(Date.parse(week)) ? mondayOf(week) : null };
		},
		rest: () => null,
		query: route => (route.week === null ? null : `week=${route.week}`),
	},
	title: () => "Calendar",
	views: [{ key: "calendar", label: "Calendar" }],
	view: () => "calendar",
	shortcuts: {
		category: "Calendar",
		goTo: { label: "Go to your calendar", command: "Go to calendar", keys: [{ goTo: "c" }] },
		rows: [],
	},
	controls: [
		{ id: "calendar.item.open", label: "Calendar run, slot, or send", area: "Calendar" },
	],
};
