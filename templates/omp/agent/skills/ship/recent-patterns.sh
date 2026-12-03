#!/usr/bin/env bash
# Lists the patterns the target branch set recently for the paths a change touches,
# so a plan copies the newest code rather than the closest old code.
# Usage: recent-patterns.sh [--since 14.days] [--ref origin/main] <path>...
# Run from the repository root. A path that does not exist yet (a new domain)
# is widened to its nearest existing parent folder.
# No -e/pipefail: `head` closing a pipe must not end the listing.
set -u

since="14.days"
ref=""
paths=()
while [ $# -gt 0 ]; do
  case "$1" in
    --since) since="$2"; shift 2 ;;
    --ref) ref="$2"; shift 2 ;;
    *) paths+=("$1"); shift ;;
  esac
done
[ ${#paths[@]} -gt 0 ] || { echo "usage: $0 [--since 14.days] [--ref origin/main] <path>..." >&2; exit 2; }

if [ -z "$ref" ]; then
  base=$(git symbolic-ref --quiet --short refs/remotes/origin/HEAD 2>/dev/null || echo origin/main)
  git fetch --quiet origin "${base#origin/}" || true
  ref="$base"
fi

scope=()
for p in "${paths[@]}"; do
  p="${p%/}"
  while [ -n "$p" ] && [ "$p" != "." ] && ! git cat-file -e "$ref:$p" 2>/dev/null; do
    p=$(dirname "$p")
  done
  [ "$p" = "." ] || [ -z "$p" ] || scope+=("$p")
done
scope=($(printf '%s\n' "${scope[@]}" | sort -u))

echo "# Recent patterns on $ref since $since"
echo
echo "Scope: ${scope[*]:-<repository>}"
echo
echo "## Pattern-setting commits in scope"
echo "Refactors, lint rules, import contracts and conventions. Newest first; the newest one touching a layer is the reference to copy."
echo
git log "$ref" --first-parent --since="$since" --format='%h %cs %s' -- "${scope[@]}" \
  | grep -iE ' (refactor|perf)(\(|!|:)|lint|contract|forbid|convention|pattern|route .* through|map .* once|rename' \
  | while read -r sha date subject; do
      echo "- $sha $date $subject"
      git show --stat=200 --format= "$sha" -- "${scope[@]}" | grep '|' | sed 's/|.*//; s/^ */    /' | head -4
    done
echo
echo "## Decisions added or changed"
git log "$ref" --since="$since" --name-only --diff-filter=AM --format= -- decisions/ | sort -u | while read -r f; do
  [ -n "$f" ] || continue
  title=$(git show "$ref:$f" 2>/dev/null | grep -m1 '^# ' || true)
  echo "- $f ${title}"
done
echo
echo "## Rule files changed"
echo "Coding standards, agent context, skills, lint and import-linter configuration."
git log "$ref" --first-parent --since="$since" --format='%h %cs %s' -- \
  'CODING_STANDARDS.md' 'AGENTS.md' '**/AGENTS.md' '.agents/skills' 'front/.agents/skills' \
  'pyproject.toml' 'front/eslint.config.*' '.pre-commit-config.yaml' \
  | grep -iE ' (refactor|chore|docs)(\(|!|:)|lint|contract|rule|standard|convention' \
  | grep -viE 'bump|deps' | sed 's/^/- /' || true
