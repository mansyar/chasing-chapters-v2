# Adopt automated axe accessibility checks in E2E — Implementation Plan

> **Branch:** `chore/20261210-axe-accessibility-e2e`
> **Base:** `main` @ `053b59bb780ac59440feb66361adc75a25e948c1`
>
> Phase states are `pending`, `in_progress`, `verified`, `failed`, or `blocked`.
> Only the primary agent writes this file. Phase subagents report results and the
> primary records them.

## Phase 1: Axe Helper, Public-Route Scans, and First-Run Fixes

- **Goal:** Automated axe scans (wcag2a + wcag2aa) run over every public page in both locales in E2E, fail CI on any violation, and pass green after first-run fixes.
- **Depends on:** none
- **Covers:** FR-1, FR-2, FR-3, FR-4, AC-1, AC-2, AC-3, AC-4
- **Touches:** `package.json`, `bun.lock`, `e2e/` (helper + accessibility specs), and any template/component fixes the first run surfaces
- **Verification:** `bun run typecheck && bun run lint && bun test`, plus the targeted accessibility spec run recorded in evidence
- **Status:** pending

- [x] **P1.T1: Install axe and build the shared helper** — covers: FR-1
  - [x] **P1.T1.1: Add `@axe-core/playwright`** — devDependency via the repo's package manager (lockfile updated)
  - [x] **P1.T1.2: Shared scan helper** — builds the axe run with tags `[wcag2a, wcag2aa]`, waits for page readiness, and formats violations (rule id, impact, targets) for readable failures (AC-1)
- [x] **P1.T2: Accessibility specs for all public routes and locales** — covers: FR-2, FR-3
  - [x] **P1.T2.1: Scan specs** — home, reviews index, review detail, reading lists, about in both `en` and `id`, reusing existing seed/fixture patterns; zero-violations assertion per page (AC-2)
- [x] **P1.T3: Run, fix first-run violations, and prove the assertion bites** — covers: FR-4
  - [x] **P1.T3.1: Fix surfaced violations** — in this repo's templates/components; any exclusion is narrow, targeted, and documented with a reason (expected none)
  - [x] **P1.T3.2: Evidence** — targeted accessibility run passes on the fixed site; assertion proven to fail against a deliberate-violation scratch page (evidence recorded, scratch spec not committed); full notes in `verification/phase-1.md` (AC-3, AC-4)

<!--
The primary appends after acceptance:
**Result:** verified
**Checkpoint:** <short-sha>
**Evidence:** conductor/tracks/20261210-axe-accessibility-e2e/verification/phase-1.md
-->
