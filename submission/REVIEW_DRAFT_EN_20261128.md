# ChangeProof — English submission review draft

**NOT READY / NOT SUBMITTED.** Prepared 2026-11-28. This draft supersedes unsupported claims in older `DEVPOST_SUBMISSION_EN.md` and `JUDGE_DEMO_SCRIPT.md`. Do not present a synthetic local workbench as a live Forge deployment.

## Project introduction

A release reviewer may need to check a change request, rollback notes and engineering evidence scattered across systems. ChangeProof explores an evidence-oriented review workflow that reports missing or conflicting information and gives the reviewer a structured dossier.

## What it does and how it is built

The local Node.js workbench evaluates synthetic change snapshots against deterministic checks for rollback, policy, linked work, review and related risks. It can export a dossier and an unkeyed SHA-256 checksum; that checksum is neither a digital signature nor proof of origin. The local MCP interface and advisory behavior operate on the simulator. The repository also contains Forge resolver and Custom UI bridge source wiring plus a partial Jira/Confluence adapter. The latter has not been deployed or verified against an Atlassian site; missing live evidence causes an explicit blocked result. It does not enforce a real deployment pipeline or provide a working live approval service.

## Challenges and completed scope

A key challenge is not confusing absent or inaccessible evidence with a pass. The synthetic and mocked local regression suite includes access errors, incomplete snapshots, stale responses and repeated reads. On 2026-11-28, 28 local tests and three simulated smoke scenarios passed after the adversarial retest; see `docs/ADVERSARIAL_RETEST_20261128.md`. This does not prove actual Forge permissions, full source coverage or runtime behavior. No customer impact, audit compliance or advantage over native JSM and Marketplace products has been established. Pattern-based injection scanning is not comprehensive security.

## AI and provenance

ChatGPT/Codex assisted the design, source changes, documentation and tests. The local advisor is a simulation; no deployed Rovo or verified live LLM result should be claimed. Verify dependency licenses and accurate contributor attribution before publication.

## 90-second demo storyboard — synthetic local mode only

- 0–15 s: Explain the reviewer’s problem and show the local interface clearly marked simulated.
- 15–40 s: Open synthetic `CHG-402`, show a blocked result and one evidence anchor.
- 40–60 s: Show the dossier and checksum; explain that an unkeyed checksum is not a signature.
- 60–75 s: Show a synthetic clean example and state its outcome is limited to fixture inputs.
- 75–90 s: Explain that the Forge adapter is incomplete and has not been deployed; a real deployment cannot be inferred from this demo.

The storyboard is a recording plan, not proof of a recorded video or current platform behavior. Never call a synthetic example a live Jira incident or approval.

## Actual links and submission gates

- Public repository: **not confirmed**. Forge installation link: **not available or verified**. Public video: **not confirmed**. Add actual links only when they exist.
- Official rules: https://codegeist2026.devpost.com/rules . A demonstration video must be publicly visible on YouTube; it should be under five minutes and judges need not watch beyond five minutes. Materials must be in English or accompanied by an English translation. The local-only storyboard above is a review plan and cannot meet the Forge installation/integration requirement by itself. Check eligibility, registration, required Forge modules, installation access and current form fields.
- Before submission: real Forge registration/lint/deployment and independent judge install; validate `asUser` permissions, bridge and Rovo; implement and verify missing PR, approval, incident, dependency and ADR evidence sources; demonstrate meaningful value against native and Marketplace alternatives. Do not claim Codegeist compliance or award eligibility until verified.
