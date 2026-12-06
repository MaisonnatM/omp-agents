import { describe, expect, test } from "bun:test";
import { fromPartial } from "@total-typescript/shoehorn";
import type { LandProgress, RosterHost, ShipEntry, ShipReturn } from "../src/shared/sessions";
import { pipelineOf } from "./pipeline-model";

const host = (instanceId: string, ship: (ShipEntry & { returns?: ShipReturn[] }) | null, startedAt = 0, land: LandProgress | null = null) =>
	fromPartial<RosterHost>({ instanceId, ship: ship && { returns: [], ...ship }, land, startedAt });

describe("pipelineOf", () => {
	test("keeps the sessions with a /ship or land run, /ship runs first, the furthest stage first, then the earliest started, and counts the rest", () => {
		const landing = host("landing", null, 0, { stage: "checks", returns: [] });
		const { cards, idle } = pipelineOf([host("plain", null), landing, host("build-late", { stage: "implement" }, 5), host("live", { stage: "live" }), host("build-early", { stage: "implement" }, 1)]);
		expect(cards.map(card => card.host.instanceId)).toEqual(["live", "build-early", "build-late", "landing"]);
		expect(idle).toBe(1);
	});

	test("shows a land run as build, checks, landed, each setback a return from the checks to the build", () => {
		const [card] = pipelineOf([host("s", null, 0, { stage: "build", returns: [{ why: "failed", count: 2 }, { why: "conflict", count: 1 }] })]).cards;
		expect([card!.stages, card!.stage, card!.tone, card!.wentBack]).toEqual([["Build", "Checks", "Landed"], 0, "working", 3]);
		expect(card!.returns.map(back => [back.from, back.to, back.reason])).toEqual([[1, 0, "Check failed"], [1, 0, "Conflict"]]);
		expect(pipelineOf([host("s", null, 0, { stage: "landed", returns: [] })]).cards[0]!.tone).toBe("merged");
	});

	test("colors the current stage by its live work or a merge", () => {
		const [merged, fixing, building] = pipelineOf([host("fixing", { stage: "live", work: "fix_ci" }), host("merged", { stage: "merged" }, 1), host("building", { stage: "plan" }, 2)]).cards;
		expect([merged!.tone, fixing!.tone, building!.tone]).toEqual(["merged", "work", "working"]);
		expect([fixing!.stage, building!.stage]).toEqual([7, 1]);
	});

	test("labels each return by its work, else the stage it left, and lays brackets narrowest first so wider ones go round", () => {
		const [card] = pipelineOf([
			host("s", {
				stage: "live",
				returns: [
					{ from: "live", to: "implement", count: 3, work: "fix_ci" },
					{ from: "thermonuclear", to: "implement", count: 1, work: null },
					{ from: "draft_pr", to: "implement", count: 1, work: null },
				],
			}),
		]).cards;
		expect(card!.returns).toEqual([
			{ from: 3, to: 2, count: 1, reason: "Draft PR", lane: 0 },
			{ from: 5, to: 2, count: 1, reason: "Code review", lane: 2 },
			{ from: 7, to: 2, count: 3, reason: "Fixing CI", lane: 3 },
		]);
		expect([card!.wentBack, card!.lanes]).toEqual([5, 4]);
	});

	test("gives a one-stage bracket's label the lane under it, clear of the brackets beside it", () => {
		const [card] = pipelineOf([
			host("s", {
				stage: "live",
				returns: [
					{ from: "plan", to: "ticket", count: 1, work: null },
					{ from: "live", to: "thermonuclear", count: 1, work: null },
				],
			}),
		]).cards;
		expect(card!.returns.map(back => back.lane)).toEqual([0, 0]);
		expect(card!.lanes).toBe(2);
	});
});
