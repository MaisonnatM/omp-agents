---
name: stale-rules-check
description: Check the agent's rules, skills, and memory against the code and keep only what still holds. Use when the agent follows an outdated rule, rules files grow long, or the user asks to audit or clean up agent instructions.
---

# Stale rules check

Rules settle in layers: each was true when written, and some stopped being true as the code moved.
An agent follows a stale rule over the code it reads, so a stale line costs more than a missing one.

## Steps

1. List every source that shapes the agent here: the global `~/.omp/agent/AGENTS.md` and `APPEND_SYSTEM.md`, the repository's `AGENTS.md`, `CLAUDE.md`, and `.omp/` folder, the skills in use, and the project memory.
2. For each line or skill, check what it names against the environment: a file, a command, a script, a tool, a setting, a model id, or a behavior of the code.
   Done when every line has a mark:
   - KEEP: still true and still changes what the agent does.
   - FIX: true in spirit, but names something renamed or moved; give the corrected line.
   - MOVE: sits in a global file under `~/.omp/agent/` but holds in one repository, or uses one repository as its example; name the repository and the place there it goes to, its project memory unless teammates need it too.
   - REMOVE: names something gone, repeats another source, or says what the agent already does without it.
   Quote the line, and for FIX and REMOVE the evidence, such as the missing path or the command's `--help`.
3. Mark lines that contradict each other, and name which one the code supports.
4. Show the list, grouped by file, with REMOVE, MOVE and FIX first.
   Edit nothing yet.
5. Apply only the marks the user approves.
   A file the starter kit installed changes in `templates/omp/` too, as the repository's `CODING_STANDARDS.md` says under Template sync.

Keep every safety rule, secret rule, and rule the user wrote in their own words, unless the user says otherwise.
