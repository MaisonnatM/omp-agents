/** How long tests wait: one limit that only a hang reaches, however busy the computer is. */

/** The time every test gets: it stops a hang, and no test should come near it. `src/test-env.ts` and `scripts/agent-test.ts` apply it. */
export const TEST_LIMIT_MS = 120_000;

/**
 * Polls `holds` until it does, for real processes and sockets that no fake clock drives and that signal nothing here.
 * It gives up just before the test's own limit, so the failure names the wait and the test still cleans up.
 */
export async function until(holds: () => boolean | Promise<boolean>): Promise<void> {
	// A test may have replaced `Date.now` or `performance.now`.
	const end = Bun.nanoseconds() + TEST_LIMIT_MS * 0.9 * 1e6;
	while (!(await holds())) {
		if (Bun.nanoseconds() > end) throw new Error(`Never held: ${holds}`);
		await Bun.sleep(5);
	}
}
