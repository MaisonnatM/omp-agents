/**
 * The Pipeline page's cards: each running session with a /ship run or a land run, as the row of its stages and the
 * times it went back.
 */
import { LAND_LABEL, LAND_STAGES, type LandProgress, type RosterHost, SHIP_LABEL, SHIP_STAGES, type ShipProgress, stageIndex } from "../src/shared/sessions";

/** How the current stage looks: plain progress, live work on the pull request, or merged or landed. */
export type CurrentTone = "working" | "work" | "merged";

/** A span of stages, by index: from the later stage `from` back to the earlier stage `to`. */
interface Span {
	from: number;
	to: number;
}

/** One return to an earlier stage, by index, with the lane its bracket takes. */
export interface PipelineReturn extends Span {
	count: number;
	/** The live work or setback it went back for, else the stage it left. */
	reason: string;
	/** The bracket's row under the stages, `0` the nearest; brackets that overlap take different rows. */
	lane: number;
}

/** What a card follows: a /ship run toward a merged pull request, or a land run toward the target branch. */
export type PipelineRun = { kind: "ship"; ship: ShipProgress } | { kind: "land"; land: LandProgress };

/** A session's card: its run, the names of the run's stages, the index of the stage it is at, and its returns laid out in lanes. */
export interface PipelineCard {
	host: RosterHost;
	run: PipelineRun;
	stages: readonly string[];
	stage: number;
	tone: CurrentTone;
	returns: PipelineReturn[];
	/** How many times in all the run went back. */
	wentBack: number;
	/** How many lanes the brackets take, a one-stage bracket's label counting the lane under it. */
	lanes: number;
}

/** The Pipeline: the cards, /ship runs first, each the furthest stage first, and how many running sessions run neither. */
export interface Pipeline {
	cards: PipelineCard[];
	idle: number;
}

/** How many stages a return spans: `1` back to the stage just before, whose bracket is too narrow for its label, which goes under it. */
export const spanOf = ({ from, to }: Span): number => from - to;

const SHIP_NAMES = SHIP_STAGES.map(stage => SHIP_LABEL[stage]);
const LAND_NAMES = LAND_STAGES.map(stage => LAND_LABEL[stage]);
const LAND_BUILD = LAND_STAGES.indexOf("build");
const LAND_CHECKS = LAND_STAGES.indexOf("checks");

/**
 * `returns`, the narrowest first, each given the first lane no bracket already in it overlaps, so a wider bracket goes
 * round a narrower one; brackets that share an end stage overlap. A one-stage bracket's label takes the lane under it,
 * a stage wider on each side, since it is wider than the bracket.
 */
function laid(returns: Omit<PipelineReturn, "lane">[]): { returns: PipelineReturn[]; lanes: number } {
	const taken: Span[][] = [];
	const free = (lane: number, span: Span) => (taken[lane] ?? []).every(other => span.from < other.to || span.to > other.from);
	const placed = returns
		.sort((a, b) => spanOf(a) - spanOf(b))
		.map(back => {
			const label = spanOf(back) === 1 ? { from: back.from + 1, to: back.to - 1 } : null;
			let lane = 0;
			while (!free(lane, back) || (label && !free(lane + 1, label))) lane++;
			(taken[lane] ??= []).push(back);
			if (label) (taken[lane + 1] ??= []).push(label);
			return { ...back, lane };
		});
	return { returns: placed, lanes: taken.length };
}

function cardOf(host: RosterHost): PipelineCard | null {
	const { ship, land } = host;
	if (ship) {
		return cardWith(host, { kind: "ship", ship }, SHIP_NAMES, stageIndex(ship.stage), ship.stage === "merged" ? "merged" : ship.work ? "work" : "working", ship.returns.map(back => ({ from: stageIndex(back.from), to: stageIndex(back.to), count: back.count, reason: SHIP_LABEL[back.work ?? back.from] })));
	}
	if (land) {
		// Every setback sends the checks back to the build.
		const returns = land.returns.map(back => ({ from: LAND_CHECKS, to: LAND_BUILD, count: back.count, reason: LAND_LABEL[back.why] }));
		return cardWith(host, { kind: "land", land }, LAND_NAMES, LAND_STAGES.indexOf(land.stage), land.stage === "landed" ? "merged" : "working", returns);
	}
	return null;
}

function cardWith(host: RosterHost, run: PipelineRun, stages: readonly string[], stage: number, tone: CurrentTone, backs: Omit<PipelineReturn, "lane">[]): PipelineCard {
	const { returns, lanes } = laid(backs);
	return { host, run, stages, stage, tone, returns, wentBack: returns.reduce((sum, back) => sum + back.count, 0), lanes };
}

/** The cards of the sessions in `hosts` with a /ship or land run: /ship runs first, then the furthest stage, then the earliest started. */
export function pipelineOf(hosts: readonly RosterHost[]): Pipeline {
	const cards = hosts.map(cardOf).filter(card => card !== null);
	cards.sort((a, b) => Number(a.run.kind === "land") - Number(b.run.kind === "land") || b.stage - a.stage || a.host.startedAt - b.host.startedAt);
	return { cards, idle: hosts.length - cards.length };
}
