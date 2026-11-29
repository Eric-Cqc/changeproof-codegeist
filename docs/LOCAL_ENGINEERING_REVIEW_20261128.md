# Codegeist local engineering review — 2026-11-28

The official [rules](https://codegeist2026.devpost.com/rules) require an actual Forge application and an installation link that judges can use. This repository does not yet meet either proof requirement. The Forge manifest has a placeholder app ID; `forge lint`, registration, deployment, judge installation, Atlassian APIs, Rovo, and the Custom UI bridge have not been tested. `static/ui/app.js` fetches local `/api/*` endpoints; it is not wired to Forge bridge `invoke`. Forge's [resolver](https://developer.atlassian.com/platform/forge/runtime-reference/forge-resolver/) requires registered definitions and `getDefinitions`; the current `resolverHandler` is explicitly a local dispatcher, not a tested Forge resolver. Manifest text and tests are insufficient to claim an installable app.

## Repairs made

- Rovo action handlers receive a second Forge context argument according to the [action documentation](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-action/). The local injection parameter formerly treated any such object as a sandbox store and could throw. `localStore` now accepts only an object exposing the expected local store methods. The regression exercises five handlers with a context-shaped second argument locally; this is not a live Forge test.
- The live adapter does not fetch PRs, approvals, incidents, concurrent changes or meaningful ADR invariants. Empty arrays therefore do not prove absence. Any `LIVE_FORGE_CLOUD` snapshot now gets a non-waivable failed coverage check, cannot receive a ready verdict and has no numeric readiness score. The separate ADR, rollback and collision actions also report failed incomplete coverage. This is a conservative temporary guard, not a substitute for implementing and verifying the sources.
- Live waivers are explicitly rejected until authenticated identity, authorization and persistent storage are implemented. The local simulator remains unchanged.
- README and UI source comments now describe the Forge skeleton and unkeyed checksum honestly. SHA-256 here is not a digital signature or proof of data origin.

## Validation

`npm run verify`: 13 local automated tests passed, followed by three local synthetic smoke scenarios. The two new tests cover incomplete-live-snapshot blocking and second-argument context handling. They do not run `@forge/api` or a live Jira/Confluence site. The separate action coverage guards are not live integration tests.

Remaining P0: implement and authenticate Forge resolver/bridge, implement and verify source coverage and permissions, install app on a real eligible Forge test site, run `forge lint`, complete judge installation and reproduce claims. Existing Rovo/JSM and Marketplace competitors remain serious threats; no comparative blind test or customer validation has been performed. No registration, deployment, real account access, secret reads or external messages occurred in this review.

## Subsequent source-level Forge wiring

- Installed and locked official `@forge/api`, `@forge/resolver`, `@forge/bridge`, plus esbuild. Added `src/forgeEntry.js` using the official `makeResolver` function for read-only `evaluateChange` and `exportDossier`, and separate Rovo action exports. `manifest.yml` now points at these handlers and `static/forge-ui`, which uses bundled `@forge/bridge` `invoke`; the original local HTTP workbench remains separate.
- `src/forge-service.js` validates explicit issue keys and refuses to treat simulator output as live. Every partial live result remains blocked; there is no live waiver route. The prior local `src/index.js` now stays in local simulation regardless of whether the Forge SDK happens to be installed, preventing accidental switching.
- `npm run build:forge-ui` bundles the actual bridge. Local tests exercise the real `@forge/resolver` envelope with injected synthetic fetch data and reject invalid keys/simulation fallback. `npm run verify` passes 15 local tests and three synthetic smoke cases.
- This is **source-level integration**, not a claim the Forge runtime or Atlassian APIs were exercised. The mock is not a real platform or permission check. No `forge lint`, UI iframe session, live API response, `asUser` behavior, deployed Rovo agent, judge installation, or conformance has been verified. Complete live evidence integration remains absent; all live results intentionally block. The project remains ineligible for confident submission until verified in a real eligible Forge environment and other contest requirements are satisfied.
