# Review — 20261210-coverage-gate-ci

- Track: Enforce the 80% New-Code Coverage Gate in CI
- Reviewer: `conductor-reviewer` subagent (`ses_da2364f8effeZoeUrrTJxIVf8Y`), round 1
- Diff reviewed: `6efcf637c2b3d109da3be94f462a2cef83d839ad..cab5831`
- Verdict: **PASS WITH FINDINGS** (no Critical/High findings)
- Date: 2026-12-10

## Summary

The diff-coverage gate, distinct CI job, and local `verify_phase` implement the
spec with all configured checks passing, subject to the findings below.

## Requirements coverage

| ID | Implemented by | Verified by | Status |
| --- | --- | --- | --- |
| FR-1 | P1.T1.2, P1.T1.3 | `src/scripts/__tests__/coverage-gate.test.ts`, phase-1 evidence | partial (F2) |
| FR-2 | P1.T2.1, P1.T2.2 | `.github/workflows/ci.yml`, phase-1 evidence | partial (F1 — resolved by probe below) |
| FR-3 | P1.T3.1, P1.T3.2 | `conductor/workflow.md`, phase-1 evidence | partial (F3) |
| FR-4 | P1.T2.2 | `src/scripts/__tests__/coverage-gate.test.ts` | covered |
| NFR-1 | P1.T2.1 | `.github/workflows/ci.yml` | covered |
| NFR-2 | P1.T2.1, P1.T3.1 | `.github/workflows/ci.yml`, `conductor/workflow.md` | covered |
| NFR-3 | P1.T1.2, P1.T1.3 | `src/scripts/__tests__/coverage-gate.test.ts` | partial (F4) |
| AC-1 | P1.T1.3 | `src/scripts/__tests__/coverage-gate.test.ts` | covered |
| AC-2 | P1.T2.1, P1.T2.2 | `.github/workflows/ci.yml`, phase-1 evidence | partial (F1 — resolved) |
| AC-3 | P1.T3.1, P1.T3.2 | `conductor/workflow.md`, phase-1 evidence | covered |
| AC-4 | P1.T1.3, P1.T2.2 | `src/scripts/__tests__/coverage-gate.test.ts` | covered |

## Checks (reviewer-confirmed, primary-run)

| Command | Result | Summary |
| --- | --- | --- |
| `bun run lint` | pass | 301 files, exit 0 |
| `bun run typecheck` | pass | 284 files, exit 0 |
| `bun run build` | pass | exit 0 |
| `bun test --coverage --coverage-reporter=lcov` | pass | 1001 pass / 0 fail; `coverage-gate.ts` 95.97% lines |
| `bun run src/scripts/coverage-gate.ts --base 6efcf637…` | pass | Self-gate PASS 96.0%, exit 0 |
| Bun 1.4.3 lcov probe | pass (primary, post-review) | See F1 |

## Findings and dispositions

### F1 (Medium, FR-2) — Bun 1.4.3 lcov unverified — RESOLVED by primary probe

`.github/workflows/ci.yml:128-142` pins Bun 1.4.3 but the lcov probe ran only on
local 1.4.5. Primary probed `oven/bun:1.4.3` via Docker (2026-12-10):
`bun test --coverage --coverage-reporter=lcov` on a scratch module produced
`coverage/lcov.info` with `SF:`/`DA:`/`end_of_record` records, and the gate
script run against that exact file exited 0 (2 changed / 2 covered / 100.0%).
Probe artifacts: `.conductor/evidence/bun143/`. No CI pin change needed.

### F2 (Medium, FR-1) — absent-from-coverage source files pass vacuously — FIXED (round 1, `e15923f`)

`src/scripts/coverage-gate.ts:311-332`: a changed file with no coverage entry
contributes 0 changed executable lines and passes vacuously. New logic-bearing
code never loaded by the suite would silently merge uncovered. Fix: for
`.ts/.tsx/.js/.jsx` files under logic-bearing paths (`src/lib`, `src/hooks`,
`src/app/actions`, `src/collections`, non-test `src/scripts`) not excluded by
A3 and not test files, count added lines as changed and uncovered when no
coverage entry exists; docs/test files stay vacuous. Also require
`end_of_record` termination so truncated lcov fails closed.

### F3 (Medium, FR-3) — two-dot diff vs moving `main` — FIXED (round 1, `e15923f`)

`src/scripts/coverage-gate.ts:510-514`: `readDiffText` diffs the working tree
against the ref tip (two-dot) while `verify_phase` supplies moving `main`, so
an advanced `main` pollutes the local gate. Fix: resolve
`git merge-base <base> HEAD` (fail closed if none) and diff against that
commit; CI behavior unchanged (merge-base of base sha and merge commit is the
base sha). Leave `--diff-file` mode untouched.

### F4 (Low, NFR-3) — empty `--threshold=` parses as 0 — FIXED (round 1, `e15923f`)

`src/scripts/coverage-gate.ts:444-467`: `Number("")` is 0, accepted as a valid
threshold, so malformed CLI input fails open. Fix: reject empty resolved flag
values in `parseArgs` for every flag.

## Verdict record

- Round 1: PASS WITH FINDINGS. F1 resolved by probe; F2–F4 fixed in review-fix
  round 1 (see fix commits). No finding accepted without a fix or probe evidence.
- Review-fix round 1 (primary-verified): F2 logic-bearing absent files count as
  uncovered + truncated-lcov fail-closed; F3 merge-base diffing (temp-git-repo
  test); F4 empty flag values rejected. 52 gate tests; `coverage-gate.ts`
  97.85% lines; self-gate PASS 419/410 (97.9%); exact chain exit 0
  (1007 pass / 0 fail, local Docker Postgres env).

## Post-archive CI deviation (tower-directed rework)

PR #46 CI failed deterministically (attempts 1-2, run 48459323239) at the test
step in both jobs: `ReadingLists collection read access > leaves drafts
enabled and the write rules unchanged` expected `versions` to equal
`{ drafts: true }` but received Payload's normalized
`{ drafts: { autosave: false, localizeStatus: false, ... } }`.
Root cause (CI logs): `publish-reliability.test.ts` runs before
`ReadingLists.test.ts` in CI file order; its `getPayload` sanitizes the shared
`ReadingLists` config in place. The test file is untouched by this PR and
passes locally (Windows file order runs it first). `ci.yml` is
pull-request-only, so no `main` CI comparison exists.

Deviation fix (test-only, no product change): the assertion now checks the
semantics — drafts is truthy — instead of the pre-sanitization literal shape
(sanitization also adds a `maxPerDoc` default key, seen on the first fix
attempt in CI run 48465488039). Verified locally both ways (preload
simulating sanitization incl. `maxPerDoc`: 7/7 pass; normal: 7/7 pass);
full suite 1007 pass / 0 fail; typecheck and lint exit 0.
