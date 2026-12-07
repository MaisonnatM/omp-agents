---
status: superseded
superseded-by: 2026-12-07-one-server-owns-the-unattended-work-and-the-file-inboxes
date: 2026-10-20
decision-makers: Maxence Maisonnat
---

# One server owns the unattended work

Servers on different ports share `~/.config/omp-agents`, so `server.lock` names the one server that runs routines, scheduled sends, the todo and note inboxes, the daily clean-up, and the idle stop of sessions' processes.
Two servers running them would start every routine twice.
See One server runs the unattended work.
