/** The archived conversations, saved in `archived.json` as `{ sessions }`, as the pins are. */
import { ReducerFile } from "../fs";
import { isObject, isTexts } from "../json";
import { applyArchive, type ArchiveChange } from "../shared/archived";

export class ArchivedFile extends ReducerFile<string[], [ArchiveChange]> {
	constructor(path: string) {
		super(path, {
			parse: value => (isObject(value) && isTexts(value.sessions) ? value.sessions : null),
			toJson: sessions => ({ sessions }),
			holds: "a list of archived conversations",
			empty: [],
			reduce: applyArchive,
		});
	}
}
