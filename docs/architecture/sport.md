# Sport

The page colors each day of the week by the kinds of its workouts.

## The file

The file is held to shapes and types alone, so a length limit, a range, or a plan check tightened later never refuses data already saved.
A change's `of-max` load rule must name its `less`, `null` to subtract nothing, because a rule written before `less` existed subtracted the bodyweight and would otherwise read as subtracting nothing; the file still reads a left-out `less` as `null`.

## The agent

Every dashboard session loads `src/omp/sport-extension.ts`, whose `sport` tool never writes `sport.json`; it leaves one request per call as a JSON file in the inbox directory that the server passes through the `omp-agents-sport-inbox` flag, and the server stays the file's only writer.
A request holds the id of the session that left it, the metrics the call adds or replaces by id, and one change, and an edit names the entry and only the fields it changes.
It may add a log or a measurement only in its own session's name, its `addedBy`, under an id no entry holds, and edit one only when its own session wrote it, keeping its id and `addedBy`; another session's edit is refused with `workout log <id> was added by session <id>; an agent may edit only a workout log its own session wrote`.
It may never edit what the user wrote, nor remove or restore anything, nor tick a routine's items; only the Sport page does.
The tool's `read` returns the whole state, the ticks with it.
The inbox deletes a file only once its changes reach `sport.json`, and an add the state already holds as it is applies as nothing, so a file applied once and kept after a failed write does no harm when it is read again.

## The week

Every date is a `YYYY-MM-DD` day computed on the calendar alone, so no time zone or daylight saving change moves a Monday.
