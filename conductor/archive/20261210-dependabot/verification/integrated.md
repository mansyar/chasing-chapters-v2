# Integrated Verification — Track 20261210-dependabot

Date: 2026-12-10.

## Reused layers

The final (only) phase's primary verification already passed on the exact same
code tree: `git diff f6d058e..HEAD -- . ':!conductor'` is empty (only conductor
state commits since the phase checkpoint). Layers reused from
`verification/phase-1.md` ## Primary verification (checkpoint `f6d058e`),
re-run by the primary with CI placeholder env (`.github/workflows/ci.yml`):

| Command | Exit | Result |
|---|---|---|
| `bun run typecheck` | 0 | No errors in 293 files |
| `bun run lint` | 0 | 311 files clean |
| `bun test` | 0 | 1139 pass, 0 fail |
| `bun test --coverage --coverage-reporter=lcov` | 0 | 1139 pass, 0 fail |
| `bun run src/scripts/coverage-gate.ts --base main` | 0 | PASS vacuous — 0 changed executable lines (config-only change) |

## Remaining layers

- `bun run build`: local exit 1, environmental (CI placeholder env, npm
  advisories endpoint tail; no `advisories` reference in `src/`/`scripts/`; the
  diff touches no build input). The authoritative gate is the CI Build step on
  the PR (`.github/workflows/ci.yml:81`); recorded here, not waived.
- E2E: not required — no user-facing flow touched (workflow Verification
  Strategy).

## Summary

PASS (build gate deferred to PR CI as documented above). Review verdict: PASS
(see `review.md`).
