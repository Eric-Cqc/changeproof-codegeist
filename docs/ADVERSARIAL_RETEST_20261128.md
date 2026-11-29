# Adversarial evidence retest — 2026-11-28

NOT READY. All tests here are local synthetic snapshots or injected fake HTTP responses. No real Forge site, installation, permission, remote document or platform behavior was tested. This note supersedes earlier test counts.

| Counterexample | Observed local behavior / limitation |
|---|---|
| Approval predates change | Synthetic post-approval commit is blocked. A new counterexample with neither commit binding nor review timestamp initially returned `READY_TO_SHIP`; regression reproduced the failure, then the rule was fixed to require a matching current commit or valid ordered timestamps. This is still a limited proxy, not proof of an authenticated human approval. |
| Evidence 403 | Fake Jira access error is propagated; fake Confluence 403 becomes access-denied evidence and blocks; actual permissions, installation scopes and Forge environment remain untested. |
| Stale evidence / version mismatch | Explicit synthetic runbook freshness and schema-version mismatches block. Automatic inference of valid evidence version, artifact revisions and coverage is not implemented. |
| Expanded scope | Explicit synthetic touched-service expansion and a later commit are blocked. Unreported services/files cannot be detected. |
| Title with TBD / irrelevant content | A code macro containing `TBD verify` previously could become a true executable-steps flag, and page edit time could be misrepresented as verification time. The partial live adapter now marks both steps/probe and verification time unknown; live evaluation remains blocked. It does not semantically understand arbitrary prose or determine document relevance. Synthetic evaluator flags are supplied as fixtures, not proof of the actual document. |
| Image-only or unreadable images | No OCR, image interpretation or image provenance validation implemented; cannot assess such evidence. It must not be treated as verified. |
| API 429 | Fake Jira remote-links 429 propagates as an error; no retry/backoff, real quotas, production errors, or runtime behavior verified. |
| Installation and consent | Not registered, installed, deployed, or authorized in Forge; access scopes and judge installation link remain unverified. |

`npm run build:forge-ui` completed, then `npm run verify` passed 28 local automated tests and three synthetic smoke examples. One approval test was seen failing before the fix. These checks do not establish production readiness, identify arbitrary document meaning, show an actual approval was performed, or prove a competitive advantage. Existing local `READY_TO_SHIP` labels describe fabricated fixture inputs only, not a live system decision.
