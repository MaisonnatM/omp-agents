/** The Learning module's server half: `learning.json`, and the `learning` tool's inbox and extension. */
import { join } from "node:path";
import { parseLearningChange } from "./learning-parse";
import type { StoredModule } from "./modules";
import { LEARNING_FLAGS } from "./omp/learning-extension";
import { configDir } from "./paths";
import { LearningFile } from "./server/learning-file";
import { LearningInbox } from "./server/learning-inbox";
import { shippedFile } from "./server/resources";
import type { LearningChange, LearningState } from "./shared/learning";

/** The tracks. */
const LEARNING_FILE = join(configDir, "learning.json");
/** Where the `learning` tool leaves its changes, one JSON file each, so the server stays the only writer of {@link LEARNING_FILE}. */
const LEARNING_INBOX = join(configDir, "learning-inbox");
/** The omp extension every session loads, which gives it the `learning` tool. */
const LEARNING_EXTENSION = { source: join(import.meta.dir, "omp", "learning-extension.ts"), bundle: "learning-extension.js" };

export const LEARNING_MODULE: StoredModule<"learning", LearningState, LearningChange[]> = {
	id: "learning",
	store: {
		open: () => new LearningFile(LEARNING_FILE),
		parse(changes) {
			if (!Array.isArray(changes) || changes.length === 0) return null;
			const parsed: LearningChange[] = [];
			for (const value of changes) {
				const change = parseLearningChange(value);
				if (!("ok" in change)) return null;
				parsed.push(change.ok);
			}
			return parsed;
		},
		inbox: (state, apply, options) => new LearningInbox(LEARNING_INBOX, state, apply, options),
	},
	join: { rpc: { args: ["-e", shippedFile(LEARNING_EXTENSION), `--${LEARNING_FLAGS.file}`, LEARNING_FILE, `--${LEARNING_FLAGS.inbox}`, LEARNING_INBOX], tools: [] }, attach() {} },
	shipped: [LEARNING_EXTENSION],
};
