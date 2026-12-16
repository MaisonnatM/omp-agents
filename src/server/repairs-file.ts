/** The sessions repair actions started, saved in `repairs.json` as `{ sessions }`, oldest first, which the sidebar lists under **Repairs**. */
import { ReducerFile } from "../fs";
import { isObject, isTexts } from "../json";

/** How many it keeps; the oldest go first, long after their sessions left the sidebar. */
const MAX_REPAIRS = 500;

/** `sessions` with `sessionId` last, or `sessions` itself when it holds it already. */
export const addRepair = (sessions: string[], sessionId: string): string[] => (sessions.includes(sessionId) ? sessions : [...sessions, sessionId].slice(-MAX_REPAIRS));

export class RepairsFile extends ReducerFile<string[], [string]> {
	constructor(path: string) {
		super(path, {
			parse: value => (isObject(value) && isTexts(value.sessions) ? value.sessions : null),
			toJson: sessions => ({ sessions }),
			holds: "a list of repair sessions",
			empty: [],
			reduce: addRepair,
		});
	}
}
