#!/usr/bin/env bash
set -euo pipefail
REPO_NAME="${1:-changeproof-codegeist}"
cd "$(dirname "$0")/.."
if [ ! -d .git ]; then
  git init -b main
  git add -A
  git commit -m "feat: ChangeProof v2 — Forge triggers, hash-chained audit trail, RBAC, Rovo/MCP & 34/34 tests"
fi
gh repo create "Eric-Cqc/$REPO_NAME" --public --source=. --remote=origin --push \
  --description "ChangeProof — Evidence-bound change readiness, Atlassian Forge triggers, Rovo/MCP & tamper-evident audit engine (Codegeist 2026)"
gh repo edit "Eric-Cqc/$REPO_NAME" --add-topic atlassian-forge --add-topic codegeist --add-topic rovo --add-topic mcp --add-topic jira-service-management
echo "Published: https://github.com/Eric-Cqc/$REPO_NAME"
