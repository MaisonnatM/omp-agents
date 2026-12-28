import { expect, test } from "bun:test";
import { isCalmLoad, isOnBattery } from "./calm";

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
