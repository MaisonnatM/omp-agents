/**
 * The Learning module's reducer: whether the state refuses a change, and the state a change leaves. Both the page and
 * the server run it, so the page shows a change at once and the server keeps the same. An add whose entry the state
 * already holds identically changes nothing, so a request sent twice applies once.
 */
import { canonicalJson, type Parsed } from "./json";
import type { LearningChange, LearningState, Track } from "./shared/learning";

const same = (a: unknown, b: unknown): boolean => canonicalJson(a) === canonicalJson(b);

/** Why the state refuses `change`, or `null` when it applies. */
export function learningRefusal(state: LearningState, change: LearningChange): string | null {
	if (change.op === "add-track") {
		const stored = state.tracks.find(({ id }) => id === change.track.id);
		return stored === undefined || same(stored, change.track) ? null : `a track already has id ${change.track.id}`;
	}
	const track = state.tracks.find(({ id }) => id === change.trackId);
	if (track === undefined) return `no track has id ${change.trackId}`;
	switch (change.op) {
		case "set-skills": {
			const names = change.skills.map(({ name }) => name.trim().toLowerCase());
			return new Set(names).size === names.length ? null : "two skills have the same name";
		}
		case "set-first-try":
			return track.firstTry === null || same(track.firstTry, change.firstTry) ? null : "the first try is already saved and is never overwritten";
		case "add-source": {
			const stored = track.sources.find(({ id }) => id === change.source.id);
			return stored === undefined || same(stored, change.source) ? null : `a source already has id ${change.source.id}`;
		}
		case "remove-source":
			return track.sources.some(({ id }) => id === change.sourceId) ? null : `no source has id ${change.sourceId}`;
		case "add-mistake": {
			const stored = track.mistakes.find(({ id }) => id === change.mistake.id);
			return stored === undefined || same(stored, change.mistake) ? null : `a mistake already has id ${change.mistake.id}`;
		}
		case "edit-mistake":
		case "remove-mistake": {
			const id = change.op === "edit-mistake" ? change.mistake.id : change.mistakeId;
			return track.mistakes.some(mistake => mistake.id === id) ? null : `no mistake has id ${id}`;
		}
		case "add-test": {
			const stored = track.tests.find(({ id }) => id === change.test.id);
			return stored === undefined || same(stored, change.test) ? null : `a test already has id ${change.test.id}`;
		}
		case "edit-track":
		case "remove-track":
		case "set-goal":
		case "set-next":
			return null;
	}
}

/** `items` with `item` in place of the one of the same id, or added last when none has it. */
function put<T extends { id: string }>(items: T[], item: T): T[] {
	return items.some(({ id }) => id === item.id) ? items.map(entry => (entry.id === item.id ? item : entry)) : [...items, item];
}

/** The track `change` leaves; `change` is one the state does not refuse. */
function changedTrack(track: Track, change: Exclude<LearningChange, { op: "add-track" | "remove-track" }>): Track {
	switch (change.op) {
		case "edit-track":
			return { ...track, title: change.title, start: change.start, target: change.target, archived: change.archived };
		case "set-goal":
			return { ...track, goal: change.goal };
		case "set-skills":
			return { ...track, skills: change.skills };
		case "set-first-try":
			return { ...track, firstTry: change.firstTry };
		case "add-source":
			return { ...track, sources: put(track.sources, change.source) };
		case "remove-source":
			return { ...track, sources: track.sources.filter(({ id }) => id !== change.sourceId) };
		case "add-mistake":
		case "edit-mistake":
			return { ...track, mistakes: put(track.mistakes, change.mistake) };
		case "remove-mistake":
			return { ...track, mistakes: track.mistakes.filter(({ id }) => id !== change.mistakeId) };
		case "set-next":
			return { ...track, next: change.next };
		case "add-test":
			return { ...track, tests: put(track.tests, change.test) };
	}
}

/** The state `change` leaves, the same object when it changes nothing; `change` is one {@link learningRefusal} accepts. */
export function applyLearning(state: LearningState, change: LearningChange): LearningState {
	let tracks: Track[];
	if (change.op === "add-track") tracks = put(state.tracks, change.track);
	else if (change.op === "remove-track") tracks = state.tracks.filter(({ id }) => id !== change.trackId);
	else tracks = state.tracks.map(track => (track.id === change.trackId ? changedTrack(track, change) : track));
	return same(tracks, state.tracks) ? state : { tracks };
}

/** The state `changes` leave, applied in order, all or none: the first refusal stops them. */
export function applyLearningChanges(state: LearningState, changes: LearningChange[]): Parsed<LearningState, { error: string }> {
	let next = state;
	for (const change of changes) {
		const why = learningRefusal(next, change);
		if (why !== null) return { error: why };
		next = applyLearning(next, change);
	}
	return { ok: next };
}
