import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { type LearningState, newTrack } from "../../../src/shared/learning";
import { type DashboardActions, DashboardActionsContext, type DashboardStatus, DashboardStatusContext } from "../dashboard-context";
import { LearningNav } from "./nav";
import { LearningPage } from "./page";

const MATHS = newTrack("maths", "Maths : de la 5e à la 2nde", "5e", "2nde", "2026-12-14T09:00:00.000Z");
const SURF = newTrack("surf", "Surf : passer du niveau 2 au niveau 4", "niveau 2", "niveau 4", "2026-12-14T10:00:00.000Z");

const render = (state: LearningState | null, open: string | null = null): string =>
	renderToStaticMarkup(
		<DashboardActionsContext.Provider value={{ openNewSession: () => {} } as unknown as DashboardActions}>
			<LearningPage state={state} route={{ open }} core={{ sessions: { hosts: [], past: [] }, remoteHosts: [], workspaces: [], routines: [], scheduled: [] }} disabled={false} onChange={async () => {}} />
		</DashboardActionsContext.Provider>,
	);

test("with no track, the page explains a track's first steps", () => {
	const html = render({ tracks: [] });
	expect(html).toContain("Pas encore de parcours");
	expect(html).toContain("L&#x27;examen final, le premier jour, avant toute leçon");
});

test("the open track shows its sections and its mistakes with their outcome, and not the other tracks", () => {
	const maths = {
		...MATHS,
		skills: [{ name: "Fractions", level: 2, firstBucket: "hint" as const }],
		firstTry: { at: "2026-12-14", answer: "4/10", confidence: 2 },
		mistakes: [{ id: "a", at: "2026-12-14", trying: "", said: "3/4 + 1/6 = 4/10", missed: "", confidence: 4, hint: "", recheck: "", outcome: "hint" as const }],
	};
	const html = render({ tracks: [maths, SURF] }, "maths");
	for (const text of ["Aujourd&#x27;hui", "Objectif", "Compétences", "1er jour : avec indice", "Premier essai", "Dernier test sans IA", "Erreurs", "Sources", "Séance du jour", "Avec indice", "2/5 · Je suis", "5e → 2nde"]) expect(html).toContain(text);
	expect(html).not.toContain("niveau 2 → niveau 4");
});

test("mistakes queue the confident ones first, then those to review, then those caught with a hint, and fold those caught alone", () => {
	const mistake = (id: string, outcome: "caught" | "hint" | "missed" | null, confidence = 3) => ({ id, at: "2026-12-14", trying: "", said: `dit ${id}`, missed: "", confidence, hint: "", recheck: "", outcome });
	const html = render({ tracks: [{ ...MATHS, mistakes: [mistake("seul", "caught", 5), mistake("sûre", "hint", 4), mistake("indice", "hint"), mistake("neuve", null), mistake("ratée", "missed")] }] });
	const at = (text: string) => html.indexOf(`« dit ${text} »`);
	expect(at("sûre")).toBeLessThan(at("ratée"));
	expect(at("ratée")).toBeLessThan(at("indice"));
	expect(at("neuve")).toBeLessThan(at("indice"));
	expect(at("indice")).toBeLessThan(html.indexOf("<details"));
	expect(html.indexOf("<details")).toBeLessThan(at("seul"));
	expect(html.match(/Sûr mais faux/g)).toHaveLength(2);
	expect(html).toContain("4 à revoir · 5 en tout");
});

test("an unknown track opens the first one not archived, its whole title in the header", () => {
	const html = render({ tracks: [{ ...MATHS, archived: true }, SURF] }, "gone");
	expect(html).toContain("Surf : passer du niveau 2 au niveau 4</span></h2>");
});

const renderNav = (state: LearningState | null, open: string | null = null): string =>
	renderToStaticMarkup(
		<DashboardActionsContext.Provider value={{ changeModule: async () => {} } as unknown as DashboardActions}>
			<DashboardStatusContext.Provider value={{ connected: true } as DashboardStatus}>
				<LearningNav route={{ open }} state={state} />
			</DashboardStatusContext.Provider>
		</DashboardActionsContext.Provider>,
	);

test("the list offers a new track first, then each track, open ones before archived ones, the shown one current", () => {
	const html = renderNav({ tracks: [{ ...MATHS, archived: true }, SURF] }, "gone");
	expect(html.indexOf("Nouveau parcours")).toBeLessThan(html.indexOf(SURF.title));
	expect(html.indexOf(SURF.title)).toBeLessThan(html.indexOf(MATHS.title));
	expect(html).toContain("niveau 2 → niveau 4");
	expect(html.match(/aria-current="page"[^>]*href="#learning\/surf"|href="#learning\/surf"[^>]*aria-current="page"/)).not.toBeNull();
	expect(renderNav(null)).toContain("Nouveau parcours");
});
