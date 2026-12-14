import { expect, test } from "bun:test";
import { routeFromHash } from "../../routing";
import { learningHash } from "./nav";
import { dailySessionPrompt } from "./session-prompt";

test("learning routes open the first track or one by id, and round-trip", () => {
	for (const [route, hash] of [
		[{ open: null }, "#learning"],
		[{ open: "maths / 5e" }, "#learning/maths%20%2F%205e"],
	] as const) {
		expect(learningHash(route)).toBe(hash);
		expect(routeFromHash(hash)).toEqual({ kind: "page", page: { kind: "learning", ...route } });
	}
});

test("the day's session names the track by id and the weekday's step, and the weekend leaves the pace to the learner", () => {
	const track = { id: "maths", title: "Maths : de la 5e à la 2nde" };
	expect(dailySessionPrompt(track, 1)).toContain("track maths");
	expect(dailySessionPrompt(track, 1)).toContain("lundi : un essai à froid");
	expect(dailySessionPrompt(track, 5)).toContain("vendredi : un test inédit sans IA");
	expect(dailySessionPrompt(track, 0)).toContain("week-end");
});
