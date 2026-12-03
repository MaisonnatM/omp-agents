/** Branch widgets: a branch label and copyable name, releasing a copied branch's worktree, and the new-session branch picker with the directory it starts in. */
import { IconBranch, IconCheckmark1 } from "central-icons";
import { useState } from "react";
import { type BranchChoice, type BranchRelease, type GitCheckout, worktreeDir } from "../../src/shared/git";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { errorText } from "../../src/json";
import { releaseWorktree } from "../api";
import { folderName } from "../labels";
import { useCopy } from "../use-copy";
import { CommandPicker } from "./command-picker";
import { toasts } from "./toaster";

/** A branch label that keeps both ends visible when space runs out; `title` names the whole branch in a tooltip where none other does. */
export function BranchLabel({ name, title = false, className }: { name: string; title?: boolean; className?: string }) {
	let split = Math.ceil(name.length / 2);
	const before = name.charCodeAt(split - 1);
	if (before >= 0xd800 && before <= 0xdbff) split++;
	const label = (
		<span className={cn("inline-flex min-w-0 max-w-full align-bottom", className)}>
			<span className="min-w-0 truncate">{name.slice(0, split)}</span>
			<span className="flex min-w-0 justify-end overflow-hidden">
				<span className="whitespace-nowrap">{name.slice(split)}</span>
			</span>
		</span>
	);
	return title ? <Tooltip content={name}>{label}</Tooltip> : label;
}

/**
 * A branch name, with its icon, that copies the name when clicked; the icon turns into a check mark once it is copied.
 * `onCopy` runs once a click has copied.
 */
export function BranchName({ name, onCopy, className }: { name: string; onCopy?: () => void; className?: string }) {
	const { copied, copy } = useCopy();
	const Icon = copied ? IconCheckmark1 : IconBranch;
	const label = copied ? "Copied" : `Copy branch ${name}`;
	return (
		<Tooltip content={label}>
			<button
				type="button"
				aria-label={label}
				onClick={() => void copy(name).then(onCopy)}
				className={cn("inline-flex min-w-0 max-w-64 items-center gap-0.5 rounded-sm text-left underline-offset-2 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring", className)}
			>
				<Icon aria-hidden className="size-3 shrink-0" />
				<BranchLabel name={name} />
			</button>
		</Tooltip>
	);
}

/** The toast for what releasing `branch` did; none when no linked worktree had it checked out. */
function releaseToast(branch: string, release: BranchRelease): { title: string; description: string } | null {
	switch (release.kind) {
		case "none":
			return null;
		case "removed":
			return { title: `Removed worktree ${release.path}`, description: `${branch} can be checked out elsewhere.` };
		case "kept":
			return { title: `Kept worktree ${release.path}`, description: release.why };
		default: {
			const unhandled: never = release;
			return unhandled;
		}
	}
}

/**
 * Removes the linked worktree of `cwd`'s repository that has `branch` checked out, so the branch can be checked out
 * elsewhere, and toasts the worktree it removed or kept.
 */
export function releaseBranch(cwd: string, branch: string): void {
	releaseWorktree(cwd, branch).then(
		release => {
			const toast = releaseToast(branch, release);
			if (toast) toasts(toast);
		},
		(error: unknown) => toasts({ title: `Could not remove the worktree of ${branch}`, description: errorText(error) }),
	);
}

/** The branch a new session works on, as the picker shows it: `null` keeps the directory as it is. */
const chosenBranch = (checkout: GitCheckout, choice: BranchChoice | null): string | null => choice?.name ?? checkout.branch;

/** The directory a new session on `choice` runs in, and whether starting it adds that worktree. */
export function targetOf(checkout: GitCheckout, cwd: string, choice: BranchChoice | null): { dir: string; creates: boolean } {
	if (choice === null || choice.name === checkout.branch) return { dir: cwd, creates: false };
	const worktree = choice.kind === "new" ? null : checkout.branches.find(branch => branch.name === choice.name)?.worktree;
	return worktree ? { dir: worktree, creates: false } : { dir: worktreeDir(checkout.mainWorktree, choice.name), creates: true };
}

interface BranchPickerProps {
	checkout: GitCheckout;
	choice: BranchChoice | null;
	onChoose: (choice: BranchChoice | null) => void;
	disabled?: boolean;
}

/**
 * Picks an existing local branch, or names a new one, which branches from the branch picked before it, as GitHub's
 * branch menu does. Picking the branch the directory has checked out keeps the directory as it is.
 */
export function BranchPicker({ checkout, choice, onChoose, disabled = false }: BranchPickerProps) {
	const [search, setSearch] = useState("");
	const current = chosenBranch(checkout, choice);
	const base = choice?.kind === "new" ? choice.base : current;
	const name = search.trim();
	const creatable = name !== "" && base !== null && !checkout.branches.some(branch => branch.name === name);
	const label = current ?? "Detached HEAD";
	return (
		<CommandPicker
			trigger={
				<span className="inline-flex min-w-0 max-w-64 items-center gap-1">
					<BranchLabel name={label} />
					{choice?.kind === "new" && (
						<>
							<span className="shrink-0 text-muted-foreground">from</span>
							<BranchLabel name={choice.base} className="text-muted-foreground" />
						</>
					)}
				</span>
			}
			icon={choice?.kind === "new" ? IconBranch : IconBranch}
			control="composer.branch"
			ariaLabel={`Branch: ${label}${choice?.kind === "new" ? `, new from ${choice.base}` : ""}`}
			tooltip={`Branch: ${label}${choice?.kind === "new" ? `, new from ${choice.base}` : ""}. Choosing another branch uses its existing worktree or creates a new worktree.`}
			disabled={disabled}
			search={{ label: "Search or create a branch", query: { value: search, onChange: setSearch } }}
			width="lg"
			side="top"
			onOpenChange={next => {
				if (!next) setSearch("");
			}}
			list={{
				kind: "ready",
				groups: [
					{
						key: "branches",
						heading: "Branches",
						items: checkout.branches.map(branch => ({
							value: branch.name,
							label: (
								<>
									<BranchLabel name={branch.name} title />
									{branch.worktree && branch.name !== checkout.branch ? (
										<Tooltip content={branch.worktree}>
											<span className="ml-auto shrink-0 text-xs text-muted-foreground">{folderName(branch.worktree)}</span>
										</Tooltip>
									) : (
										<span className="ml-auto shrink-0 text-xs text-muted-foreground">{branch.name === checkout.branch ? "here" : "new worktree"}</span>
									)}
								</>
							),
							selected: branch.name === current && choice?.kind !== "new",
							onSelect: () => onChoose(branch.name === checkout.branch ? null : { kind: "existing", name: branch.name }),
						})),
					},
					...(creatable
						? [
								{
									key: "create",
									forceMount: true,
									items: [
										{
											value: `create ${name}`,
											label: (
												<>
													<IconBranch />
													<span className="flex min-w-0 items-center gap-1">
														<span className="shrink-0">Create branch</span>
														<BranchLabel name={name} title className="font-medium" />
														<span className="shrink-0">from</span>
														<BranchLabel name={base} title />
													</span>
												</>
											),
											onSelect: () => onChoose({ kind: "new", name, base }),
										},
									],
								},
							]
						: []),
				],
			}}
			empty={!creatable && "No branch matches."}
		/>
	);
}
