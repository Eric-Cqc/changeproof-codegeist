# Contest Verification, Enterprise Pain-Point Selection & Strategic Review

> **Prepared:** 2026-11-28 (Asia/Shanghai)  
> **Workspace:** `/Users/a1/Documents/Codex/2026-11-23/wo-zh/work/multi-contest-10h/enterprise/`  
> **Scope Boundary:** Independent international enterprise product track. PAYATHON requirements are explicitly excluded. Existing files outside this folder (including *Strategic Intelligence OS*) were inspected **read-only** and never modified.

---

## 1. Official Contest Verification (Primary Sources)

### Selected Contest: **Atlassian Codegeist 2026 — "Build with context. Ship with confidence."**
- **Official Devpost URL:** `https://codegeist2026.devpost.com/`
- **Official Rules URL:** `https://codegeist2026.devpost.com/rules` (verified verbatim on 2026-11-28)
- **Official Resources URL:** `https://codegeist2026.devpost.com/resources` (verified verbatim on 2026-11-28)
- **Sponsor / Administrator:** Atlassian Pty Ltd (Sydney, Australia) / Devpost, Inc. (New York, USA)

| Dimension | Verified Official Rule (Source: `codegeist2026.devpost.com/rules`, 2026-11-28) | Verification Status |
|---|---|---|
| **Timeline** | Registration & Submission: **Oct 27, 2026 (9:00 AM PT) – Dec 22, 2026 (12:00 PM PT)** (~24 days left). Judging: **Jan 5 – Feb 3, 2027**. Winners Announced: **~Feb 15, 2027**. | Verified (primary page) |
| **Prize Pool** | **$120,000 USD cash + Team 2027 AMER tickets + swag**. 3 Main Tracks × (1st $15,000, 2nd $8,000, 3rd $5,000) + 4 Bonus Tracks × 6 winners × $1,500 (`Best Agents`, `Best app with Atlassian MCP`, `Best apps with Teamwork Graph integration`, `Best Marketplace published app`). One submission can win **1 Grand Prize + 1 Bonus Prize** (up to **$16,500**). | Verified (primary page) |
| **Regional Eligibility** | Open globally to individuals (age of majority), teams, and legally organized entities. Excluded territories explicitly listed in Section 3: **Belarus, Brazil, Crimea, Cuba, Iran, North Korea, Myanmar, Quebec, Russia, Sudan, Syria**, plus OFAC-sanctioned/prohibited lists. Mainland China, Hong Kong, Singapore, EU, US are **not** on the excluded list. **Unverified operational item:** International prize wire / tax withholding (`W-8BEN`) and local banking/FX compliance are the winner's responsibility per Section 8 and must be confirmed by the entrant prior to prize acceptance. | Verified (rules); FX/wire logistics flagged to verify |
| **Required Platform** | Must be built on **Atlassian Forge** (`manifest.yml` + ≥1 Forge module, Node.js 22.x/24.x runtime) and integrate with ≥1 Atlassian product/capability (Jira, Confluence, JSM, Bitbucket, Teamwork Graph, Rovo). Must supply a live **Forge installation link** (`Start sharing your app`) and test instructions so judges can install and test it in a live site. | Verified (primary page) |
| **Existing Code Policy** | Section 4 (*New & Existing*): Must be either newly created and unpublished prior to Oct 27, 2026, **or** pre-existing code updated/rebuilt on Forge after Oct 27, 2026 with a Forge manifest and ≥1 Forge module. Must be original work solely owned by entrant; open-source dependencies allowed if compliant with licenses and enhanced by submission. | Verified (primary page) |
| **Judging Criteria** | Stage 1: Pass/Fail viability (theme fit + real API/SDK use). Stage 2: 5 equal-weight criteria (**20% each**): (1) **Technological Implementation** (genuine, working, non-trivial — not a shallow wrapper or single hardcoded demo path), (2) **Design** (complete, coherent product experience), (3) **Potential Impact** (credible, specific real problem & audience), (4) **Innovation/Idea**, (5) **Presentation** (<5 min public YouTube video + English write-up). | Verified (primary page) |
| **Forge LLMs Note** | Official overview explicitly states Forge LLMs are optional and not subsidized with hackathon credits; Rovo or non-LLM/deterministic architectures are explicitly welcomed. | Verified (primary page) |

### Alternative Contests Evaluated & Rejected
1. **AWS MSP AI Hackathon ($64,000, closes Dec 11, 2026):** **Eliminated on eligibility** — Official Devpost rules restrict entry to employees/entities registered in the **AWS Partner Network (APN)** with signed APN Terms.
2. **Cognizant Open Agentic Web Challenge ($10,000 cash + credits, closes Jan 11, 2027):** Smaller prize ($5k 1st), narrower enterprise commercial distribution compared to Atlassian Marketplace, and bespoke protocol overhead.
3. **DeveloperWeek 2027 Hackathon (Jan 25 – Feb 11, 2027):** Not yet open for building; sponsor challenges unannounced.

---

## 2. Read-Only Reuse Audit of Existing *Strategic Intelligence OS*

- **Inspected path (read-only):** `/Users/a1/Documents/Codex/2026-11-26/goal-referenced-pasted-text-files-pasted/outputs/Strategic Intelligence OS` (`DELIVERY.md`, `DECISIONS.md`, `IMPLEMENTATION_PLAN.md`, `sios/strategy_memory.py`, `sios/report_review.py`, `sios/project_reviews.py`). Zero files were modified or copied.
- **Why direct code reuse is REJECTED:**
  1. **Runtime mismatch:** *Strategic Intelligence OS* is a single-user macOS desktop application built in Python + AppKit + local SQLite + Ollama/PydanticAI exporting PPTX/XLSX/DOCX. Atlassian Forge requires serverless Node.js (`nodejs22.x`) + Atlassian UI Kit / Custom UI + Atlassian product scopes.
  2. **Workflow mismatch:** Generating long-form strategic slide decks from uploaded PDFs is not a native Jira/Confluence/JSM team workflow. Porting it directly would fail Codegeist's *Potential Impact* and *Technological Implementation* bar.
  3. **Project isolation:** Keeping zero shared files protects the active *Strategic Intelligence OS* project from regressions or licensing entanglement.
- **Architectural patterns cleanly re-engineered (clean-room TypeScript/ESM JS):**
  1. **Evidence-Anchored Deterministic Reconciliation** (inspired by `sios/report_review.py`): Every check asserts concrete invariants anchored to explicit artifact IDs, versions, and verbatim excerpts rather than trusting unconstrained LLM prose.
  2. **Typed Verification Verdict & Provenance Limits** (inspired by `sios/project_reviews.py`): Separating deterministic evidence checks, explicit `verification_limits`, and structured `verdict` dispositions (`READY_TO_SHIP`, `WAIVER_REQUIRED`, `BLOCKED`) so missing or stale evidence is never silently rubber-stamped.

---

## 3. Enterprise Pain-Point Exploration & Strongest-Substitute Stress Test

We evaluated four concrete enterprise pain points inside Atlassian's core buyer base:

| Candidate | Everyday Enterprise Scenario | Strongest Off-the-Shelf Competitors & General LLMs | Where Substitutes Fail (Verified Gaps) | Decision |
|---|---|---|---|---|
| **A. ChangeProof (Selected)** — *Evidence-Bound Change Readiness & CAB Gate* (`Apps for Software Teams`) | Regulated SaaS/FinTech engineering team submits a JSM Change Request touching payments DB/API. Before CAB approval, the team must prove the change doesn't violate Confluence ADRs, has a fresh verified rollback runbook, links every Bitbucket PR to an approved Jira ticket, avoids active P1 incident blast radius, and leaves a SOC 2 / DORA audit packet. | **Vanta / Drata** (GRC), **JSM native Change Risk & Calendar**, **Comala Document Management** (Confluence approvals), **Checklists for Jira**, **Atlassian Rovo Chat / Claude / ChatGPT**. | 1) Vanta/Drata verify binary ticket/PR existence, NOT *semantic linkage* across Confluence ADRs, PR file paths, and rollback runbook freshness.<br>2) JSM Change Risk is easy to game manually and fires noisy calendar overlap alerts on unrelated services.<br>3) General LLMs & Rovo Chat are non-deterministic, have documented JSM form/field ceilings (>10 fields silent fallback) and prompt-injection exposure ("RovoBlast"), and cannot enforce a deterministic, tamper-evident compliance gate or SHA-256 audit dossier. | **SELECTED** — Highest buyer urgency (outages + SOC 2/ISO 27001/DORA audits), weekly repeat usage (every CAB/release), and hits all 3 technical bonus tracks (`rovo:agent`, `rovo:mcp`, Teamwork Graph). |
| **B. SpecSync / DriftGuard** — *Confluence Spec ↔ Jira/PR Drift* | PM changes Jira scope; Confluence design doc becomes stale and poisons coding agents. | *Linked Docs Review* (already on Forge), *Decision Studio* (Forge), *Striff*, *Archdocs*, Git-native ADRs. | Crowded on Forge already; "doc hygiene" is lower urgency than release/compliance gating. **Action:** Absorb ADR/spec contradiction checking as a first-class engine rule inside **ChangeProof**. | Folded into Candidate A |
| **C. DealDesk / LegalClause** — *RFP & Contract Redlining in Jira* (`Business Teams`) | Sales/Legal answer enterprise security RFPs across Jira & Confluence. | Ironclad, Loopio, Vanta Trust Center, SafeBase, ChatGPT Enterprise. | Atlassian is rarely the system of record for CLM; strong category leaders already own the workflow. | Rejected |
| **D. Pharma CAPA / 21 CFR Part 11** (`Specialized Industries`) | Life sciences QA tracks SOP deviations in Confluence/Jira. | Veeva Vault QMS, MasterControl, Comala (e-signatures). | Heavy GxP validation barrier (IQ/OQ/PQ) and entrenched QMS incumbents; weak demo credibility without clinical domain partners. | Rejected |

---

## 4. Four-Perspective Strategic Review (`strategy-decisions` Skill)

### Fixed Common Facts & Constraints
- **Decision Maker & Goal:** Independent developer targeting a podium finish ($5k–$15k) + Bonus Prize ($1.5k) in **Atlassian Codegeist 2026** (deadline **Dec 22, 2026**, 24 days remaining).
- **Hard Resource Constraints:** Single developer; no live Atlassian Cloud credentials/tokens in this local build session (must never read secrets, register, or submit automatically); local Node.js 26.5.0 available; Forge CLI not yet installed globally.
- **Failure Conditions:** (1) Shipping a thin LLM prompt wrapper that fails Stage 2 *Technological Implementation*; (2) Fabricating live Forge/Rovo/Teamwork Graph integration instead of cleanly separating runnable deterministic code + real Forge adapter interfaces + transparent local sandbox simulation; (3) Leaving the user without a fast path to deploy on their own Atlassian Cloud dev site before Dec 22.

### Perspective 1 — Mao (Global Structure, Force Balance & Stage)
- **Judgment:** In a 5,800+ participant hackathon, 80%+ of entries will be shallow Rovo prompt wrappers or generic Jira ticket summarizers. Competing on "smartest LLM chat" pits a solo builder against Atlassian's own Rovo team—an unwinnable frontal battle. The decisive structural contradiction in enterprise Atlassian deployments is **velocity vs. auditable governance**: AI coding agents are multiplying PR volume while compliance (SOC 2, ISO 27001, DORA) and SRE reliability demand deterministic proof before production changes ship.
- **Stage Concentration:** Concentrate 100% of this phase on the **deterministic cross-product verification core + prompt-injection-proof gate + real Forge/MCP/Rovo contracts + runnable local workbench**. Defer Atlassian Marketplace listing paperwork and live customer pilots until after the user runs `forge deploy` on their 90-day Codegeist dev site.
- **Phase Transition Condition:** Move from local prototype to submission-ready once the user authenticates `forge login`, provisions the dev site (`forge site provision`), deploys `manifest.yml`, and captures the 4-minute YouTube walkthrough on live Jira/Confluence/Rovo.

### Perspective 2 — Machiavelli (Incentives, Power & Institutional Dependencies)
- **Judgment:** Look at who actually holds veto power and bears downside risk in an enterprise release: (a) **Engineering Leads** hate CAB bureaucracy and bypass slow JSM forms; (b) **CAB / SRE / Security Reviewers** fear approving a silent P1 outage or failing a SOC 2 / DORA audit; (c) **Auditors / Compliance Officers** trust immutable records, not screenshots or AI summaries. A product that only lectures engineers gets bypassed ("checkbox compliance"); a product that lets an LLM auto-approve changes gets blocked by Security.
- **Institutional Alignment:** Design **ChangeProof** so every stakeholder gains net utility without deepening single-vendor AI lock-in: engineers get instant pre-PR self-check via **MCP (`rovo:mcp` + `SKILL.md`)** inside their IDE (fewer CAB rejections), CAB reviewers get an evidence-linked pass/fail checklist with explicit **audited time-bound waivers** (human authority preserved, no rubber-stamping), and Compliance gets one-click **SHA-256 tamper-evident Audit Dossiers**. Critically, keeping the Rovo Agent *advisory-only* (unable to waive or override failing rules) prevents prompt-injection capture and earns Security sign-off.

### Perspective 3 — Elon (First Principles, Engineering Economics & Complete Delivery System)
- **Judgment:** Strip away AI hype and inspect the true physical/logical constraints of a change gate. Checking whether (1) a PR modifies a regulated path (`payments/ledger/*`) without a matching Jira ticket, (2) a Confluence rollback runbook is 412 days old or contains placeholder prose (`"revert commit"`), (3) a Confluence ADR bans `DROP COLUMN` without dual-write, and (4) an active P1 incident exists on the same service are **deterministic graph & rule problems**—NOT stochastic LLM problems! Running an LLM in the critical pass/fail path adds latency, Forge LLM API cost (unsubsidized in Codegeist), hallucination variance, and prompt-injection vulnerability.
- **Architecture Simplification:** Build a **zero-dependency, pure ESM deterministic verification engine (`src/core/`)** with sub-millisecond evaluation, cryptographic SHA-256 evidence hashing, and clean pluggable adapters (`forge-live.js` for real Atlassian APIs/Teamwork Graph vs. `simulated-sandbox.js` for deterministic offline testing & judge exploration). Expose the exact same engine through Forge Resolvers, Rovo Agent Actions, and a genuine MCP JSON-RPC 2.0 server—eliminating duplicated business logic.

### Perspective 4 — Sam Altman (Opportunity Selection, User Value & Execution Compounding)
- **Judgment:** Why now? In 2026, two curves intersect: AI coding agents (Rovo Dev, Claude Code, Cursor) are flooding Bitbucket/Jira with machine-generated PRs, while Atlassian just opened `rovo:mcp`, `rovo:skill`, and Teamwork Graph APIs in Codegeist 2026. Enterprises will pay recurring SaaS seat fees (Atlassian Marketplace) for a tool that makes **AI-accelerated shipping safe and audit-ready**—a pain point triggered every single sprint/CAB cycle, not a one-off hackathon toy.
- **Execution Wedge & Compounding:** Start with **Software Teams (`Apps for Software Teams`)** targeting JSM Change Requests + Jira Releases + Confluence ADRs/Runbooks, while simultaneously qualifying for three Bonus Tracks (`Best Agents`, `Best app with Atlassian MCP`, `Best Teamwork Graph integration`). Every verified Change Dossier compounds into an organization's institutional risk memory.

### Synthesis & Concrete Tradeoffs
- **What we COMMIT to build now:** **ChangeProof** — a deterministic, evidence-bound Change Readiness & Audit Dossier app for Atlassian Forge (`Jira` + `JSM` + `Confluence` + `Bitbucket` + `Teamwork Graph` + `Rovo Agent` + `Atlassian MCP`).
- **What we INCREASE:** Depth of deterministic checks (6 auditable verification rules including ADR contradiction detection, ghost-rollback detection, semantic PR-to-Jira linkage, incident/change blast-radius collision, prompt-injection sanitization/quarantine, and SHA-256 tamper-evident audit dossiers), interactive local judge workbench UI, genuine runnable MCP JSON-RPC server + `SKILL.md`, and automated test coverage.
- **What we DEFER (clearly documented in unfinished items):** Live `forge deploy` / `forge install --demo-site` (blocked by lack of user Atlassian credentials in this autonomous run), live Atlassian Marketplace listing review ticket, and recording the <5-min YouTube demo video.
- **What evidence would reverse this decision:** If Atlassian's live Forge CLI rejects a preview `rovo:mcp` or `requestTeamworkGraph` schema during `forge deploy`, we immediately isolate the preview module behind a feature flag or fallback to Jira/Confluence REST + `rovo:agent` so Stage 1 installation never fails.
