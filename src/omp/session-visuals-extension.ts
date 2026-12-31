// omp-agents session visuals: tells a session the dashboard started which fenced blocks its conversation draws as a
// diagram, a chart, or a skill map, and, on a Cursor model, where to find the dashboard's tools. The dashboard loads it
// with `omp -e` (`withSessionVisuals` in src/dashboard-process.ts), so a session started in a terminal never reads it.
import { MAX_BEFORE_AFTER, MAX_CHART_ROWS, MAX_CHART_SERIES, MAX_MERMAID_SOURCE, MAX_REVIEW_PAGES, MAX_SKILL_MAP_SUBSKILLS, SKILL_LEVELS } from "../shared/session-visuals";

/** The part of omp's `ExtensionAPI` this uses, by hand: `tsc` cannot resolve omp's own package here. */
interface ExtensionApi {
	on(
		event: "before_agent_start",
		handler: (event: { systemPrompt: string[] }, ctx: { model?: { api: string } }) => { systemPrompt: string[] },
	): void;
}

/** omp's API for Cursor models, whose backend shows the model only its own native tools. */
const CURSOR_API = "cursor-agent";

const VISUALS_PROMPT = [
	"This session's conversation is shown in the omp-agents dashboard, which draws three kinds of fenced code block in a message as a picture; use one only when a diagram, a chart, or a skill map makes the answer clearer than text.",
	`- \`\`\`mermaid: a flowchart (\`graph TD\` or \`flowchart LR\`, with any of TD, TB, LR, BT, RL), \`sequenceDiagram\`, \`stateDiagram-v2\`, \`classDiagram\`, or \`erDiagram\`, as the first line, in at most ${MAX_MERMAID_SOURCE.toLocaleString("en-US")} characters. Other diagram types, such as pie, gantt, and xychart, are not drawn.`,
	`- \`\`\`chart: one JSON object, \`{"type": "bar" | "line" | "area" | "pie", "title"?: string, "description"?: string, "x": string, "series": [{"key": string, "label"?: string}], "data": [{...}]}\`, with no other keys and no comments. Each row holds exactly the \`x\` key, a string or a number, and every series key, a finite number. Keys use letters, digits, _ and -. There are 1 to ${MAX_CHART_SERIES} series and 1 to ${MAX_CHART_ROWS} rows; a pie has exactly one series, and its \`x\` names each slice.`,
	`- \`\`\`skill-map: one JSON object, \`{"topic": string, "subskills": [{"name": string, "level": 0-5, "focus"?: boolean}], "note"?: string}\`, with no other keys and no comments: a learner's level in each subskill of a topic, such as while tutoring. Each level is a whole number: ${SKILL_LEVELS.map((name, level) => `${level} ${name}`).join(", ")}. There are 1 to ${MAX_SKILL_MAP_SUBSKILLS} subskills; \`focus\` marks the one being worked on now, and \`note\` is one short line shown under the map.`,
	"A block that breaks these rules shows as its source with the error.",
	`After you change something a person should look at in the app, such as a page, a dialog, or a layout, add a \`\`\`review-pages block to your reply, before any \`Suggestions:\` block: a JSON array of \`{"label": string, "url": string, "note"?: string}\`, one per page to look at, at most ${MAX_REVIEW_PAGES}. Each \`url\` is the running dev server on this computer (\`http://localhost:<port>/...\`); \`note\` says how to reach a state the address cannot open, such as "Click Settings, then open the Sync tab". The Browser shows a Review visuals button that opens each page in its own Browser tab.`,
	`When you change how a screen looks, you must screenshot it before the change and again after, in the same state and size, and add a \`\`\`before-after block: a JSON array of \`{"title": string, "before": string, "after": string, "description"?: string}\`, one per change, at most ${MAX_BEFORE_AFTER}. \`before\` and \`after\` are absolute paths of those PNG screenshots on this computer; \`description\` says what changed in one or two sentences. Take the before screenshot first, before you edit, or from the base branch. The session's Review tab shows each pair under a wipe line, and the user sends tweak requests from it.`,
	"When the change has an open pull request, also put each pair in its description with `gh pr edit <number> -R <owner>/<repo> --attach <file>#<alt text>`, one `--attach` per image, the before first and an alt text naming the pair and the side; it appends each image and keeps the rest of the description. Before attaching, read the description with `pr_description` and remove, with `replace-text`, every image an earlier round attached for the same pair, so no outdated screenshot stays. Never attach to a pull request the change does not belong to.",
	"A command the user should run themselves, such as one that starts a game or an app, goes alone in a ```sh block, never inline in a sentence, and works from this session's directory: the dashboard shows a Run button on it that starts it in a terminal there.",
	"To point at another session, link it as `[its title](#session/<id>)`, with the id an `omp session` mention or omp's session list gives; a click opens it in the dashboard, live or past.",
	"When you draft a Slack message, put it in a ```slack block, one block per message: plain lines, `•` bullets or `1.` numbers, bare URLs or `[label](url)` links, `*bold*`, and `code`. The dashboard shows it as Slack would and copies it as rich text, so its bullets and links paste into Slack as real ones.",
].join("\n");

/** Cursor hides every tool omp adds, the dashboard's included, behind its dynamic-tool lookup, so the model assumes they are missing. */
export const CURSOR_TOOLS_PROMPT =
	"This session runs on a Cursor model, which lists most of your tools, such as land, end_session, move_session, pr_description, project_memory, ship_stage, sport, and learning, only as dynamic tools, not in your function list. Call GetDynamicTools to see them and CallDynamicTool to run one; never decide a tool these instructions name is missing before you look it up.";

export default function sessionVisuals(pi: ExtensionApi): void {
	pi.on("before_agent_start", (event, ctx) => ({
		systemPrompt: ctx.model?.api === CURSOR_API ? [...event.systemPrompt, VISUALS_PROMPT, CURSOR_TOOLS_PROMPT] : [...event.systemPrompt, VISUALS_PROMPT],
	}));
}
