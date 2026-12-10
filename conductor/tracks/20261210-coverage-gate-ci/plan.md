# Enforce the 80% New-Code Coverage Gate in CI — Implementation Plan

> **Branch:** `chore/20261210-coverage-gate-ci`
> **Base:** `main` @ `6efcf637c2b3d109da3be94f462a2cef83d839ad`
>
> Phase states are `pending`, `in_progress`, `verified`, `failed`, or `blocked`.
> Only the primary agent writes this file. Phase subagents report results and the
> primary records them.

## Phase 1: Coverage Gate Script, CI Enforcement, Local Verification

- **Goal:** Pull requests to `main` are gated on at least 80% diff-coverage of
  changed executable lines — as a required, blocking CI check and locally via
  `verify_phase`'s single coverage pass.
- **Depends on:** none
- **Covers:** FR-1, FR-2, FR-3, FR-4, AC-1, AC-2, AC-3, AC-4
- **Touches:** `src/scripts/coverage-gate.ts`, `src/scripts/__tests__/coverage-gate.test.ts`, `.github/workflows/ci.yml`, `conductor/workflow.md`, `package.json`
- **Verification:** `bun run typecheck && bun run lint && bun test --coverage`
- **Status:** pending

- [ ] **P1.T1: Build the diff-coverage computation** — covers: FR-1
  - [ ] **P1.T1.1: Probe Bun coverage reporters** — pick a machine-readable format (lcov/json) from the pinned Bun 1.4.3, with a text-table parse fallback recorded if needed
  - [ ] **P1.T1.2: Implement changed-line extraction and coverage join** — unified diff vs base ref (renames followed), generated-file exclusions per Assumption A3, per-file and overall percentages, fail-closed errors per NFR-3
  - [ ] **P1.T1.3: Unit-test the computation** — below/above threshold, vacuous docs-only pass, deletions-only pass, rename handling, missing coverage data fails closed (AC-1, AC-4)
- [ ] **P1.T2: Wire the required CI gate** — covers: FR-2, FR-4
  - [ ] **P1.T2.1: Add the coverage job to ci.yml** — PRs to `main`: `bun test --coverage` then the gate script against the base ref, under the existing placeholder-env stance (NFR-1, NFR-2)
  - [ ] **P1.T2.2: Publish the step summary** — per-file changed/covered counts and overall percentage; actionable failure message naming the files below gate (AC-2, AC-4)
- [ ] **P1.T3: Enforce locally via verify_phase** — covers: FR-3
  - [ ] **P1.T3.1: Update verify_phase and workflow docs** — `commands.verify_phase` becomes a single `bun test --coverage` pass plus the gate; sync the Before Committing snippet and Verification Strategy wording in `conductor/workflow.md`
  - [ ] **P1.T3.2: Demonstrate both exit paths locally** — passing fixture and below-threshold fixture against the local gate, recorded as phase evidence (AC-3)

<!--
The primary appends after acceptance:
**Result:** verified
**Checkpoint:** <short-sha>
**Evidence:** conductor/tracks/20261210-coverage-gate-ci/verification/phase-1.md
-->
