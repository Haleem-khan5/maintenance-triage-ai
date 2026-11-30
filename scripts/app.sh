#!/usr/bin/env bash
# One command to run the app on synthetic data.
#   npm run app              start; keeps what you did in the app last time
#   npm run app -- --reset   reload the synthetic data first (erases your test actions)
set -euo pipefail
cd "$(dirname "$0")/.."
PORT="${PORT:-3107}"

command -v node >/dev/null || { echo "Node.js is not installed." >&2; exit 1; }
[ -d node_modules ] || npm install
if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "Port $PORT is already in use. The app may already be running at http://localhost:$PORT." >&2
  echo "Stop it, or choose another port: PORT=3200 npm run app" >&2
  exit 1
fi

export DATABASE_URL=postgres://postgres@127.0.0.1:54329/hoa_demo
bash scripts/local-db.sh start
if [ "${1:-}" = "--reset" ] || ! npx tsx scripts/has-demo-data.ts; then
  bash scripts/demo.sh
else
  echo "Keeping the existing test data. To start over: npm run app -- --reset"
fi

echo "Building the app..."
npx next build >/dev/null || { echo "The build failed. Run: npx next build" >&2; exit 1; }
echo
echo "Open http://localhost:$PORT   (press Ctrl+C to stop)"
# Bound to this computer only: the local app has no password.
DATA_LABEL="Synthetic test data" exec npx next start -H 127.0.0.1 -p "$PORT"
