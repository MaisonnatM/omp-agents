/** The Learning page: the open track's day, goal, skills, mistakes to review, progress since the first try, and sources; the tracks are its list in the page column. */
import { IconGraduateCap, IconPlay } from "central-icons";
import { type ReactNode, useState } from "react";
import { Badge, type BadgeColor } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { cn } from "@/lib/utils";
import { type FirstBucket, isConfidentMistake, type LearningChange, type LearningState, type Mistake, type MistakeOutcome, type Source, type Track } from "../../../src/shared/learning";
import { GENERAL_DISPLAY } from "../../../src/shared/workspaces";
import { activityControl } from "../../activity";
import { appendToComposer, NEW_DRAFT_KEY } from "../../composer-drafts";
import { useDashboardActions } from "../dashboard-context";
import { PageFrame } from "../list-page";
import type { CoreData } from "../module-views";
import { LEARNING_PAGE, type LearningRoute } from "./module";
import { masteryPercent, shownTrack, trackSpan } from "./nav";
import { dailySessionPrompt, WEEK_STEPS } from "./session-prompt";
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

/** Where the final exam on day one left each subskill, in words and color. */
const BUCKET_BADGE: Record<FirstBucket, { label: string; color: BadgeColor }> = {
	alone: { label: "1er jour : seul", color: "green" },
	hint: { label: "1er jour : avec indice", color: "amber" },
	stuck: { label: "1er jour : bloqué", color: "red" },
};

/** Each skill level's words, 0 to 5, as the skill-map block names them. */
const LEVEL_WORDS = ["Inconnu", "Entendu parler", "Je suis", "Avec aide", "Autonome", "Je peux l'enseigner"] as const;

/** What a new track asks first, in the order the first sessions go. */
const FIRST_STEPS = ["D'où tu pars, et où tu veux arriver", "La situation réelle, le temps, les outils, et ce qui compte comme réussi", "L'examen final, le premier jour, avant toute leçon"] as const;

/** `day`, `YYYY-MM-DD`, as « 14 déc. 2026 ». */
const frenchDay = (day: string): string => new Date(`${day}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });

type Dialog = { kind: "edit"; track: Track } | { kind: "goal"; track: Track } | null;

export function LearningPage({ route, core, state, disabled, onChange }: LearningPageProps) {
	const [dialog, setDialog] = useState<Dialog>(null);
	const dialogs = (
		<>
			{dialog?.kind === "edit" && <TrackDialog track={dialog.track} disabled={disabled} onChange={onChange} onClose={() => setDialog(null)} onCreated={() => {}} />}
			{dialog?.kind === "goal" && <GoalDialog track={dialog.track} disabled={disabled} onChange={onChange} onClose={() => setDialog(null)} />}
		</>
	);
	const track = state && shownTrack(state, route);
	if (state === null)
		return (
			<div lang="fr" className="flex h-full min-h-0 flex-1 flex-col">
				<PageFrame title="Apprentissage" meta={LEARNING_PAGE.about}>
					<p className="px-6 py-6 text-sm text-muted-foreground">Chargement des parcours…</p>
				</PageFrame>
			</div>
		);
	if (track === null)
		return (
			<div lang="fr" className="flex h-full min-h-0 flex-1 flex-col">
				<PageFrame title="Apprentissage" meta="Aucun parcours">
					<Empty className="mx-auto max-w-xl px-6 py-16">
						<EmptyHeader>
							<EmptyMedia variant="icon">
								<IconGraduateCap />
							</EmptyMedia>
							<EmptyTitle>Pas encore de parcours</EmptyTitle>
						</EmptyHeader>
						<EmptyDescription className="w-full text-left text-pretty">Un parcours part d'où tu en es pour aller où tu veux, comme « Surf : passer du niveau 2 au niveau 4 ».</EmptyDescription>
						<ol className="flex w-full flex-col gap-2 text-left text-sm">
							{FIRST_STEPS.map((step, index) => (
								<li key={step} className="flex items-baseline gap-3">
									<span className="w-4 shrink-0 text-xs text-muted-foreground tabular-nums">{index + 1}</span>
									<span className="text-pretty">{step}</span>
								</li>
							))}
						</ol>
					</Empty>
					{dialogs}
				</PageFrame>
			</div>
		);
	return (
		<div lang="fr" className="@container/learning flex h-full min-h-0 flex-1 flex-col">
			<PageFrame
				title={<span className="whitespace-normal">{track.title}</span>}
				meta={trackSpan(track) || "Apprentissage"}
				actions={
					<Button {...activityControl("learning.track.edit")} variant="ghost" size="compact" disabled={disabled} onClick={() => setDialog({ kind: "edit", track })}>
						Modifier le parcours
					</Button>
				}
			>
				<div className="mx-auto w-full max-w-4xl px-6 py-6">
					<TrackView track={track} core={core} disabled={disabled} onEditGoal={() => setDialog({ kind: "goal", track })} />
				</div>
				{dialogs}
			</PageFrame>
		</div>
	);
}

/** The top of a track: today's step of the week and the next exercise, the Séance du jour button, and the week's five steps with today marked. */
function Today({ track, core }: { track: Track; core: CoreData }) {
	const { openNewSession } = useDashboardActions();
	const weekday = new Date().getDay();
	const step = WEEK_STEPS[weekday - 1];
	const start = () => {
		appendToComposer(NEW_DRAFT_KEY, dailySessionPrompt(track, weekday));
		openNewSession({ cwd: core.workspaces.find(({ cwdDisplay }) => cwdDisplay === GENERAL_DISPLAY)?.cwd ?? null });
	};
	const firstSteps = track.firstTry === null || Object.values(track.goal).every(text => text === "");
	return (
		<section aria-label="Aujourd'hui" className="flex flex-col gap-4 rounded-lg border border-border p-4">
			<div className="flex items-start justify-between gap-4 @max-xl/learning:flex-col">
				<div className="flex min-w-0 flex-col gap-1">
					<p className="text-xs text-muted-foreground">Aujourd'hui · {step ? step.name : "Week-end, libre"}</p>
					<p className="text-sm font-medium text-pretty whitespace-pre-wrap">
						{track.next ? track.next.assignment : firstSteps ? "La séance commence par la situation réelle et le premier essai." : "Aucun exercice en attente. La séance en choisit un sur ta dernière erreur."}
					</p>
					{track.next && <p className="text-xs text-muted-foreground">Prochain exercice, donné le {frenchDay(track.next.at)}</p>}
				</div>
				<Button {...activityControl("learning.session.start")} size="compact" leadingIcon={IconPlay} className="shrink-0" onClick={start}>
					Séance du jour
				</Button>
			</div>
			<ol aria-label="La semaine" className="grid grid-cols-5 gap-1.5">
				{WEEK_STEPS.map((each, index) => {
					const today = index === weekday - 1;
					return (
						<li key={each.day} aria-current={today ? "date" : undefined} className={cn("flex min-w-0 flex-col gap-0.5 rounded-md px-2 py-1.5", today && "bg-accent")}>
							<span className={cn("text-2xs text-muted-foreground", today && "font-medium text-foreground")}>{each.day}</span>
							<span className={cn("truncate text-xs", !today && "text-muted-foreground")}>{each.name}</span>
						</li>
					);
				})}
			</ol>
		</section>
	);
}

/** One of the track's sections, with its title, a short count beside it, what it holds, and a button at its title's right. */
function Section({ title, count, action, children }: { title: string; count?: string; action?: ReactNode; children: ReactNode }) {
	return (
		<section className="flex flex-col gap-2.5">
			<div className="flex min-h-7 items-center justify-between gap-3">
				<h3 className="text-sm font-medium">
					{title}
					{count && <span className="ml-2 font-normal text-muted-foreground tabular-nums">{count}</span>}
				</h3>
				{action}
			</div>
			{children}
		</section>
	);
}

/** What a section says while it holds nothing yet. */
const Blank = ({ children }: { children: ReactNode }) => <p className="text-sm text-pretty text-muted-foreground">{children}</p>;

/** A label and its text, in a section's list of facts. */
function Fact({ label, children }: { label: string; children: ReactNode }) {
	return (
		<div className="flex flex-col gap-0.5">
			<dt className="text-xs text-muted-foreground">{label}</dt>
			<dd className="text-sm text-pretty whitespace-pre-wrap">{children}</dd>
		</div>
	);
}

/** Where a mistake stands in the review queue: not rechecked or missed again first, then caught with a hint, then caught alone. */
const REVIEW_RANK: Record<MistakeOutcome | "none", number> = { none: 0, missed: 0, hint: 1, caught: 2 };

/** One mistake: the learner's words, how its recheck went, whether they were sure of it, and what it missed. */
function MistakeRow({ mistake }: { mistake: Mistake }) {
	const badge = OUTCOME_BADGE[mistake.outcome ?? "none"];
	return (
		<li className="flex flex-col gap-2 px-3 py-2.5">
			<div className="flex items-start justify-between gap-3">
				<p className="text-sm text-pretty">« {mistake.said} »</p>
				<span className="flex shrink-0 items-center gap-1.5">
					{isConfidentMistake(mistake) && (
						<Badge size="sm" color="red">
							Sûr mais faux
						</Badge>
					)}
					<Badge size="sm" variant="dot" color={badge.color}>
						{badge.label}
					</Badge>
				</span>
			</div>
			<dl className="grid grid-cols-2 gap-x-6 gap-y-1.5 @max-2xl/learning:grid-cols-1">
				{mistake.trying && <Fact label="En essayant">{mistake.trying}</Fact>}
				{mistake.missed && <Fact label="Ce qui manquait">{mistake.missed}</Fact>}
				{mistake.hint && <Fact label="Plus petit indice">{mistake.hint}</Fact>}
				{mistake.recheck && <Fact label="Exercice de rappel">{mistake.recheck}</Fact>}
			</dl>
			<p className="text-xs text-muted-foreground">
				{frenchDay(mistake.at)} · confiance {mistake.confidence}/5
			</p>
		</li>
	);
}

/** One source for a gap: the practitioners' word, the work it comes from, its explanation, and an example beside a counter-example. */
function SourceRow({ source }: { source: Source }) {
	return (
		<li className="flex flex-col gap-2 px-3 py-2.5">
			<div className="flex flex-col gap-0.5">
				<p className="text-sm font-medium text-pretty">{source.term}</p>
				{source.url ? (
					<a href={source.url} target="_blank" rel="noreferrer" className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
						{source.title}
					</a>
				) : (
					<p className="text-xs text-muted-foreground">{source.title}</p>
				)}
			</div>
			{source.explanation && <p className="text-sm text-pretty whitespace-pre-wrap">{source.explanation}</p>}
			{(source.example || source.counterExample) && (
				<dl className="grid grid-cols-2 gap-x-6 gap-y-1.5 @max-2xl/learning:grid-cols-1">
					{source.example && <Fact label="Exemple">{source.example}</Fact>}
					{source.counterExample && <Fact label="Contre-exemple">{source.counterExample}</Fact>}
				</dl>
			)}
		</li>
	);
}

/** The track's sections, in the order a day uses them. */
function TrackView({ track, core, disabled, onEditGoal }: { track: Track; core: CoreData; disabled: boolean; onEditGoal: () => void }) {
	const { goal, skills, firstTry, mistakes, sources, tests } = track;
	const hasGoal = Object.values(goal).some(text => text !== "");
	const queue = mistakes.toReversed().toSorted((a, b) => REVIEW_RANK[a.outcome ?? "none"] - REVIEW_RANK[b.outcome ?? "none"]);
	const caught = queue.filter(({ outcome }) => outcome === "caught");
	const toReview = queue.filter(({ outcome }) => outcome !== "caught").toSorted((a, b) => Number(isConfidentMistake(b)) - Number(isConfidentMistake(a)));
	const gaps = [...new Set([...skills.map(({ name }) => name), ...sources.map(({ gap }) => gap)])].filter(gap => sources.some(source => source.gap === gap));
	const percent = masteryPercent(track);
	const [latest, ...earlier] = tests.toReversed();
	return (
		<div className="flex min-w-0 flex-1 flex-col gap-8">
			<Today track={track} core={core} />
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
			<Section title="Compétences" count={percent === null ? undefined : `${percent} % maîtrisé`}>
				{skills.length === 0 ? (
					<Blank>La séance du jour dresse la carte des compétences après le premier essai.</Blank>
				) : (
					<ul className="grid grid-cols-2 gap-x-6 gap-y-2.5 @max-2xl/learning:grid-cols-1">
						{skills.map(skill => (
							<li key={skill.name} className="flex min-w-0 flex-col gap-1 text-sm">
								<span className="flex items-baseline justify-between gap-3">
									<span className="truncate">{skill.name}</span>
									<span className="shrink-0 text-xs text-muted-foreground tabular-nums">
										{skill.level}/5 · {LEVEL_WORDS[skill.level]}
									</span>
								</span>
								<span className="flex gap-1" role="meter" aria-label={skill.name} aria-valuemin={0} aria-valuemax={5} aria-valuenow={skill.level} aria-valuetext={LEVEL_WORDS[skill.level]}>
									{[1, 2, 3, 4, 5].map(step => (
										<span key={step} className={cn("h-1.5 flex-1 rounded-full", step <= skill.level ? "bg-foreground" : "bg-muted")} />
									))}
								</span>
								{skill.firstBucket && (
									<Badge size="sm" variant="dot" color={BUCKET_BADGE[skill.firstBucket].color} className="self-start">
										{BUCKET_BADGE[skill.firstBucket].label}
									</Badge>
								)}
							</li>
						))}
					</ul>
				)}
			</Section>
			<Section title="Erreurs" count={mistakes.length === 0 ? undefined : `${toReview.length} à revoir · ${mistakes.length} en tout`}>
				{mistakes.length === 0 ? (
					<Blank>Chaque erreur s'écrit ici, avec tes mots, puis revient plus tard sous une autre forme.</Blank>
				) : (
					<div className="flex flex-col gap-2">
						{toReview.length > 0 && <ul className="flex flex-col divide-y divide-border/60 rounded-lg border border-border">{toReview.map(mistake => <MistakeRow key={mistake.id} mistake={mistake} />)}</ul>}
						{caught.length > 0 && (
							<details className="group rounded-lg border border-border">
								<summary className="cursor-pointer list-none px-3 py-2 text-sm text-muted-foreground select-none hover:text-foreground">Retrouvées seul · {caught.length}</summary>
								<ul className="flex flex-col divide-y divide-border/60 border-t border-border">{caught.map(mistake => <MistakeRow key={mistake.id} mistake={mistake} />)}</ul>
							</details>
						)}
					</div>
				)}
			</Section>
			<Section title="Progrès">
				<div className="grid grid-cols-2 gap-x-6 gap-y-3 @max-2xl/learning:grid-cols-1">
					<figure className="flex flex-col gap-1.5 rounded-lg border border-border p-3">
						<figcaption className="text-xs text-muted-foreground">Premier essai{firstTry && ` · ${frenchDay(firstTry.at)} · confiance ${firstTry.confidence}/5`}</figcaption>
						{firstTry ? <blockquote className="text-sm text-pretty whitespace-pre-wrap">{firstTry.answer}</blockquote> : <Blank>L'examen final se passe le premier jour, avant toute leçon.</Blank>}
					</figure>
					<figure className="flex flex-col gap-1.5 rounded-lg border border-border p-3">
						<figcaption className="text-xs text-muted-foreground">Dernier test sans IA{latest && ` · ${frenchDay(latest.at)}`}</figcaption>
						{latest ? (
							<>
								<p className="text-sm whitespace-pre-wrap">{latest.assignment}</p>
								{latest.result && <p className="text-sm whitespace-pre-wrap text-muted-foreground">{latest.result}</p>}
							</>
						) : (
							<Blank>Le vendredi, un test inédit sans IA, comparé au premier essai.</Blank>
						)}
					</figure>
				</div>
				{earlier.length > 0 && (
					<details className="rounded-lg border border-border">
						<summary className="cursor-pointer list-none px-3 py-2 text-sm text-muted-foreground select-none hover:text-foreground">Tests de fin de semaine précédents · {earlier.length}</summary>
						<ul className="flex flex-col divide-y divide-border/60 border-t border-border">
							{earlier.map(test => (
								<li key={test.id} className="flex flex-col gap-1 px-3 py-2.5">
									<p className="text-xs text-muted-foreground">{frenchDay(test.at)}</p>
									<p className="text-sm whitespace-pre-wrap">{test.assignment}</p>
									{test.result && <p className="text-sm whitespace-pre-wrap text-muted-foreground">{test.result}</p>}
								</li>
							))}
						</ul>
					</details>
				)}
			</Section>
			<Section title="Sources">
				{sources.length === 0 ? (
					<Blank>Pas encore de source. Pour chaque point faible, le mot des praticiens, une bonne explication, un exemple et un contre-exemple, à la section ou au minutage exact.</Blank>
				) : (
					<div className="flex flex-col gap-4">
						{gaps.map(gap => (
							<div key={gap} className="flex flex-col gap-1.5">
								<h4 className="text-xs text-muted-foreground">{gap || "Hors compétence"}</h4>
								<ul className="flex flex-col divide-y divide-border/60 rounded-lg border border-border">
									{sources
										.filter(source => source.gap === gap)
										.map(source => (
											<SourceRow key={source.id} source={source} />
										))}
								</ul>
							</div>
						))}
					</div>
				)}
			</Section>
		</div>
	);
}
