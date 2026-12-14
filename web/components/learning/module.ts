/** The Learning module's page half, which `WEB_MODULES` in `web/modules.ts` lists; its components are in this folder. */
import { IconGraduateCap } from "central-icons";
import { applyLearningChanges } from "../../../src/learning";
import type { LearningChange, LearningState } from "../../../src/shared/learning";
import { decodeSegment } from "../../hash-segment";
import type { StoredPageModule } from "../../modules";

/** The Learning page: track `open`, or the first open track when `null`. */
export interface LearningRoute {
	open: string | null;
}

export type LearningControlId = "learning.track.new" | "learning.track.open" | "learning.track.edit" | "learning.goal.edit" | "learning.session.start";

export const LEARNING_PAGE: StoredPageModule<"learning", LearningRoute, LearningState, LearningChange[], never, LearningControlId> = {
	id: "learning",
	tab: { label: "Apprentissage", icon: IconGraduateCap, place: 65 },
	about: "What you are learning, one track each, with its real goal, first try, mistakes, next exercise, and weekly tests, which a session's learning tool reads and fills in.",
	offNote: "While Learning is off, new sessions don't get the learning tool; running sessions keep it.",
	listsItself: true,
	home: { open: null },
	/** `#learning` opens the first open track, and `#learning/<id>` opens that track. */
	address: {
		parse: rest => ({ open: rest ? decodeSegment(rest) : null }),
		rest: route => (route.open === null ? null : encodeURIComponent(route.open)),
		query: () => null,
	},
	title: () => "Apprentissage",
	views: [{ key: "learning", label: "Learning" }],
	view: () => "learning",
	shortcuts: {
		category: "Learning",
		goTo: { label: "Go to your learning tracks", command: "Go to learning", keys: [{ goTo: "a" }] },
		rows: [],
	},
	controls: [
		{ id: "learning.track.new", label: "Learning Nouveau parcours button", area: "Learning" },
		{ id: "learning.track.open", label: "Learning track in the list", area: "Learning" },
		{ id: "learning.track.edit", label: "Learning track Modifier button", area: "Learning" },
		{ id: "learning.goal.edit", label: "Learning Objectif Modifier button", area: "Learning" },
		{ id: "learning.session.start", label: "Learning Séance du jour button", area: "Learning" },
	],
	store: {
		apply(state, changes) {
			const applied = applyLearningChanges(state, changes);
			return "ok" in applied ? applied.ok : null;
		},
	},
};
