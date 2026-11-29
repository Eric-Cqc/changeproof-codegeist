# ChangeProof — Evidence-Bound Change Readiness & Audit Dossier Engine for Atlassian Forge

**Target Contest:** Atlassian Codegeist 2026 — *"Build with context. Ship with confidence."*  
**Primary Category:** Apps for Software Teams  
**Target Bonus Tracks:** `Best Agents (Rovo/Assignable agents)` · `Best app with Atlassian MCP` · `Best apps with Teamwork Graph integration`  
**Execution Status:** Local deterministic prototype and local MCP JSON-RPC 2.0 server. The Forge manifest and live adapter are unverified skeletons; a separate minimal Custom UI and resolver are wired in source and tested only with a local stub. No judge installation link or live deployment exists. Live evidence collection is incomplete and therefore explicitly blocks readiness; see [integration and unfinished items](submission/TECHNICAL_INTEGRATION_AND_UNFINISHED.md).

---

## Why ChangeProof?

When a regulated SaaS or FinTech engineering team pushes a production change in Jira Service Management (JSM), AI coding agents are accelerating PR volume while compliance (SOC 2, ISO 27001, DORA) and SRE reliability demand hard proof before CAB sign-off. Today, teams hit two failures:
1. **Rubber-Stamp Risk:** Rollback fields say *"Revert commit"*, linked Confluence runbooks are a year stale or cover a retired service, Bitbucket PRs silently violate approved Confluence ADRs or receive post-approval commits, and JSM calendars cry wolf on unrelated services.
2. **Audit & AI-Trust Gaps:** GRC tools (Vanta/Drata) check binary ticket existence rather than *semantic linkage*, while raw LLM/Rovo chat prompts are non-deterministic and vulnerable to prompt injection inside PR/ticket text.

The simulated ChangeProof workbench explores evidence checks across synthetic ADRs, rollback runbooks, issues, PRs, dependencies and incidents. Its local dossier uses an unkeyed SHA-256 checksum for consistency checks; it is not a signature or proof against a party who can rewrite both contents and checksum. Rovo and Atlassian MCP integration remain unverified.

---

## Quickstart (Zero External Dependencies, Node.js ≥ 20)

```bash
# 1. Run full automated verification (unit + security + HTTP workbench + MCP stdio + manifest checks)
npm run verify
npm run build:forge-ui

# 2. Launch the interactive local Judge & Developer Workbench (SIMULATED ATLASSIAN SANDBOX mode)
npm start
# Open http://127.0.0.1:4173

# 3. Run the standalone MCP JSON-RPC 2.0 stdio server (for Claude Code / Cursor / Codex / CLI agents)
npm run mcp
```

---

## Architecture & Directory Map

| Path | Role | Runtime Mode |
|---|---|---|
| `manifest.yml` | Atlassian Forge manifest (`nodejs22.x`, `jira:issuePanel`, `jira:projectPage`, `confluence:contentBylineItem`, `rovo:agent`, `rovo:skill`, `rovo:mcp`, 5 `action` modules) | Forge Cloud deployment descriptor |
| `src/core/evaluator.js` | 6 deterministic cross-product checks + Connected Context Lineage Graph builder | Shared (Live Forge & Local Sandbox) |
| `src/core/sanitizer.js` | Prompt-injection & untrusted-directive quarantine guard (`PI-01`..`PI-04`) | Shared |
| `src/core/dossier.js` | Canonical JSON SHA-256 Audit Dossier generator, tamper verifier & Markdown exporter | Shared |
| `src/core/advisor.js` | Read-only policy-grounded advisor (local simulation of `rovo:agent`) | Clearly labeled `SIMULATED_ROVO_ADVISOR` |
| `src/adapters/forge-live.js` | Partial `@forge/api` adapter for Jira/Confluence; Teamwork Graph query is experimental | Not tested inside Forge Cloud |
| `src/adapters/simulated-sandbox.js` | Deterministic multi-product enterprise fixtures (`CHG-402`, `CHG-419`, `CHG-425`) + live scenario mutator | Clearly labeled `SIMULATED_ATLASSIAN_SANDBOX` |
| `src/index.js` | Forge resolver + 5 Rovo/MCP action handlers | Shared entrypoint |
| `src/skills/changeproof-review/SKILL.md` | Open-source reusable `rovo:skill` & third-party agent skill instructions | Rovo Studio & IDE Agents |
| `mcp/protocol.js` & `mcp/stdio-server.js` | Genuine MCP JSON-RPC 2.0 server exposing the 5 governance tools | Local stdio + `POST /api/mcp` |
| `server/workbench-server.js` & `static/ui/*` | Local HTTP workbench; separate `static/forge-ui` uses a bundled Forge bridge | Local demo / Forge UI unverified |
| `tests/*.test.js` | Automated unit, security, waiver, tamper, HTTP, MCP stdio & manifest tests | `npm run verify` |

---

## Documentation & Submission Package

- **Contest Rules Audit, Pain-Point Comparison & 4-Perspective Strategy:** [docs/CONTEST_AND_STRATEGY.md](docs/CONTEST_AND_STRATEGY.md)
- **Devpost Submission Write-Up (English):** [submission/DEVPOST_SUBMISSION_EN.md](submission/DEVPOST_SUBMISSION_EN.md)
- **Judge Demo Video Script (<5 min) & Testing Guide:** [submission/JUDGE_DEMO_SCRIPT.md](submission/JUDGE_DEMO_SCRIPT.md)
- **Forge Technical Integration & Unfinished Items Checklist:** [submission/TECHNICAL_INTEGRATION_AND_UNFINISHED.md](submission/TECHNICAL_INTEGRATION_AND_UNFINISHED.md)

## System Architecture

![System Architecture](docs/architecture-diagram.png)
