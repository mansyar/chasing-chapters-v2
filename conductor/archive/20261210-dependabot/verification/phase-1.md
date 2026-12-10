# Phase 1 Verification — Dependabot Configuration for npm, Actions, and Docker

- **Track:** 20261210-dependabot — Add Dependabot for npm, GitHub Actions, and Docker updates
- **Phase:** 1 — Dependabot Configuration for npm, Actions, and Docker
- **Date:** 2026-12-10
- **Branch:** chore/20261210-dependabot
- **Base commit:** 6ddb4d1099a058aaef32c1b704a9a8245cef20ad
- **Head commit:** cafafd1d20f7bf5c28ad183166d4f3a841649a4f (task commit for `.github/dependabot.yml`; this evidence file is committed on top of it)
- **Result:** failed

The phase deliverable (`.github/dependabot.yml`, exactly the pinned design) is
written and validated, and AC-1/AC-2/AC-3 pass. The phase is nevertheless
reported **failed** because the mandated verification command
(`bun run typecheck && bun run lint && bun test`) exits 1 in this worktree for
two pre-existing/environmental reasons unrelated to this change (see
Deviations/Notes): a Biome formatting failure in the conductor-owned
`metadata.json` (present verbatim at the base commit; the brief forbids the
subagent from editing it), and unit tests that need CI-style placeholder env
vars plus a migrated Postgres schema, which this fresh worktree does not have.
Per the brief ("If it still fails, report failed; do not claim success"), no
success is claimed.

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| config | `bun -e "<Bun.YAML.parse assertions on .github/dependabot.yml>"` | 0 | YAML parses; `version: 2`; exactly 3 `updates` entries (`npm`, `github-actions`, `docker`); each has `directory: "/"`, weekly Monday schedule, `open-pull-requests-limit: 10`, and a `minor-and-patch` group with `patterns: ["*"]` and `update-types: ["minor", "patch"]`. All 21 assertions passed (`ALL ASSERTIONS PASSED`). |
| static (setup) | `bun install` | 0 | Fresh worktree had no `node_modules` (first typecheck run failed with `TS2688: Cannot find type definition file for 'bun'`); 700 packages installed. No tracked file changed (`git status` clean apart from the new config). |
| static+unit (phase verification, attempt 1) | `bun run typecheck && bun run lint && bun test` | 1 | Failed before install: typecheck error `TS2688` (missing `bun` types). |
| static+unit (phase verification, attempt 2) | `bun run typecheck && bun run lint && bun test` | 1 | Typecheck passed (`No type errors in 293 files`). Lint failed: Biome formatter would rewrite `conductor/tracks/20261210-dependabot/metadata.json` (spaces → tabs); 311 files checked, 1 error, and that error is not in any file this phase touched. Because of `&&`, `bun test` was not reached in the chained run. |
| unit (supplementary, no env) | `bun test` | 1 | 815 pass, 3 skip, 47 fail, 17 errors — every failure is `Missing or invalid environment variables` from `src/lib/env.ts` validation at import (worktree has no `.env`). |
| unit (supplementary, CI placeholder env) | `bun test` with the placeholder env block from `.github/workflows/ci.yml` lines 22–31 (`DATABASE_URI`, `PAYLOAD_SECRET`, `R2_*`) set in the shell | 1 | 1138 pass, 2 fail, 4262 expect() calls. Both failures are in `src/lib/__tests__/publish-reliability.test.ts`, which needs a migrated Postgres schema (`column "isbn" of relation "reviews" does not exist` against the stale local database at `localhost:5432`); CI runs `bun run payload migrate` before tests, this worktree did not. |

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| AC-1 | `.github/dependabot.yml` exists, parses as valid YAML with schema-correct keys, defines `npm`, `github-actions`, and `docker` on a weekly schedule | Bun YAML parse + assertions (command table row 1): `version: 2`, 3 ecosystems, each `directory: "/"`, `interval: "weekly"`, `day: "monday"`, `open-pull-requests-limit: 10` | pass |
| AC-2 | Minor/patch grouped per ecosystem; majors remain individual PRs | Same assertions: each ecosystem has group `minor-and-patch` with `patterns: ["*"]` and `update-types: ["minor", "patch"]` only (majors excluded from the group) | pass |
| AC-3 | No mechanism auto-merges Dependabot PRs | Searches below; zero workflow/config mechanisms found | pass |
| AC-4 | `bun run typecheck && bun run lint && bun test` passes | Command exits 1 (lint formatting failure in pre-existing conductor `metadata.json`; test step not reached in chain). Supplementary `bun test` with CI env: 1138 pass / 2 fail (publish-reliability needs migrated DB schema, unrelated to this config-only change) | fail |

### No-auto-merge searches (AC-3)

Native grep searches, all run in the foreground:

- `dependabot` in `.github/workflows/` — no matches.
- `auto-merge|automerge` in `.github/` — no matches.
- `gh pr merge` in `.github/` — no matches.
- `merge` in `.github/workflows/` — 4 matches, all comments in
  `.github/workflows/deploy.yml` (lines 19, 30, 41, 81: prose about
  merge-triggered deploys / race avoidance). No merge action, no
  `pull_request` merge step, no auto-merge mechanism.
- `dependabot` (case-insensitive) in `.github/` — no matches (the new
  `dependabot.yml` content itself contains no auto-merge setting; the word
  does not appear in it).
- `auto-merge|automerge|gh pr merge` (case-insensitive) repo-wide — only
  conductor spec/plan prose for this track (`spec.md`, `plan.md`); no
  workflow or configuration mechanism anywhere.

## Evidence paths

- `.github/dependabot.yml` (the deliverable, byte-for-byte the brief's pinned design)
- `conductor/tracks/20261210-dependabot/verification/phase-1.md` (this file)

## Deviations

- None to files. The subagent did not edit `metadata.json` (brief-forbidden
  conductor state) even though its formatting is what fails lint; verified
  pre-existing by inspecting the base commit (`git show
  HEAD:conductor/tracks/20261210-dependabot/metadata.json` at base
  `6ddb4d1…` uses two-space indent, while archived tracks' `metadata.json`
  files use tabs as Biome requires).

## Notes

- `.github/dependabot.yml` matches the brief's pinned design exactly: no
  labels, reviewers, prefixes, or other extra keys were added.
- Docker coverage: the `docker` ecosystem at directory `/` covers all
  root Dockerfiles (`Dockerfile`, `Dockerfile.dev`, `Dockerfile.node` — all
  three confirmed present at repo root).
- Verification failure analysis (AC-4), for the primary agent:
  1. **Lint** fails only on `conductor/tracks/20261210-dependabot/metadata.json`
     formatting (spaces vs. Biome tabs). This file is primary-owned conductor
     state, present unchanged at the phase base, so the failure predates this
     phase's change. Reformatting it (tabs) in the primary's state commit
     should clear lint; the phase subagent was barred from editing it.
  2. **Tests**: in this fresh worktree `bun test` needs the CI placeholder env
     (`.github/workflows/ci.yml` lines 22–31) even to import `src/lib/env.ts`;
     with it, 1138 pass and only the 2 DB-backed `publish-reliability` tests
     fail because the local Postgres schema is stale (`reviews.isbn` missing)
     — CI migrates before testing. Neither failure is caused by, or related
     to, the config-only Dependabot change; typecheck passes cleanly.
- Retries used: `bun install` fixed the missing-dependencies typecheck
  failure (attempt 2 of the verification chain); the CI-env `bun test` run was
  the environment fix attempt for the test layer. No further retry can fix
  lint without editing the forbidden `metadata.json`, so the phase is
  reported failed rather than verified, per the brief.

## Primary verification

Run by the primary on 2026-12-10, after reformatting `metadata.json` to Biome
tabs and applying `bun run payload migrate` (`add_review_isbn`) to the local
DB, with the CI placeholder env from `.github/workflows/ci.yml`:

- Command: `bun run typecheck && bun run lint && bun test` — exit 0 (run twice:
  pre-squash and post-squash integrated re-run at checkpoint `f6d058e`).
  typecheck: no errors in 293 files; lint: 311 files clean; `bun test`:
  1139 pass, 0 fail.
- Coverage variant: `bun test --coverage --coverage-reporter=lcov` exit 0;
  coverage gate `--base main` PASS vacuous (0 changed executable lines).
- `bun run build` locally: exit 1, environmental (placeholder env, npm
  advisories endpoint tail; the diff touches no build input). The CI Build
  step on the PR is the authoritative build gate.
- Result: phase accepted; subagent-reported failures were pre-existing
  primary-owned state/environment issues, none caused by the phase code.
