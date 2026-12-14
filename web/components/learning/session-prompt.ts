/** What the Séance du jour button asks a new session: today's step of the week on one track, with the learning tool. */
import type { Track } from "../../../src/shared/learning";

/** Each weekday's step of the week, Monday first, as the learning-coach skill sets them out: its short day, its name on the page, and what the session does. */
export const WEEK_STEPS = [
	{ day: "Lun", name: "Essai à froid", what: "lundi : un essai à froid, sans leçon, sur un problème réel" },
	{ day: "Mar", name: "Explication", what: "mardi : l'explication de l'essai de lundi, puis un nouvel essai avec le plus petit indice" },
	{ day: "Mer", name: "Simulateur", what: "mercredi : un simulateur sur le point faible, une petite app HTML en un seul fichier ou un jeu de rôle à voix haute, où deux options plausibles ne se départagent qu'en comprenant vraiment" },
	{ day: "Jeu", name: "Erreur revue", what: "jeudi : une ancienne erreur, revue dans un autre contexte" },
	{ day: "Ven", name: "Test sans IA", what: "vendredi : un test inédit sans IA, comparé au premier essai" },
] as const;

/** Today's step for `day`, a JavaScript weekday, 0 Sunday; the weekend repeats Friday's comparison at the learner's pace. */
const stepOf = (day: number): string => (day >= 1 && day <= 5 ? WEEK_STEPS[day - 1]!.what : "week-end : libre, ou le test de vendredi s'il n'a pas eu lieu");

/** The prompt of a session on `track` today, `day` being today's JavaScript weekday. */
export const dailySessionPrompt = (track: Pick<Track, "id" | "title">, day: number): string =>
	[
		`Séance du jour sur mon parcours « ${track.title} » (id ${track.id}).`,
		`Lis-le d'abord avec l'outil learning (action read, track ${track.id}) et suis le skill learning-coach.`,
		`Aujourd'hui, c'est ${stepOf(day)}.`,
		"La séance dure 30 minutes. Si l'objectif réel ou le premier essai manque, commence par là. Enregistre chaque erreur, cite mes mots, et ne laisse qu'un seul prochain exercice.",
	].join("\n");
