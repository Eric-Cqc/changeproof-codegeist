# Local reliability acceptance — 2026-11-28

This is a local, synthetic contract review. No registration, deployment, login, secret read, external messages, real Jira/Confluence calls, Forge site execution, or purchase took place. This document supersedes older local test counts and any earlier description that no resolver/bridge wiring exists.

## Findings and repairs

- Previously a live readiness report was globally blocked but individual checks could say PASS despite unfetched PRs, incident history and other evidence. Each individual live check now fails closed with a `LIVE_COVERAGE_INCOMPLETE` explanation and is non-waivable. This is a conservative “cannot establish pass,” not a determination the actual control failed. The global verdict is blocked and has no numerical score.
- The adapter formerly silently replaced failed Jira remote-link requests or non-403 Confluence failures with empty evidence; it now propagates these errors. Confluence 401/403 remains explicitly inaccessible evidence. Issue failures propagate. Invalid payloads and simulator snapshots cannot masquerade as verified live data.
- Missing status, service tier, assignee, and change window no longer become invented Open, Tier-2, reporter-as-owner or created/updated-as-window values. The snapshot uses unknown/unassigned and null dates.
- The UI prevents a slower earlier request from overwriting a more recent request. Each repeated evaluation independently fetches its snapshot; there is no live create/waiver route. This is not a concurrency guarantee for future write APIs; they do not exist in the live resolver.

## Verification

`npm run build:forge-ui` succeeded; `npm run verify` passed **22** local automated tests and three synthetic smoke examples. Tests use fabricated data, a fake API dependency, a real resolver envelope, and a fake DOM for response ordering. They cover missing fields/evidence, 403 and 500, denied Confluence, no waiver route, repeated snapshot reads and late responses. They are not real permission, Rovo, bridge iframe or platform tests.

## Remaining blockers for submission

The manifest still has a placeholder application ID. No `forge lint`, eligible Forge registration, deploy/install, Jira/Confluence permission test, Rovo action execution, actual bridge iframe or judge installation link has been verified. Live source collection remains incomplete for PR diffs and approvals, incident and dependency data, and structured ADR invariants. Claims about installation, live functionality, competitor differentiation, user impact, or submission eligibility remain unverified. The checksum in a dossier is not a signature. Re-check the contest rules, deadlines, eligible entry, demonstration material and requirements in the official portal before asserting readiness. Relevant prior review: [local engineering review](LOCAL_ENGINEERING_REVIEW_20261128.md).
