#!/bin/sh
# Starts the API with zero manual steps: create/upgrade tables, seed demo data, run the server.
set -e

echo "[sarathi] applying database schema..."
if [ -d prisma/migrations ] && [ -n "$(ls -A prisma/migrations 2>/dev/null)" ]; then
  ./node_modules/.bin/prisma migrate deploy
else
  # No committed migrations: sync the schema directly (safe for a fresh database).
  ./node_modules/.bin/prisma db push --skip-generate
fi

if [ "$SEED_DEMO" = "true" ]; then
  echo "[sarathi] seeding demo account (demo@sarathi.example / Demo@12345)..."
  node prisma/seed.js || echo "[sarathi] seed skipped (already seeded or failed - continuing)"
fi

echo "[sarathi] starting API on :${PORT:-4000}"
exec node src/server.js
