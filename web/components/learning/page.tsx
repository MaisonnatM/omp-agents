/** The Learning page: the tracks at its left, and the open track's goal, skills, first try, next exercise, mistakes, sources, and weekly tests. */
import { IconGraduateCap, IconPlay, IconPlusSmall } from "central-icons";
import { type ReactNode, useState } from "react";
import { Badge, type BadgeColor } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { cn } from "@/lib/utils";
import type { LearningChange, LearningState, MistakeOutcome, Track } from "../../../src/shared/learning";
import { GENERAL_DISPLAY } from "../../../src/shared/workspaces";
import { activityControl } from "../../activity";
import { appendToComposer, NEW_DRAFT_KEY } from "../../composer-drafts";
import { useDashboardActions } from "../dashboard-context";
import { PageFrame } from "../list-page";
import type { CoreData } from "../module-views";
import { LEARNING_PAGE, type LearningRoute } from "./module";
import { learningHash, TrackList, trackSpan } from "./nav";
import { dailySessionPrompt } from "./session-prompt";
import { GoalDialog, TrackDialog } from "./track-dialog";

interface LearningPageProps {
	route: LearningRoute;
	core: CoreData;
	state: LearningState | null;
	disabled: boolean;
	onChange: (changes: LearningChange[]) => Promise<void>;
}

/** Each recheck outcome's words and color; `null` is a mistake not rechecked yet. */
const OUTCOME_BADGE: Record<MistakeOutcome | "none", { label: string; color: BadgeColor }> = {
	caught: { label: "Retrouvée seul", color: "green" },
	hint: { label: "Avec indice", color: "amber" },
	missed: { label: "Ratée", color: "red" },
	none: { label: "À revoir", color: "gray" },
};

/** Each skill level's words, 0 to 5, as the skill-map block names them. */
const LEVEL_WORDS = ["Inconnu", "Entendu parler", "Je suis", "Avec aide", "Autonome", "Je peux l'enseigner"] as const;

/** `day`, `YYYY-MM-DD`, as « 14 déc. 2026 ». */
const frenchDay = (day: string): string => new Date(`${day}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });

type Dialog = { kind: "new" } | { kind: "edit"; track: Track } | { kind: "goal"; track: Track } | null;

export function LearningPage({ route, core, state, disabled, onChange }: LearningPageProps) {
	const [dialog, setDialog] = useState<Dialog>(null);
	const dialogs = (
		<>
			{dialog?.kind === "new" && <TrackDialog track={null} disabled={disabled} onChange={onChange} onClose={() => setDialog(null)} onCreated={id => (location.hash = learningHash({ open: id }))} />}
			{dialog?.kind === "edit" && <TrackDialog track={dialog.track} disabled={disabled} onChange={onChange} onClose={() => setDialog(null)} onCreated={() => {}} />}
			{dialog?.kind === "goal" && <GoalDialog track={dialog.track} disabled={disabled} onChange={onChange} onClose={() => setDialog(null)} />}
		</>
	);
	const newButton = (
		<Button {...activityControl("learning.track.new")} variant="ghost" size="compact" leadingIcon={IconPlusSmall} disabled={disabled} onClick={() => setDialog({ kind: "new" })}>
			Nouveau parcours
		</Button>
	);
	if (state === null)
		return (
			<div lang="fr" className="flex h-full min-h-0 flex-1 flex-col">
				<PageFrame title="Apprentissage" meta={LEARNING_PAGE.about}>
					<p className="px-6 py-6 text-sm text-muted-foreground">Chargement des parcours…</p>
				</PageFrame>
			</div>
		);
	if (state.tracks.length === 0)
		return (
			<div lang="fr" className="flex h-full min-h-0 flex-1 flex-col">
				<PageFrame title="Apprentissage" meta="Aucun parcours">
					<Empty className="mx-auto max-w-3xl px-6 py-16">
						<EmptyHeader>
							<EmptyMedia variant="icon">
								<IconGraduateCap />
							</EmptyMedia>
							<EmptyTitle>Pas encore de parcours</EmptyTitle>
							<EmptyDescription>Un parcours part d'où tu en es pour aller où tu veux, comme « Surf : passer du niveau 2 au niveau 4 ». Chaque séance part de ton premier essai et de tes erreurs.</EmptyDescription>
						</EmptyHeader>
						<Button {...activityControl("learning.track.new")} size="compact" leadingIcon={IconPlusSmall} disabled={disabled} onClick={() => setDialog({ kind: "new" })}>
							Nouveau parcours
						</Button>
					</Empty>
					{dialogs}
				</PageFrame>
			</div>
		);
	const track = state.tracks.find(({ id }) => id === route.open) ?? state.tracks.find(({ archived }) => !archived) ?? state.tracks[0];
	return (
		<div lang="fr" className="@container/learning flex h-full min-h-0 flex-1 flex-col">
			<PageFrame
				title={track.title}
				meta={trackSpan(track) || "Apprentissage"}
				actions={
					<>
						{newButton}
						<Button {...activityControl("learning.track.edit")} variant="ghost" size="compact" disabled={disabled} onClick={() => setDialog({ kind: "edit", track })}>
							Modifier
						</Button>
						<DailySession track={track} core={core} />
					</>
				}
			>
				<div className="mx-auto flex w-full max-w-5xl gap-8 px-6 py-6 @max-2xl/learning:flex-col">
					<aside className="w-56 shrink-0 @max-2xl/learning:w-full">
						<TrackList tracks={state.tracks} open={track.id} />
					</aside>
					<TrackView track={track} disabled={disabled} onEditGoal={() => setDialog({ kind: "goal", track })} />
				</div>
				{dialogs}
			</PageFrame>
		</div>
	);
}

/** The Séance du jour button: a new session in the General workspace whose draft asks for today's step on `track`. */
function DailySession({ track, core }: { track: Track; core: CoreData }) {
	const { openNewSession } = useDashboardActions();
	const start = () => {
		appendToComposer(NEW_DRAFT_KEY, dailySessionPrompt(track, new Date().getDay()));
		openNewSession({ cwd: core.workspaces.find(({ cwdDisplay }) => cwdDisplay === GENERAL_DISPLAY)?.cwd ?? null });
	};
	return (
		<Button {...activityControl("learning.session.start")} size="compact" leadingIcon={IconPlay} onClick={start}>
			Séance du jour
		</Button>
	);
}

/** One of the track's sections, with its title, what it holds, and a button at its title's right. */
function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
	return (
		<section className="flex flex-col gap-2.5">
			<div className="flex min-h-7 items-center justify-between gap-3">
				<h3 className="text-sm font-medium">{title}</h3>
				{action}
			</div>
			{children}
		</section>
	);
}

/** What a section says while it holds nothing yet. */
const Blank = ({ children }: { children: ReactNode }) => <p className="text-sm text-muted-foreground">{children}</p>;

/** A label and its text, in a section's list of facts. */
function Fact({ label, children }: { label: string; children: ReactNode }) {
	return (
		<div className="flex flex-col gap-0.5">
			<dt className="text-xs text-muted-foreground">{label}</dt>
			<dd className="text-sm whitespace-pre-wrap">{children}</dd>
		</div>
	);
}

/** The track's sections, in the order a week uses them. */
function TrackView({ track, disabled, onEditGoal }: { track: Track; disabled: boolean; onEditGoal: () => void }) {
	const { goal, skills, firstTry, next, mistakes, sources, tests } = track;
	const hasGoal = Object.values(goal).some(text => text !== "");
	return (
		<div className="flex min-w-0 flex-1 flex-col gap-8">
			<Section
				title="Objectif"
				action={
					<Button {...activityControl("learning.goal.edit")} variant="ghost" size="compact" disabled={disabled} onClick={onEditGoal}>
						Modifier
					</Button>
				}
			>
				{hasGoal ? (
					<dl className="grid grid-cols-2 gap-x-6 gap-y-3 @max-2xl/learning:grid-cols-1">
						<Fact label="Situation réelle">{goal.situation || "—"}</Fact>
						<Fact label="Réussite">{goal.success || "—"}</Fact>
						<Fact label="Temps">{goal.time || "—"}</Fact>
						<Fact label="Outils">{goal.tools || "—"}</Fact>
					</dl>
				) : (
					<Blank>Pas encore de situation réelle. La première séance commence par là.</Blank>
				)}
			</Section>
			<Section title="Compétences">
				{skills.length === 0 ? (
					<Blank>La séance du jour dresse la carte des compétences après le premier essai.</Blank>
				) : (
					<ul className="flex flex-col gap-2">
						{skills.map(skill => (
							<li key={skill.name} className="grid grid-cols-[minmax(0,12rem)_1fr_auto] items-center gap-3 text-sm">
								<span className="truncate">{skill.name}</span>
								<span className="flex gap-1" role="meter" aria-label={skill.name} aria-valuemin={0} aria-valuemax={5} aria-valuenow={skill.level} aria-valuetext={LEVEL_WORDS[skill.level]}>
									{[1, 2, 3, 4, 5].map(step => (
										<span key={step} className={cn("h-1.5 flex-1 rounded-full", step <= skill.level ? "bg-foreground" : "bg-muted")} />
									))}
								</span>
								<span className="w-36 text-xs text-muted-foreground tabular-nums">
									{skill.level}/5 · {LEVEL_WORDS[skill.level]}
								</span>
							</li>
						))}
					</ul>
				)}
			</Section>
			<Section title="Premier essai">
				{firstTry ? (
					<figure className="flex flex-col gap-1.5">
						<blockquote className="border-l-2 border-border pl-3 text-sm whitespace-pre-wrap">{firstTry.answer}</blockquote>
						<figcaption className="text-xs text-muted-foreground">
							{frenchDay(firstTry.at)} · confiance {firstTry.confidence}/5
						</figcaption>
					</figure>
				) : (
					<Blank>Pas encore d'essai. L'examen final se passe le premier jour, avant toute leçon.</Blank>
				)}
			</Section>
			<Section title="Prochain exercice">
				{next ? (
					<div className="flex flex-col gap-1 rounded-lg border border-border px-3 py-2.5">
						<p className="text-sm whitespace-pre-wrap">{next.assignment}</p>
						<p className="text-xs text-muted-foreground">{frenchDay(next.at)}</p>
					</div>
				) : (
					<Blank>Aucun exercice en attente.</Blank>
				)}
			</Section>
			<Section title={mistakes.length === 0 ? "Erreurs" : `Erreurs · ${mistakes.length}`}>
				{mistakes.length === 0 ? (
					<Blank>Chaque erreur s'écrit ici, avec tes mots, puis revient plus tard sous une autre forme.</Blank>
				) : (
					<ul className="flex flex-col divide-y divide-border/60 rounded-lg border border-border">
						{mistakes.toReversed().map(mistake => {
							const badge = OUTCOME_BADGE[mistake.outcome ?? "none"];
							return (
								<li key={mistake.id} className="flex flex-col gap-2 px-3 py-2.5">
									<div className="flex items-start justify-between gap-3">
										<p className="text-sm">« {mistake.said} »</p>
										<Badge size="sm" variant="dot" color={badge.color} className="shrink-0">
											{badge.label}
										</Badge>
									</div>
									<dl className="grid grid-cols-2 gap-x-6 gap-y-1.5 @max-2xl/learning:grid-cols-1">
										{mistake.trying && <Fact label="En essayant">{mistake.trying}</Fact>}
										{mistake.missed && <Fact label="Ce qui manquait">{mistake.missed}</Fact>}
										{mistake.hint && <Fact label="Plus petit indice">{mistake.hint}</Fact>}
										{mistake.recheck && <Fact label="À revoir">{mistake.recheck}</Fact>}
									</dl>
									<p className="text-xs text-muted-foreground">
										{frenchDay(mistake.at)} · confiance {mistake.confidence}/5
									</p>
								</li>
							);
						})}
					</ul>
				)}
			</Section>
			<Section title="Sources">
				{sources.length === 0 ? (
					<Blank>Pas encore de source. Chacune vient d'un praticien, avec la section ou le minutage exact.</Blank>
				) : (
					<ul className="flex flex-col gap-2">
						{sources.map(source => (
							<li key={source.id} className="flex flex-col gap-0.5 text-sm">
								<a href={source.url} target="_blank" rel="noreferrer" className="font-medium underline-offset-4 hover:underline">
									{source.title}
								</a>
								{source.learn && <span className="text-muted-foreground">{source.learn}</span>}
							</li>
						))}
					</ul>
				)}
			</Section>
			<Section title="Tests de fin de semaine">
				{tests.length === 0 ? (
					<Blank>Le vendredi, un test inédit sans IA, comparé au premier essai.</Blank>
				) : (
					<ul className="flex flex-col divide-y divide-border/60 rounded-lg border border-border">
						{tests.toReversed().map(test => (
							<li key={test.id} className="flex flex-col gap-1 px-3 py-2.5">
								<p className="text-xs text-muted-foreground">{frenchDay(test.at)}</p>
								<p className="text-sm whitespace-pre-wrap">{test.assignment}</p>
								{test.result && <p className="text-sm whitespace-pre-wrap text-muted-foreground">{test.result}</p>}
							</li>
						))}
					</ul>
				)}
			</Section>
		</div>
	);
}
