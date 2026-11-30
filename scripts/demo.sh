#!/usr/bin/env bash
# One command to load and triage the synthetic data. Always uses the local hoa_demo database,
# whatever .env says, so it can never touch a real one.
set -euo pipefail
cd "$(dirname "$0")/.."
export DATABASE_URL=postgres://postgres@127.0.0.1:54329/hoa_demo
bash scripts/local-db.sh start
npm run -s db:reset -- --yes
npm run -s ingest -- "${1:-fixtures/demo}"
npm run -s data-report -- out/demo_data_problems.md
npm run -s triage -- out/demo_triage_output.csv
echo
echo "Start the app with:  npm run app"
