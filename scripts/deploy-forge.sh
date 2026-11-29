#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
echo "=== ChangeProof Real Atlassian Forge Cloud Deployment ==="
echo "Requires Atlassian Developer Account & @forge/cli (Node >=22.23.4 / >=24.22.1 / >=26.12.1)"
npm ci
npm run verify
npm run build:forge-ui
npx --yes @forge/cli@latest login
npx --yes @forge/cli@latest register
npx --yes @forge/cli@latest lint
npx --yes @forge/cli@latest deploy
npx --yes @forge/cli@latest install
echo "Now open https://developer.atlassian.com/console/myapps/ -> Distribution to copy the Judge Installation URL."
