import { describe, expect, jest, test } from "bun:test";
import { createCache } from "./cache";

describe("createCache", () => {
	test("callers of one key share an answer until it is dropped or asked for fresh", async () => {
		const cache = createCache<number>();
		let loads = 0;
		const load = async () => ++loads;
		expect(await cache.get("a", load)).toBe(1);
		expect(await cache.get("a", load)).toBe(1);
		expect(await cache.get("a", load, true)).toBe(2);
		cache.drop("a");
		expect(await cache.get("a", load)).toBe(3);
	});

	test("an answer expires after its time to live, and a fresh one replaces it for a whole time to live", async () => {
		jest.useFakeTimers();
		try {
			const cache = createCache<number>(40);
			let loads = 0;
			const load = async () => ++loads;
			expect(await cache.get("a", load)).toBe(1);
			jest.advanceTimersByTime(40);
			expect(await cache.get("a", load)).toBe(2);
			jest.advanceTimersByTime(25);
			expect(await cache.get("a", load, true)).toBe(3);
			jest.advanceTimersByTime(25);
			expect(await cache.get("a", load)).toBe(3);
		} finally {
			jest.useRealTimers();
		}
	});

	test("a failed load is not kept, so the next caller asks again", async () => {
		const cache = createCache<number>();
		await expect(cache.get("a", () => Promise.reject(new Error("down")))).rejects.toThrow("down");
		expect(await cache.get("a", async () => 7)).toBe(7);
	});

	test("past its time to live, a stale answer comes at once while one load replaces it, and a failed load keeps it", async () => {
		jest.useFakeTimers();
		try {
			const cache = createCache<number>(40, 100);
			let loads = 0;
			let fail = false;
			let release = (): void => {};
			const load = () => {
				loads++;
				if (fail) return Promise.reject(new Error("down"));
				const { promise, resolve } = Promise.withResolvers<number>();
				const answer = loads;
				release = () => resolve(answer);
				return promise;
			};
			const first = cache.get("a", load);
			release();
			expect(await first).toBe(1);
			jest.advanceTimersByTime(50);
			expect(await cache.get("a", load)).toBe(1);
			expect(await cache.get("a", load)).toBe(1);
			expect(loads).toBe(2);
			release();
			await Promise.resolve();
			expect(await cache.get("a", load)).toBe(2);
			jest.advanceTimersByTime(50);
			fail = true;
			expect(await cache.get("a", load)).toBe(2);
			await Promise.resolve();
			expect(await cache.get("a", load)).toBe(2);
			expect(loads).toBe(4);
			jest.advanceTimersByTime(100);
			fail = false;
			const blocking = cache.get("a", load);
			release();
			expect(await blocking).toBe(5);
		} finally {
			jest.useRealTimers();
		}
	});

	test("dropWhere forgets the keys it matches and keeps the rest", async () => {
		const cache = createCache<string>();
		for (const key of ["s1\0/a", "s1\0/b", "s2\0/a"]) await cache.get(key, async () => "old");
		cache.dropWhere(key => key.startsWith("s1\0"));
		expect(await cache.get("s1\0/a", async () => "new")).toBe("new");
		expect(await cache.get("s1\0/b", async () => "new")).toBe("new");
		expect(await cache.get("s2\0/a", async () => "new")).toBe("old");
	});
});
