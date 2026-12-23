// The ship contract: which one a run is checked against, why one is refused, and how the agent reads it back.
import { strayFiles } from "./checks";
import { type Contract, type ShipState, STATE_ENTRY, type Stage } from "./stages";

/** Whether `path` names a file inside the repository: relative, and never climbing out through `..`. */
export function repoRelative(path: string): boolean {
	return /\S/.test(path) && !/^(?:[\\/~]|[A-Za-z]:)/.test(path) && !path.split(/[\\/]/).includes("..");
}

/** The test files `contract` plans to change, unless a constraint names `test-change`, the reason an existing test may change on purpose. */
export function plannedTestEdits(contract: Contract): string[] {
	if (contract.constraints.some(constraint => /test-change/i.test(constraint))) return [];
	return contract.files_to_change.filter(path => /\.test\.tsx?$/.test(path));
}

/** Why `contract` may not stand for a run on `issue`: a run with a ticket drafts its contract from that ticket, and names it as the source. */
export function contractSourceRefusal(contract: Contract, issue: string | undefined): string | undefined {
	if (!issue || contract.source?.trim().toUpperCase() === issue.trim().toUpperCase()) return undefined;
	const found = contract.source ? `names ${contract.source} as its source` : "names no source";
	return `The contract is not recorded: this run ships ${issue}, but the contract ${found}. Draft its goal, files_to_change, and done_when from ${issue}'s description and acceptance criteria, then record it again with source: "${issue}".`;
}

/**
 * The contract the ship states of `entries`, a session branch, record, or `undefined` when none records one: its `test_first` is the last one any of them named,
 * so neither a stopped run nor a contract recorded again without a test_first drops the test a fix was approved against.
 */
export function shipContract(entries: readonly { type: string; customType?: string; data?: unknown }[]): Pick<Contract, "test_first"> | undefined {
	let contract: Pick<Contract, "test_first"> | undefined;
	for (const entry of entries) {
		if (entry.type !== "custom" || entry.customType !== STATE_ENTRY) continue;
		const recorded = (entry.data as { contract?: { test_first?: unknown } } | undefined)?.contract;
		if (recorded) contract = { test_first: typeof recorded.test_first === "string" && recorded.test_first ? recorded.test_first : (contract?.test_first ?? null) };
	}
	return contract;
}

/**
 * The contract a stage is checked against: the one `passed` in the same call, which that call records, else the `recorded` one. A passed one without a
 * test_first keeps the recorded one's, as `shipContract` does, so correcting the scope never drops the test a fix was approved against.
 */
export function checkedContract<C extends Pick<Contract, "test_first">>(passed: C | undefined, recorded: C | undefined): C | undefined {
	return passed && recorded?.test_first && !passed.test_first ? { ...passed, test_first: recorded.test_first } : (passed ?? recorded);
}

/** Why `stage` may not be recorded for a branch changing `changed` against `base`, or `undefined` when every file is one the contract plans. */
export function scopeRefusal(stage: Stage, contract: Contract, changed: string[], base: string): string | undefined {
	const stray = strayFiles(contract, changed);
	if (stray.length === 0) return undefined;
	return `${stage} is not recorded: the branch changes ${stray.map(path => `\`${path}\``).join(", ")} against ${base}, outside the contract's files_to_change. Take them out of the branch, undoing each one's changes against ${base} and deleting the ones it adds, then commit; or, when the change needs them, record the contract again with ship_stage({contract}), listing them or a glob that covers them in files_to_change, or adding a constraint \`scope-change: <why the change grew>\`. Then record ${stage} again.`;
}

/** `rejected` with `approach` appended, unless it already holds it, ignoring case and spacing. */
export function withRejected(rejected: string[] | undefined, approach: string): string[] {
	const key = (text: string) => text.trim().replace(/\s+/g, " ").toLowerCase();
	const list = rejected ?? [];
	return list.some(entry => key(entry) === key(approach)) ? list : [...list, approach.trim()];
}

/** The contract and the rejected approaches as the agent reads them, or `undefined` when the run recorded neither. */
export function planBrief(s: Pick<ShipState, "contract" | "rejected">): string | undefined {
	const lines: string[] = [];
	const list = (label: string, items: string[]) => {
		if (items.length > 0) lines.push(`${label}:`, ...items.map(item => `- ${item}`));
	};
	if (s.contract) {
		lines.push(`Contract goal: ${s.contract.goal}`);
		list("Constraints", s.contract.constraints);
		list("Files to change", s.contract.files_to_change);
		lines.push(`Test first: ${s.contract.test_first ?? "none"}`);
		list("Done when", s.contract.done_when);
	}
	list("Rejected approaches, never to propose again", s.rejected ?? []);
	return lines.length > 0 ? lines.join("\n") : undefined;
}
