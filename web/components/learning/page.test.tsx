import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { type LearningState, newTrack } from "../../../src/shared/learning";
import { type DashboardActions, DashboardActionsContext } from "../dashboard-context";
import { LearningPage } from "./page";

const MATHS = newTrack("maths", "Maths : de la 5e à la 2nde", "5e", "2nde", "2026-12-14T09:00:00.000Z");
const SURF = newTrack("surf", "Surf : passer du niveau 2 au niveau 4", "niveau 2", "niveau 4", "2026-12-14T10:00:00.000Z");

const render = (state: LearningState | null, open: string | null = null): string =>
	renderToStaticMarkup(
		<DashboardActionsContext.Provider value={{ openNewSession: () => {} } as unknown as DashboardActions}>
			<LearningPage state={state} route={{ open }} core={{ sessions: { hosts: [], past: [] }, workspaces: [] }} disabled={false} onChange={async () => {}} />
		</DashboardActionsContext.Provider>,
	);

test("with no track, the page offers to make one", () => {
	const html = render({ tracks: [] });
	expect(html).toContain("Pas encore de parcours");
	expect(html).toContain("Nouveau parcours");
});

test("the open track shows its sections, its mistakes with their outcome, and every track in the list", () => {
	const maths = {
		...MATHS,
		skills: [{ name: "Fractions", level: 2 }],
		firstTry: { at: "2026-12-14", answer: "4/10", confidence: 2 },
		mistakes: [{ id: "a", at: "2026-12-14", trying: "", said: "3/4 + 1/6 = 4/10", missed: "", confidence: 4, hint: "", recheck: "", outcome: "hint" as const }],
	};
	const html = render({ tracks: [maths, SURF] }, "maths");
	for (const text of ["Objectif", "Compétences", "Premier essai", "Prochain exercice", "Erreurs · 1", "Sources", "Tests de fin de semaine", "Séance du jour", "Avec indice", "2/5 · Je suis", "5e → 2nde", "niveau 2 → niveau 4"]) expect(html).toContain(text);
});

test("an unknown track opens the first one not archived", () => {
	const html = render({ tracks: [{ ...MATHS, archived: true }, SURF] }, "gone");
	expect(html).toContain("Surf : passer du niveau 2 au niveau 4</h2>");
});
