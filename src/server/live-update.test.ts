import { fromPartial } from "@total-typescript/shoehorn";
import { expect, test } from "bun:test";
import { applyArchive, type ArchiveChange } from "../shared/archived";
import { liveUpdateHandler } from "./live-update";

test("a turn starting in an archived conversation brings it back to the sidebar, whoever prompted it", () => {
	let archived = ["s1", "s2"];
	const handle = liveUpdateHandler(
		fromPartial({
			sessions: { turnStarted: () => false, get: () => ({ sessionId: "s1" }) },
			broadcasts: { rosterChanged() {} },
			autoContinue: { turnStarted() {} },
			lists: {
				apply: (_kind: "archived", change: ArchiveChange) => {
					const next = applyArchive(archived, change);
					const changed = next !== archived;
					archived = next;
					return changed;
				},
			},
		}),
	);
	handle("i1", { kind: "turn-started" });
	expect(archived).toEqual(["s2"]);
});
