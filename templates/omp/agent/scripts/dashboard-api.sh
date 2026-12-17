#!/bin/sh
# Calls the omp-agents dashboard's API with its access token, which never prints: dashboard-api.sh <path> [curl args…].
# The port comes from the running dashboard's server.lock, else the dashboard's default, 4317.
[ $# -ge 1 ] || { echo "usage: dashboard-api.sh <path> [curl args…]" >&2; exit 2; }
path=$1
shift
dir="${XDG_CONFIG_HOME:-$HOME/.config}/omp-agents"
token=$(cat "$dir/token") || exit 1
port=$(sed -n 's/.*"port"[[:space:]]*:[[:space:]]*\([0-9][0-9]*\).*/\1/p' "$dir/server.lock" 2>/dev/null)
exec curl -sS -H "Authorization: Bearer $token" "$@" "http://127.0.0.1:${port:-4317}$path"
