/**
 * Starts a session keeper on Windows and exits, as `/bin/sh -c '… &'` does elsewhere, so the keeper is no child of the
 * server's and `taskkill /T` on the server misses it. Run as `keeper-launch <log> <argv…>`; prints the keeper's pid.
 */
import { openSync } from "node:fs";

const [log, ...argv] = process.argv.slice(2);
if (!log || argv.length === 0) process.exit(2);
const fd = openSync(log, "a");
const keeper = Bun.spawn(argv, { stdin: "ignore", stdout: fd, stderr: fd, detached: true, windowsHide: true });
keeper.unref();
console.log(keeper.pid);
process.exit(0);
