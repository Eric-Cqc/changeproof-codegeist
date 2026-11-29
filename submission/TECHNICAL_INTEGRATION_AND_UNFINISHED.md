> **2026-11-28 update:** A separate minimal Forge UI and resolver are now wired in source and tested with a local stub. No Forge lint, real site, Rovo, deployment, or installation link has been verified. Follow `docs/LOCAL_ENGINEERING_REVIEW_20261128.md` for current status.

# Technical Integration Guide (Atlassian Forge) & Unfinished Items Checklist

> **Strict Honesty & Verification Policy:**  
> No Atlassian Cloud credentials, API tokens, or external accounts were accessed during this autonomous build. No registration, deployment, or Devpost submission was executed. Every item below explicitly distinguishes **what is built and verified today** from **what requires human execution prior to the Dec 22, 2026 (12:00 PM PST) deadline**.

---

## 1. Verified & Working Today (Local Autonomous Deliverable)

| Component | Verification Evidence | Status |
|---|---|---|
| Core Deterministic Verification Engine (`src/core/evaluator.js`) | 6 checks (ADR contradiction, ghost rollback, PR-Jira linkage & post-approval drift, blast-radius collision with calendar-noise filtering, prompt-injection guard, SoD/CI) verified by `tests/evaluator.test.js` | **VERIFIED (Local)** |
| Prompt-Injection Quarantine & Read-Only Advisor (`src/core/sanitizer.js`, `src/core/advisor.js`) | Verified non-waivable quarantine & refusal on adversarial payloads in `tests/security-and-dossier.test.js` | **VERIFIED (Local)** |
| SHA-256 Tamper-Evident Audit Dossier (`src/core/dossier.js`) | Canonical JSON hashing, 1-byte tamper detection, SOC 2 / ISO 27001 / DORA control matrix & Markdown export verified | **VERIFIED (Local)** |
| Interactive Custom UI & Local Workbench (`static/ui/*`, `server/workbench-server.js`) | Live HTTP API, waiver 403/201 enforcement, SVG context graph, tamper simulator & `/api/mcp` verified in `tests/workbench-mcp-manifest.test.js` | **VERIFIED (Local)** |
| Standalone MCP JSON-RPC 2.0 Server (`mcp/stdio-server.js`, `mcp/protocol.js`) + `SKILL.md` | Live child-process stdio `initialize` → `tools/list` → `tools/call` verified end-to-end | **VERIFIED (Local)** |
| Forge Manifest & Handler Alignment (`manifest.yml`, `src/index.js`) | Verified module declarations (`nodejs22.x`, `jira:issuePanel`, `jira:projectPage`, `confluence:contentBylineItem`, `rovo:agent`, `rovo:skill`, `rovo:mcp`, 5 `action`s) match exported handlers | **VERIFIED (Static/Local — NOT yet `forge lint`ed against live CLI)** |

---

## 2. Step-by-Step Live Atlassian Forge Deployment Guide (Human Action Required)

Follow Atlassian's official Codegeist 2026 setup sequence (`https://codegeist2026.devpost.com/resources`):

### Step 1: Install Forge CLI & Authenticate
```bash
# Ensure Node.js >= 20 is on PATH (verified local binary: /opt/homebrew/bin/node v26.5.0)
npm install -g @forge/cli
forge --version

# Create an Atlassian API token at https://id.atlassian.com/manage-profile/security/api-tokens
forge login
```

### Step 2: Provision Free 90-Day Codegeist Development Site
```bash
forge site provision
# Creates a pre-configured dev site with Jira, Confluence, JSM, Rovo Enterprise, and Studio.
```

### Step 3: Install Forge Runtime SDKs & Register App ARI
Inside `/Users/a1/Documents/Codex/2026-11-23/wo-zh/work/multi-contest-10h/enterprise/`:
```bash
npm install @forge/api @forge/resolver @forge/bridge
forge register
# Replaces the placeholder `app.id` in manifest.yml with your real Atlassian Cloud App ARI.
```

### Step 4: Lint, Wire Custom UI Bridge & Deploy
```bash
# 1. Validate manifest schema against your installed @forge/cli version
forge lint

# 2. If Forge Cloud Custom UI is deployed, wire `static/ui/app.js` to `@forge/bridge`'s `invoke()`
#    for resolver calls (`evaluateChange`, `exportDossier`, `recordWaiver`) in addition to the local HTTP fetch fallback.

# 3. Deploy and install on your provisioned Codegeist demo site
forge deploy
forge install --demo-site
```

### Step 5: Generate Judge Installation Link (Required by Official Rules)
1. Open the Atlassian Developer Console (`https://developer.atlassian.com/console/myapps/`).
2. Select **ChangeProof** → **Distribution** → **Edit** → enable **Sharing** (`Start sharing your app`).
3. Copy the generated **Installation Link** (`https://developer.atlassian.com/console/install/...`) and test installing it on a clean Atlassian dev site to confirm Stage 1 viability.

---

## 3. Known Technical Risks & Preview-Module Fallback Plan

1. **Preview Module Syntax (`rovo:mcp`, `rovo:skill`, `requestTeamworkGraph`):**  
   Because `rovo:mcp`, `rovo:skill`, and Teamwork Graph APIs are Forge preview features in 2026, exact YAML field names or scopes (`read:graph:jira` vs. site-specific Teamwork Graph scopes) can evolve between `@forge/cli` releases.
   - **Action during `forge lint`:** Verify exact scope names printed by `forge lint --fix` and test curated GraphQL queries in `https://<your-site>.atlassian.net/gateway/api/graphql/twg`.
   - **Safety Fallback:** Keep `jira:issuePanel`, `rovo:agent`, and the 5 `action` modules as the guaranteed baseline; if a preview module fails CLI validation close to deadline, fix per official docs or isolate that preview block so the core app still installs cleanly for judges.
2. **Bitbucket PR Diff Fetching in Live Forge Cloud:**  
   `src/adapters/forge-live.js` currently fetches live Jira/JSM issues, remote links, Confluence pages (ADRs & Runbooks), and curated Teamwork Graph context. Pulling live Bitbucket PR diffs & commit timestamps inside Jira/JSM requires either Jira Development Information API (`read:jira-work` dev-status) or Bitbucket OAuth/Forge remote connector configuration.
   - **Action before live demo:** Configure Bitbucket Cloud link on the provisioned dev site and add the `dev-status` / Bitbucket REST fetch block in `src/adapters/forge-live.js` (or document demo PR metadata via Jira custom fields / Confluence linked artifacts).
3. **Persistent Waiver Storage in Forge Cloud:**  
   Local workbench stores waivers in-memory (`createSandboxStore()`). In live Forge Cloud, persist waivers via `@forge/kvs` (`kvs.set(\`waivers:\${changeKey}\`, waivers)`) using the `storage:app` scope already declared in `manifest.yml`.

---

## 4. Unfinished Items Checklist Before Dec 22, 2026 (12:00 PM PST)

- [ ] **Manual Eligibility & Prize Logistics Check:** Confirm entrant's W-8BEN / tax & USD international wire/FX receipt corridor per Official Rules Section 8.
- [ ] **Register on Devpost:** Click *"Join Hackathon"* at `https://codegeist2026.devpost.com/` (never automated).
- [ ] **Install `@forge/cli`, run `forge login`, `forge site provision`, `forge register`, `forge lint`, `forge deploy`, `forge install --demo-site`.**
- [ ] **Wire `@forge/kvs` waiver persistence & live Bitbucket/Jira dev-status PR metadata** inside `src/adapters/forge-live.js` and `static/ui/app.js` (`@forge/bridge`).
- [ ] **Seed realistic demo records (`CHG-402`, `ADR-014`, `RB-PAY-02`, `INC-908`)** on the provisioned Atlassian Cloud dev site.
- [ ] **Enable Forge App Sharing** and verify the public **Judge Installation Link** works end-to-end on a clean test site.
- [ ] **Record & upload <5-minute public YouTube Demo Video** following `submission/JUDGE_DEMO_SCRIPT.md` (with no copyrighted audio/trademarks).
- [ ] **(Optional 4th Bonus Track — $1,500):** Submit app for Atlassian Marketplace review to obtain a Marketplace review ticket URL for *Best Marketplace Published App*.
- [ ] **Complete Devpost Submission Form** pasting `submission/DEVPOST_SUBMISSION_EN.md`, YouTube URL, Installation Link, and Bonus Prize write-ups before **Tuesday, December 22, 2026 at 12:00 PM PST**.
