/** The model menu: a model's logo and name, the grouped searchable model list it opens on, and Effort, Context, Fast, and Advisor controls below it. */
import { type ModelEntry, type ModelOption, type PlanUsage, selectorOf } from "../../src/shared/models";
import type { FastMode } from "../../src/shared/sessions";
import type { AdvisorState } from "../../src/shared/session-controls";
import type { ControlId } from "../../src/shared/activity";
import { IconChevronDownSmall } from "central-icons";
import { type ReactElement, useContext, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuTrigger,
	MenuRadioGroup,
	MenuRadioItem,
	MenuSubmenu,
	MenuSubmenuContent,
	MenuSubmenuTrigger,
	MenuSwitchItem,
} from "@/components/ui/menu";
import { QUICK_TOOLTIP_DELAY, Tooltip } from "@/components/ui/tooltip";
import { activityControl } from "../activity";
import { modelLabel, modelOrg, providerLabel, providerOrg } from "../labels";
import { contextVariants, levelLabel, menuModels, modelMatch, providerQuota } from "../model-menu";
import type { ModelList } from "../reads";
import { shortcutLabels } from "../shortcuts";
import { isTouch } from "../use-phone-width";
import { CommandResults, type PickerGroup, type PickerList } from "./command-picker";
import { ComposerEditor } from "./composer";
import { OrgIcon } from "./org-icon";
import { Spinner } from "./spinner";
import { creditView, NO_PLANS, Plans, spendLabel } from "./plan-usage";

/** Truncates a model's name without clipping descenders such as Opus's p: the padding gives `overflow:hidden` room below the line, and the negative margin takes it back. */
export const MODEL_NAME_TRUNCATE = "truncate py-1 -my-1";

/**
 * `anthropic/claude-opus-5-5` as the Anthropic logo and `Opus 5.5`, with the full selector on hover. `titled={false}`
 * drops the hover and the logo's name, for a trigger whose tooltip and aria-label already say them.
 */
export function Model({ selector, titled = true }: { selector: string; titled?: boolean }) {
	return (
		<span>
			{titled ? (
				<Tooltip content={selector}>
					<span>
						<OrgIcon org={modelOrg(selector)} label className="mr-1 inline-block align-[-0.125em]" />
						{modelLabel(selector)}
					</span>
				</Tooltip>
			) : (
				<>
					<OrgIcon org={modelOrg(selector)} className="mr-1 inline-block align-[-0.125em]" />
					{modelLabel(selector)}
				</>
			)}
		</span>
	);
}

/** What a screen reader says for a selector: `Opus 5.5 from Cursor`, since the label leaves the provider to the logo. */
export const modelDescription = (selector: string): string =>
	`${modelLabel(selector)} from ${providerLabel(selector.slice(0, selector.indexOf("/")))}`;

/** A provider's group heading in a model list: its logo and its name, then how much of its plan is used and what it spent past the plan, when `plans` has it. */
function ProviderHeading({ provider, plans = NO_PLANS }: { provider: string; plans?: readonly PlanUsage[] }) {
	const quota = providerQuota(plans, provider);
	const parts = quota && [
		...(quota.used === null ? [] : [`${Math.round(quota.used * 100)}% used`]),
		...(quota.balance ? [creditView(quota.balance).amount] : []),
		...(quota.extra ? [`${spendLabel({ ...quota.extra, limit: null })} extra`] : []),
	];
	return (
		<span className="flex w-full items-center gap-1.5">
			<OrgIcon org={providerOrg(provider)} />
			{providerLabel(provider)}
			{quota && parts && (
				<Tooltip
					content={
						<span className="whitespace-pre-line">
							{[
								...quota.windows.map(window => `${quota.account}: ${window.title}: ${Math.round((1 - window.remaining) * 100)}% used`),
								...(quota.balance ? [`${quota.account}: ${creditView(quota.balance).phrase}`] : []),
								...(quota.extra ? [`${quota.account}: ${quota.extra.title}: ${spendLabel(quota.extra)} spent`] : []),
							].join("\n")}
						</span>
					}
				>
					<span className="ml-auto tabular-nums">{parts.join(" · ")}</span>
				</Tooltip>
			)}
		</span>
	);
}

/** One model in a list: the logo of the org that makes it, its label, then its id, muted, to tell apart models sharing a label. */
function ModelRow({ selector, id }: { selector: string; id: string }) {
	return (
		<>
			<OrgIcon org={modelOrg(selector)} className="text-foreground" fallback={<span aria-hidden className="size-3 shrink-0" />} />
			<span className="max-w-[60%] shrink-0 truncate">{modelLabel(selector)}</span>
			<span className="ml-auto min-w-0 truncate text-xs text-muted-foreground">{id}</span>
		</>
	);
}

/** The search field, no-match line, and loading line every model list shares. */
export const MODEL_LIST = { search: { label: "Search models" }, empty: "No model matches.", loading: "Loading models…" } as const;

/**
 * Models grouped by provider as picker groups, each under its {@link ProviderHeading} and drawn as a {@link ModelRow},
 * checked when its selector is `current`. `describe` names a model's selector, its id, and the extra words to search by.
 * `plans` puts each provider's quota on its heading.
 */
export function modelGroups<T>(
	byProvider: ReadonlyMap<string, T[]>,
	describe: (model: T) => { selector: string; id: string; keywords: string[] },
	current: string | null,
	onPick: (model: T) => void,
	plans?: readonly PlanUsage[],
): PickerGroup[] {
	return Array.from(byProvider, ([provider, models]) => ({
		key: provider,
		heading: <ProviderHeading provider={provider} plans={plans} />,
		items: models.map(model => {
			const { selector, id, keywords } = describe(model);
			return {
				value: selector,
				label: <ModelRow selector={selector} id={id} />,
				keywords: [modelLabel(selector), ...keywords],
				ariaLabel: `${modelDescription(selector)}, ${id}`,
				selected: selector === current,
				onSelect: () => onPick(model),
			};
		}),
	}));
}

/** The model menu is open, on its model search; `null` while closed. */
export type ModelMenuOpen = "models";

export interface EffortChoices {
	/** The chosen level, `null` for omp's default. */
	current: string | null;
	/** The levels the model takes, `null` until its capabilities are known. */
	levels: string[] | null;
	onPick: (level: string | null) => void;
	/** Offers `Default`, which leaves the level to omp. */
	allowDefault?: boolean;
}

interface ModelPickerProps {
	/** The session's `provider/id`, or `null` before it reports one or, in the new-session draft, before you pick one. */
	current: string | null;
	/** What the button reads while `current` is `null`, `Choose model` when not given. */
	unset?: string;
	/** The models the server last sent for this session; nothing while none has arrived. */
	list: ModelList;
	/** `null` while closed. */
	open: ModelMenuOpen | null;
	/** The parent refreshes the list from omp whenever the menu opens. */
	onOpenChange: (open: ModelMenuOpen | null) => void;
	onPick: (model: ModelOption) => void;
	disabled?: boolean;
	/** A model switch is under way, so nothing else switches until it lands. */
	pending?: boolean;
	effort: EffortChoices;
	/** omp's `/fast` for a live session, `state` `null` while its model has no fast tier; the draft has no row. */
	fast?: { state: FastMode | null; onChange: (enabled: boolean) => void };
	advisor?: { state: AdvisorState | null; onChange: (enabled: boolean) => void };
	/** The Activity control a click on the button records; none when omitted. */
	control?: ControlId;
}

/** `Default` among the effort choices; omp's own levels are never empty. */
const DEFAULT_LEVEL = "";

/** `300K` and `1M`, as model ids name their context sizes, whatever the browser's locale. */
const tokens = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

/** A menu row's tooltip, on a wrapper so a disabled row still says why; the model and context menus share it. */
export const MenuRowTip = ({ content, children }: { content: string; children: ReactElement }) => (
	<Tooltip content={content} side="right" delayDuration={QUICK_TOOLTIP_DELAY} disabled wrapperClassName="flex w-full">
		{children}
	</Tooltip>
);

/**
 * Cursor's model menu: it opens on the search of every connected model, with Effort, Context, Fast, and Advisor below.
 * `pending` marks a switch in flight: the trigger already reads the pick, with a small spinner, and the rows wait for it.
 */
export function ModelPicker({ current, unset = "Choose model", list, open, onOpenChange, onPick, disabled, pending = false, effort, fast, advisor, control }: ModelPickerProps) {
	const models = list.data?.models ?? [];
	const variants = contextVariants(models, current);
	const contextWindow = variants.find(model => selectorOf(model) === current)?.contextWindow ?? null;
	const levels = effort.levels ?? [];
	const effortValue = effort.levels === null ? "Unavailable" : levels.length === 0 ? "None" : effort.current ? levelLabel(effort.current) : "Default";
	const composer = useContext(ComposerEditor);
	const picked = useRef(false);
	const pick = ({ provider, id }: ModelOption): void => {
		picked.current = true;
		onOpenChange(null);
		if (!disabled && !pending && `${provider}/${id}` !== current) onPick({ provider, id });
	};
	// The menu focuses its popup as it opens; the search field takes the keys once it has.
	const [menuShown, setMenuShown] = useState(false);
	return (
		<DropdownMenu open={open !== null} onOpenChange={next => onOpenChange(next ? "models" : null)} onOpenChangeComplete={setMenuShown}>
			<Tooltip content={current ?? unset} shortcut={shortcutLabels("model")} side="top" delayDuration={QUICK_TOOLTIP_DELAY} forceOpen={open !== null ? false : undefined} disabled={disabled}>
				<DropdownMenuTrigger
					{...(control ? activityControl(control) : {})}
					disabled={disabled}
					render={
						<Button
							variant="ghost"
							size="compact"
							trailingIcon={IconChevronDownSmall}
							aria-label={`Choose model and effort: ${current ? modelDescription(current) : unset}, effort ${effort.current ? levelLabel(effort.current) : "Default"}${pending ? ", switching" : ""}`}
							active={open !== null}
							className="[&>span:last-child>svg:last-child]:transition-transform data-open:[&>span:last-child>svg:last-child]:rotate-180 motion-reduce:[&>span:last-child>svg:last-child]:transition-none"
						/>
					}
				>
					<span className="flex min-w-0 items-center gap-1.5">
						<span className={`max-w-56 ${MODEL_NAME_TRUNCATE}`}>{current ? <Model selector={current} titled={false} /> : unset}</span>
						{effort.current && <span className="shrink-0 text-muted-foreground">{levelLabel(effort.current)}</span>}
						{pending && <Spinner className="size-3 shrink-0 text-muted-foreground" />}
					</span>
				</DropdownMenuTrigger>
			</Tooltip>
			<DropdownMenuContent
				side="top"
				className="w-[min(24rem,calc(100vw-2rem))] overflow-hidden p-0"
				finalFocus={() => {
					const refocus = picked.current && composer !== null;
					picked.current = false;
					if (!refocus) return undefined;
					composer.current?.focus();
					return document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
				}}
			>
				<ModelSearch list={list} current={current} disabled={disabled || pending} focus={menuShown} onPick={pick} />
				<div className="border-t border-border p-1">
					<MenuSubmenu>
						<MenuSubmenuTrigger disabled={pending || levels.length === 0} value={isTouch() ? effortValue : `${effortValue} · cycle ${shortcutLabels("thinking").join(" or ")}`}>
							Effort
						</MenuSubmenuTrigger>
						<MenuSubmenuContent>
							<MenuRadioGroup
								value={effort.current ?? DEFAULT_LEVEL}
								onValueChange={(level: string) => {
									picked.current = true;
									effort.onPick(level === DEFAULT_LEVEL ? null : level);
								}}
							>
								{effort.allowDefault && (
									<MenuRadioItem value={DEFAULT_LEVEL} closeOnSelect>
										Default
									</MenuRadioItem>
								)}
								{levels.map(level => (
									<MenuRadioItem key={level} value={level} closeOnSelect>
										{levelLabel(level)}
									</MenuRadioItem>
								))}
							</MenuRadioGroup>
						</MenuSubmenuContent>
					</MenuSubmenu>
					{contextWindow !== null && (
						<MenuSubmenu>
							<MenuSubmenuTrigger disabled={pending} value={tokens.format(contextWindow)}>
								Context
							</MenuSubmenuTrigger>
							<MenuSubmenuContent>
								<MenuRadioGroup
									value={current}
									onValueChange={(selector: string) => {
										const variant = variants.find(model => selectorOf(model) === selector);
										if (variant) pick(variant);
									}}
								>
									{variants.map(model => (
										<MenuRadioItem key={model.id} value={selectorOf(model)} closeOnSelect>
											{tokens.format(model.contextWindow ?? 0)}
										</MenuRadioItem>
									))}
								</MenuRadioGroup>
							</MenuSubmenuContent>
						</MenuSubmenu>
					)}
					{fast && (
						<MenuRowTip content={fast.state === null ? "This model has no fast tier." : "omp's /fast: priority service, at a higher price."}>
							<MenuSwitchItem checked={fast.state?.enabled ?? false} onCheckedChange={fast.onChange} disabled={pending || fast.state === null} className="w-full">
								Fast
								{fast.state?.enabled && !fast.state.active && <span className="text-xs text-muted-foreground">not active</span>}
							</MenuSwitchItem>
						</MenuRowTip>
					)}
					{advisor && (
						<MenuRowTip content={advisor.state === null ? "Set an advisor model in Settings › Models." : "Advisor for this session."}>
							<MenuSwitchItem {...activityControl("composer.advisor")} checked={advisor.state?.enabled ?? false} onCheckedChange={advisor.onChange} disabled={pending || advisor.state === null} className="w-full">
								Advisor
								{advisor.state && <span className="min-w-0 truncate text-xs text-muted-foreground">{advisor.state.models.length > 1 ? `${advisor.state.models.length} advisors` : modelLabel(advisor.state.models[0]!)}</span>}
							</MenuSwitchItem>
						</MenuRowTip>
					)}
				</div>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

/** Before you type, role models, the current one, and the API credits group; typing searches every connected model. */
function ModelSearch({ list, current, disabled, focus, onPick }: { list: ModelList; current: string | null; disabled?: boolean; focus: boolean; onPick: (model: ModelEntry) => void }) {
	const plans = useContext(Plans);
	const [query, setQuery] = useState("");
	const input = useRef<HTMLInputElement>(null);
	// The menu focuses its popup as it opens, and again once shown; the search field takes the keys after each, as Cursor's does.
	useEffect(() => {
		const frame = requestAnimationFrame(() => input.current?.focus());
		return () => cancelAnimationFrame(frame);
	}, [focus]);
	const models = list.data?.models ?? [];
	const shown = menuModels(models, query, current);
	const results: PickerList = list.error
		? { kind: "failed", error: list.error }
		: list.data === null
			? { kind: "loading", message: MODEL_LIST.loading }
			: {
					kind: "ready",
					groups: modelGroups(
						Map.groupBy(shown, model => model.provider),
						model => ({ selector: selectorOf(model), id: model.id, keywords: [model.name, providerLabel(model.provider)] }),
						current,
						onPick,
						plans,
					),
				};
	return (
		<CommandResults
			search={{ label: MODEL_LIST.search.label, query: { value: query, onChange: setQuery }, ref: input }}
			list={results}
			empty={models.length === 0 ? "No connected models. Sign in to a provider in omp, then reopen this menu." : MODEL_LIST.empty}
			selectionDisabled={disabled}
			closeOnSelect={false}
			filter={modelMatch}
			listClassName="max-h-80"
			// UI SDK's menu would read typed letters as type-ahead and arrows as its own navigation; Escape still closes the submenu.
			onKeyDown={event => {
				if (event.key !== "Escape") event.stopPropagation();
			}}
		/>
	);
}
