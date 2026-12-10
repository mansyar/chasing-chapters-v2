# Add Dependabot for npm, GitHub Actions, and Docker updates — Implementation Plan

> **Branch:** `chore/20261210-dependabot`
> **Base:** `main` @ `2943a3dba6d1dda3819572b032c38026c52af297`
>
> Phase states are `pending`, `in_progress`, `verified`, `failed`, or `blocked`.
> Only the primary agent writes this file. Phase subagents report results and the
> primary records them.

## Phase 1: Dependabot Configuration for npm, Actions, and Docker

- **Goal:** Weekly grouped Dependabot PRs maintain npm dependencies, GitHub Actions, and Docker base images; humans merge them when CI is green.
- **Depends on:** none
- **Covers:** FR-1, FR-2, FR-3, FR-4, FR-5, AC-1, AC-2, AC-3, AC-4
- **Touches:** `.github/dependabot.yml`
- **Verification:** `bun run typecheck && bun run lint && bun test` (config-only change; coverage gate vacuous)
- **Status:** verified

- [x] **P1.T1: Write `.github/dependabot.yml`** — covers: FR-1, FR-2, FR-3, FR-4
  - [x] **P1.T1.1: Three weekly ecosystems** — `npm` (directory `/`), `github-actions` (directory `/`), and `docker` (directory `/`, covering `Dockerfile`, `Dockerfile.dev`, `Dockerfile.node`); schedule `weekly` on Monday; `open-pull-requests-limit: 10` per ecosystem
  - [x] **P1.T1.2: Group minor/patch, isolate majors** — per-ecosystem `groups` matching only minor/patch updates, so major bumps arrive as individual PRs
- [x] **P1.T2: Validate config and prove no auto-merge** — covers: FR-5, AC-3
  - [x] **P1.T2.1: Validation evidence** — YAML parses with schema-correct keys for all three ecosystems (AC-1, AC-2); repository search confirms no workflow/config auto-merges Dependabot PRs (AC-3); evidence recorded in `verification/phase-1.md`

**Result:** verified
**Checkpoint:** f6d058e
**Evidence:** conductor/tracks/20261210-dependabot/verification/phase-1.md

<!--
The primary appends after acceptance:
**Result:** verified
**Checkpoint:** <short-sha>
**Evidence:** conductor/tracks/20261210-dependabot/verification/phase-1.md
-->
