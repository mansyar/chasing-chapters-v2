## Summary

Adds `.github/dependabot.yml` enabling weekly (Monday) Dependabot update PRs for npm, GitHub Actions, and Docker. Minor and patch updates are grouped per ecosystem; major updates arrive as individual PRs. Open PRs are capped at 10 per ecosystem. No auto-merge mechanism is introduced — Dependabot PRs are reviewed and merged manually like any other PR.

## Track

- **ID:** `20261210-dependabot`
- **Type:** `chore`
- **Spec:** [`conductor/archive/20261210-dependabot/spec.md`](conductor/archive/20261210-dependabot/spec.md)
- **Plan:** [`conductor/archive/20261210-dependabot/plan.md`](conductor/archive/20261210-dependabot/plan.md)
- **Review:** [`conductor/archive/20261210-dependabot/review.md`](conductor/archive/20261210-dependabot/review.md)

## What happened

| Phase | Goal | Result | Checkpoint | Notes |
| --- | --- | --- | --- | --- |
| 1: Dependabot Configuration for npm, Actions, and Docker | Write and validate `.github/dependabot.yml`; prove no auto-merge exists | verified | `f6d058e` | Subagent verification failed on pre-existing primary-owned `metadata.json` formatting and an unmigrated local DB in the fresh worktree; primary fixed both and re-verified the full chain at exit 0 |

## Requirements

- [x] `FR-1` — npm updates checked weekly at `/` (evidence: `verification/phase-1.md`)
- [x] `FR-2` — GitHub Actions updates checked weekly at `/`
- [x] `FR-3` — Docker updates checked weekly at `/`, covering `Dockerfile`, `Dockerfile.dev`, `Dockerfile.node`
- [x] `FR-4` — minor/patch grouped per ecosystem; majors individual
- [x] `FR-5` — no auto-merge mechanism anywhere in the repository
- [x] `NFR-1` — schema-valid YAML, open-PR cap 10 per ecosystem
- [x] `AC-1` — config valid and covers all three ecosystems
- [x] `AC-2` — grouping behavior as specified
- [x] `AC-3` — no auto-merge mechanism exists
- [x] `AC-4` — standard verification chain passes (coverage gate vacuous for config-only change)

## Verification

| Layer | Command | Result | Evidence |
| --- | --- | --- | --- |
| unit | `bun test` | pass (1139 pass, 0 fail) | `conductor/archive/20261210-dependabot/verification/integrated.md` |
| lint | `bun run lint` | pass | |
| typecheck | `bun run typecheck` | pass | |
| coverage | `bun run src/scripts/coverage-gate.ts --base main` | pass (vacuous, 0 changed executable lines) | |
| build | `bun run build` | environmental locally — CI Build step is the gate | see Deviations |

## Review

- **Verdict:** `PASS`
- **Rounds:** 1
- **Fixed:** 0 findings
- **Accepted/deferred:** 0 (see `review.md`)

## Deviations and risks

- Phase subagent verification failed on pre-existing issues unrelated to its code: Biome formatting of the primary-owned track `metadata.json` (from the preflight commit) and a stale local Postgres schema in the fresh worktree. The primary reformatted, migrated, and re-verified the full chain at exit 0 twice (pre- and post-squash). No deviation in the shipped change.
- Local `bun run build` fails environmentally (CI placeholder env, npm advisories endpoint; no `advisories` reference in `src/`/`scripts/`). This diff touches no build input; the CI Build step on this PR is the authoritative build gate.
- Service-side first-run behavior (discovery of `Dockerfile.dev`/`Dockerfile.node` under the docker `/` entry, actual PR creation) is observable only after merge. Repo-settings enablement is out of scope per spec Assumption A1.

## Follow-ups

- none

## Rollback

```bash
# Merge commit
git revert --no-edit -m 1 <merge-commit>

# Squash commit
git revert --no-edit f6d058e
```

Config-only change: reverting (or deleting `.github/dependabot.yml`) fully disables Dependabot updates. No data or migration rollback needed.
