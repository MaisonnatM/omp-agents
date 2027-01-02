---
status: accepted
date: 2027-01-02
decision-makers: Maxence Maisonnat
governs:
  - web/components/roster.tsx
  - web/components/session-row.tsx
  - web/components/sidebar-nav.tsx
supersedes:
  - 2026-12-07-sessions-waiting-on-ci-or-a-scheduled-send-share-one-waiting-section
coexists:
  - 2026-11-13-notifications-are-a-sidebar-page
---

# The sidebar sorts sessions by what they need

In the context of the sessions sidebar, facing sessions that wait on the user scattered across project and Workspace folders, we chose one list sorted by what each session needs, over folders per Workspace, so the user sees first what waits on him, accepting that a row moves when its session's state changes and that Workspaces have no folder.

- **Needs you** holds every session that asks something or finished a turn not read yet, as three-line cards: its Workspace, its title, and why to open it now.
- **Working** holds the sessions whose turn runs and those that wait on subagents, a scheduled send, or checks. It replaces the **Waiting** section.
- **Settled** holds the sessions already read, and the discarded ones. Interrupted sessions stay in **Past**.
- A row never shows its branch or its provider.
- Paired computers' sessions sort with the others. Projects and machines keep small sections of their own, which list no session.
- The pages are icons at the sidebar's foot, above the plan quota. Notifications stays a page with its own entry there: a dot shows unread notices, and the tooltip their number.

## Confirmation

The `rosterSections` tests in `web/sessions.test.ts` cover which section each session lists in, their order, and paired computers' sessions.
