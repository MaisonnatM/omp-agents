import { expect, test } from "bun:test";
import { batteryLeft, batteryWhileWorking, isCalmLoad, isOnBattery } from "./calm";
import type { AgentRow, HostStatus } from "./shared/sessions";

test("a load is calm under 1.5 per core", () => {
	expect([isCalmLoad({ average: 14.9, cores: 10 }), isCalmLoad({ average: 15, cores: 10 })]).toEqual([true, false]);
});

test.each([
	["a laptop on its battery", "Now drawing from 'Battery Power'\n -InternalBattery-0 (id=1)\t68%; discharging; 3:10 remaining present: true\n", true],
	["a laptop on its charger", "Now drawing from 'AC Power'\n -InternalBattery-0 (id=1)\t68%; charging; 1:10 remaining present: true\n", false],
	["a desktop Mac, which has no battery", "Now drawing from 'AC Power'\n", false],
])("isOnBattery reads %s", (_, output, battery) => {
	expect(isOnBattery(output)).toBe(battery);
});

test.each([
	["a laptop on its battery", "Now drawing from 'Battery Power'\n -InternalBattery-0 (id=24182883)\t68%; discharging; 3:10 remaining present: true\n", 68],
	["a full battery just unplugged, with no estimate yet", "Now drawing from 'Battery Power'\n -InternalBattery-0 (id=1)\t100%; discharging; (no estimate) present: true\n", 100],
	["a battery under 10%", "Now drawing from 'Battery Power'\n -InternalBattery-0 (id=1)\t7%; discharging; 0:12 remaining present: true\n", 7],
	["a laptop on its charger", "Now drawing from 'AC Power'\n -InternalBattery-0 (id=1)\t24%; charging; 1:10 remaining present: true\n", null],
	["a desktop Mac, which has no battery", "Now drawing from 'AC Power'\n", null],
])("batteryLeft reads %s", (_, output, left) => {
	expect(batteryLeft(output)).toBe(left);
});

test("the battery is read only while a session or one of its subagents works", async () => {
	let reads = 0;
	const read = async () => {
		reads++;
		return 42;
	};
	const agent = { id: "a", status: "running", evalRun: false } as unknown as AgentRow;
	const host = (status: HostStatus, agents: AgentRow[] = []) => ({ status, turnWaits: false, agents });
	expect(await batteryWhileWorking([], read)).toBeNull();
	expect(await batteryWhileWorking([host("idle"), host("needs-input"), host("unknown")], read)).toBeNull();
	expect(reads).toBe(0);
	expect(await batteryWhileWorking([host("idle"), host("working")], read)).toBe(42);
	expect(await batteryWhileWorking([host("idle", [agent])], read)).toBe(42);
});
