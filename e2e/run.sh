#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
npm ci --no-audit --no-fund
(cd ../apps/api && ./mvnw -q clean package -DskipTests)
for app in web backoffice; do
  (cd "../apps/$app" && npm ci --no-audit --no-fund && npm run build -- --progress=false)
done
exec node run.mjs "$@"
