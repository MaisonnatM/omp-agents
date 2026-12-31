import { IconCheckmark1, IconCrossMedium, IconPlusSmall } from "central-icons";
import { type ReactNode, useState } from "react";
import { type ModelChain, type ModelProfileEdit, type ModelProfileSummary, type ModelRouting, type OmpSettings, type RetrySettings, type RoleRoute, type RoutingEdit } from "../../../src/shared/models";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { errorText } from "../../../src/json";
import { putJson, settingsUrl } from "../../api";
import { providerOrg } from "../../labels";
import { CommandPicker } from "../command-picker";
import { ExtraUsageSection } from "../extra-usage";
import { Model } from "../model-picker";
import { OrgIcon } from "../org-icon";
import { type Catalog, EditBar, type Editing, ErrorText, FIELD, LINK, NumberField, OrderedList, SaveError, Section, useEditor, useSaving, writeOrReload } from "./editor";
import { SelectorPicker } from "./selector-picker";
import { hashForSettings } from "../../routing";
import { useInlineConfirm } from "../../use-inline-confirm";

/** Each save answers with the settings as they load afterwards. */
const saveRouting = (editing: Editing, edit: RoutingEdit): Promise<OmpSettings> => writeOrReload(editing, () => putJson<OmpSettings>(settingsUrl("/routing", editing.cwd), edit));

const onOff = (value: boolean | number | string): string => (value ? "On" : "Off");
const duration = (value: boolean | number | string): string =>
	Number(value) < 1000 ? `${value} ms` : Number(value) < 60_000 ? `${Number(value) / 1000} s` : `${Number(value) / 60_000} min`;

/** `retry.*` rows in the order they matter for fallback, with omp's key, how each value reads, and the unit it is edited in. */
const RETRY_ROWS: [keyof RetrySettings, string, (value: boolean | number | string) => string, string?][] = [
	["modelFallback", "Model fallback", onOff],
	["usageAwareFallback", "Usage-aware fallback", onOff],
	["usageReservePct", "Reserve margin", value => `${value}%`, "%"],
	["usageReservePolicy", "Reserve policy", String],
	["fallbackRevertPolicy", "Return to primary", String],
	["enabled", "Retry on API errors", onOff],
	["maxRetries", "Retry attempts", String],
	["baseDelayMs", "Base delay", duration, "ms"],
	["maxDelayMs", "Max delay", value => (Number(value) === 0 ? "No ceiling" : duration(value)), "ms"],
	["waitForUsageReset", "Wait for usage reset", onOff],
];

/** Fallbacks in the order omp tries them. */
function Chain({ fallbacks }: { fallbacks: string[] }) {
	if (fallbacks.length === 0) return <span className="text-muted-foreground">None</span>;
	return (
		<ol className="flex flex-wrap gap-x-4 gap-y-1">
			{fallbacks.map((selector, index) => (
				<li key={`${index}:${selector}`} className="flex items-baseline gap-1.5">
					<span className="text-xs tabular-nums text-muted-foreground">{index + 1}</span>
					<Model selector={selector} />
				</li>
			))}
		</ol>
	);
}


function ChainEditor({ chain, catalog, onChange }: { chain: string[]; catalog: Catalog; onChange: (chain: string[]) => void }) {
	const [adding, setAdding] = useState(false);
	return (
		<OrderedList
			items={chain}
			label={selector => `fallback ${selector}`}
			onChange={onChange}
			render={(selector, index) => (
				<SelectorPicker
					value={selector}
					catalog={catalog}
					label={`Fallback ${index + 1}`}
					onPick={next => onChange(chain.map((entry, other) => (other === index ? next : entry)))}
				/>
			)}
			add={
				adding ? (
					<div className="flex items-center gap-1 pl-5">
						<SelectorPicker
							value={null}
							catalog={catalog}
							label="New fallback"
							onPick={selector => {
								setAdding(false);
								onChange([...chain, selector]);
							}}
						/>
						<Tooltip content="Stop adding a fallback">
							<Button variant="ghost" size="icon-compact" aria-label="Stop adding a fallback" onClick={() => setAdding(false)}>
								<IconCrossMedium />
							</Button>
						</Tooltip>
					</div>
				) : (
					<Button variant="ghost" size="compact" leadingIcon={IconPlusSmall} onClick={() => setAdding(true)}>
						Add fallback
					</Button>
				)
			}
		/>
	);
}

/** On a phone a row's cells stack under its name, with Edit beside the name, since the columns would run past the screen. */
const STACKED_ROW = "border-t border-border align-baseline max-phone:grid max-phone:grid-cols-[minmax(0,1fr)_auto] max-phone:items-center max-phone:py-2";
const STACKED_CELL = "max-phone:col-span-full max-phone:py-1 max-phone:pr-0";
const STACKED_EDIT = "py-2 text-right align-top max-phone:col-start-2 max-phone:row-start-1 max-phone:py-0";

/** A role: its model saves as soon as it is picked, its fallbacks through Edit and Save. */
function RoleRow({ route, editing }: { route: RoleRoute; editing: Editing }) {
	const editor = useEditor(route.fallbacks, fallbacks =>
		saveRouting(editing, {
			kind: "role",
			role: route.role,
			// An unchanged inherited chain stays inherited rather than becoming a copy.
			...(JSON.stringify(fallbacks) !== JSON.stringify(route.fallbacks) && { fallbacks }),
		}),
	);
	// The model just picked, shown until its save lands; a refusal puts the saved one back and says why.
	const [picked, setPicked] = useState<string | null>(null);
	const [pickError, setPickError] = useState<string | null>(null);
	const pick = (primary: string): void => {
		if (primary === (picked ?? route.primary)) return;
		setPicked(primary);
		setPickError(null);
		saveRouting(editing, { kind: "role", role: route.role, primary }).then(
			() => setPicked(current => (current === primary ? null : current)),
			(err: unknown) => {
				setPicked(current => (current === primary ? null : current));
				setPickError(errorText(err));
			},
		);
	};
	const fallbacks = editor.draft;
	const viewing = editor.state.phase === "viewing";
	const inherited = route.inheritsDefault && JSON.stringify(fallbacks) === JSON.stringify(route.fallbacks);
	return (
		<tr className={STACKED_ROW}>
			<th scope="row" className="py-2 pr-6 text-left font-medium">
				{route.role}
				{route.role === "task" && <a href={hashForSettings("agents")} className={`${LINK} mt-1 block text-xs font-normal`}>Agent model overrides</a>}
			</th>
			<td className={cn("space-y-1 whitespace-nowrap py-2 pr-6", STACKED_CELL)}>
				<SelectorPicker value={picked ?? route.primary} catalog={editing.catalog} label={`${route.role} model`} onPick={pick} />
				{pickError && <ErrorText>Not saved: {pickError}</ErrorText>}
			</td>
			<td className={cn("space-y-1 py-2 pr-4", STACKED_CELL)}>
				{viewing ? <Chain fallbacks={route.fallbacks} /> : <ChainEditor chain={fallbacks} catalog={editing.catalog} onChange={editor.change} />}
				{inherited && <p className="text-xs text-muted-foreground">The default role's chain{viewing ? "" : ". Changing it gives this role its own."}</p>}
				{!viewing && route.role !== "default" && fallbacks.length === 0 && (
					<p className="text-xs text-muted-foreground">With no fallbacks of its own, the role walks the default role's chain.</p>
				)}
				<SaveError editor={editor} />
			</td>
			<td className={STACKED_EDIT}>
				<EditBar editor={editor} label={`${route.role} fallbacks`} />
			</td>
		</tr>
	);
}

function ModelChainRow({ chain, editing }: { chain: ModelChain; editing: Editing }) {
	const editor = useEditor(chain.fallbacks, fallbacks => saveRouting(editing, { kind: "model-chain", key: chain.key, fallbacks }));
	return (
		<tr className={STACKED_ROW}>
			<th scope="row" className="min-w-0 py-2 pr-6 text-left font-mono text-xs font-medium max-phone:break-words">
				{chain.key}
			</th>
			<td className={cn("space-y-1 py-2 pr-4", STACKED_CELL)}>
				{editor.state.phase === "viewing" ? (
					<Chain fallbacks={chain.fallbacks} />
				) : (
					<ChainEditor chain={editor.draft} catalog={editing.catalog} onChange={editor.change} />
				)}
				<SaveError editor={editor} />
			</td>
			<td className={STACKED_EDIT}>
				<EditBar editor={editor} label={`chain for ${chain.key}`} />
			</td>
		</tr>
	);
}


function RetrySection({ routing, editing }: { routing: ModelRouting; editing: Editing }) {
	const editor = useEditor(
		routing.retry,
		draft =>
			saveRouting(editing, {
				kind: "retry",
				values: Object.fromEntries(Object.entries(draft).filter(([key, value]) => routing.retry[key as keyof RetrySettings] !== value)),
			}),
	);
	const set = (key: keyof RetrySettings, value: boolean | number | string): void => editor.change({ ...editor.draft, [key]: value });
	return (
		<Section title="Retry and fallback" actions={<EditBar editor={editor} label="retry and fallback" />}>
			<dl className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-6 gap-y-2 text-sm">
				{RETRY_ROWS.map(([key, label, format, unit]) => {
					const value = editor.draft[key];
					const choices = routing.retryChoices[key];
					const id = `retry-${key}`;
					let field: ReactNode;
					if (editor.state.phase === "viewing") field = format(routing.retry[key]);
					else if (typeof value === "boolean") {
						field = <input type="checkbox" id={id} className="size-4 align-middle accent-current" checked={value} onChange={event => set(key, event.target.checked)} />;
					} else if (typeof value === "number") {
						field = (
							<span className="inline-flex items-center gap-1.5">
								<NumberField value={value} id={id} onChange={next => set(key, next)} />
								{unit && <span className="text-xs text-muted-foreground">{unit}</span>}
							</span>
						);
					} else {
						field = (
							<Select value={value} onValueChange={next => next !== null && set(key, next)}>
								<SelectTrigger id={id}>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{(choices ?? [value]).map(choice => (
										<SelectItem key={choice} value={choice}>
											{choice}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						);
					}
					return (
						<div key={key} className="contents">
							<dt className="text-muted-foreground">
								<Tooltip content={`retry.${key}`}>
									{editor.state.phase === "viewing" ? <span>{label}</span> : <label htmlFor={id}>{label}</label>}
								</Tooltip>
							</dt>
							<dd className="tabular-nums">{field}</dd>
						</div>
					);
				})}
			</dl>
			<SaveError editor={editor} />
		</Section>
	);
}

function ProviderPicker({ providers, onPick }: { providers: string[]; onPick: (provider: string) => void }) {
	return (
		<CommandPicker
			trigger="Add provider"
			icon={IconPlusSmall}
			chevron={false}
			disabled={providers.length === 0}
			search={{ label: "Search providers" }}
			width="md"
			list={{
				kind: "ready",
				groups: [
					{
						key: "providers",
						items: providers.map(provider => ({
							value: provider,
							label: (
								<>
									<OrgIcon org={providerOrg(provider)} />
									{provider}
								</>
							),
							onSelect: () => onPick(provider),
						})),
					},
				],
			}}
			empty="No provider matches."
		/>
	);
}

function ProviderOrderSection({ order, editing }: { order: string[]; editing: Editing }) {
	const editor = useEditor(order, providers => saveRouting(editing, { kind: "provider-order", providers }));
	const { catalog } = editing;
	const unlisted = catalog.data ? [...catalog.data.byProvider.keys()].filter(provider => !editor.draft.includes(provider)) : [];
	const row = (provider: string): ReactNode => (
		<span className="flex items-center gap-2">
			<OrgIcon org={providerOrg(provider)} />
			{provider}
		</span>
	);
	return (
		<Section title="Provider order" actions={<EditBar editor={editor} label="provider order" />}>
			{editor.state.phase !== "viewing" ? (
				<OrderedList
					items={editor.draft}
					label={provider => provider}
					onChange={editor.change}
					render={row}
					add={<ProviderPicker providers={unlisted} onPick={provider => editor.change([...editor.draft, provider])} />}
				/>
			) : order.length === 0 ? (
				<p className="text-sm text-muted-foreground">Not set. omp picks among providers that serve a model by its own order.</p>
			) : (
				<ol className="space-y-2 text-sm">
					{order.map((provider, index) => (
						<li key={provider} className="flex items-center gap-2">
							<span className="w-3 text-xs tabular-nums text-muted-foreground">{index + 1}</span>
							{row(provider)}
						</li>
					))}
				</ol>
			)}
			<SaveError editor={editor} />
		</Section>
	);
}

/** The key a profile edit saves and confirms under. */
const keyOf = (edit: ModelProfileEdit): string => `${edit.kind}:${edit.name}`;

/** The saved model profiles: a click applies one to config.yml, and the one config.yml routes as now shows active. */
function ProfilesSection({ profiles, editing }: { profiles: ModelProfileSummary[]; editing: Editing }) {
	const saving = useSaving<string>();
	const confirm = useInlineConfirm("model-profiles");
	const [naming, setNaming] = useState<string | null>(null);
	const send = (edit: ModelProfileEdit): void =>
		saving.run(keyOf(edit), async () => {
			await writeOrReload(editing, () => putJson<OmpSettings>(settingsUrl("/model-profiles", editing.cwd), edit));
			if (edit.kind === "save") setNaming(null);
		});
	const busy = saving.saving !== null;
	const name = naming?.trim() ?? "";
	return (
		<Section
			title="Model profiles"
			meta="Running sessions keep their model; new sessions use the profile."
			actions={
				naming === null && (
					<Button variant="tertiary" size="compact" leadingIcon={IconPlusSmall} disabled={busy} onClick={() => setNaming("")}>
						Save current as…
					</Button>
				)
			}
		>
			{naming !== null && (
				<form
					className="flex flex-wrap items-center gap-2"
					onSubmit={event => {
						event.preventDefault();
						if (name) send({ kind: "save", name });
					}}
				>
					<input
						className={cn(FIELD, "w-56")}
						aria-label="Profile name"
						placeholder="Profile name"
						autoFocus
						value={naming}
						onChange={event => setNaming(event.target.value)}
						onKeyDown={event => {
							if (event.key === "Escape") setNaming(null);
						}}
					/>
					<Button type="submit" size="compact" disabled={!name || busy} loading={saving.saving === keyOf({ kind: "save", name })}>
						{profiles.some(profile => profile.name === name) ? `Replace ${name}` : "Save"}
					</Button>
					<Button type="button" variant="ghost" size="compact" disabled={busy} onClick={() => setNaming(null)}>
						Cancel
					</Button>
				</form>
			)}
			{profiles.length === 0 ? (
				<p className="text-sm text-muted-foreground">No profiles yet. Save the routing below to switch back to it in one click.</p>
			) : (
				<ul className="flex flex-wrap gap-2">
					{profiles.map(profile => {
						const apply: ModelProfileEdit = { kind: "apply", name: profile.name };
						const remove: ModelProfileEdit = { kind: "delete", name: profile.name };
						return (
							<li key={profile.name} className="flex items-center gap-1">
								<Button
									variant="ghost"
									size="compact"
									active={profile.active}
									aria-current={profile.active || undefined}
									leadingIcon={profile.active ? IconCheckmark1 : undefined}
									loading={saving.saving === keyOf(apply)}
									disabled={busy}
									onClick={() => {
										if (!profile.active) send(apply);
									}}
								>
									{profile.name}
								</Button>
								<Button
									variant="destructive-outline"
									size="compact"
									aria-label={`Delete ${profile.name}`}
									loading={saving.saving === keyOf(remove)}
									disabled={busy}
									{...confirm.props(keyOf(remove), () => send(remove))}
								>
									{confirm.isArmed(keyOf(remove)) ? "Confirm delete?" : "Delete"}
								</Button>
							</li>
						);
					})}
				</ul>
			)}
			{saving.error && <ErrorText>{saving.error}</ErrorText>}
		</Section>
	);
}

/** Profiles, roles, per-model chains, provider order, and retries: which model a session gets, where its fallbacks are served from, and when omp moves on to them. */
export function ModelsTab({ routing, configPath, editing }: { routing: ModelRouting; configPath: string | undefined; editing: Editing }) {
	return (
		<>
			<ProfilesSection profiles={routing.profiles} editing={editing} />
			<ExtraUsageSection />
			<Section title="Model roles" meta={configPath && `Saved to ${configPath}`}>
				{routing.roles.length === 0 ? (
					<p className="text-sm text-muted-foreground">
						No roles are set. omp uses its own defaults until <code>modelRoles</code> names a model.
					</p>
				) : (
					<table className="w-full text-sm max-phone:block max-phone:*:block">
						<thead className="text-left text-xs text-muted-foreground max-phone:hidden!">
							<tr>
								<th scope="col" className="pb-2 pr-6 font-medium">
									Role
								</th>
								<th scope="col" className="pb-2 pr-6 font-medium">
									Model
								</th>
								<th scope="col" className="pb-2 font-medium">
									Fallbacks, in order
								</th>
								<th scope="col" className="pb-2">
									<span className="sr-only">Actions</span>
								</th>
							</tr>
						</thead>
						<tbody>
							{routing.roles.map(route => (
								<RoleRow key={route.role} route={route} editing={editing} />
							))}
						</tbody>
					</table>
				)}
			</Section>
			{routing.modelChains.length > 0 && (
				<Section title="Chains for a model" meta="These apply whenever the model is active, whatever its role.">
					<table className="w-full text-sm max-phone:block max-phone:*:block">
						<tbody>
							{routing.modelChains.map(chain => (
								<ModelChainRow key={chain.key} chain={chain} editing={editing} />
							))}
						</tbody>
					</table>
				</Section>
			)}
			<ProviderOrderSection order={routing.modelProviderOrder} editing={editing} />
			<RetrySection routing={routing} editing={editing} />
		</>
	);
}
