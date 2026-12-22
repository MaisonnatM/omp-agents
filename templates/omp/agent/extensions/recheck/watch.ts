/** What a session changed, which check must prove it, and whether a reply that ends without that proof relaunches the agent. */
import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { commands, located } from "../shell/commands";
import { commandRun, editedPaths, gitRoot, inScope, isCheckCommand, PROOF_CONFIG, TARGETED_CHECKS, targetedChecks, unwrappedCheck } from "../ship/checks";
import { type CheckoutContent, checkoutContent } from "../ship/proof";
import { checkoutReader } from "../ship/publish";
import { isCode, isTestFile } from "../ship/test-first";
import { actionsOf } from "./actions";
import { type Action, allowedFiles, endsOnQuestion, mentionsCheck, namedChecks, namedFiles, namesOtherCopy, orderedActions, passedSums, readOnly, refusesChecks, reportsFailure } from "./request";
import { checksIn, narrows, type Outcome, type Run, readRun, signatureOf } from "./runs";

/** The most relaunches, and the most runs of one check for a request that has not seen it pass. */
const LIMIT = 3;
const EDIT_TOOL = /^(?:edit|write|ast_edit|notebook)$/;
const ACTIONS: Record<Action, string> = { commit: "a commit", push: "a push", land: "a landing", pr: "a pull request", remote: "a write on another machine" };

interface Checkout {
	/** Its content when the last reply about it was settled, which the next change is measured from. */
	settled: CheckoutContent;
	/** Its fingerprint when the turn began. */
	opened: string;
	/** Whether a turn of this session changed its code. */
	own: boolean;
	/** Its content at each check that passed on it, by fingerprint. */
	passed: Map<string, CheckoutContent>;
	/** What the first relaunch froze: its content, the checks demanded, and the hashes of the files their scripts name, which the fix must leave alone. */
	relaunched?: { content: CheckoutContent; wants: string[][]; scripts: Map<string, string> };
}

interface Started {
	words: string[];
	root?: string;
	fingerprint?: string;
}

interface Call {
	line: string;
	checks: Started[];
}

/** A check a reply left unproven: relaunched for with `again`, given up on with `stop`, or waiting for capacity. */
type Gap = { want: string[]; root: string } & ({ again: string; mark: string } | { stop: string } | { busy: true });

/** A checkout whose changed code a reply left unproven, with every check demanded of it. */
interface Unproven {
	root: string;
	checkout: Checkout;
	now: CheckoutContent;
	changed: string[];
	wants: string[][];
	gaps: Gap[];
}

/** What a reply's end calls for: a relaunch with this text, or the reason none follows although the change is unproven. */
export interface Ending {
	relaunch?: string;
	gaveUp?: string;
}

const show = (want: string[]) => `\`${want.join(" ")}\``;
const showAll = (wants: string[][]) => wants.map(show).join(", ");
const hashOf = (path: string) => new Bun.CryptoHasher("sha256").update(readFileSync(path)).digest("hex");

/** The files whose content differs between two states of a checkout, those only one of them holds included. */
function differing(before: CheckoutContent, after: CheckoutContent): string[] {
	return [...new Set([...before.files.keys(), ...after.files.keys()])].filter(path => before.files.get(path) !== after.files.get(path));
}

/** The main checkout of the linked worktree at `root`, or `root` itself. */
function mainCheckout(root: string): string {
	const link = join(root, ".git");
	if (!lstatSync(link).isFile()) return root;
	return readFileSync(link, "utf8").match(/^gitdir: (.*)[\\/]\.git[\\/]worktrees[\\/][^\\/]+\s*$/)?.[1] ?? root;
}

export class Watch {
	/** The main checkouts it works in, whose linked worktrees count too. */
	#scope: string[];
	#checkouts = new Map<string, Checkout>();
	#runs: Run[] = [];
	#calls = new Map<string, Call>();
	#jobs = new Map<string, Call>();
	#asked: string[][] = [];
	#allowed: string[] = [];
	#ordered = new Set<Action>();
	/** What the user wrote for this turn. */
	#said = "";
	/** Whether a turn is under way, so a message that joins it adds to its request. */
	#turning = false;
	/** The runs known at the user's last message: an earlier wait or missing launcher may be over. */
	#heardAt = 0;
	/** The run the user's request begins at. */
	#requestAt = 0;
	/** Whether the last reply settled a change and asked nothing, so the next message opens a request with its own checks and files. */
	#closed = false;
	/** The run the count starts at, set by the first relaunch or dispute; while set, `#refusal` holds. */
	#countedFrom?: number;
	#wants: string[][] = [];
	#relaunches = 0;
	/** What was missing at the last relaunch. */
	#marks?: string;
	/** The lines of every relaunch: omp hands one back as the prompt of the turn it starts, and the user may quote it. */
	readonly #sent = new Set<string>();
	#relaunching = false;
	#halted = false;
	#landing = false;
	/** The content on which a check passed here while the user reported it failing. */
	#disputedOn?: string;

	constructor(scope: string[]) {
		this.#scope = scope;
	}

	/** Records a user's message, which opens a new request unless it interrupts a relaunch or disputes a check that passed. */
	async hear(message: string, cwd: string): Promise<void> {
		const text = this.#theirs(message);
		const interrupted = this.#relaunching;
		const joins = this.#turning;
		await this.#open(cwd);
		this.#said = joins ? `${this.#said}\n\n${text}` : text;
		this.#heardAt = this.#runs.length;
		this.#landing &&= joins;
		this.#turning = true;
		this.#relaunching = false;
		this.#halted = interrupted || refusesChecks(text) || (joins && this.#halted);

		const dispute = await this.#disputed(text);
		if (dispute) {
			this.#countedFrom ??= this.#runs.length;
			this.#disputedOn = dispute.on;
			this.#wants = dispute.checks;
			for (const words of dispute.checks) this.#runs.push({ words, status: "red", signature: signatureOf(text) });
		} else if (!interrupted) {
			this.#countedFrom = undefined;
			this.#disputedOn = undefined;
			this.#relaunches = 0;
			this.#marks = undefined;
			if (!joins) this.#requestAt = this.#runs.length;
		}

		const named = namedChecks(text);
		const sums = passedSums(text);
		let settled = true;
		for (const [root, checkout] of this.#checkouts) {
			const now = await checkoutContent(root);
			if (!now) continue;
			if (!joins) checkout.opened = now.fingerprint;
			if (this.#countedFrom === undefined) checkout.relaunched = undefined;
			const changed = differing(checkout.settled, now);
			if (changed.length > 0) settled = false;
			const passed = changed.length > 0 && !namesOtherCopy(text, root) && changed.every(path => now.files.has(path) && sums.includes(hashOf(join(root, path))));
			if (!passed) continue;
			for (const words of named) this.#runs.push({ words, root, fingerprint: now.fingerprint, status: "green" });
			checkout.passed.set(now.fingerprint, now);
		}
		if (settled && !joins && !dispute) {
			this.#ordered.clear();
			if (this.#closed) {
				this.#asked = [];
				this.#allowed = [];
			}
		}
		this.#closed = false;

		if (named.length > 0) this.#asked = named;
		const allowed = allowedFiles(text);
		if (allowed.length > 0) this.#allowed = allowed;
		else if (this.#allowed.length > 0) this.#allowed = [...this.#allowed, ...namedFiles(text)];
		for (const action of orderedActions(text)) this.#ordered.add(action);
	}

	/** What the agent must know beside `prompt` before it answers: that it disputes a pass, or that the files changed since one; `shipping` says that /ship already weighs the proof. */
	async beside(prompt: string, shipping: boolean): Promise<string | undefined> {
		const text = this.#theirs(prompt);
		if (!text) return undefined;
		const dispute = await this.#disputed(text);
		if (dispute) return `The user reports a failure of ${showAll(dispute.checks)}, which passed here on these same files. The result is disputed: do not call the change verified, and do not run the check again and again to settle it. Say what passed here, what they report, and what would tell the two apart.`;
		// A relaunch already names the check to run, whatever another extension joined to it.
		const relaunch = this.#relaunching && text !== prompt.trim();
		const outdated = shipping || relaunch ? [] : await this.#outdated();
		if (outdated.length === 0) return undefined;
		return [
			...outdated.map(({ root, checks }) => `${showAll(checks)} passed in ${root} before the code there last changed, so that result does not cover the files as they are now.`),
			readOnly(text) || refusesChecks(text) || endsOnQuestion(text)
				? "This note asks for no new run: just do not present that result as a proof of the change."
				: `Before you call the change verified, run ${showAll(outdated.flatMap(({ checks }) => checks))} there again. If the message only asks to read or explain, run nothing, and do not present that result as a proof.`,
		].join("\n");
	}

	/** What the user wrote of `prompt`, without the lines of a relaunch it holds or quotes. */
	#theirs(prompt: string): string {
		return prompt.split("\n").filter(line => !this.#sent.has(line.replace(/^[\s>]+/, "").trim())).join("\n").trim();
	}

	/** The demanded checks that passed on a change of this session, by checkout, whose code then changed, with no result since on the files as they are now. */
	async #outdated(): Promise<{ root: string; checks: string[][] }[]> {
		const found: { root: string; checks: string[][] }[] = [];
		for (const [root, { own, passed }] of this.#checkouts) {
			const now = own && passed.size > 0 ? await checkoutContent(root) : undefined;
			if (!now) continue;
			const checks = [...passed.values()].flatMap(content => {
				const code = differing(content, now).filter(path => isCode(path) || isTestFile(path));
				if (code.length === 0) return [];
				const { wants, targeted } = this.#demanded(root, code);
				return wants.filter(want => {
					const runs = this.#whole(want, root, targeted);
					return runs.findLast(run => run.status === "green")?.fingerprint === content.fingerprint && !runs.some(run => run.fingerprint === now.fingerprint);
				});
			});
			if (checks.length > 0) found.push({ root, checks });
		}
		return found;
	}

	/** The checks `text` reports as failing although they passed here on the content `on`, or that an earlier message disputed there. */
	async #disputed(text: string): Promise<{ checks: string[][]; on: string } | undefined> {
		if (!reportsFailure(text)) return undefined;
		const named = namedChecks(text);
		for (const root of this.#checkouts.keys()) {
			const now = await checkoutContent(root);
			if (!now) continue;
			const passed = this.#runs.filter(run => run.root === root && run.fingerprint === now.fingerprint && run.status === "green").map(run => run.words);
			const checks = (named.length > 0 ? named : passed.slice(-1)).filter(want => passed.some(words => commandRun(words, want)));
			if (checks.length > 0) return { checks, on: now.fingerprint };
		}
		return this.#disputedOn === undefined || named.length === 0 ? undefined : { checks: named, on: this.#disputedOn };
	}

	/** Records a tool call before it runs, and returns why it may not run, if so. */
	async call(id: string, name: string, input: Record<string, unknown>, cwd: string): Promise<string | undefined> {
		const refusal = this.#countedFrom === undefined ? undefined : this.#refusal(name, input, cwd);
		if (refusal) return refusal;
		if (name === "ask" && this.#relaunching) this.#halted = true;
		if (name === "land") this.#landing = true;
		if (EDIT_TOOL.test(name)) for (const path of editedPaths(input)) await this.#open(resolve(cwd, path));
		if (name !== "bash" || typeof input.command !== "string") return undefined;
		const from = typeof input.cwd === "string" ? resolve(cwd, input.cwd) : cwd;
		for (const dir of new Set(located(input.command, from).map(command => command.dir))) if (dir) await this.#open(dir);
		const checks: Started[] = [];
		for (const { words, dir } of checksIn(input.command, from, [...this.#asked, ...this.#wants])) {
			const root = dir ? this.#rootOf(dir) : undefined;
			checks.push({ words, root, fingerprint: root && (await checkoutContent(root))?.fingerprint });
		}
		if (checks.length > 0) this.#calls.set(id, { line: input.command, checks });
		return undefined;
	}

	/** Records the result of the call `id`, and returns what the agent must know of a check that could not run or may not run again. */
	async answer(id: string, outcome: Outcome, job?: string): Promise<string | undefined> {
		const call = this.#calls.get(id);
		this.#calls.delete(id);
		if (!call) return undefined;
		if (job === undefined) return this.#record(call, outcome);
		this.#jobs.set(job, call);
		return undefined;
	}

	/** Records the end of a bash call that omp moved to the background as `job`. */
	async finish(job: string, outcome: Outcome): Promise<string | undefined> {
		const call = this.#jobs.get(job);
		this.#jobs.delete(job);
		return call && this.#record(call, outcome);
	}

	/** Records that the turn is over, also when omp asks for no proof of it, as in plan mode. */
	rest(): void {
		this.#turning = false;
	}

	/** Records that the user cut the turn short: nothing relaunches until they write again. */
	interrupt(): void {
		this.#turning = false;
		this.#relaunching = false;
		this.#halted = true;
	}

	/** Weighs the end of `reply`; `shipping` says that /ship already asks for the proof. */
	async end(reply: string, shipping: boolean): Promise<Ending> {
		const left = await this.#unproven(reply, shipping || this.#landing || this.#halted || readOnly(this.#said));
		this.#relaunching = false;
		this.#turning = false;
		const asks = endsOnQuestion(reply);
		if (asks) this.#closed = false;
		if (left.length === 0 || asks) return {};

		const gaps = left.flatMap(({ gaps }) => gaps);
		const again = gaps.filter(gap => "again" in gap);
		const stops = gaps.flatMap(gap => ("stop" in gap ? [gap.want.length > 0 ? `${show(gap.want)}: ${gap.stop}` : gap.stop] : []));
		const stray = left.flatMap(({ changed }) => changed.filter(path => !this.#allows(path)));
		const marks = again.map(({ root, want, mark }) => `${root} ${want.join(" ")} ${mark}`).join("\n");
		if (stray.length > 0) stops.push(`the change already reaches ${stray.join(", ")}, outside the files you allowed`);
		else if (again.length > 0 && marks === this.#marks) stops.push(`${again.map(({ want, again }) => `${show(want)} ${again}`).join("; ")}, as before the last relaunch`);
		else if (again.length > 0 && this.#relaunches === LIMIT) stops.push(`${LIMIT} relaunches brought no proof`);
		else if (again.length > 0) {
			this.#countedFrom ??= this.#requestAt;
			this.#relaunches++;
			this.#marks = marks;
			this.#relaunching = true;
			this.#turning = true;
			this.#wants = left.flatMap(({ wants }) => wants);
			for (const { root, checkout, now, wants } of left) checkout.relaunched ??= { content: now, wants, scripts: this.#scripts(root, wants) };
			const relaunch = this.#relaunch(again);
			for (const line of relaunch.split("\n")) this.#sent.add(line);
			return { relaunch };
		}
		// A full queue settles nothing: the same check is still due once a slot is free.
		if (stops.length === 0) return {};
		for (const { checkout, now } of left) this.#settle(checkout, now);
		return { gaveUp: stops.join("; ") };
	}

	/** The checkouts whose changed code `reply` leaves without a valid proof; it settles the others, and all of them when `quiet`. */
	async #unproven(reply: string, quiet: boolean): Promise<Unproven[]> {
		const left: Unproven[] = [];
		for (const [root, checkout] of this.#checkouts) {
			const now = await checkoutContent(root);
			if (!now) continue;
			const changed = differing(checkout.settled, now);
			const code = changed.filter(path => isCode(path) || isTestFile(path));
			if (code.length === 0) {
				if (changed.length > 0) this.#settle(checkout, now);
				continue;
			}
			const turn = checkout.opened !== now.fingerprint;
			checkout.own ||= turn;
			if (quiet) {
				this.#settle(checkout, now);
				continue;
			}
			// Files that moved between two turns void a proof only for a session that changed the code, in a turn that speaks of it.
			if (!turn && !this.#relaunching && !(checkout.own && (mentionsCheck(reply) || mentionsCheck(this.#said)))) continue;
			const tampered = checkout.relaunched ? this.#tampered(root, checkout.relaunched, checkout.settled, now) : [];
			const { wants, targeted } = this.#demanded(root, code);
			const gaps: Gap[] = tampered.length > 0
				? [{ want: wants[0] ?? [], root, stop: `the fix changed ${tampered.join(", ")}, which judges it` }]
				: wants.length === 0
					? [{ want: [], root, stop: `no check is known for the change in ${root}, and none ran` }]
					: wants.flatMap(want => this.#gap(want, root, now, targeted) ?? []);
			if (gaps.length === 0) this.#settle(checkout, now);
			else left.push({ root, checkout, now, changed, wants, gaps });
		}
		return left;
	}

	/** Takes `now` as the content the next change is measured from. */
	#settle(checkout: Checkout, now: CheckoutContent): void {
		checkout.settled = now;
		this.#closed = true;
	}

	/** Starts watching the checkout holding `path`, from its content now, when it is one of the scope's. */
	async #open(path: string): Promise<void> {
		const root = this.#rootOf(path);
		if (!root || this.#checkouts.has(root)) return;
		const now = await checkoutContent(root);
		if (now) this.#checkouts.set(root, { settled: now, opened: now.fingerprint, own: false, passed: new Map() });
	}

	#rootOf(path: string): string | undefined {
		let dir = path;
		while (!existsSync(dir)) dir = dirname(dir);
		const root = gitRoot(realpathSync(dir));
		return root && (this.#scope.includes(root) || this.#scope.includes(mainCheckout(root))) ? root : undefined;
	}

	#allows(path: string): boolean {
		return this.#allowed.length === 0 || this.#allowed.some(entry => inScope(path, entry) || path.endsWith(`/${entry.replace(/^\.\//, "")}`));
	}

	/**
	 * The checks that must prove a change to `files` of `root`: those the user named, else the `targeted` ones the repository names for these
	 * files, else those a relaunch already demanded, else the one its manifest declares. Without any, it is a `guess` no one asked for: the
	 * checks that failed since the request and never passed after, else the last one that ran, so a green check never hides a red one.
	 */
	#demanded(root: string, files: string[]): { wants: string[][]; targeted: string[][]; guess?: true } {
		const read = checkoutReader(root);
		const targeted = targetedChecks(read(TARGETED_CHECKS), files).flatMap(line => commands(line).slice(0, 1));
		if (this.#asked.length > 0) return { wants: this.#asked, targeted };
		if (targeted.length > 0) return { wants: targeted, targeted };
		const frozen = this.#checkouts.get(root)?.relaunched?.wants;
		if (frozen) return { wants: frozen, targeted };
		const manifest = manifestOf(read("package.json"));
		const scripts = Object.keys(manifest.scripts).filter(name => isCheckCommand(["bun", "run", name], []));
		const script = scripts.find(name => /^(?:check|test|verify)$/.test(name)) ?? scripts[0];
		if (script !== undefined) {
			// `bun test` is Bun's own runner, whatever the `test` script does.
			const ran = this.#runs.map(run => unwrappedCheck(run.words)).findLast(words =>
				/^(?:bun|npm|pnpm|yarn)$/.test(words[0]) && words[words[1] === "run" ? 2 : 1] === script && (words.slice(0, 2).join(" ") !== "bun test" || manifest.scripts[script] === "bun test"));
			return { wants: [ran ? ran.slice(0, ran.indexOf(script) + 1) : [manifest.runner(root, script), "run", script]], targeted };
		}
		const runs = this.#runs.slice(this.#requestAt).filter(run => run.root === root).map(run => ({ ...run, words: unwrappedCheck(run.words) }));
		const failing = runs.filter((run, i) => run.status === "red" && !runs.slice(i + 1).some(later => later.status === "green" && commandRun(later.words, run.words)));
		const guessed = new Map((failing.length > 0 ? failing : runs.slice(-1)).map(({ words }) => [words.join(" "), words]));
		return { wants: [...guessed.values()], targeted, guess: true };
	}

	/** The runs of the whole of `want` in `root` on content that held still; a `targeted` check may name the files it runs on, as /ship lets it. */
	#whole(want: string[], root: string, targeted: string[][]): Run[] {
		const mayNameFiles = targeted.some(check => check.join(" ") === want.join(" "));
		return this.#runs.filter(run => {
			const ran = run.root === root && run.fingerprint !== undefined ? commandRun(run.words, want) : undefined;
			return ran !== undefined && (mayNameFiles || !narrows(ran, want));
		});
	}

	/** Why `want` does not prove `root` as it is `now`, or `undefined` when it passed on exactly this content. */
	#gap(want: string[], root: string, now: CheckoutContent, targeted: string[][]): Gap | undefined {
		if (this.#disputedOn === now.fingerprint) return { want, root, stop: "it passed here, but you report it failing, so its result is disputed" };
		const here = this.#whole(want, root, targeted);
		const onNow = here.filter(run => run.fingerprint === now.fingerprint && (run.status === "green" || run.status === "red"));
		const last = onNow.at(-1);
		if (last?.status === "green") return undefined;
		if (last && onNow.some(run => run.status === "green")) return { want, root, stop: "it passed, then failed, on the same files, so its result is disputed" };
		const latest = this.#runs.slice(this.#heardAt).findLast(run => commandRun(run.words, want));
		if (latest?.status === "unavailable") return { want, root, stop: "it could not start" };
		if (latest?.status === "busy") return { want, root, busy: true };
		const spent = this.#spent(want);
		if (spent) return { want, root, stop: spent };
		if (last) return { want, root, again: "failed", mark: `red ${last.signature}` };
		if (here.some(run => run.status === "green")) return { want, root, again: "passed before the files last changed", mark: "stale" };
		if (here.some(run => run.status === "red")) return { want, root, again: "failed, and did not run on the files as they are now", mark: "stale" };
		return { want, root, again: this.#runs.some(run => commandRun(run.words, want)) ? "ran, but not whole, or not in a way that shows its result on these files" : "did not run on this change", mark: "missing" };
	}

	/** The runs of `want` that count against the limit: those since the request that no pass closed, or since the dispute; a wait for capacity never counts. */
	#counted(want: string[]): Run[] {
		const runs = this.#runs.slice(this.#countedFrom ?? this.#requestAt).filter(run => run.status !== "busy" && run.status !== "unavailable" && commandRun(run.words, want));
		return this.#disputedOn === undefined ? runs.slice(runs.findLastIndex(run => run.status === "green") + 1) : runs;
	}

	/** Why `want` may not run again for this request. */
	#spent(want: string[]): string | undefined {
		const runs = this.#counted(want);
		const [before, last] = runs.filter(run => run.status === "red").slice(-2);
		if (last && before.signature === last.signature) return "it failed twice the same way";
		return runs.length >= LIMIT ? `it ran ${LIMIT} times` : undefined;
	}

	/** Why a call may not run while the change is relaunched or disputed: it acts beyond what the user ordered, spends a run too many, or changes what judges the fix. */
	#refusal(name: string, input: Record<string, unknown>, cwd: string): string | undefined {
		const action = actionsOf(name, input, cwd).find(action => !this.#ordered.has(action));
		if (action) return `Blocked: the user did not ask for ${ACTIONS[action]}, and a message about a check does not allow one. Leave it out, and say in your reply that it was not done.`;
		const code = name === "eval" && typeof input.code === "string" ? input.code : "";
		const message = name === "write" && typeof input.path === "string" && input.path.startsWith("agent://");
		if (message || /^(?:task|start_sessions)$/.test(name) || /\btool\.(?:task|start_sessions)\b|\b(?:agent|workpool)\s*\(/.test(code)) {
			return "Blocked: a subagent's runs and actions escape the limits of this request. Do the work yourself, or stop and report.";
		}
		const checks = name === "bash" && typeof input.command === "string" ? checksIn(input.command, cwd, this.#wants) : [];
		// An eval cell writes a command as one string or as a list of words.
		const cell = code.replace(/["'`,\s]+/g, " ");
		for (const want of this.#wants.filter(want => cell.includes(want.join(" ")) || checks.some(({ words }) => commandRun(words, want)))) {
			const spent = this.#spent(want);
			if (spent) return `Blocked: ${show(want)} may not run again for this request: ${spent}. ${REPORT}`;
		}
		if (!EDIT_TOOL.test(name)) return undefined;
		for (const path of editedPaths(input).map(path => resolve(cwd, path))) {
			for (const [root, checkout] of this.#checkouts) {
				const from = checkout.relaunched?.content ?? checkout.settled;
				const inside = path.startsWith(`${root}/`) ? path.slice(root.length + 1) : undefined;
				if ((inside !== undefined && this.#judges(inside, checkout.settled, from)) || this.#scripts(root, this.#wants).has(path)) return `Blocked: ${path} is part of what judges this change, and a fix may not change its own judge. Fix the code instead; if the test or the command is wrong, stop and tell the user.`;
				if (inside !== undefined && !this.#allows(inside)) return `Blocked: the user limited this change to ${this.#allowed.join(", ")}, and ${inside} is outside it. Stop and tell the user why the fix needs it.`;
			}
		}
		return undefined;
	}

	/** Whether `path` judges a change: the manifest, a file listing checks, or a test that stood before the change, not one the change adds. */
	#judges(path: string, settled: CheckoutContent, from: CheckoutContent): boolean {
		if (!from.files.has(path) || !settled.files.has(path)) return false;
		return isTestFile(path) || basename(path) === "package.json" || path === TARGETED_CHECKS || (PROOF_CONFIG as readonly string[]).includes(path);
	}

	/** The files that judge the change and differ since its first relaunch, however they were written. */
	#tampered(root: string, { content, scripts }: { content: CheckoutContent; scripts: Map<string, string> }, settled: CheckoutContent, now: CheckoutContent): string[] {
		const outside = [...scripts].filter(([path, hash]) => !existsSync(path) || hashOf(path) !== hash).map(([path]) => path);
		return [...new Set([...differing(content, now).filter(path => this.#judges(path, settled, content)).map(path => join(root, path)), ...outside])];
	}

	/** The files the package scripts behind `wants` name, by absolute path, with their hashes. */
	#scripts(root: string, wants: string[][]): Map<string, string> {
		const { scripts } = manifestOf(checkoutReader(root)("package.json"));
		const words = wants.flatMap(want => want.flatMap(word => (Object.hasOwn(scripts, word) ? commands(scripts[word]).flat() : [])));
		const files = words.filter(word => /\.\w+$/.test(word)).map(word => resolve(root, word)).filter(path => existsSync(path) && lstatSync(path).isFile());
		return new Map(files.map(path => [path, hashOf(path)]));
	}

	/** Adds the runs `call` made, each proving its checkout's content only when that content is the same before and after. */
	async #record(call: Call, outcome: Outcome): Promise<string | undefined> {
		const notes: string[] = [];
		for (const { words, root, fingerprint } of call.checks) {
			const read = readRun(call.line, words, outcome);
			if (!read) continue;
			const now = root ? await checkoutContent(root) : undefined;
			this.#runs.push({ words, root, fingerprint: now?.fingerprint === fingerprint ? fingerprint : undefined, ...read });
			if (read.status === "busy") notes.push("The check waits for a free slot. That is no failure and no pass, and it counts as no run. Run the same command once more when a slot is free, or report that it waits.");
			const checkout = root ? this.#checkouts.get(root) : undefined;
			if (!root || !checkout || !now) continue;
			if (read.status === "green" && now.fingerprint === fingerprint) checkout.passed.set(now.fingerprint, now);
			const { wants, guess } = this.#demanded(root, differing(checkout.settled, now));
			const want = wants.find(want => commandRun(words, want));
			if (!want) continue;
			if (read.status === "unavailable" && !guess) notes.push(`${show(want)} could not start, so this change has no proof. No other command replaces it, in bash or in eval. Report that it could not run, and do not call the change verified.`);
			const spent = this.#countedFrom === undefined ? undefined : this.#spent(want);
			if (spent && read.status === "red") notes.push(`${show(want)} may not run again for this request: ${spent}. ${REPORT}`);
		}
		return notes.length > 0 ? [...new Set(notes)].join("\n") : undefined;
	}

	#relaunch(gaps: Extract<Gap, { again: string }>[]): string {
		const runs = Math.min(...gaps.map(({ want }) => LIMIT - this.#counted(want).length));
		return [
			"Your reply ended without a valid proof of the change:",
			...gaps.map(({ want, root, again }) => `- ${show(want)} in ${root} ${again}.`),
			"Run exactly that, with bash, each on a line of its own and in the foreground. No other command replaces it.",
			`If it fails, fix the code, then run it again. Leave the test and the command that judge the change as they are${this.#allowed.length > 0 ? `, and change only ${this.#allowed.join(", ")}` : ""}.`,
			"Stop and report, with no other attempt, if it cannot start, if its queue is full, or if the fix needs another file.",
			`Runs left: ${runs}. The same failure twice also ends them. Then report the failure as it is.`,
			"This message allows no commit, push, landing, pull request, or write on another machine that the user did not ask for.",
		].join("\n");
	}
}

const REPORT = "Stop here: tell the user the check does not pass, with its last failure, and do not call the change verified.";

/** The scripts of a `package.json`, and the program that runs one of them. */
function manifestOf(text: string | undefined): { scripts: Record<string, string>; runner: (root: string, script: string) => string } {
	let manifest: { scripts?: Record<string, string>; packageManager?: string } = {};
	try {
		manifest = text ? JSON.parse(text) : {};
	} catch {
		// A manifest cut short by an edit declares nothing until it parses again.
	}
	const scripts = manifest.scripts ?? {};
	const locks = { "bun.lock": "bun", "bun.lockb": "bun", "pnpm-lock.yaml": "pnpm", "yarn.lock": "yarn", "package-lock.json": "npm" };
	return {
		scripts,
		runner: (root, script) =>
			manifest.packageManager?.split("@")[0] ?? Object.entries(locks).find(([lock]) => existsSync(join(root, lock)))?.[1] ?? (/^bunx?\s/.test(scripts[script]) ? "bun" : "npm"),
	};
}
