# Local waiver scope and time review — 2026-11-28

NOT READY / NOT SUBMITTED. A local counterexample showed that a synthetic waiver could be treated as active with an invalid evaluation timestamp or a creation time in the future. Another source review showed the check only compared a PR head when a binding happened to be present: newly added or unbound PRs could be missed.

The simulator now rejects invalid or unordered evaluation/creation/expiry times and requires a matching current head binding for every PR in the current scope; removed PR bindings also invalidate the waiver. The local action constructs these bindings before validation. This does not authenticate a reviewer, prove authorization, establish a trusted clock, provide live waiver storage, or enforce deployment. Direct simulator store calls must supply their synthetic bindings. Live waiver submission remains unavailable.

`npm run verify` passed 30 local tests and 3 synthetic smoke scenarios after the change. No Forge site, real identity or actual platform permissions were tested. Unverified coverage, live installation, and the public demo video remain submission blockers. The older `JUDGE_DEMO_SCRIPT.md` contains aspirations, not evidence; use `submission/REVIEW_DRAFT_EN_20261128.md` as the current conservative draft.
