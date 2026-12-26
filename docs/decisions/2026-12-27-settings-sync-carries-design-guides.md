---
status: accepted
date: 2026-12-27
decision-makers: Maxence Maisonnat
governs:
  - src/design-sync.ts
  - src/settings-sync.ts
  - src/shared/settings-sync.ts
coexists:
  - 2026-10-28-sync-creates-only-a-private-repository-of-your-own
  - 2026-10-28-sync-reads-a-missing-repository-from-gits-words
  - 2026-12-13-settings-sync-carries-omp-extensions
  - 2026-12-24-settings-sync-carries-project-memory
  - 2026-12-24-settings-sync-runs-on-its-own
---

# Settings sync carries design guides

In the context of the design guides agents judge visual work by, which sit outside git in one checkout, facing sessions on other computers that had none of the user's verdicts, sources, or example images, we chose to carry each GitHub repository's `.omp/design` through Settings sync's private repository, over committing guides to repositories a team shares.
Every computer then judges by the same guide, accepting that the sync repository also holds images, about 12 MB today.

- A guide its repository commits is left to that repository.
- Images travel as git blobs compared by id, up to 10 MB each; every other synced directory still leaves binaries out.
- Additions to the sources and verdicts from two computers both stay, and a change wins over a delete; two changes to the same lines of `guide.md`, or two images of one name, wait on the user as any conflict does.

## Confirmation

`src/design-sync.test.ts` syncs two machines: images, additions on both sides, a delete, a conflict, a committed guide, and a checkout that never had the guide.

## Revisit when

The images make a sync slow or the sync repository larger than about 500 MB.
