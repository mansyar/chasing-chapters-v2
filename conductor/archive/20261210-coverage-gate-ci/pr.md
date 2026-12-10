## Summary

PRs to `main` are now gated on at least 80% diff-coverage of changed executable
lines. A new `src/scripts/coverage-gate.ts` joins the `git diff` against the base
ref with Bun's lcov coverage report, a distinct `Coverage Gate` CI job runs it on
every pull request, and local phase verification runs the same single coverage
pass plus the gate. The gate fails closed on missing or malformed coverage data
or an unavailable base ref.

## Track

- **ID:** `20261210-coverage-gate-ci`
- **Type:** `chore`
- **Spec:** [`conductor/archive/20261210-coverage-gate-ci/spec.md`](conductor/archive/20261210-coverage-gate-ci/spec.md)
- **Plan:** [`conductor/archive/20261210-coverage-gate-ci/plan.md`](conductor/archive/20261210-coverage-gate-ci/plan.md)
- **Review:** [`conductor/archive/20261210-coverage-gate-ci/review.md`](conductor/archive/20261210-coverage-gate-ci/review.md)

## What happened

| Phase | Goal | Result | Checkpoint | Notes |
| --- | --- | --- | --- | --- |
| 1: Coverage Gate Script, CI Enforcement, Local Verification | Gate PRs on ≥80% diff-coverage in CI and locally | verified | `243be21` | lcov chosen as the machine-readable format; CLI refactored to a testable `runGate` so the gate passes on its own PR (97.9% self-coverage) |

## Requirements

- [x] `FR-1` — Diff-coverage computed from the base-ref diff joined with coverage data, generated files excluded (test: `src/scripts/__tests__/coverage-gate.test.ts`)
- [x] `FR-2` — Distinct required CI check on PRs to `main` (test: `.github/workflows/ci.yml`)
- [x] `FR-3` — Local `verify_phase` runs one coverage pass plus the gate (test: `conductor/workflow.md`)
- [x] `FR-4` — Step summary publishes per-file changed/covered counts and overall percentage (test: `src/scripts/__tests__/coverage-gate.test.ts`)
- [x] `NFR-1` — Secret-free placeholder env, identical stance to the existing `ci` job
- [x] `NFR-2` — Single `bun test --coverage` pass feeds the gate, locally and in CI
- [x] `NFR-3` — Fail closed (non-zero, actionable stderr) on missing/malformed coverage or unavailable base ref
- [x] `AC-1` — Below-threshold fails; at/above 80% passes
- [x] `AC-2` — CI publishes per-file summary; failures name below-gate files
- [x] `AC-3` — Both exit paths demonstrated locally via fixtures
- [x] `AC-4` — Docs-only/deletions-only vacuous pass, renames followed, missing coverage fails closed

## Verification

| Layer | Command | Result | Evidence |
| --- | --- | --- | --- |
| unit | `bun test --coverage --coverage-reporter=lcov` | exit 0 — 1007 pass / 0 fail; `coverage-gate.ts` 97.85% lines | `conductor/archive/20261210-coverage-gate-ci/verification/integrated.md` |
| self-gate | `bun run src/scripts/coverage-gate.ts --base 6efcf637…` | PASS 419 changed / 410 covered / 97.9%, exit 0 | phase-1 evidence |
| lint | `bun run lint` | pass (301 files) | |
| typecheck | `bun run typecheck` | pass (301 files) | |
| build | `bun run build` | pass | |
| Bun 1.4.3 probe | Docker `oven/bun:1.4.3` lcov run + gate parse | exit 0 — lcov present under the CI pin | `review.md` F1 |

## Review

- **Verdict:** `PASS WITH FINDINGS`
- **Rounds:** 1
- **Fixed:** 4 findings (F1 Bun 1.4.3 lcov risk resolved by Docker probe; F2 absent-from-coverage files counted uncovered; F3 merge-base diffing; F4 empty flag values rejected)
- **Accepted/deferred:** 0 (see `review.md`)

## Deviations and risks

- Bun has no JSON coverage reporter; lcov is the machine-readable format. Initially probed on local Bun 1.4.5, then verified against the CI-pinned 1.4.3 with a Docker probe (F1) — `coverage/lcov.info` is produced and parsed correctly.
- Making `Coverage Gate` a *required* check is GitHub branch-protection configuration and is external to this repo (Assumption A2); the workflow job is distinct and named `Coverage Gate`.
- `package.json` change is additive only (`coverage:gate` script); `bun.lock` unchanged.

## Follow-ups

- none

## Rollback

```bash
# Merge commit
git revert --no-edit -m 1 <merge-commit>

# Squash commit
git revert --no-edit <squash-commit>
```

No migrations, feature flags, or data changes — reverting the merge fully removes the gate job, script, and `verify_phase` sync.
