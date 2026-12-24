/**
 * Installs the omp starter kit: copies `agent/` into the omp agent directory and applies `config.yml` through
 * `omp config set`, so omp writes every setting and leaves the rest of your config alone. A setting you already have
 * keeps your value unless you pass `--force`. A file you already have is replaced only when you never edited it: it
 * matches what the last install wrote, as `starter-kit-installed.json` records, or a version the kit shipped before, as
 * the kit's git history holds; one you edited keeps your version unless you pass `--force`. `--maintainer` copies
 * `maintainer/` on top, and a file there replaces the `agent/` file with the same relative path; later installs
 * remember it. `mcp.json` gains each kit MCP server you lack; one you already list keeps your entry, unless it is one
 * an earlier kit wrote, which is brought up to date. A file an earlier
 * kit shipped and this one no longer does is removed when you never edited it, and kept when you did, even with
 * `--force`. `--files` only brings the files up to date, never adds back one you deleted, and needs no omp; the
 * dashboard's Update runs it.
 *
 *   bun run omp-template [--dry-run] [--force] [--maintainer]
 *   bun run omp-template --files [--dry-run]
 */
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { deepEquals, Glob } from "bun";
import { errorText, isObject } from "../../src/json";
import { resolveOmp } from "../../src/omp/resolve";
import { syncPstackSkills } from "./agent/extensions/pstack-skills/sync";

type Json = Record<string, unknown>;

/** `keep`: yours differs and stays. `same`: yours already matches. */
export type Action = "create" | "update" | "keep" | "same";

export interface SettingStep {
	target: string;
	value: unknown;
	action: Action;
}

/**
 * The template's settings as `[key, value]` pairs, each key one that `omp config set` takes. A mapping that is not
 * itself a setting is walked, so `task: { isolation: { merge } }` becomes `task.isolation.merge`.
 */
export function settingsOf(template: Json, known: ReadonlySet<string>, prefix = ""): [string, unknown][] {
	return Object.entries(template).flatMap(([name, value]): [string, unknown][] => {
		const key = prefix + name;
		if (known.has(key)) return [[key, value]];
		if (isObject(value) && !Array.isArray(value)) return settingsOf(value, known, `${key}.`);
		throw new Error(`omp has no setting ${key}`);
	});
}

function valueAt(config: Json, key: string): unknown {
	let node: unknown = config;
	for (const part of key.split(".")) node = isObject(node) ? node[part] : undefined;
	return node;
}

/** Decides each setting against the user's own `config.yml`, not omp's defaults, so only values you chose count as yours. */
export function planSettings(settings: [string, unknown][], user: Json, force: boolean): SettingStep[] {
	return settings.map(([target, value]) => ({ target, value, action: planValue(valueAt(user, target), value, force) }));
}

export interface KitFile {
	rel: string;
	text: string;
}

/** Where the installer records, in the agent directory, what it last wrote there. */
export const INSTALLED_RECORD = "starter-kit-installed.json";

/** Whether the last install copied `maintainer/`, and the git blob id of each file it wrote, by its path in the agent directory. */
export interface InstalledRecord {
	maintainer: boolean;
	files: Record<string, string>;
}

/** The id `git hash-object` gives `text`, so a recorded file and the kit's history compare alike. */
export function blobId(text: string): string {
	const bytes = Buffer.from(text);
	return createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
}

const warnedRecords = new Set<string>();

/** The record the last install left in `agentDir`, or `null` before the first install that keeps one, or when it cannot be read, with a warning. */
export function readInstalledRecord(agentDir: string): InstalledRecord | null {
	const path = join(agentDir, INSTALLED_RECORD);
	if (!existsSync(path)) return null;
	let parsed: unknown;
	try {
		parsed = JSON.parse(readFileSync(path, "utf8"));
	} catch {
		parsed = undefined;
	}
	if (!isObject(parsed) || typeof parsed.maintainer !== "boolean" || !isObject(parsed.files)) {
		if (!warnedRecords.has(path)) console.warn(`Warning: ${path} is not a starter kit install record, so it counts as none; the next install rewrites it.`);
		warnedRecords.add(path);
		return null;
	}
	const files: Record<string, string> = {};
	for (const [rel, id] of Object.entries(parsed.files)) if (typeof id === "string") files[rel] = id;
	return { maintainer: parsed.maintainer, files };
}

/**
 * Writes `text` to `path` through a temporary file beside it and a rename, so a process killed mid-write leaves the old
 * file or the new one, never a truncated one. A symlink at `path` keeps pointing where it did, and its target is written.
 */
export function writeAtomic(path: string, text: string): void {
	const target = existsSync(path) ? realpathSync(path) : path;
	mkdirSync(dirname(target), { recursive: true });
	const temp = `${target}.${process.pid}.tmp`;
	try {
		writeFileSync(temp, text, { mode: existsSync(target) ? statSync(target).mode : 0o666 });
		renameSync(temp, target);
	} catch (err) {
		rmSync(temp, { force: true });
		throw err;
	}
}

/** Records the files an install wrote or found already matching, keeping the entries of the files it left alone and dropping those it removed. */
function writeInstalledRecord(agentDir: string, previous: InstalledRecord | null, { maintainer, files, obsolete }: KitFilesPlan): void {
	const recorded = { ...previous?.files };
	for (const file of files) if (file.action !== "keep") recorded[file.rel] = blobId(file.text);
	for (const file of obsolete) if (file.action === "remove") delete recorded[file.rel];
	const record: InstalledRecord = { maintainer, files: recorded };
	writeAtomic(join(agentDir, INSTALLED_RECORD), `${JSON.stringify(record, null, "\t")}\n`);
}

const histories = new Map<string, Map<string, Set<string>>>();

/**
 * Every blob id each kit file has had in `kit`'s git history, by its path in the agent directory, read once per
 * process; empty when the kit is not in a git checkout, as in the packaged app.
 */
function kitHistory(kit: string): Map<string, Set<string>> {
	const known = histories.get(kit);
	if (known) return known;
	const history = new Map<string, Set<string>>();
	histories.set(kit, history);
	let listing = "";
	try {
		const args = ["log", "--format=", "--raw", "--no-abbrev", "--no-renames", "--diff-merges=first-parent", "--relative", "--", "agent", "maintainer"];
		const proc = Bun.spawnSync(["git", "-C", kit, ...args], { stdout: "pipe", stderr: "ignore" });
		if (proc.exitCode === 0) listing = proc.stdout.toString();
	} catch {
		return history;
	}
	for (const line of listing.split("\n")) {
		const [, before, after, rel] = /^:\d+ \d+ ([0-9a-f]+) ([0-9a-f]+) \w+\t(?:agent|maintainer)\/(.+)$/.exec(line) ?? [];
		if (!before || !after || !rel) continue;
		const ids = history.get(rel) ?? new Set<string>();
		ids.add(before).add(after);
		history.set(rel, ids);
	}
	return history;
}

/** Later layers replace the same relative path. The result is sorted by `rel`. */
export function overlayFiles(layers: readonly (readonly KitFile[])[]): KitFile[] {
	const byRel: Record<string, string> = {};
	for (const layer of layers) for (const file of layer) byRel[file.rel] = file.text;
	return Object.entries(byRel).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([rel, text]) => ({ rel, text }));
}

/** `current` is `undefined` when you have no such file or setting. */
export function planValue(current: unknown, value: unknown, force: boolean): Action {
	if (current === undefined) return "create";
	if (deepEquals(current, value)) return "same";
	return force ? "update" : "keep";
}

/** A YAML file's top-level mapping; an empty file reads as none. */
function readYamlMapping(path: string): Json {
	const parsed: unknown = Bun.YAML.parse(readFileSync(path, "utf8"));
	if (parsed === null || parsed === undefined) return {};
	if (!isObject(parsed) || Array.isArray(parsed)) throw new Error(`${path} does not hold a mapping`);
	return parsed;
}

/** The ids of installed marketplace plugins, from `omp plugin list --json`. */
function pluginIds(listing: unknown): Set<string> {
	if (!isObject(listing) || !Array.isArray(listing.marketplace)) throw new Error("omp plugin list returned no marketplace plugins");
	return new Set(listing.marketplace.map(plugin => {
		if (!isObject(plugin) || typeof plugin.id !== "string") throw new Error("omp plugin list returned a plugin without an id");
		return plugin.id;
	}));
}

export const STARTER_KIT_MARKETPLACE = { name: "cursor-plugins", source: "cursor/plugins" };
/** pstack provides the `poteto-mode` skill, which the kit's alias of the same name points at, and the `arena` and `technical-writing` skills `/ship` plans with. */
const PLUGINS = ["pstack@cursor-plugins"];
/**
 * `chrome-devtools` drives headless Chrome on a throwaway profile, for a session that lists its tools; screenshots go
 * through the kit's `scripts/screenshot.ts`, which works with the server off. It reads and writes files only inside its MCP roots, and omp offers just the folder a session started in, so its
 * `--workspace` roots add `~/code`, which holds every checkout and the `-wt` worktrees beside them, and `/tmp`, which the
 * server's own default temp root misses on macOS. `obscura` is a lightweight headless browser that loads a page several
 * times faster and in a tenth of Chrome's memory, for reading, scraping, and driving pages whose pixels do not matter;
 * it lays pages out with its own engine and refuses localhost, so it never takes screenshots. It is added only when its binary,
 * `brew install obscura`, is on `PATH`. `shipped` lists the entries earlier kits wrote, which an install brings up to date.
 */
const CHROME_DEVTOOLS_ARGS = ["-y", "chrome-devtools-mcp@latest", "--headless", "--isolated"];
const MCP_SERVERS: Record<string, { config: Json; shipped?: Json[]; needs?: string }> = {
	"chrome-devtools": {
		config: { type: "stdio", command: "npx", args: [...CHROME_DEVTOOLS_ARGS, `--workspace=${join(homedir(), "code")}`, "--workspace=/tmp"] },
		shipped: [{ type: "stdio", command: "npx", args: CHROME_DEVTOOLS_ARGS }],
	},
	obscura: { config: { type: "stdio", command: "obscura", args: ["mcp"] }, needs: "obscura" },
};

export type McpStep = { name: string; config: Json; action: Action };

function readMcpServers(path: string): Json {
	if (!existsSync(path)) return {};
	const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
	if (!isObject(parsed) || (parsed.mcpServers !== undefined && !isObject(parsed.mcpServers))) throw new Error(`${path} has no mcpServers object`);
	return parsed.mcpServers ?? {};
}

function mcpAction(mine: unknown, config: Json, shipped: readonly Json[]): Action {
	if (mine === undefined) return "create";
	if (deepEquals(mine, config)) return "same";
	return shipped.some(old => deepEquals(mine, old)) ? "update" : "keep";
}

/** `which` finds a server's binary; a server whose binary is missing is left out. */
export function planMcpServers(agentDir: string, which: (bin: string) => string | null = Bun.which): McpStep[] {
	const mine = readMcpServers(join(agentDir, "mcp.json"));
	return Object.entries(MCP_SERVERS)
		.filter(([, { needs }]) => needs === undefined || which(needs) !== null)
		.map(([name, { config, shipped = [] }]) => ({ name, config, action: mcpAction(mine[name], config, shipped) }));
}

/** Writes the servers you lack and the ones an earlier kit wrote, keeping every other key of `mcp.json`. */
export function writeMcpServers(path: string, steps: readonly McpStep[]): void {
	const written = steps.filter(step => writes(step.action));
	if (written.length === 0) return;
	const parsed: Json = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
	parsed.mcpServers = { ...readMcpServers(path), ...Object.fromEntries(written.map(step => [step.name, step.config])) };
	writeAtomic(path, `${JSON.stringify(parsed, null, 2)}\n`);
}

const LABEL: Record<Action, string> = { create: "add", update: "overwrite", keep: "keep yours", same: "unchanged" };
const OBSOLETE_LABEL: Record<ObsoleteFile["action"], string> = { remove: "remove", keep: LABEL.keep };

async function omp(command: readonly string[], args: string[]): Promise<string> {
	const proc = Bun.spawn([...command, ...args], { stdout: "pipe", stderr: "pipe" });
	const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
	if (code !== 0) throw new Error(`omp ${args.join(" ")} failed: ${(err || out).trim()}`);
	return out;
}

function print(label: string, what: string): void {
	console.log(`  ${label.padEnd(10)} ${what}`);
}

function layerFiles(root: string): KitFile[] {
	if (!existsSync(root)) return [];
	// The install record and the kit's git history name files with `/`, where Bun's glob gives Windows' `\`.
	// Python leaves bytecode caches next to the kit's scripts when their tests run; they are build output, never kit files.
	return [...new Glob("**/*").scanSync({ cwd: root, dot: true })]
		.map(rel => rel.replaceAll(sep, "/"))
		.filter(rel => !rel.split("/").includes("__pycache__"))
		.sort()
		.map(rel => ({ rel, text: readFileSync(join(root, rel), "utf8") }));
}

/** `current` is the text you have at `dest`, `undefined` when you have no such file. */
export type FileStep = KitFile & { dest: string; current: string | undefined; action: Action };

/** A file an earlier kit shipped, as the record or the kit's history holds, that neither `agent/` nor `maintainer/` ships now. */
export interface ObsoleteFile {
	rel: string;
	dest: string;
	/** `remove` when you never edited it, else `keep`. */
	action: "remove" | Extract<Action, "keep">;
}

export interface KitFilesPlan {
	/** Whether `maintainer/` is copied: as asked, else as the last install did. */
	maintainer: boolean;
	files: FileStep[];
	obsolete: ObsoleteFile[];
}

export interface StarterKitPlan extends KitFilesPlan {
	settings: SettingStep[];
	marketplace: { source: string; action: Action };
	plugins: { id: string; action: Action }[];
	mcpServers: McpStep[];
}

export interface StarterKitSnapshot {
	knownSettings: ReadonlySet<string>;
	hasMarketplace: boolean;
	plugins: ReadonlySet<string>;
}

export interface PlanOptions {
	force?: boolean;
	/** Copies `maintainer/` too; without it, as the last install did. */
	maintainer?: boolean;
}

/** A regular file at `path`, not a directory or a symlink; false too when a parent in the path is a file. */
function isRegularFile(path: string): boolean {
	try {
		return lstatSync(path).isFile();
	} catch (err) {
		const { code } = err as NodeJS.ErrnoException;
		if (code === "ENOENT" || code === "ENOTDIR") return false;
		throw err;
	}
}

/**
 * Each path in `shippedBefore` that the kit no longer ships, inside `agentDir`, and a regular file there. A path that
 * differs from a shipped one only by case or Unicode form is skipped, since on a case-insensitive disk it is that file.
 */
function planObsolete(agentDir: string, shipped: ReadonlySet<string>, shippedBefore: ReadonlySet<string>, untouched: (rel: string, current: string) => boolean): ObsoleteFile[] {
	const root = resolve(agentDir);
	const fold = (rel: string) => rel.normalize("NFC").toLowerCase();
	const shippedFolded = new Set([...shipped].map(fold));
	return [...shippedBefore]
		.filter(rel => !shippedFolded.has(fold(rel)))
		.map(rel => ({ rel, dest: resolve(root, rel) }))
		.filter(({ dest }) => !relative(root, dest).startsWith("..") && isRegularFile(dest))
		.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0))
		.map(({ rel, dest }) => ({ rel, dest, action: untouched(rel, readFileSync(dest, "utf8")) ? "remove" : "keep" }));
}

/**
 * Read-only. A file you have is replaced when it differs and you never edited it: it matches what the last install
 * recorded, or a version in the kit's history. A file the kit no longer ships is removed on the same test.
 */
export function planKitFiles(kit: string, agentDir: string, { force = false, maintainer }: PlanOptions = {}): KitFilesPlan {
	if (!existsSync(join(kit, "agent"))) throw new Error(`Starter kit files are missing from ${kit}`);
	const record = readInstalledRecord(agentDir);
	const history = kitHistory(kit);
	const withMaintainer = maintainer ?? record?.maintainer ?? false;
	const agentLayer = layerFiles(join(kit, "agent"));
	const maintainerLayer = layerFiles(join(kit, "maintainer"));
	const untouched = (rel: string, current: string): boolean => {
		const id = blobId(current);
		return record?.files[rel] === id || history.get(rel)?.has(id) === true;
	};
	const files = overlayFiles(withMaintainer ? [agentLayer, maintainerLayer] : [agentLayer]).map(file => {
		const dest = join(agentDir, file.rel);
		const current = existsSync(dest) ? readFileSync(dest, "utf8") : undefined;
		const replace = force || (current !== undefined && current !== file.text && untouched(file.rel, current));
		return { ...file, dest, current, action: planValue(current, file.text, replace) };
	});
	const shipped = new Set([...agentLayer, ...maintainerLayer].map(file => file.rel));
	const shippedBefore = new Set([...Object.keys(record?.files ?? {}), ...history.keys()]);
	return { maintainer: withMaintainer, files, obsolete: planObsolete(agentDir, shipped, shippedBefore, untouched) };
}

/** Read-only, including settings and plugins. Callers supply native or CLI reads, never config initialization here. */
export function planStarterKit(kit: string, agentDir: string, snapshot: StarterKitSnapshot, options: PlanOptions = {}): StarterKitPlan {
	const { maintainer, files, obsolete } = planKitFiles(kit, agentDir, options);
	const userConfigPath = join(agentDir, "config.yml");
	const user = existsSync(userConfigPath) ? readYamlMapping(userConfigPath) : {};
	const settings = planSettings(settingsOf(readYamlMapping(join(kit, "config.yml")), snapshot.knownSettings), user, options.force ?? false);
	return {
		maintainer,
		files,
		obsolete,
		settings,
		marketplace: { source: STARTER_KIT_MARKETPLACE.source, action: snapshot.hasMarketplace ? "same" : "create" },
		plugins: PLUGINS.map(id => ({ id, action: snapshot.plugins.has(id) ? "same" : "create" })),
		mcpServers: planMcpServers(agentDir),
	};
}

const writes = (action: Action): boolean => action === "create" || action === "update";

function writeFiles(files: readonly FileStep[]): void {
	for (const file of files.filter(f => writes(f.action))) writeAtomic(file.dest, file.text);
}

/**
 * Removes each obsolete file you never edited, then each directory that leaves empty, up to the agent directory and
 * never through a symlinked one. Runs before the writes, so a path that turned from a file into a directory is free.
 */
function removeObsolete(agentDir: string, obsolete: readonly ObsoleteFile[]): void {
	const root = resolve(agentDir);
	for (const file of obsolete.filter(f => f.action === "remove")) {
		rmSync(file.dest);
		for (let dir = dirname(file.dest); dir !== root && !relative(root, dir).startsWith("..") && !lstatSync(dir).isSymbolicLink() && readdirSync(dir).length === 0; dir = dirname(dir)) rmdirSync(dir);
	}
}

/** `--files`: the kit's files only, as the last install chose them, never adding back one you deleted since. */
function updateFiles(kit: string, agentDir: string, dryRun: boolean): void {
	const record = readInstalledRecord(agentDir);
	if (!record) {
		console.log(`No starter kit install is recorded in ${agentDir}, so nothing changed; run bun run omp-template once.`);
		return;
	}
	console.log(`${dryRun ? "Would update" : "Updating"} the omp starter kit's files in ${agentDir}`);
	const plan = planKitFiles(kit, agentDir, { maintainer: record.maintainer });
	const files = plan.files.map(file => (file.action === "create" && file.rel in record.files ? { ...file, action: "keep" as const } : file));
	for (const file of files) if (file.action !== "same") print(LABEL[file.action], `file ${file.rel}`);
	for (const file of plan.obsolete) print(OBSOLETE_LABEL[file.action], `file ${file.rel}, which the kit no longer ships`);
	if (dryRun) {
		console.log("Dry run, nothing written.");
		return;
	}
	removeObsolete(agentDir, plan.obsolete);
	writeFiles(files);
	writeInstalledRecord(agentDir, record, { ...plan, files });
	console.log("Done.");
}

async function main(argv: string[]): Promise<void> {
	const knownFlags = ["--dry-run", "--force", "--maintainer", "--files"];
	const unknown = argv.find(arg => !knownFlags.includes(arg));
	if (unknown) throw new Error(`unknown option ${unknown}; use --dry-run, --force, --maintainer, or --files`);
	const dryRun = argv.includes("--dry-run");
	const force = argv.includes("--force");
	const kit = import.meta.dir;
	const agentDir = process.env.PI_CODING_AGENT_DIR || join(homedir(), ".omp", "agent");
	if (argv.includes("--files")) {
		if (force || argv.includes("--maintainer")) throw new Error("--files takes only --dry-run");
		updateFiles(kit, agentDir, dryRun);
		return;
	}
	const { command: ompCommand } = resolveOmp();

	const listed: unknown = JSON.parse(await omp(ompCommand, ["config", "list", "--json"]));
	if (!isObject(listed) || Array.isArray(listed)) throw new Error("omp config list returned no settings");
	const snapshot: StarterKitSnapshot = {
		knownSettings: new Set(Object.keys(listed)),
		hasMarketplace: new RegExp(`^\\s*${STARTER_KIT_MARKETPLACE.name}\\s`, "m").test(await omp(ompCommand, ["plugin", "marketplace", "list"])),
		plugins: pluginIds(JSON.parse(await omp(ompCommand, ["plugin", "list", "--json"]))),
	};
	const previous = readInstalledRecord(agentDir);
	const plan = planStarterKit(kit, agentDir, snapshot, { force, maintainer: argv.includes("--maintainer") || undefined });
	const { maintainer, files, obsolete, settings, marketplace, plugins, mcpServers } = plan;
	const profile = maintainer ? " and the maintainer git profile" : "";
	console.log(`${dryRun ? "Would install" : "Installing"} the omp starter kit${profile} into ${agentDir}${force ? ", overwriting your versions" : ""}`);
	for (const file of files) print(LABEL[file.action], `file ${file.rel}`);
	for (const file of obsolete) print(OBSOLETE_LABEL[file.action], `file ${file.rel}, which the kit no longer ships`);
	for (const setting of settings) print(LABEL[setting.action], `setting ${setting.target}`);
	print(LABEL[marketplace.action], `marketplace ${marketplace.source}`);
	for (const plugin of plugins) print(LABEL[plugin.action], `plugin ${plugin.id}`);
	for (const server of mcpServers) print(LABEL[server.action], `MCP server ${server.name}`);

	const kept = [...files, ...settings].filter(step => step.action === "keep").length;
	const keptNote = kept > 0 ? ` ${kept} of yours ${dryRun ? "would stay" : "stayed"}; pass --force to overwrite them.` : "";
	if (dryRun) {
		console.log(`Dry run, nothing written.${keptNote}`);
		return;
	}

	removeObsolete(agentDir, obsolete);
	writeFiles(files);
	writeInstalledRecord(agentDir, previous, plan);
	writeMcpServers(join(agentDir, "mcp.json"), mcpServers);
	for (const { target, value } of settings.filter(s => writes(s.action))) {
		await omp(ompCommand, ["config", "set", target, typeof value === "object" ? JSON.stringify(value) : String(value)]);
	}
	if (writes(marketplace.action)) await omp(ompCommand, ["plugin", "marketplace", "add", marketplace.source]);
	for (const { id, action } of plugins) if (writes(action)) await omp(ompCommand, ["plugin", "install", id]);
	const linked = syncPstackSkills();
	if (linked) print("link", `pstack skills from ${linked}`);
	console.log(`Done.${keptNote}`);
}

if (import.meta.main) {
	main(Bun.argv.slice(2)).catch((err: unknown) => {
		console.error(`omp-template: ${errorText(err)}`);
		process.exit(1);
	});
}
