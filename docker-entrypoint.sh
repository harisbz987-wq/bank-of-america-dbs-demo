#!/bin/sh
set -eu

export PORT="${PORT:-7860}"
export DATABASE_URL="${DATABASE_URL:-file:/data/demo.db}"

# Generate a per-container session secret when none is configured.
if [ -z "${AUTH_SECRET:-}" ]; then
  export AUTH_SECRET="$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")"
fi

# Make sure the SQLite directory and local upload directory exist and are writable.
DB_PATH="${DATABASE_URL#file:}"
DB_PATH="${DB_PATH%%\?*}"
DB_DIR="$(dirname "$DB_PATH")"
mkdir -p "$DB_DIR" 2>/dev/null || true
mkdir -p /app/.data/uploads/avatars 2>/dev/null || true

# SnapDeploy free containers reset their filesystem on wake/restart/redeploy.
# Restore the latest encrypted snapshot (if configured) before touching the DB.
SYNC_ENABLED=""
if [ -n "${HF_TOKEN:-}" ] && [ -f "./scripts/data-sync.mjs" ]; then
  SYNC_ENABLED="1"
  echo "Restoring latest data snapshot (if available) ..."
  node --experimental-sqlite ./scripts/data-sync.mjs restore || echo "Restore step failed; continuing."
fi

echo "Applying Prisma schema to ${DATABASE_URL} ..."
npx prisma db push --skip-generate

echo "Starting Next.js on 0.0.0.0:${PORT} ..."
npx next start -p "$PORT" -H 0.0.0.0 &
SERVER_PID=$!

# Wait for the server and seed demo data (idempotent endpoint, authenticated with AUTH_SECRET).
node -e '
const port = process.env.PORT || "7860";
const token = process.env.AUTH_SECRET || "dev-secret";
(async () => {
  for (let i = 0; i < 90; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/admin/seed`, {
        method: "POST",
        headers: { "x-seed-token": token },
      });
      if (res.ok) {
        console.log("Demo data seeded:", await res.text());
        process.exit(0);
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 1000));
  }
  console.error("Seed check timed out; server will continue running.");
})();
' || true

SYNC_PID=""
if [ -n "$SYNC_ENABLED" ]; then
  node --experimental-sqlite ./scripts/data-sync.mjs watch &
  SYNC_PID=$!
fi

trap 'kill -TERM "$SERVER_PID" 2>/dev/null || true; [ -z "$SYNC_PID" ] || kill -TERM "$SYNC_PID" 2>/dev/null || true' TERM INT
wait "$SERVER_PID" || true
if [ -n "$SYNC_PID" ]; then
  kill -TERM "$SYNC_PID" 2>/dev/null || true
  wait "$SYNC_PID" 2>/dev/null || true
fi
