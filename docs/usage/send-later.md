# Send later

- **Send later** sends the composer's message later instead of now: in a live session it is the clock button beside the attach button, and in the new-session draft the chevron beside **Start session**.
  It is greyed out while the composer holds no text, and its tooltip says why.
  The arrow keys move through its menu, and the command menu's **Send later** opens it.
  Its menu offers each plan window that resets later, such as **When Anthropic 5h resets**, used-up windows first, then **When calm and plugged in**, **In 1 hour**, **Tomorrow morning** at 9:00, and a date and time field with **Schedule**.
  A reset sends one minute after the window resets, so the provider counts the new window when the message arrives.
  The plans are the ones the sidebar's foot shows.
- **When calm and plugged in** holds the message until the computer's load over the last minute is under 1.5 per core, the limit heavy jobs start under, and it runs on its charger; both are looked at once a minute.
  Until then its row reads **Waits until this computer is calm and plugged in**, and other scheduled messages go at their own times.
  Power is read on a Mac only. Windows keeps no such load, so there the message goes within a minute.
- Scheduling saves the message on the server and clears the composer.
  The send goes whether or not a page is open, as long as the dashboard runs.
- A message scheduled in a session shows above its composer, with its time, or the plan window and the time it resets.
  **Send now** sends it at once, **Edit** takes it off the schedule and then puts it back in the composer, and **Cancel** drops it.
  A message that is already sending stays as it is, and **Edit** says why instead.
- When the time comes, the message goes to the session as a follow-up while a turn runs, else as a prompt.
  A session that is no longer live resumes first, as **Resume** would.
- A scheduled new session starts as the draft's **Start session** would: in the same directory, on the same branch choice, model, thinking level, and skill.
  It opens in no pane; it shows in the sidebar once it starts.
- A scheduled new session opens at `#scheduled/<id>` as the new-session draft it was scheduled from: its message, directory, branch, model, thinking level, and skill.
  The header shows its time, with **Start now** and **Cancel**. Sending the message saves the edits and keeps the time, and the clock button moves it to another time.
  **Start now** saves the edits, then starts it at once. A send that is already sending refuses edits.
- A send that fails, such as a session that cannot resume, stays listed in red with the error, and **Try again** or **Dismiss** in place of **Send now** and **Cancel**.
  It never tries again on its own.
- A message whose session was still resuming when the dashboard stopped goes once the dashboard runs again; one that may already have reached its session fails instead, so it never arrives twice.
- A scheduled message carries text only: **Send later** is off while the draft holds attached files or starts with a `!` or `$` command.
- Sends go on the dashboard's minute tick, so a send can go up to a minute after its time; only the first retry after a connection error goes right on time.
  A send whose time passed while the dashboard was closed goes at the first tick after it starts.
- An agent can schedule a message to its own session, such as a check on CI in five minutes after it pushed a pull request.
  It shows above the composer like one you scheduled, with **Send now**, **Edit**, and **Cancel**, and arrives as your message would.

## Continue after a usage limit or a connection error

- When a provider's usage limit ends a turn of a session the dashboard started, such as MiniMax's `429 Token Plan usage limit reached` or Anthropic's used-up 5-hour window, the dashboard schedules `continue` for that session, the way **Send later** would.
  It reads `omp usage` again then, and when every account of that provider has a used-up window, it waits until the soonest account's windows reset, one minute after, such as **Continues when Anthropic 5h resets · Today at 14:32** above the composer.
  Otherwise it waits as long as the provider's error asked, **Continues when Anthropic limit resets**; when the error names no wait, it tries again in one hour and the row says the provider did not say when its limit resets.
  Only the main agent's turn counts: a turn whose subagents hit the limit continues once the main agent's own turn ends on it, and the subagents get no continue of their own.
- When a connection or provider fault ends a turn of a session the dashboard started, after omp's own retries inside the turn gave up, such as `Couldn't reach chatgpt.com (getaddrinfo ENOTFOUND)` or `Anthropic stream stalled while waiting for the next event`, the dashboard schedules `continue` too, 10 seconds later, such as **Retries after a connection error to Anthropic · Today at 14:32**.
  When the provider could not be reached at all, the dashboard also checks the connection every minute while a retry waits, and continues as soon as the provider answers again.
  Each further fault in a row waits longer: 2, 4, 8, then 16 minutes, then an hour each time, 12 times.
  After 17 retries in a row, about 12 hours, that each ended the same way, the dashboard schedules nothing and leaves the session idle; a fault after that starts over at 10 seconds.
  A turn that ends any other way, an edited prompt, and **Archive session** start the count over, and so does a dashboard restart.
  A usage limit wins over a fault, so a `429` that names a used-up plan waits for the reset instead.
- The row has **Send now**, **Edit**, and **Cancel**, as a scheduled message does.
- A session waits on one continue at most: a later limit moves it to the new reset, and a later fault to its next retry.
  Any new turn of that session cancels it, whoever sends the prompt: you or a scheduled message; so do an edited prompt and **Archive session**.
- Until the continue goes, fails, or you cancel it, the session stays on its task: **After a merge** does not end it.
  The sidebar still shows it idle, and it stays on its task when the dashboard restarts.
- omp's own `retry.waitForUsageReset` setting instead keeps the turn waiting inside omp, so a turn it holds never ends on the limit.
