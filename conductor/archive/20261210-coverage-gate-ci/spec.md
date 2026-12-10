# Enforce the 80% New-Code Coverage Gate in CI — Specification

> Requirements are stable. Once an `FR`, `NFR`, or `AC` ID is approved, do not
> renumber it. If a requirement is removed, mark it `Withdrawn` instead of
> deleting it.

## Overview

This track makes the already-configured 80% new-code coverage gate real: it
computes diff-coverage (the share of executable lines changed relative to the
base branch that tests cover) from Bun coverage data, fails a required CI
check on every PR to `main` when the result is below 80%, and applies the same
gate locally through `verify_phase`, which runs the unit suite once with
`--coverage` rather than as a separate pass.

## Problem / Motivation

`conductor/workflow.md` already states the gate twice — the Verification
Strategy pass criteria ("The coverage gate (80%) is met for new logic-bearing
code") and the Quality Gates checklist — but nothing enforces it: CI runs plain
`bun test` without `--coverage` (`.github/workflows/ci.yml`), and
`commands.verify_phase` is `typecheck && lint && bun test`. The gate exists on
paper only, so uncovered new logic can merge while the docs claim otherwise.
If unsolved, coverage regresses silently and the stated quality bar remains
decorative.

## Goals & Success Metrics

- **Goal:** Every PR to `main` is gated on at least 80% coverage of its changed
  executable lines, in CI and locally via `verify_phase`.
- **Metric:** A fixture change below threshold fails both the local gate and
  the CI check; a fixture at or above threshold passes; after landing, no PR
  merges below the gate.

## Scope

### In Scope

- Diff-coverage computation: changed executable lines vs the base branch,
  joined with Bun coverage data, reported per file and overall.
- CI wiring: a coverage-gate job on pull requests to `main`, running in the
  existing secret-free placeholder-env stance, failing the check below gate.
- Local wiring: `verify_phase` runs the unit suite once with `--coverage` and
  applies the same gate.
- Workflow documentation sync (`conductor/workflow.md` commands and
  verification text) so the enforced behavior matches the written rules.

### Out of Scope

- Raising overall (whole-suite) coverage to 80%; legacy uncovered code is not
  this track's problem.
- E2E (Playwright) coverage instrumentation.
- Coverage dashboards, badges, or published reports.
- Changing the 80% threshold or the new-code scope chosen in `workflow.md`.
- GitHub branch-protection settings (external configuration; see Assumption
  A2).

## Functional Requirements

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-1 | The gate computes coverage of executable lines added or changed relative to the base branch from Bun coverage data, and reports per-file and overall diff-coverage percentages. | must |
| FR-2 | CI runs the gate on every pull request to `main` as a required check; diff-coverage below 80%, or a tooling/parsing failure, fails the check and blocks merge. | must |
| FR-3 | `verify_phase` runs the unit suite once with `--coverage` and applies the same diff gate locally, so failures surface before CI. | must |
| FR-4 | Gate output includes a PR-visible summary (per-file changed/covered line counts and percentages) in the CI step summary. | should |

## Non-Functional Requirements

| ID | Requirement |
| --- | --- |
| NFR-1 | Secret-free: the gate runs under the existing CI placeholder-environment stance; it introduces no new secrets or external services. |
| NFR-2 | Performance: enforcement reuses a single coverage-enabled test pass; neither CI nor `verify_phase` runs the unit suite twice. |
| NFR-3 | Reliability: malformed coverage data, an unavailable base ref, or an unparsable diff fails closed with an actionable message — the gate never silently passes on error. |

## Acceptance Criteria

| ID | Criterion | Verifies |
| --- | --- | --- |
| AC-1 | Unit tests for the diff computation prove: below-threshold change fails, at-or-above-threshold passes, docs-only (no executable changed lines) passes vacuously, deletions-only change passes, and renamed files are handled. | FR-1 |
| AC-2 | `.github/workflows/ci.yml` runs `bun test --coverage` plus the gate script on pull requests to `main` as a distinct required check; a below-gate fixture change fails it. | FR-2 |
| AC-3 | `commands.verify_phase` in `conductor/workflow.md` runs the unit suite once with `--coverage` and applies the gate; both pass and fail exit paths are demonstrated locally and recorded as evidence. | FR-3 |
| AC-4 | Missing or malformed coverage data fails the gate with a clear error (fail closed, per NFR-3), and the gate summary lists per-file changed/covered counts. | FR-4, NFR-3 |

## Edge Cases

- Docs-only or otherwise non-executable changes: zero changed executable lines
  passes vacuously (AC-1).
- Deletions-only changes: no added lines to cover; passes (AC-1).
- Renamed files: line mapping follows the rename rather than treating the file
  as entirely new.
- Generated files (`src/payload-types.ts`, `src/migrations/**`) are excluded
  from the denominator per Assumption A3.
- Base ref unavailable (e.g. shallow fetch) or coverage output unparsable:
  fail closed with an actionable message (NFR-3, AC-4).

## Dependencies

- **Tracks:** none (promoted from roadmap RM-001, `depends_on: —`).
- **External:** GitHub Actions runners (existing); Bun 1.4.3 coverage
  reporters (probed in P1.T1.1); GitHub branch protection listing the new check
  as required (Assumption A2).

## Open Questions & Assumptions

- **Assumption A1:** The user's "one unit test with coverage" answer means
  `verify_phase` runs the unit suite once as `bun test --coverage` (a single
  pass producing both test results and coverage data) and then applies the
  diff gate — not a separate coverage-only pass.
- **Assumption A2:** Merge-blocking additionally requires the new CI check to
  be added to GitHub branch protection's required checks for `main`. That is
  external configuration outside the repo; this track wires and documents the
  check but does not change branch-protection settings.
- **Assumption A3:** Generated files are excluded from the changed-line
  denominator: `src/payload-types.ts` and `src/migrations/**`.
- **Assumption A4:** Any failure to produce or parse coverage data fails the
  gate closed (NFR-3) rather than downgrading to a warning.

## References

- Roadmap item RM-001, `conductor/roadmap.md`.
- `conductor/workflow.md` — Workflow Config (`coverage.gate: 80`,
  `coverage.scope: "new-code"`), Verification Strategy pass criteria, and
  Quality Gates.
- `.github/workflows/ci.yml` — current CI test step (no coverage enforcement).
