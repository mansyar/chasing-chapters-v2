# Add Dependabot for npm, GitHub Actions, and Docker updates — Specification

> Requirements are stable. Once an `FR`, `NFR`, or `AC` ID is approved, do not
> renumber it. If a requirement is removed, mark it `Withdrawn` instead of
> deleting it.

## Overview

This track adds GitHub Dependabot version-update configuration covering npm
dependencies, GitHub Actions workflows, and Docker base images. Dependabot
opens grouped minor/patch update PRs on a weekly schedule; a human reviews
and merges them when CI is green. Nothing in the repository auto-merges
Dependabot PRs.

## Problem / Motivation

Dependency updates currently happen only when someone notices — versions,
Actions pins, and Docker base images drift silently (this repository's
Next.js advisory surfaced by accident, not by process). If unsolved,
security patches and compatible upgrades accumulate until a forced,
riskier bulk upgrade.

## Goals & Success Metrics

- **Goal:** Outdated npm, Actions, and Docker base versions reliably surface
  as reviewable weekly PRs without manual checking.
- **Metric:** `.github/dependabot.yml` is present and valid with all three
  ecosystems on a weekly schedule (AC-1, AC-2); no auto-merge path exists
  (AC-3); standard verification passes (AC-4).

## Scope

### In Scope

- `.github/dependabot.yml` with `npm`, `github-actions`, and `docker`
  version-update entries on a weekly schedule (Monday).
- Docker coverage for all three root Dockerfiles: `Dockerfile`,
  `Dockerfile.dev`, `Dockerfile.node`.
- Grouped minor/patch updates per ecosystem; major updates as individual PRs.
- A sane open-PR limit per ecosystem so Dependabot cannot flood the repo.

### Out of Scope

- Applying the currently pending dependency updates in this track.
- Auto-merging Dependabot PRs (explicitly: humans merge).
- GitHub Dependabot security-update/alert settings (repository settings, not
  this config file).
- Renovate or any other update automation; lockfile churn.

## Functional Requirements

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-1 | Dependabot checks the root `package.json` (`npm` ecosystem, directory `/`) for version updates on a weekly schedule. | must |
| FR-2 | Dependabot checks GitHub Actions workflows (`github-actions` ecosystem, directory `/`) on a weekly schedule. | must |
| FR-3 | Dependabot checks Docker base images (`docker` ecosystem, directory `/`) covering `Dockerfile`, `Dockerfile.dev`, and `Dockerfile.node`, on a weekly schedule. | must |
| FR-4 | Minor and patch updates are grouped into one PR per ecosystem; major-version updates are proposed as individual PRs. | must |
| FR-5 | Dependabot PRs never merge automatically: no workflow or configuration in this repository merges them — a human merges after reviewing and seeing CI green. | must |

## Non-Functional Requirements

| ID | Requirement |
| --- | --- |
| NFR-1 | Correctness/noise: the YAML is schema-valid for Dependabot, and each ecosystem caps open update PRs (10) so a backlog cannot flood the repository. |

## Acceptance Criteria

| ID | Criterion | Verifies |
| --- | --- | --- |
| AC-1 | `.github/dependabot.yml` exists, parses as valid YAML with schema-correct keys, and defines `npm`, `github-actions`, and `docker` entries on a weekly schedule. | FR-1, FR-2, FR-3, NFR-1 |
| AC-2 | Grouping is configured so minor/patch updates group per ecosystem while majors remain individual PRs. | FR-4 |
| AC-3 | Searching the repository's workflows/config finds no mechanism that auto-merges Dependabot PRs. | FR-5 |
| AC-4 | Standard phase verification (`bun run typecheck && bun run lint && bun test`) passes; the change is config-only, so the new-code coverage gate is vacuous. | NFR-1 |

## Edge Cases

- A major-version grouping mistake would hide breaking changes inside a bulk PR — grouping patterns must match only minor/patch updates.
- Docker base updates in `Dockerfile.dev`/`Dockerfile.node` that diverge from the production `Dockerfile` could break local dev parity; all three are covered so drift is visible.
- An invalid `dependabot.yml` silently disables updates — validity is proven by AC-1 evidence, not assumed.

## Dependencies

- **Tracks:** none (promoted from roadmap RM-006, `depends_on: —`).
- **External:** GitHub Dependabot service (repository feature, no code dependency).

## Open Questions & Assumptions

- **Assumption A1:** Dependabot version updates are enabled for this repository on GitHub; if the feature is off, enabling it is a repository-settings step outside this repo's code.
- **Assumption A2:** Weekly Monday runs with a cap of 10 open PRs per ecosystem match the maintainer's review capacity.

## References

- Roadmap item RM-006, `conductor/roadmap.md`.
- `.github/workflows/ci.yml`, `.github/workflows/deploy.yml` — Actions in scope for `github-actions` updates.
- `Dockerfile`, `Dockerfile.dev`, `Dockerfile.node` — Docker bases in scope.
- `conductor/workflow.md` — Verification Strategy and evidence conventions.
