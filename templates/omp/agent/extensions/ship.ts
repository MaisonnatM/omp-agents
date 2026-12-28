// Tracks the /ship workflow (optional Linear ticket -> plan -> draft PR -> reviews -> live for review) per session.
// The agent declares the stage it works on through the `ship_stage` tool. GitHub decides what a live PR
// needs next (rebase, review comments, CI), so that part is polled, never declared.
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { ExtensionAPI, ExtensionContext } from "@oh-my-pi/pi-coding-agent";
import { gitCommand } from "./bash-guard/rules";
import { commands, located } from "./shell/commands";
import { quotaExhausted } from "./github/access";
import { GhRunner } from "./github/runner";
import { descriptionSnapshot, editDescription } from "./github/description";
import { mergeApproved, pilotAnswers, type PrName } from "./ship/approval";
import { comparisonBase } from "./ship/base";
import { checkedContract, contractSourceRefusal, planBrief, plannedTestEdits, repoRelative, scopeRefusal, withRejected } from "./ship/contract";
import { batchRefusal, checkedCheckout, ciLocal, commandLine, declaredChecks, fingerprintDir, formatChecks, formatRefusal, isCheckCommand, lastPassingCheck, markIgnored, missingTargeted, PROOF_CONFIG, proofFilesOf, proofMixRefusal, pushRefusal, TARGETED_CHECKS, targetedChecks, targetedNote, verificationRefusal, VERIFIED_STAGES } from "./ship/checks";
import { parseBranchLog, testFirstCheck } from "./ship/test-first";
import { contentFingerprint, ProofTracker } from "./ship/proof";
import { toolRuns } from "./ship/runs";
import { appendTrace, BUGBOT_ASK, type TraceLine, bugbotAskDue, bugbotRefusal, FIX_BUDGET, isFixWork, liveSummary, PR_QUERY, parsePr, REPLY_PUSH_REFUSAL, renderLines, report, settleFixes, type Spent, STALL_ROUNDS, startFix, statusText } from "./ship/live";
import { authDiagnosis, checkoutReader, dotenvFiles, FAST_PATH, gateBypass, ghPr, opensLivePr, otherOwner, prSelector, publishBlocker, remoteRepositories, reviewsBefore, reviewsOf, selectorOwner } from "./ship/publish";
import { seenOnScreen, uiFilesOf, unseenRefusal } from "./ship/screen";
import { byReview, type Contract, isReviewStage, LABEL, LIVE_WORK, type LiveWork, missingOutput, NEEDS_CURRENT_STATUS, type Post, prOfUrl, REVIEW_STAGES, REVIEWS, type ShipState, STAGES, STATE_ENTRY, type Stage, type StageOutputs, VERDICTS, withFastPath, withPost } from "./ship/stages";
import { pullRequestOf, readFromDashboard, runningDashboard, staleStatusRefusal } from "./ship/status-source";

export * from "./ship/approval";
export * from "./ship/base";
export * from "./ship/checks";
export * from "./ship/contract";
export * from "./ship/test-first";
export * from "./ship/live";
export * from "./ship/proof";
export * from "./ship/runs";

/** How often ready_gate reads GitHub again while Bugbot reviews the PR's head, and how long it waits in all; `OMP_SHIP_BUGBOT_WAIT_MS` changes the wait. */
const BUGBOT_POLL_MS = 30_000;
const bugbotWaitMs = (): number => Number(process.env.OMP_SHIP_BUGBOT_WAIT_MS ?? 15 * 60_000);
export * from "./ship/publish";
export * from "./ship/screen";
export * from "./ship/stages";

/** The message that puts the contract and rejected approaches back in the agent's context after a compaction or a resume. */
const BRIEF = "omp-ship.brief";
const WIDGET = "omp-ship";
const POLL_MS = 60_000;
const TURN_REFRESH_MS = 15_000;

/** The files a branch changes against its base, or why they could not be read, as the refusal a gate gives with `purpose` saying what reading them was for. */
type BranchFiles = { base: string; files: string[] } | { refusal(purpose: string): string };

/** The schema of GitHub's answer to the PR query; it keeps every field `parsePr` reads, since zod drops the rest. */
export function prSchemaOf(z: ExtensionAPI["zod"]) {
	const author = z.object({ __typename: z.string(), login: z.string() });
	return z.object({
		state: z.enum(["OPEN", "MERGED", "CLOSED"]),
		isDraft: z.boolean(),
		mergeable: z.string(),
		mergeStateStatus: z.string(),
		reviewDecision: z.string().nullable(),
		body: z.string(),
		headRefOid: z.string(),
		changedFiles: z.number().int(),
		additions: z.number().int(),
		deletions: z.number().int(),
		files: z.object({ nodes: z.array(z.object({ path: z.string() })) }),
		reviewThreads: z.object({ nodes: z.array(z.object({ isResolved: z.boolean(), path: z.string().optional(), comments: z.object({ nodes: z.array(z.object({ author: author.nullable(), body: z.string().optional() })) }), latest: z.object({ nodes: z.array(z.object({ viewerDidAuthor: z.boolean() })) }) })), pageInfo: z.object({ hasNextPage: z.boolean() }) }),
		latestReviews: z.object({ nodes: z.array(z.object({ author: author.nullable(), state: z.string().optional(), commit: z.object({ oid: z.string() }).nullable() })) }),
		reviewRequests: z.object({ nodes: z.array(z.object({ requestedReviewer: z.object({ login: z.string().optional() }).nullable() })) }),
		commits: z.object({ nodes: z.array(z.object({ commit: z.object({ checkSuites: z.object({ nodes: z.array(z.object({
			app: z.object({ slug: z.string() }).nullable(),
			checkRuns: z.object({ nodes: z.array(z.object({ name: z.string(), status: z.string() })) }),
		})) }), statusCheckRollup: z.object({
			state: z.string(),
			contexts: z.object({ totalCount: z.number().int(), nodes: z.array(z.object({
				name: z.string().optional(), status: z.string().optional(), conclusion: z.string().nullable().optional(),
				context: z.string().optional(), state: z.string().optional(),
			})) }).optional(),
		}).nullable() }) })) }),
	});
}

export default function ship(pi: ExtensionAPI) {
	const z = pi.zod;
	const prSchema = prSchemaOf(z);
	const prStatusSchema = z.object({
		state: z.enum(["OPEN", "MERGED", "CLOSED"]), draft: z.boolean(), conflicts: z.boolean(), behind: z.boolean(),
		botThreads: z.number().int(), humanThreads: z.number().int(), moreThreads: z.boolean(), changesRequested: z.boolean(), approved: z.boolean(),
		checks: z.enum(["pass", "fail", "pending", "none"]), failing: z.array(z.string()).optional(), botDefects: z.array(z.string()).optional(),
		reviews: z.object(byReview(() => z.object({ needed: z.boolean(), done: z.boolean(), fastPath: z.literal(true).optional() }))),
		head: z.string(), bugbot: z.enum(["none", "pending", "reviewed"]),
	});
	const fixRoundsSchema = z.object({ rounds: z.number().int(), defects: z.array(z.array(z.string())) });
	// omp's zod reports a failed check as "must be <message>" and uses a field's description as that message, so the checked fields carry no description of their own.
	const filled = z.string().regex(/\S/, "non-empty");
	const contractSchema = z.object({
		goal: filled,
		constraints: z.array(z.string()).default(() => []),
		files_to_change: z.array(z.string().refine(repoRelative, "repository-relative, with no `..`")).default(() => []),
		test_first: z.string().nullable().default(() => null),
		done_when: z.array(filled).min(1),
		source: z.string().nullable().default(() => null),
	});
	const checkRunSchema = z.object({ command: filled, result: filled });
	const verdictSchema = z.object({ finding: filled, verdict: z.enum(["fixed", "dismissed", "deferred"]) });
	const verdictsSchema = z.object({ verdicts: z.array(verdictSchema), skipped: z.literal("fast-path").optional() });
	const outputFields = {
		implement: z.object({
			files_changed: z.array(z.string().refine(repoRelative, "repository-relative, with no `..`")).min(1),
			checks_run: z.array(checkRunSchema).min(1),
			logic_review: z.object({ verdicts: z.array(verdictSchema), skipped: z.literal("no-code").optional() }),
		}).optional(),
		draft_pr: z.object({ pr: z.number().int(), url: z.string() }).refine(({ pr, url }) => prOfUrl(url)?.pr === pr, { message: "the URL of PR `pr`, as https://github.com/owner/name/pull/<pr>", path: ["url"] }).optional(),
		interface_review: verdictsSchema.optional(),
		thermonuclear: verdictsSchema.optional(),
		ready_gate: z.object({ checks: z.array(checkRunSchema).min(1) }).optional(),
	};
	const outputSchema = z.object(outputFields).strict();
	// A saved stage output that an older shape no longer parses drops alone, so a new required field never wipes the other stages' outputs.
	const storedOutputsSchema = z.object({
		implement: outputFields.implement.catch(undefined),
		draft_pr: outputFields.draft_pr.catch(undefined),
		interface_review: outputFields.interface_review.catch(undefined),
		thermonuclear: outputFields.thermonuclear.catch(undefined),
		ready_gate: outputFields.ready_gate.catch(undefined),
	});
	const postKind = z.enum(["slack", "linear"]);
	const postSchema = z.object({ kind: postKind, pr: z.number().int(), ref: filled });
	const stateSchema = z.object({
		stage: z.enum(STAGES), work: z.enum(LIVE_WORK).optional(), issue: z.string().optional(),
		repo: z.string().optional(), pr: z.number().int().optional(), note: z.string().optional(),
		// A status recorded before the reviews were per stage is dropped; the next poll refetches it.
		prStatus: prStatusSchema.optional().catch(undefined),
		fixes: z.object({ fix_ci: fixRoundsSchema.optional(), fix_comments: fixRoundsSchema.optional() }).optional().catch(undefined),
		failingChecks: z.array(z.string()).optional().catch(undefined),
		contract: contractSchema.optional().catch(undefined),
		rejected: z.array(z.string()).optional().catch(undefined),
		outputs: storedOutputsSchema.optional().catch(undefined),
		autopilot: z.literal(true).optional().catch(undefined),
		posts: z.array(postSchema).optional().catch(undefined),
		bugbotAsked: z.string().optional().catch(undefined),
		spent: z.object({ tokens: z.number(), cost: z.number() }).optional().catch(undefined),
		updatedAt: z.string(),
	});
	const viewSchema = z.object({ body: z.string(), changedFiles: z.number().int(), additions: z.number().int(), deletions: z.number().int(), files: z.array(z.object({ path: z.string() })), url: z.string() });
	let state: ShipState | undefined;
	let lastRefresh = 0;
	let lastSummary = "";
	let refreshFailure: string | undefined;
	/** When ship last read a complete PR status, for {@link staleStatusRefusal}. */
	let lastGoodRead: number | undefined;
	/** The session's usage at the last traced stage; `save` persists it so a resumed session's next trace line starts from it. */
	let usageMark: Spent | undefined;
	const tracker = new ProofTracker();
	const runner = new GhRunner((command, args, options) => pi.exec(command, args, options));
	const gh = async (args: string[], cwd: string) => {
		try {
			return { code: 0, stdout: await runner.text(args, cwd), stderr: "" };
		} catch (error) {
			return { code: 1, stdout: "", stderr: error instanceof Error ? error.message : String(error) };
		}
	};

	function render(ctx: ExtensionContext) {
		if (!ctx.hasUI || ctx.agent?.kind === "sub") return;
		ctx.ui.setStatus(WIDGET, state ? `${statusText(state)}${refreshFailure ? " · stale GitHub status" : ""}` : undefined);
		ctx.ui.setWidget(WIDGET, state ? [...renderLines(state), ...(refreshFailure ? [`GitHub status unavailable; previous status is stale: ${refreshFailure}`] : [])] : undefined, { placement: "aboveEditor" });
	}

	function save(ctx: ExtensionContext, next: ShipState) {
		state = { ...next, spent: usageMark, updatedAt: new Date().toISOString() };
		pi.appendEntry(STATE_ENTRY, state);
		render(ctx);
	}

	function restore(ctx: ExtensionContext) {
		state = undefined;
		tracker.live.clear();
		for (const entry of ctx.sessionManager.getBranch()) {
			if (entry.type === "custom" && entry.customType === STATE_ENTRY) {
				const parsed = stateSchema.safeParse(entry.data);
				if (parsed.success) state = parsed.data;
				else if ((entry.data as { stopped?: unknown } | undefined)?.stopped === true) state = undefined;
			}
		}
		usageMark = state?.spent;
		lastSummary = state?.prStatus ? liveSummary(state.prStatus) : "";
		refreshFailure = state?.prStatus && state.prStatus.state !== "MERGED" ? "Status restored from the session; awaiting a fresh GitHub read." : undefined;
		render(ctx);
	}

	/**
	 * Puts the contract and rejected approaches back in the agent's context after a compaction or a resume, unless the context since the last compaction already holds the same brief.
	 * Idle, the message joins the context without starting a turn; during a run, it joins at the next step.
	 */
	function remind(ctx: ExtensionContext) {
		const brief = state && planBrief(state);
		if (!brief) return;
		const content = `The /ship run's plan, as ship_stage recorded it:\n${brief}`;
		const branch = ctx.sessionManager.getBranch();
		for (let i = branch.length - 1; i >= 0; i--) {
			const entry = branch[i];
			if (entry.type === "compaction") break;
			if (entry.type === "custom_message" && entry.customType === BRIEF) {
				if (entry.content === content) return;
				break;
			}
		}
		pi.sendMessage({ customType: BRIEF, content, display: false, attribution: "agent" }, { deliverAs: ctx.isIdle() ? "nextTurn" : "aside" });
	}

	async function resolveRepo(cwd: string): Promise<string | undefined> {
		const r = await gh(["repo", "view", "--json", "nameWithOwner", "-q", ".nameWithOwner"], cwd);
		return r.code === 0 ? r.stdout.trim() || undefined : undefined;
	}

	/** One poll at a time: the interval, a turn's end, and a command can all ask while the dashboard or `gh` still answers an earlier one. */
	let polling: Promise<void> | undefined;
	function refresh(ctx: ExtensionContext, fresh = false): Promise<void> {
		polling ??= pollPr(ctx, fresh).finally(() => {
			polling = undefined;
		});
		return polling;
	}

	/**
	 * A poll that starts after this call, so it reads a PR body edited just before; `refresh` can hand back a poll already under way.
	 * `fresh` makes the dashboard read GitHub again rather than the status it keeps, for a stage that needs the current status.
	 */
	async function refreshNow(ctx: ExtensionContext, fresh: boolean): Promise<void> {
		while (polling) await polling.catch(() => undefined);
		return refresh(ctx, fresh);
	}

	async function pollPr(ctx: ExtensionContext, fresh: boolean) {
		lastRefresh = Date.now();
		// Only a merged status is final: the stage can say merged for the PR before, while the PR named since has no status yet.
		if (!state?.pr || !state.repo || state.prStatus?.state === "MERGED") return render(ctx);
		const { pr, repo } = state;
		const read = await readStatus(ctx.cwd, repo, pr, fresh);
		// The session named another PR while GitHub answered, so this answer is not the status of the PR it now follows.
		if (state?.pr !== pr || state.repo !== repo) return render(ctx);
		if ("failure" in read) {
			refreshFailure = read.failure;
			return render(ctx);
		}
		const parsed = prSchema.safeParse(read.pullRequest);
		if (!parsed.success) {
			refreshFailure = "GitHub did not return a complete PR status; previous status is stale.";
			return render(ctx);
		}
		refreshFailure = undefined;
		lastGoodRead = Date.now();
		const prStatus = parsePr(parsed.data, checkoutReader(ctx.cwd));
		const asked = bugbotAskDue(prStatus, state.bugbotAsked) && (await gh(["pr", "comment", String(pr), "-R", repo, "--body", BUGBOT_ASK], ctx.cwd)).code === 0;
		if (state?.pr !== pr || state.repo !== repo) return render(ctx);
		const bugbotAsked = asked ? prStatus.head : state.bugbotAsked;
		const merged = prStatus.state === "MERGED";
		const stage: Stage = merged ? "merged" : state.stage;
		if (JSON.stringify(prStatus) === JSON.stringify(state.prStatus) && stage === state.stage && bugbotAsked === state.bugbotAsked) return render(ctx);
		save(ctx, { ...state, prStatus, stage, work: merged ? undefined : state.work, bugbotAsked });
		const summary = liveSummary(prStatus);
		if (state.stage === "live" || merged) {
			if (summary !== lastSummary && ctx.hasUI && ctx.agent?.kind !== "sub") ctx.ui.notify(`PR #${state.pr}: ${summary}`, "info");
		}
		lastSummary = summary;
	}

	/** PR `pr`'s `pullRequest` as `PR_QUERY` reads it: from the dashboard, which reads each PR once for every session, or from GitHub itself when no dashboard runs. */
	async function readStatus(cwd: string, repo: string, pr: number, fresh: boolean): Promise<{ pullRequest: unknown } | { failure: string }> {
		const dashboard = runningDashboard();
		const answered = dashboard && (await readFromDashboard(dashboard, repo, pr, fresh));
		if (answered && !("unreachable" in answered)) return answered;
		const [owner, name] = repo.split("/");
		const r = await gh(["api", "graphql", "-f", `query=${PR_QUERY}`, "-F", `owner=${owner}`, "-F", `name=${name}`, "-F", `n=${pr}`], cwd);
		if (r.code !== 0) return { failure: r.stderr.trim() || "GitHub status read failed." };
		try {
			return { pullRequest: pullRequestOf(JSON.parse(r.stdout)) };
		} catch {
			return { failure: "GitHub returned invalid JSON; previous status is stale." };
		}
	}

	/** What the publish gate does with a PR: `theirs` is a PR of a repository the user cannot push to, such as an awesome list, which follows that project's process, not /ship; `ask` leaves `pr` to the user's approval. */
	type Verdict = { kind: "block"; reason: string } | { kind: "theirs" } | { kind: "ask"; pr: PrName };

	/**
	 * The verdict on `command` putting live the PR `selector` names, read from `dir`, where it runs, whose checkout holds the review paths it is checked against;
	 * `entries`, the session's branch, block a PR changing UI files when no screenshot looked at it after the last UI edit.
	 */
	async function publishCheck(selector: string[], dir: string, command: string, sessionDir: string, entries: Parameters<typeof seenOnScreen>[0]): Promise<Verdict> {
		// A command that clones the checkout and puts the PR live in one call runs gh here before the clone exists, which gh reports as its own binary missing.
		if (!existsSync(dir)) {
			return { kind: "block", reason: `Blocked: ${command} runs in ${dir}, which does not exist yet when this gate reads the PR, as when the same command creates it. Create the checkout in an earlier bash call, then retry.` };
		}
		const r = await gh(["pr", "view", ...selector, "--json", "body,changedFiles,additions,deletions,files,url"], dir);
		if (r.code !== 0) {
			const error = r.stderr.trim() || r.stdout.trim();
			if (/^no pull requests found for branch\b/i.test(error)) {
				return { kind: "block", reason: "Blocked: this branch has no PR yet. Push it and create a draft with `gh pr create --draft`. Then run each review stage the change needs, commit and push its fixes, add its box, and pass the ready gate before publishing." };
			}
			const held = quotaExhausted(error) ? undefined : await runner.credentials(sessionDir);
			const auth = held && authDiagnosis(held, dotenvFiles(sessionDir));
			// gh's hint after its first line, `gh auth login`, cannot replace a token an environment variable holds, and the diagnosis names the fix.
			return { kind: "block", reason: `Could not read the PR body to check its review and proof boxes: ${auth ? `${error.split("\n")[0]}. ${auth}` : error}` };
		}
		let view: unknown;
		try {
			view = JSON.parse(r.stdout);
		} catch {
			view = undefined;
		}
		const parsed = viewSchema.safeParse(view);
		const pr = parsed.success ? parsed.data.url.match(/^https?:\/\/(([^/]+)\/([^/]+\/[^/]+))\/pull\/(\d+)/) : null;
		if (!parsed.success || !pr) return { kind: "block", reason: "Could not read the PR body and changed files to check its review and proof boxes: gh returned an unexpected answer." };
		const [, repository, host, name, number] = pr;
		if ((await gh(["api", `repos/${name}`, "--hostname", host, "--jq", ".permissions.push"], dir)).stdout.trim() === "false") return { kind: "theirs" };
		const checkoutOf = async (candidate: string) => {
			const url = (await gh(["repo", "view", "--json", "url", "-q", ".url"], candidate)).stdout.trim().replace(/^https?:\/\//, "");
			if (url.toLowerCase() === repository.toLowerCase()) return { holds: true, url };
			const remotes = await pi.exec("git", ["remote", "-v"], { cwd: candidate });
			return { holds: remoteRepositories(remotes?.code === 0 ? remotes.stdout : "").includes(repository.toLowerCase()), url };
		};
		const here = await checkoutOf(dir);
		const local = here.url;
		// A command run from a scratch folder such as /tmp still reads the review paths of the session's checkout when that checkout holds the PR's repository.
		if (!here.holds && sessionDir !== dir && existsSync(sessionDir) && (await checkoutOf(sessionDir)).holds) dir = sessionDir;
		else if (!here.holds) {
			return {
				kind: "block",
				reason: `Blocked: ${repository}#${number} is checked against the review paths in a checkout of ${repository}, but ${command} runs in ${dir}, ${local ? `a checkout of ${local}` : "which gh resolves to no repository"}. Run it from a checkout of ${repository}: set the bash call's cwd to one, or cd there in the same command.`,
			};
		}
		const { body, files, changedFiles, additions, deletions } = parsed.data;
		const read = checkoutReader(dir);
		const paths = files.map(file => file.path);
		const uiPaths = read(REVIEWS.interface_review.pathsFile);
		const reason = publishBlocker(body, reviewsOf(body, paths, changedFiles, read, additions + deletions))
			?? (uiPaths === undefined || seenOnScreen(entries, uiPaths) ? undefined : unseenRefusal(`Blocked: ${command} puts the PR live`, uiFilesOf(uiPaths, paths)));
		return reason ? { kind: "block", reason } : { kind: "ask", pr: { repo: name, number: Number(number) } };
	}

	pi.on("session_start", async (_event, ctx) => {
		// The session that runs /ship records its stages, so a subagent's requests leave out this tool's schema.
		if (ctx.agent.kind === "sub") await pi.setActiveTools(pi.getActiveTools().filter(name => name !== "ship_stage"));
		restore(ctx);
		remind(ctx);
		ctx.setInterval(() => refresh(ctx), POLL_MS);
		await refresh(ctx);
	});
	pi.on("session_switch", async (_event, ctx) => {
		restore(ctx);
		remind(ctx);
	});
	pi.on("session_compact", async (_event, ctx) => remind(ctx));
	pi.on("session_branch", async (_event, ctx) => restore(ctx));
	pi.on("session_tree", async (_event, ctx) => restore(ctx));
	pi.on("turn_end", async (_event, ctx) => {
		if (Date.now() - lastRefresh >= TURN_REFRESH_MS) await refresh(ctx);
	});
	pi.on("agent_end", async () => tracker.ended());

	pi.on("tool_call", async (event, ctx) => {
		const input = event.input;
		await tracker.settle(() => ctx.sessionManager.getBranch());
		if (event.toolName !== "bash" || typeof input.command !== "string") {
			await tracker.called(event.toolCallId, undefined, undefined, event.toolName);
			return;
		}
		const declared = declaredChecks(checkoutReader(ctx.cwd)(".omp/land.json"));
		const check = input.async !== true && commands(input.command).some(words => isCheckCommand(words, declared));
		await tracker.called(event.toolCallId, check ? commandLine(input.command) : undefined, check && state ? fingerprintDir(input, declared, ctx.cwd) : undefined);
		for (const { words, dir } of located(input.command, typeof input.cwd === "string" ? resolve(ctx.cwd, input.cwd) : ctx.cwd)) {
			if (state?.work === "fix_ci" && gitCommand(words, dir)?.sub === "push") {
				const failing = state.failingChecks ?? [];
				const refusal = pushRefusal(markIgnored(toolRuns(ctx.sessionManager.getBranch(), undefined, tracker.live), declared, ctx.cwd), declared, ciLocal(checkoutReader(dir ?? ctx.cwd)(".omp/ci-local.json"), failing));
				if (refusal) return { block: true, reason: refusal };
			}
			// A person's review thread waits on the user: the agent drafts replies through `ask`, and a push goes out only once the user confirms it.
			if (state?.work === "reply_needed" && gitCommand(words, dir)?.sub === "push" && !(ctx.hasUI && (await ctx.ui.confirm("Push during Reply to reviewers?", "A person's review thread is open on this PR. Push this change, which you approved, to the PR?")))) {
				return { block: true, reason: REPLY_PUSH_REFUSAL };
			}
			if (opensLivePr(words)) {
				return { block: true, reason: "Blocked: open PRs as drafts (`gh pr create --draft`). A PR goes live only after the ready gate, and after each review its changed files call for." };
			}
			const bypass = gateBypass(words);
			if (bypass) return { block: true, reason: bypass };
			const review = ghPr(words, "review");
			if (review && !(ctx.hasUI && (await ctx.ui.confirm("Send GitHub review?", `Post \`${words.join(" ")}\` to GitHub, where the PR's author and reviewers see it?`)))) {
				return { block: true, reason: "Blocked: the operator did not approve sending this GitHub review." };
			}
			const ready = ghPr(words, "ready");
			if (!ready || ready.includes("--undo")) continue;
			const missing = state && !otherOwner(selectorOwner(prSelector(ready)), state.repo) ? missingOutput("live", state.stage, state.outputs) : undefined;
			if (missing) {
				return { block: true, reason: `Blocked: \`gh pr ready\` puts the PR live, which starts from the ${LABEL[missing.stage]} stage's output, and ship has not recorded it. Record it first with ship_stage({output: ${missing.argument}}), then retry.` };
			}
			const command = `\`${words.join(" ")}\``;
			if (/\bGH_(?:REPO|HOST)=/.test(input.command)) {
				return { block: true, reason: `Blocked: this command sets GH_REPO or GH_HOST, which this gate cannot apply to its own read of the PR ${command} puts live. Name the repository with \`-R owner/name\` or a PR URL instead, then retry.` };
			}
			if (prSelector(ready).some(word => /[$`]/.test(word))) {
				return { block: true, reason: `Blocked: ${command} names its PR through a variable, which this gate cannot read. Write each PR out, one \`gh pr ready <number> -R owner/name\` per PR, then retry.` };
			}
			if (dir === null) {
				return { block: true, reason: `Blocked: ${command} puts a PR live from a directory this gate cannot locate, because a variable, a command substitution, or \`cd -\` names it. Write the directory out, as in \`cd /absolute/path && ...\`, or set the bash call's cwd, then retry.` };
			}
			const verdict = await publishCheck(prSelector(ready), dir, command, ctx.cwd, ctx.sessionManager.getBranch());
			if (verdict.kind === "theirs") continue;
			if (verdict.kind === "block") return { block: true, reason: verdict.reason };
			// The run's own PR goes live only once Bugbot reviewed its head and no bot thread is open, read fresh from GitHub, since a push moves the head.
			if (state?.pr !== undefined && !otherOwner(selectorOwner(prSelector(ready)), state.repo)) {
				await refreshNow(ctx, true);
				if (refreshFailure) return { block: true, reason: `Blocked: ship could not read whether Bugbot reviewed the PR's head: ${refreshFailure}` };
				const refusal = state.prStatus && bugbotRefusal(state.prStatus);
				if (refusal) return { block: true, reason: `Blocked: ${refusal}` };
			}
			// An autopilot run was approved as a whole when the user started it, so its own PR goes live without a second question; another owner's PR still asks.
			// The user's own yes to merging this PR covers it too, since a merge needs it live; a Pilot's file that cannot be read leaves the question.
			const preApproved = (state?.autopilot === true && !otherOwner(selectorOwner(prSelector(ready)), state.repo))
				|| mergeApproved(verdict.pr, ctx.sessionManager.getBranch(), await pilotAnswers(ctx.sessionManager.getSessionId(), ctx.sessionManager.getSessionFile()).catch(() => undefined));
			if (!preApproved && (!ctx.hasUI || !(await ctx.ui.confirm("Put PR live for review?", "The PR passed the ship gate. Mark this draft ready for human review?")))) {
				return { block: true, reason: "The PR remains a draft until the operator approves putting it live." };
			}
		}
	});

	pi.on("tool_result", async (event, ctx) => {
		await tracker.answered(event);
		if (event.toolName !== "bash" || event.isError || !state || typeof event.input.command !== "string") return;
		const command = event.input.command;
		const output = event.content.map(c => (c.type === "text" ? c.text : "")).join("\n");
		const url = output.match(/https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)/);
		const ran = commands(command);
		if (ran.some(words => ghPr(words, "create")) && url && !state.pr) {
			save(ctx, { ...state, repo: url[1], pr: Number(url[2]), stage: REVIEW_STAGES[0], outputs: { ...state.outputs, draft_pr: { pr: Number(url[2]), url: url[0] } } });
			await refresh(ctx);
		} else if (state.pr && state.stage !== "live" && ran.some(words => {
			const ready = ghPr(words, "ready");
			return ready !== undefined && !ready.includes("--undo") && !otherOwner(selectorOwner(prSelector(ready)), state?.repo);
		})) {
			save(ctx, { ...state, stage: "live", work: undefined });
			// The session just put the PR live, so the status the dashboard keeps still says draft.
			await refreshNow(ctx, true);
		}
	});

	const toolParamsSchema = z.object({
		stage: z.enum([...STAGES, ...LIVE_WORK]).optional().describe("Stage or live work to record. Omit to read."),
		issue: z.string().optional().describe("Linear issue identifier, e.g. ENG-123"),
		pr: z.number().int().optional().describe("Pull request number"),
		repo: z.string().optional().describe("owner/name; resolved from the cwd when omitted"),
		note: z.string().optional().describe("One-line status note; empty string clears it"),
		moreRounds: z.boolean().optional().describe("With fix_ci or fix_comments: the user approved more rounds after ship_stage stopped the fix; starts its rounds over"),
		contract: contractSchema.optional().describe("At the plan stage, required before implement, replacing any earlier one: goal, one sentence; constraints, rules the change keeps, naming `test-change: <reason>` to change an existing test and `scope-change: <reason>` to change files outside files_to_change; files_to_change, repository-relative paths or globs; test_first, the test path written and committed before the code, which a bug fix needs, or null; done_when, at least one check that shows the change done; source, the run's Linear issue identifier the contract was drafted from, required when the run has an issue, or null"),
		rejected: filled.optional().describe("One approach a reviewer or the user rejected, with why; added to the run's rejected list"),
		output: outputSchema.optional().describe(`The output of each stage this call finishes, keyed by stage; advancing to a stage needs the output of the stage before it. implement: {files_changed, checks_run: [{command, result}], logic_review: {verdicts: ${VERDICTS}, skipped?: "no-code"}}; draft_pr: {pr, url}; interface_review and thermonuclear: {verdicts: ${VERDICTS}}, empty when skipped, and recorded for you on the fast path; ready_gate: {checks: [{command, result}]}`),
		posted: z.object({ kind: postKind, pr: z.number().int().optional(), ref: filled }).optional().describe("A Slack post or Linear link you just made for a PR: kind, ref (its permalink or URL), and pr, which defaults to the run's PR. Recording a kind already recorded for that PR is a no-op that says not to post again"),
		stop: z.boolean().optional().describe("End the workflow in this session, as when the user says 'no ship'"),
		autopilot: z.boolean().optional().describe("true when the user asks ship to run the reviews, apply their recommended fixes, add browser proof, put the PR live, and merge once green without asking at each step; false turns it off"),
	});
	type ToolParams = { stage?: Stage | LiveWork; issue?: string; pr?: number; repo?: string; note?: string; moreRounds?: boolean; contract?: Contract; rejected?: string; output?: StageOutputs; posted?: { kind: Post["kind"]; pr?: number; ref: string }; stop?: boolean; autopilot?: boolean };
	type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean; details?: unknown };
	/** What a call did with the stage it named, for its trace line. */
	type Outcome = { recorded: boolean; round?: number; defects?: string[]; targeted?: TraceLine["targeted"]; proof?: TraceLine["proof"] };
	/** The `ship_stage` call under way, which the next one waits for. */
	let calls: Promise<unknown> = Promise.resolve();
	pi.registerTool({
		loadMode: "essential",
		name: "ship_stage",
		label: "Ship stage",
		description: [
			`Read or record the /ship workflow stage of this session: ${STAGES.join(", ")}.`,
			"Recording thermonuclear or ready_gate checks the box of each needed review before it in the PR body, so record it only after that review's fixes are pushed.",
			"`gh pr ready` records live; while live, record the work you start: rebase, fix_comments, fix_ci, or reply_needed; record `live` again after you push.",
			"Unresolved review threads a bot started are fix_comments; those a person started, and a changes-requested review, are reply_needed, where you draft replies for the user through `ask`, git push is blocked until the user confirms it, and after posting you re-request review from each reviewer who requested changes. A person's thread whose newest comment is the user's, and a changes-requested review re-requested since, wait on the reviewer and are left out.",
			"Call with no stage to read the current stage, the PR's live needs from GitHub, and the next action.",
			"Call with stop: true when the user says 'no ship'; the widget, the gates, and the dashboard's Ship card then drop the run.",
			"Where Cursor's app runs on the PR, ship comments `bugbot run` on a draft whose head commit Bugbot has not reviewed, once per head, ready_gate waits up to 15 minutes for Bugbot to review the PR's head commit, and ready_gate and `gh pr ready` are refused while Bugbot has not reviewed it or a thread a bot started is unresolved.",
			`fix_ci and fix_comments run in rounds per PR, and ship reads the defects each round starts with from GitHub: the failing checks' names, or each unresolved bot thread's file and first line; after ${FIX_BUDGET} rounds, or when one defect survived ${STALL_ROUNDS} rounds in a row, the round is refused until the user approves moreRounds. fix_ci records the names of the PR's failing checks; during its round, git push is blocked until every local command the repository's .omp/ci-local.json maps those checks to exits 0 after the last edit, write, or task call, or, with no mapping, until any test, typecheck, or lint bash command does.`,
			"Pass contract at the plan stage: implement is refused without one. Pass rejected for each approach a reviewer or the user rejects. Both show on every read and come back after a compaction or a resume.",
			"draft_pr and ready_gate are refused until a test, typecheck, or lint bash command exits 0 in this session after the last edit, write, or task call, except that a check whose checkout ship fingerprinted counts while that checkout's files read the same as while it ran, whatever ran since, so a bash or eval command or a subagent that changed them voids it and an edit put back keeps it, while one it could not fingerprint, such as a check run beside a tool call other than `read`, `wait`, or `task`, counts only when no bash call running more than checks, the format checks of .omp/ci-local.json included, came after it, and one beside a `task` while a file was written never counts, until each format check the repository's .omp/ci-local.json maps (such as `prettier --check` or `npm run format:check`) exits 0 after that last call, and while the branch changes a file outside the contract's files_to_change other than a lockfile or generated file, unless a constraint names scope-change; with a contract's test_first, both are also refused until a branch commit changing only that test comes before the first commit changing code, and while a later commit leaves that test different from how it was committed, since a fix may not change the test that judges it. Both are refused while the branch changes code together with a file that judges it: .omp/land.json, .omp/ci-local.json, .omp/proof-paths, a script their commands run, or a file a glob of .omp/proof-paths matches; those land first on a branch of their own. These branch checks read the checkout that passing command ran in, from its cd or bash cwd. A call in the same batch as a check is refused too: wait for the check's result, then record the stage. Without refusing, each also reports which commands the repository's .omp/targeted-checks.json (path globs to a command or a list, as in .omp/ci-local.json) names for the branch's files did not pass after the last edit, and the ship trace records both lists.",
			"draft_pr, ready_gate, and `gh pr ready` are also refused while the branch changes a file `.omp/ui-paths` matches and no screenshot tool call, `read` of a png, jpg, webp, or gif image, or bash run of `browse.ts` succeeded in this session after the last edit, write, or task call that named such a file; `bun scripts/browse.ts <url>` and a `read` of its screenshot lift it. Reading again an image already read before that edit counts only once a later call names its file, as one that takes it again does.",
			"Advancing to draft_pr, interface_review, thermonuclear, ready_gate, or live is refused until the stage before it has its output, passed as output keyed by that stage; `gh pr ready` is blocked until the ready gate's output is recorded, then asks the user, unless their last answer to an `ask` question about merging that one PR, named with its repository and number, was a plain yes. draft_pr reuses the branch's open PR when one exists.",
			`A PR changing at most ${FAST_PATH.lines} lines in ${FAST_PATH.files} files, none a schema, public-interface, \`${REVIEWS.thermonuclear.pathsFile}\`, or judging file, takes the fast path: neither review is needed, and advancing past them records each as an empty verdict list marked skipped.`,
			"Pass posted after each Slack post or Linear link you make for a PR; every read lists them, and recording one again is a no-op.",
			"Pass autopilot: true when the user asks to ship without a prompt per step: every read then gives the autopilot's next step and the cases that still stop it, and `gh pr ready` on the run's own PR no longer asks the user.",
			"Every call naming a stage appends a line to the ship trace, with the outputs it carried and whether the PR took the fast path.",
		].join(" "),
		parameters: toolParamsSchema,
		execute(id, params, signal, _onUpdate, ctx) {
			// One call at a time: the session follows one PR, so parallel calls naming different PRs would each check whichever PR the last one named.
			const call = calls.then(async () => {
				const parsed = toolParamsSchema.safeParse(params);
				if (!parsed.success) return { content: [{ type: "text" as const, text: `Invalid ship stage input: ${parsed.error.issues.map(issue => `${issue.path.join(".")}: ${issue.message}`).join("; ")}` }], isError: true };
				const { stage } = parsed.data;
				if (!stage) return stageCall(parsed.data, ctx, { recorded: false }, id, signal);
				const usage = ctx.sessionManager.getUsageStatistics();
				const since = usageMark ?? { tokens: 0, cost: 0 };
				usageMark = { tokens: usage.totalTokens, cost: usage.cost };
				const outcome: Outcome = { recorded: false };
				const result = await stageCall(parsed.data, ctx, outcome, id, signal);
				const reviews = state?.prStatus?.reviews;
				appendTrace({
					ts: new Date().toISOString(),
					session: ctx.sessionManager.getSessionId(),
					repo: state?.repo ?? parsed.data.repo,
					pr: state?.pr ?? parsed.data.pr,
					stage,
					model: ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : undefined,
					tokens: usageMark.tokens - since.tokens,
					cost: usageMark.cost - since.cost,
					round: outcome.round,
					defects: outcome.defects,
					targeted: outcome.targeted,
					proof: outcome.proof,
					checks: state?.prStatus?.checks,
					recorded: outcome.recorded,
					refusal: outcome.recorded ? undefined : result.content[0]?.text,
					output: parsed.data.output,
					fastPath: reviews && REVIEW_STAGES.some(review => reviews[review].fastPath === true),
				});
				return result;
			});
			calls = call.catch(() => undefined);
			return call;
		},
	});

	/**
	 * Reads GitHub again every `BUGBOT_POLL_MS` while Bugbot reviews the PR's head, until it is done, a read fails, the call is cancelled,
	 * or `bugbotWaitMs()` passes. Whether it waited at all.
	 */
	async function waitForBugbot(ctx: ExtensionContext, signal: AbortSignal | undefined): Promise<boolean> {
		const deadline = Date.now() + bugbotWaitMs();
		let waited = false;
		while (state?.prStatus?.bugbot === "pending" && !refreshFailure && !signal?.aborted && Date.now() < deadline) {
			waited = true;
			await sleep(Math.min(BUGBOT_POLL_MS, deadline - Date.now()), undefined, { signal }).catch(() => undefined);
			if (!signal?.aborted) await refreshNow(ctx, true);
		}
		return waited;
	}

	/** One `ship_stage` call, with `id`, its tool call id, recording into `outcome` whether it recorded the stage it named, which fix round it started, and the proof it weighed. */
	async function stageCall(params: ToolParams, ctx: ExtensionContext, outcome: Outcome, id: string, signal?: AbortSignal): Promise<ToolResult> {
		const { stage, issue, note, moreRounds, contract, rejected, output, posted, stop, autopilot } = params;
		const opened = output?.draft_pr && prOfUrl(output.draft_pr.url);
		// A draft PR's output names the PR, so the call need not name it again.
		const pr = params.pr ?? opened?.pr;
		const repo = params.repo ?? opened?.repo;
		if (stop) {
			state = undefined;
			pi.appendEntry(STATE_ENTRY, { stopped: true });
			render(ctx);
			return { content: [{ type: "text" as const, text: "Stopped the /ship workflow in this session." }] };
		}
		if (contract) {
			const refusal = contractSourceRefusal(contract, issue ?? state?.issue) ?? await testEditRefusal(contract, ctx.cwd);
			if (refusal) return { content: [{ type: "text" as const, text: refusal }], isError: true };
		}
		if (stage === "implement" && !(contract ?? state?.contract)) {
			return { content: [{ type: "text" as const, text: "Record the plan's contract before implementing: call ship_stage({stage: 'implement', contract: {goal, constraints, files_to_change, test_first, done_when, source}}), with done_when listing at least one check and source the run's issue, or null without one." }], isError: true };
		}
		let posts = state?.posts;
		if (posted) {
			const postPr = posted.pr ?? pr ?? state?.pr;
			if (postPr === undefined) return { content: [{ type: "text" as const, text: "posted needs the PR it is for: pass posted.pr, or name the PR first." }], isError: true };
			const added = withPost(posts, { kind: posted.kind, pr: postPr, ref: posted.ref });
			if ("existing" in added) return { content: [{ type: "text" as const, text: `A ${posted.kind} post for PR #${postPr} is already recorded, ${added.existing.ref}, so nothing changed. Do not post it again.` }] };
			posts = added.posts;
		}
		const base: ShipState = state ?? { stage: "ticket", updatedAt: "" };
		const newPr = (pr !== undefined && pr !== base.pr) || (repo !== undefined && repo !== base.repo);
		if (newPr) {
			// Record the PR before polling, so the gates below read this PR's body rather than none or another PR's.
			const prRepo = repo ?? base.repo ?? (pr ? await resolveRepo(ctx.cwd) : undefined);
			save(ctx, { ...base, pr: pr ?? base.pr, repo: prRepo, prStatus: undefined, fixes: undefined });
		}
		// Only a stage that needs the current status makes the dashboard read GitHub again; a read, or an earlier stage, takes the status it keeps.
		await refreshNow(ctx, stage !== undefined && NEEDS_CURRENT_STATUS.includes(stage));
		const stale = stage && NEEDS_CURRENT_STATUS.includes(stage) ? staleStatusRefusal(refreshFailure, lastGoodRead && Date.now() - lastGoodRead) : undefined;
		if (stale) return { content: [{ type: "text" as const, text: stale }], isError: true };
		// After the refresh, so the fast path fills in the skipped reviews' outputs from GitHub's current status.
		const missing = stage && missingOutput(stage, state?.stage ?? "ticket", withFastPath(stage, { ...state?.outputs, ...output }, state?.prStatus?.reviews));
		if (missing) {
			return { content: [{ type: "text" as const, text: `${stage} is not recorded: it starts from the ${LABEL[missing.stage]} stage's output, and ship has not recorded it. Pass it with this call: output: ${missing.argument}.` }], isError: true };
		}
		// GitHub's status was just read, so the head it names is the one the PR would go live with. Bugbot still reviewing it is waited for here,
		// since a refusal would only send the agent back to wait and call again.
		const waited = stage === "ready_gate" && (await waitForBugbot(ctx, signal));
		const staleAfterWait = waited ? staleStatusRefusal(refreshFailure, lastGoodRead && Date.now() - lastGoodRead) : undefined;
		if (staleAfterWait) return { content: [{ type: "text" as const, text: staleAfterWait }], isError: true };
		const bugbot = stage === "ready_gate" && state?.prStatus ? bugbotRefusal(state.prStatus) : undefined;
		if (bugbot) return { content: [{ type: "text" as const, text: `ready_gate is not recorded${waited && state?.prStatus?.bugbot === "pending" ? ` after waiting ${Math.round(bugbotWaitMs() / 60_000)} min for Bugbot` : ""}: ${bugbot}` }], isError: true };
		const verified = VERIFIED_STAGES.find(claim => claim === stage);
		// The branch gates read the checkout the passing check ran in, the PR's worktree, rather than the session's directory, which can be a main checkout or no repository at all.
		let checkout = ctx.cwd;
		if (verified) {
			const branch = ctx.sessionManager.getBranch();
			const declared = declaredChecks(checkoutReader(ctx.cwd)(".omp/land.json"));
			const runs = markIgnored(toolRuns(branch, tracker.proofs, tracker.live, tracker.beside, tracker.written), declared, ctx.cwd);
			const checkedDir = checkedCheckout(runs, declared, ctx.cwd);
			// git started in a directory removed since, such as a merged branch's worktree, fails as if git itself were missing.
			if (checkedDir && !existsSync(checkedDir)) {
				return { content: [{ type: "text" as const, text: `${verified} is not recorded: the last check ship counts as passed ran in ${checkedDir}, which no longer exists. Run the checks in this change's checkout, with \`set -o pipefail\` before any pipe, then record ${verified} again.` }], isError: true };
			}
			// The checkout's content now, which the calls since the last passing check left as that check saw it when the fingerprints match.
			const fingerprint = checkedDir && runs.some(run => run.fingerprint !== undefined) ? await contentFingerprint(checkedDir) : undefined;
			const proven = lastPassingCheck(runs, declared);
			if (proven) outcome.proof = { command: commandLine(String(proven.input.command)), ...(proven.checkout === undefined ? {} : { checkout: proven.checkout, fingerprint: proven.fingerprint, current: fingerprint ?? null }) };
			checkout = checkedDir ?? ctx.cwd;
			// A check run in a scratch folder, such as a consumer project for an end-to-end test, holds no branch to diff; the session's checkout does.
			if (checkout !== ctx.cwd && !(await branchBase(verified, checkout))) checkout = ctx.cwd;
			let branchReading: Promise<BranchFiles> | undefined;
			const changed = () => (branchReading ??= branchFiles(verified, checkout));
			const read = checkoutReader(checkout);
			const formats = formatChecks(read(".omp/ci-local.json"));
			const targetedJson = read(TARGETED_CHECKS);
			const files = targetedJson === undefined ? undefined : await changed();
			const targeted = files && "files" in files ? targetedChecks(targetedJson, files.files) : [];
			if (files) outcome.targeted = { declared: targeted, missing: missingTargeted(runs, targeted, fingerprint), ...("refusal" in files ? { unread: true } : {}) };
			const planned = checkedContract(contract, state?.contract);
			const refusal = batchRefusal(verified, tracker.batches.beside(id))
				?? verificationRefusal(verified, runs, declared, fingerprint, targeted, formats)
				?? formatRefusal(verified, runs, formats)
				?? (planned ? await branchCheck(verified, planned, checkout, changed) : undefined)
				?? (planned ? await testOrderRefusal(verified, planned, checkout) : undefined)
				?? await unseenCheck(verified, branch, checkout, changed);
			if (refusal) return { content: [{ type: "text" as const, text: refusal }], isError: true };
		}
		let checked = "";
		let reused = "";
		if (stage || issue || pr || repo || note !== undefined || contract || rejected || output || posted || autopilot !== undefined) {
			if (stage === "ready_gate" || (stage !== undefined && isReviewStage(stage))) {
				const status = state?.prStatus;
				if (!status && reviewsBefore(stage).length > 0) {
					return { content: [{ type: "text" as const, text: `GitHub has reported no status for this PR, so ${stage} cannot check its review boxes. Name the PR with ship_stage({pr}).` }], isError: true };
				}
				const unchecked = status ? reviewsBefore(stage).filter(review => status.reviews[review].needed && !status.reviews[review].done) : [];
				if (state && status && unchecked.length > 0) {
					// Recording a stage declares the reviews before it done, so their boxes go in the PR body; a box the body already holds, such as one GitHub's status read missed just after an edit, stays as it is.
					const path = `repos/${state.repo}/pulls/${state.pr}`;
					const boxes = unchecked.map(review => `\`${REVIEWS[review].box}\``).join(" and ");
					try {
						const checkBoxes = () =>
							editDescription(`${state.repo}-${state.pr}`, { kind: "check", boxes: unchecked.map(review => REVIEWS[review].box) }, {
								read: async () => descriptionSnapshot(await runner.json(["api", path], ctx.cwd)),
								write: async body => {
									await runner.json(["api", "-X", "PATCH", path, "-f", `body=${body}`], ctx.cwd);
								},
							});
						// Another edit landing between the read and the write, such as a bot rewriting the body after a push, fails the first try; a fresh read settles it.
						const { changed } = await checkBoxes().catch(error => (/changed during this edit/.test(String(error)) ? checkBoxes() : Promise.reject(error)));
						if (changed) checked = `Checked ${boxes} in the PR body.\n`;
					} catch (error) {
						return { content: [{ type: "text" as const, text: `Could not check ${boxes} in the PR body, so ${stage} is not recorded: ${error instanceof Error ? error.message : String(error)}` }], isError: true };
					}
					save(ctx, { ...state, prStatus: { ...status, reviews: byReview(review => (unchecked.includes(review) ? { ...status.reviews[review], done: true } : status.reviews[review])) } });
				}
			}
			const isWork = stage === "rebase" || stage === "fix_comments" || stage === "fix_ci" || stage === "reply_needed";
			if (stage === "live" || isWork) {
				if (state?.prStatus?.state === "OPEN" && state.prStatus.draft) {
					const next = stage === "live"
						? `Run \`gh pr ready ${state.pr}\` once the ready gate passes; it asks the user to approve, and a successful run records live.`
						: "Do the work without recording it; live work is for a PR under review.";
					return { content: [{ type: "text" as const, text: `PR #${state.pr} is still a draft, so ${stage} is not recorded and the stage stays ${LABEL[state.stage]}. ${next}` }] };
				}
				if (!state?.prStatus || state.prStatus.state !== "OPEN") {
					return { content: [{ type: "text" as const, text: "The PR must be open before recording live work." }], isError: true };
				}
			}
			if (stage === "merged" && state?.prStatus?.state !== "MERGED") {
				return { content: [{ type: "text" as const, text: "GitHub has not reported this PR merged." }], isError: true };
			}
			let fixes = settleFixes(state?.fixes, state?.prStatus);
			if (isFixWork(stage)) {
				if (moreRounds && fixes) {
					const { [stage]: _restarted, ...others } = fixes;
					fixes = others;
				}
				const defects = stage === "fix_ci" ? state?.prStatus?.failing : state?.prStatus?.botDefects;
				const next = startFix(fixes, stage, defects);
				outcome.round = next.round;
				outcome.defects = defects;
				if ("refusal" in next) return { content: [{ type: "text" as const, text: next.refusal }], isError: true };
				fixes = next.fixes;
			}
			const current = state ?? base;
			save(ctx, {
				...current,
				stage: stage ? (isWork ? "live" : stage) : current.stage,
				work: stage ? (isWork ? stage : undefined) : current.work,
				issue: issue ?? current.issue,
				note: note === undefined ? current.note : note || undefined,
				fixes,
				failingChecks: stage === "fix_ci" ? current.prStatus?.failing : stage ? undefined : current.failingChecks,
				contract: contract ?? current.contract,
				rejected: rejected ? withRejected(current.rejected, rejected) : current.rejected,
				outputs: stage ? withFastPath(stage, { ...current.outputs, ...output }, current.prStatus?.reviews) : output ? { ...current.outputs, ...output } : current.outputs,
				posts,
				autopilot: autopilot === undefined ? current.autopilot : autopilot || undefined,
			});
			outcome.recorded = stage !== undefined;
			if (stage === "draft_pr" && state && !state.pr) {
				const found = await branchPr(checkout);
				const at = found && prOfUrl(found.url);
				if (found && at) {
					save(ctx, { ...state, pr: at.pr, repo: at.repo, prStatus: undefined, fixes: undefined, outputs: { ...state.outputs, draft_pr: { pr: at.pr, url: found.url } } });
					reused = `PR #${at.pr} (${found.url}) is already open for branch \`${found.branch}\`, so ship reuses it: do not run \`gh pr create\`. Push the branch${found.draft ? "" : `, run \`gh pr ready ${at.pr} --undo\` to make it a draft again`}, then record ship_stage({stage: 'interface_review'}).\n`;
					await refreshNow(ctx, false);
				}
			}
		}
		const observed = outcome.targeted ? targetedNote(outcome.targeted.declared, outcome.targeted.missing, outcome.targeted.unread) : "";
		return { content: [{ type: "text" as const, text: `${checked}${reused}${observed}${report(state)}${refreshFailure ? `\nGitHub status unavailable; previous status is stale: ${refreshFailure}` : ""}` }], details: { state, ...(refreshFailure ? { stale: true, error: refreshFailure } : {}) } };
	}

	/** The open PR whose head is the checkout's current branch, so draft_pr reuses it rather than sending the agent to open a second one. */
	async function branchPr(cwd: string): Promise<{ url: string; draft: boolean; branch: string } | undefined> {
		const current = await pi.exec("git", ["branch", "--show-current"], { cwd });
		const branch = current.code === 0 ? current.stdout.trim() : "";
		if (!branch) return undefined;
		const r = await gh(["pr", "list", "--head", branch, "--state", "open", "--json", "url,isDraft", "--limit", "1"], cwd);
		if (r.code !== 0) return undefined;
		let list: unknown;
		try {
			list = JSON.parse(r.stdout);
		} catch {
			return undefined;
		}
		const parsed = z.array(z.object({ url: z.string(), isDraft: z.boolean() })).safeParse(list);
		const first = parsed.success ? parsed.data[0] : undefined;
		return first && { url: first.url, draft: first.isDraft, branch };
	}

	/** Why `contract` may not stand: it plans to change a test file HEAD already has, without a `test-change` constraint. */
	async function testEditRefusal(contract: Contract, cwd: string): Promise<string | undefined> {
		const tests = plannedTestEdits(contract);
		if (tests.length === 0) return undefined;
		// --full-tree reads the paths from the top of the checkout, as the contract writes them; a checkout without HEAD has no test yet.
		const r = await pi.exec("git", ["ls-tree", "--full-tree", "-r", "--name-only", "HEAD", "--", ...tests], { cwd });
		const existing = r.code === 0 ? r.stdout.split("\n").filter(Boolean) : [];
		if (existing.length === 0) return undefined;
		return `The contract is not recorded: files_to_change holds ${existing.join(", ")}, which HEAD already has, and a test that exists guards behavior. Leave it out, or add a constraint \`test-change: <why the behavior changes on purpose>\`.`;
	}

	/** The commit the checkout's branch is compared with before `stage` is recorded, or `undefined` when the checkout has no default branch. */
	function branchBase(stage: Stage, cwd: string): Promise<string | undefined> {
		// At draft_pr the state can still name an earlier run's PR, such as the parent this branch is stacked on.
		const ownPr = stage === "ready_gate" ? state?.pr : undefined;
		return comparisonBase((command, args, options) => pi.exec(command, args, options), cwd, ownPr);
	}

	/** Why `stage` may not be recorded for `contract`'s branch: with a `test_first`, a commit changing only that test must come before the code, and no later commit may change the test it approved. */
	async function testOrderRefusal(stage: Stage, contract: Contract, cwd: string): Promise<string | undefined> {
		if (!contract.test_first) return undefined;
		const base = await branchBase(stage, cwd);
		if (!base) return `${stage} is not recorded: the contract's test_first is "${contract.test_first}", and ${cwd}, where the last check ran, has no main or master branch to read the branch's commits from. Fetch the default branch there, or run the checks in the PR's checkout, then record ${stage} again.`;
		const log = await pi.exec("git", ["-c", "core.quotePath=false", "log", "--reverse", "--no-merges", "--format=%x00%h", "--name-only", `${base}..HEAD`], { cwd });
		if (log.code !== 0) return `${stage} is not recorded: \`git log ${base}..HEAD\` failed, so the test-first order cannot be checked: ${log.stderr.trim()}`;
		const changedSince = async (sha: string, paths: string[]) => {
			const diff = await pi.exec("git", ["-c", "core.quotePath=false", "diff", "--name-only", sha, "HEAD", "--", ...paths.map(path => `:(top)${path}`)], { cwd });
			return diff.code === 0 ? diff.stdout.split("\n").filter(Boolean) : undefined;
		};
		return testFirstCheck(contract, parseBranchLog(log.stdout), base, changedSince, `${stage} is not recorded`, `record ${stage} again`);
	}

	/** The files the branch in `cwd` changes against its base, or why `stage` is not recorded. */
	async function branchFiles(stage: Stage, cwd: string): Promise<BranchFiles> {
		const base = await branchBase(stage, cwd);
		if (!base) return { refusal: purpose => `${stage} is not recorded: ${cwd}, where the last check ran, has no main or master branch to diff the branch against, so ${purpose}. Fetch the default branch there, or run the checks in the PR's checkout, then record ${stage} again.` };
		const diff = await pi.exec("git", ["-c", "core.quotePath=false", "diff", "--name-only", base, "HEAD"], { cwd });
		if (diff.code !== 0) return { refusal: purpose => `${stage} is not recorded: \`git diff --name-only ${base} HEAD\` failed, so ${purpose}: ${diff.stderr.trim()}` };
		return { base, files: diff.stdout.split("\n").filter(Boolean) };
	}

	/**
	 * Why `stage` may not be recorded: `changed()`, the branch's files in `cwd`, holds files that judge it, as its base's `.omp` files name them, together with
	 * code, or files outside `contract`'s files_to_change.
	 */
	async function branchCheck(stage: Stage, contract: Contract, cwd: string, changed: () => Promise<BranchFiles>): Promise<string | undefined> {
		const branchRead = await changed();
		if ("refusal" in branchRead) return branchRead.refusal("its files cannot be checked against the contract's files_to_change");
		const atBase = new Map<string, string | undefined>(await Promise.all(PROOF_CONFIG.map(async path => {
			const shown = await pi.exec("git", ["show", `${branchRead.base}:${path}`], { cwd });
			return [path, shown.code === 0 ? shown.stdout : undefined] as const;
		})));
		return proofMixRefusal(`${stage} is not recorded`, branchRead.files, proofFilesOf(branchRead.files, path => atBase.get(path)))
			?? scopeRefusal(stage, contract, branchRead.files, branchRead.base);
	}

	/** Why `stage` may not be recorded: `changed()`, the branch's files in `cwd`, holds files `.omp/ui-paths` matches, and `entries`, the session's branch, show no screenshot after the last edit of one. */
	async function unseenCheck(stage: Stage, entries: Parameters<typeof seenOnScreen>[0], cwd: string, changed: () => Promise<BranchFiles>): Promise<string | undefined> {
		const paths = checkoutReader(cwd)(REVIEWS.interface_review.pathsFile);
		if (paths === undefined || seenOnScreen(entries, paths)) return undefined;
		const branchRead = await changed();
		return "refusal" in branchRead ? branchRead.refusal("its UI files cannot be found") : unseenRefusal(`${stage} is not recorded`, uiFilesOf(paths, branchRead.files));
	}
}
