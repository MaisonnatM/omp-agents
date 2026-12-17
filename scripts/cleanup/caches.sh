#!/bin/bash
# Clears caches that rebuild themselves: package managers, Docker build cache, and app caches. A cache or tool that is
# missing is skipped, so it runs on Linux too. Exits 1 when free space stays under MIN_FREE_GB.
set -u
export PATH="$HOME/.bun/bin:$HOME/.local/bin:$HOME/.cargo/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
MIN_FREE_GB=20 # CLEANUP_MIN_FREE_GB in src/server/built-in-routines.ts

free_mb() { df -k / | awk 'NR==2{print int($4/1024)}'; }
limit() { perl -e 'alarm shift; exec @ARGV' "$@"; }
has() { command -v "$1" >/dev/null 2>&1; }

before=$(free_mb)

has npm && limit 120 npm cache clean --force >/dev/null 2>&1
has bun && limit 120 bun pm cache rm >/dev/null 2>&1
has uv && limit 120 uv cache clean >/dev/null 2>&1
has pre-commit && limit 120 pre-commit gc >/dev/null 2>&1
has brew && limit 300 brew cleanup -s --prune=all >/dev/null 2>&1
if has docker && limit 20 docker info >/dev/null 2>&1; then
  limit 600 docker builder prune -af >/dev/null 2>&1
  limit 300 docker image prune -f >/dev/null 2>&1
fi

rm -rf \
  "$HOME/.bun/install/cache/"* \
  "$HOME/Library/Caches/bun" \
  "$HOME/Library/Caches/Google" \
  "$HOME/Library/Caches/node-gyp" \
  "$HOME/Library/Developer/Xcode/DerivedData/"* \
  "$HOME/Library/Application Support/Cursor/CachedExtensionVSIXs/"* \
  "$HOME/Library/Application Support/Cursor/logs/"* \
  "$HOME/Library/Logs/DiagnosticReports/"* \
  "$HOME/.cache/huggingface" \
  "$HOME/.cache/puppeteer" \
  "$HOME/.cache/yt-dlp" \
  2>/dev/null
find "$HOME" -maxdepth 1 -name 'worktree-diffs-*' -type d -mtime +7 -exec rm -rf {} + 2>/dev/null

after=$(free_mb)
echo "Freed $(( after - before )) MB of caches; $(( after / 1024 )) GB free."
if (( after / 1024 < MIN_FREE_GB )); then
  echo "Free space is under ${MIN_FREE_GB} GB after cleanup. Biggest leftovers to review: ~/.cache/omp-*, worktrees, Docker images."
  exit 1
fi
