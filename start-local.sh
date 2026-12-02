#!/bin/sh
set -eu
cd "$(dirname "$0")"
if command -v node >/dev/null 2>&1; then
  PHORZEN_NODE="$(command -v node)"
else
  echo 'Node 22+ is required. No dependency download was attempted.' >&2
  exit 1
fi
"$PHORZEN_NODE" tools/typescript/bin/tsc
"$PHORZEN_NODE" scripts/check-safety.mjs
exec "$PHORZEN_NODE" server/start.mjs
