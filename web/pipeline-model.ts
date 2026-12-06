/** The Pipeline page's cards: each running session with a /ship run, as the row of its stages and the times it went back. */
import { type RosterHost, SHIP_LABEL, type ShipProgress, stageIndex } from "../src/shared/sessions";

/** How the current stage looks: plain progress, live work on the pull request, or merged. */
export type CurrentTone = "working" | "work" | "merged";

/** A span of stages, by index: from the later stage `from` back to the earlier stage `to`. */
interface Span {
	from: number;
	to: number;
}

/** One return to an earlier stage, by index, with the lane its bracket takes. */
export interface PipelineReturn extends Span {
	count: number;
	/** The live work it went back for, else the stage it left. */
	reason: string;
	/** The bracket's row under the stages, `0` the nearest; brackets that overlap take different rows. */
	lane: number;
}

/** A session's card: its run, the index of the stage it is at, and its returns laid out in lanes. */
export interface PipelineCard {
	host: RosterHost;
	ship: ShipProgress;
	stage: number;
	tone: CurrentTone;
	returns: PipelineReturn[];
	/** How many times in all the run went back. */
	wentBack: number;
	/** How many lanes the brackets take, a one-stage bracket's label counting the lane under it. */
	lanes: number;
}

/** The Pipeline: the cards, the furthest stage first, and how many running sessions run no /ship. */
export interface Pipeline {
	cards: PipelineCard[];
	notShipping: number;
}

/** How many stages a return spans: `1` back to the stage just before, whose bracket is too narrow for its label, which goes under it. */
export const spanOf = ({ from, to }: Span): number => from - to;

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
	const { ship } = host;
	if (!ship) return null;
	const { returns, lanes } = laid(
		ship.returns.map(back => ({ from: stageIndex(back.from), to: stageIndex(back.to), count: back.count, reason: SHIP_LABEL[back.work ?? back.from] })),
	);
	return {
		host,
		ship,
		stage: stageIndex(ship.stage),
		tone: ship.stage === "merged" ? "merged" : ship.work ? "work" : "working",
		returns,
		wentBack: returns.reduce((sum, back) => sum + back.count, 0),
		lanes,
	};
}

/** The cards of the sessions in `hosts` with a /ship run, the furthest stage first, then the earliest started. */
export function pipelineOf(hosts: readonly RosterHost[]): Pipeline {
	const cards = hosts.map(cardOf).filter(card => card !== null);
	cards.sort((a, b) => b.stage - a.stage || a.host.startedAt - b.host.startedAt);
	return { cards, notShipping: hosts.length - cards.length };
}
