/**
 * The bar above the Pull requests page's list: a tab per preset of the sections it shows; **Filter**, a submenu per
 * field it filters by; **Display**, its grouping, order, empty sections, and repositories; and under them a chip per
 * filter that leaves something out.
 */
import { IconCalendar4, IconCalendarClock4, IconFolder1, IconLayersTwo, IconTag, IconUser } from "central-icons";
import { repoKey, repoName } from "../../../src/shared/github";
import { MenuItem, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuSubmenu, MenuSubmenuContent, MenuSubmenuTrigger, MenuSwitchItem } from "@/components/ui/menu";
import {
	atLeastOneSection,
	authorOptions,
	EVERY_SECTION,
	filters,
	GROUPING_LABELS,
	GROUPINGS,
	labelOptions,
	NO_FILTER,
	PULL_REQUEST_VIEWS,
	type PullRequestDisplay,
	type PullRequestFilter,
	repoOptions,
	showsEverySection,
	VIEW_PRESETS,
	viewOf,
} from "../../pull-requests-filter";
import { DEFAULT_ORDER, PULL_REQUEST_SORTS, type PullRequestSort, SORT_LABELS, sectionTitles, withRepoStepped } from "../../pull-requests-model";
import { activityControl } from "../../activity";
import { useHiddenRepos } from "../../pull-requests-state";
import { dayField, DisplayWithPanel, type FilterField, GroupingSubmenu, ListFilterBar, setField, ViewTabs } from "../list-filter-bar";
import { ShownOrderList } from "../shown-order-list";
import { ToggleSwitch } from "../toggle-switch";
import { putJson } from "../../api";
import { useEditableRead } from "../../editable-read";
import { KEEP_REBASED_MODES, type KeepRebasedAnswer, type KeepRebasedMode, keepRebasedMode } from "../../../src/shared/keep-rebased";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import type { PullRequests } from "./pull-requests-list";

const KEEP_REBASED_URL = "/api/keep-rebased";

const KEEP_REBASED_LABELS: Record<KeepRebasedMode, string> = { approved: "Approved only", every: "Every pull request behind" };

/** Each field of **Filter**, in menu order, from the pull requests of the repositories you did not hide. */
function useFilterFields(pulls: PullRequests, filter: PullRequestFilter, onFilter: (filter: PullRequestFilter) => void): FilterField[] {
	const [hidden] = useHiddenRepos();
	const { order, everyRepo } = pulls;
	const shownRepos = everyRepo.filter(repo => !hidden.has(repoKey(repo)));
	const set = (change: Partial<PullRequestFilter>): void => onFilter({ ...filter, ...change });
	return [
		setField({
			id: "section",
			label: "Section",
			icon: IconLayersTwo,
			control: "pull-requests.filter.section",
			noun: "sections",
			options: sectionTitles(order).map(title => ({ key: title, label: title })),
			checked: filter.sections,
			onChecked: sections => set({ sections: atLeastOneSection(sections, filter.sections) }),
			active: !showsEverySection(filter.sections),
			clear: () => set({ sections: EVERY_SECTION }),
			// The last shown section stays on, since the list always shows a section.
			disabled: title => filter.sections.size === 1 && filter.sections.has(title),
		}),
		setField({
			id: "repository",
			label: "Repository",
			icon: IconFolder1,
			control: "pull-requests.filter.repository",
			noun: "repositories",
			options: repoOptions(shownRepos, filter.repos),
			checked: filter.repos,
			onChecked: repos => set({ repos }),
		}),
		setField({
			id: "author",
			label: "Author",
			icon: IconUser,
			control: "pull-requests.filter.author",
			noun: "authors",
			options: authorOptions(shownRepos, filter.authors),
			checked: filter.authors,
			onChecked: authors => set({ authors }),
		}),
		setField({
			id: "label",
			label: "Label",
			icon: IconTag,
			control: "pull-requests.filter.label",
			noun: "labels",
			options: labelOptions(shownRepos, filter.labels),
			checked: filter.labels,
			onChecked: labels => set({ labels }),
		}),
		dayField({ id: "created", label: "Created", icon: IconCalendar4, control: "pull-requests.filter.created", value: filter.created, onValue: created => set({ created }) }),
		dayField({ id: "updated", label: "Updated", icon: IconCalendarClock4, control: "pull-requests.filter.updated", value: filter.updated, onValue: updated => set({ updated }) }),
	];
}

/**
 * The repositories, each with a switch that hides it and buttons that move it among all of them, so a hidden one can move
 * too, and under its name **Keep rebased** and, while it is on, which pull requests it rebases, which the server keeps
 * for every page.
 */
function RepositoriesPanel({ pulls }: { pulls: PullRequests }) {
	const [hidden, toggleHidden] = useHiddenRepos();
	const keepRebased = useEditableRead<KeepRebasedAnswer>(KEEP_REBASED_URL);
	const { everyRepo, order, setOrder } = pulls;
	const answer = keepRebased.data;
	const rows = everyRepo.map(repo => {
		const key = repoKey(repo);
		const label = repoName(repo);
		const mode = answer ? keepRebasedMode(answer, key) : "off";
		const keep = (next: KeepRebasedMode | "off"): void => {
			const others = (keys: string[]) => keys.filter(other => other !== key);
			const repos = answer ? others(answer.repos) : [];
			const every = answer ? others(answer.every) : [];
			const optimistic = { repos: next === "off" ? repos : [...repos, key], every: next === "every" ? [...every, key] : every };
			void keepRebased.edit(optimistic, () => putJson<KeepRebasedAnswer>(KEEP_REBASED_URL, { repo: key, mode: next }));
		};
		const note = answer && (
			<span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
				<label className="flex w-fit items-center gap-1.5 whitespace-nowrap">
					<ToggleSwitch {...activityControl("pull-requests.repository.keep-rebased")} checked={mode !== "off"} onCheckedChange={checked => keep(checked ? "approved" : "off")} aria-label={`Keep ${label} rebased`} />
					Keep rebased
				</label>
				{mode !== "off" && (
					<Select value={mode} onValueChange={value => value && keep(value as KeepRebasedMode)}>
						<SelectTrigger {...activityControl("pull-requests.repository.keep-rebased-mode")} aria-label={`Which pull requests Keep rebased rebases in ${label}`} className="h-6 w-fit shrink-0 text-xs">
							{KEEP_REBASED_LABELS[mode]}
						</SelectTrigger>
						<SelectContent alignItemWithTrigger={false}>
							{KEEP_REBASED_MODES.map(value => (
								<SelectItem key={value} value={value} className="text-xs">
									{KEEP_REBASED_LABELS[value]}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				)}
			</span>
		);
		return { key, label, shown: !hidden.has(key), note };
	});
	const keys = rows.map(({ key }) => key);
	return (
		<>
			<ShownOrderList
				rows={rows}
				onShow={key => toggleHidden(key)}
				onMove={(key, by) => {
					const next = withRepoStepped(order, keys, keys, key, by);
					if (next) setOrder(next);
				}}
				controls={{ show: "pull-requests.repository.toggle", move: "pull-requests.repository.move" }}
			/>
			{keepRebased.saveError && <p className="mt-2 text-xs text-destructive">{keepRebased.saveError}</p>}
		</>
	);
}

/**
 * **Display**: the grouping, the order, whether empty sections show, and **Repositories…**, which opens a popover under
 * the same button that hides repositories and changes their order.
 */
function DisplayMenu({ pulls, display, onDisplay }: { pulls: PullRequests; display: PullRequestDisplay; onDisplay: (display: PullRequestDisplay) => void }) {
	const [hidden] = useHiddenRepos();
	const { order, onSort, onReset, everyRepo } = pulls;
	const hiddenCount = everyRepo.filter(repo => hidden.has(repoKey(repo))).length;
	const label = hiddenCount === 0 ? "Display" : `Display: ${hiddenCount} ${hiddenCount === 1 ? "repository" : "repositories"} hidden`;
	return (
		<DisplayWithPanel
			label={label}
			control="pull-requests.display"
			active={hiddenCount > 0}
			menu={openPanel => (
				<>
					<GroupingSubmenu groupings={GROUPINGS} labels={GROUPING_LABELS} value={display.grouping} control="pull-requests.display.grouping" onValue={grouping => onDisplay({ ...display, grouping })} />
					<MenuSubmenu>
						<MenuSubmenuTrigger value={SORT_LABELS[order.sort]}>Ordering</MenuSubmenuTrigger>
						<MenuSubmenuContent className="w-52">
							<MenuRadioGroup value={order.sort} onValueChange={(sort: PullRequestSort) => onSort(sort)}>
								{PULL_REQUEST_SORTS.map(sort => (
									<MenuRadioItem key={sort} value={sort} closeOnSelect>
										{SORT_LABELS[sort]}
									</MenuRadioItem>
								))}
							</MenuRadioGroup>
							<MenuSeparator />
							<MenuItem disabled={JSON.stringify(order) === JSON.stringify(DEFAULT_ORDER)} onClick={onReset}>
								Reset the order
							</MenuItem>
						</MenuSubmenuContent>
					</MenuSubmenu>
					<MenuSwitchItem {...activityControl("pull-requests.display.empty")} checked={display.empty} closeOnSelect={false} onCheckedChange={empty => onDisplay({ ...display, empty })}>
						Show empty sections
					</MenuSwitchItem>
					{everyRepo.length > 0 && (
						<>
							<MenuSeparator />
							<MenuItem {...activityControl("pull-requests.repositories")} onClick={openPanel}>
								Repositories…
								{hiddenCount > 0 && <span className="ml-auto pl-4 text-xs text-muted-foreground">{hiddenCount} hidden</span>}
							</MenuItem>
						</>
					)}
				</>
			)}
			title="Repositories"
			description="Hidden repositories also leave the tab's count, saved in this browser. Keep rebased rebases your approved pull requests with passing checks in that repository whenever they fall behind, or every one behind, and flags conflicting ones, even with no page open, saved on the server. Each push reruns CI and review bots."
			panelClassName="w-96"
		>
			<RepositoriesPanel pulls={pulls} />
		</DisplayWithPanel>
	);
}

interface PullRequestViewBarProps {
	pulls: PullRequests;
	filter: PullRequestFilter;
	onFilter: (filter: PullRequestFilter) => void;
	display: PullRequestDisplay;
	onDisplay: (display: PullRequestDisplay) => void;
}

/** The tabs, **Filter** and **Display** at the end of their row, and under them a chip per filter that leaves something out. */
export function PullRequestViewBar({ pulls, filter, onFilter, display, onDisplay }: PullRequestViewBarProps) {
	const fields = useFilterFields(pulls, filter, onFilter);
	return (
		<ListFilterBar
			tabs={
				<ViewTabs
					views={PULL_REQUEST_VIEWS}
					labelOf={view => VIEW_PRESETS[view].label}
					picked={viewOf(filter.sections)}
					control="pull-requests.view"
					onPick={view => onFilter({ ...filter, sections: VIEW_PRESETS[view].sections })}
				/>
			}
			fields={fields}
			filtering={filters(filter)}
			controls={{ filter: "pull-requests.filter", clear: "pull-requests.filter.clear" }}
			onClearAll={() => onFilter(NO_FILTER)}
			display={<DisplayMenu pulls={pulls} display={display} onDisplay={onDisplay} />}
		/>
	);
}
