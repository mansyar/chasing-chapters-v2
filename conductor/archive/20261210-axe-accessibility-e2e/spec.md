# Adopt automated axe accessibility checks in E2E — Specification

> Requirements are stable. Once an `FR`, `NFR`, or `AC` ID is approved, do not
> renumber it. If a requirement is removed, mark it `Withdrawn` instead of
> deleting it.

## Overview

This track adds automated accessibility scanning with axe (`@axe-core/playwright`)
to the Playwright E2E suite. Every public page in both locales (en, id) is
scanned with WCAG 2.0/2.1 A+AA rule tags, and any violation fails the E2E job.
Violations found in this repository's templates/components on the first run are
fixed within the track.

## Problem / Motivation

Accessibility is currently hand-checked: there is no axe runner in the repo, so
heading-structure, contrast, label, and landmark regressions ship silently
until a reader hits them. If unsolved, each template change can regress
accessibility unnoticed, in both locales.

## Goals & Success Metrics

- **Goal:** Accessibility regressions on public pages fail CI automatically,
  in both locales, with a readable report.
- **Metric:** Axe specs cover all public routes × 2 locales and pass on the
  fixed site (AC-2, AC-3); the assertion is proven to fail when violations
  exist (AC-3); standard verification passes (AC-4).

## Scope

### In Scope

- `@axe-core/playwright` as a devDependency plus a shared helper that builds
  the axe run with tags `[wcag2a, wcag2aa]` and formats a readable violation
  report (rule id, impact, targets).
- E2E specs scanning all public pages — home, reviews index, review detail,
  reading lists, about — in both `en` and `id`, reusing existing E2E seed and
  fixture patterns.
- Fixes to this repository's templates/components for violations surfaced on
  the first run; any exclusion is narrow, targeted, and documented with a
  reason (expected: none).

### Out of Scope

- Payload admin accessibility scans.
- WCAG 2.1/2.2-only tags beyond `wcag2a`/`wcag2aa`.
- Content-level repairs in seed/production data (e.g. missing alt text on
  specific uploaded media) beyond templates/components.
- Lighthouse/performance budgets (separate roadmap item RM-010).

## Functional Requirements

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-1 | `@axe-core/playwright` is installed as a devDependency, and a shared helper runs axe with tags `[wcag2a, wcag2aa]` and produces a readable violation report (rule id, impact, element targets). | must |
| FR-2 | E2E specs scan every public page — home, reviews index, review detail, reading lists, about — in both `en` and `id` locales, reusing existing seed/fixture patterns. | must |
| FR-3 | Any axe violation fails the spec (zero-violations assertion), so the E2E CI job fails and blocks merge like other required checks. | must |
| FR-4 | Violations surfaced on the first run in this repository's templates/components are fixed within this track; any exclusion is narrow, targeted, and documented with a reason in code/evidence. | must |

## Non-Functional Requirements

| ID | Requirement |
| --- | --- |
| NFR-1 | Determinism: scans wait for page readiness like sibling specs and assert on the rendered page; violations are never masked by retries. |

## Acceptance Criteria

| ID | Criterion | Verifies |
| --- | --- | --- |
| AC-1 | The helper and devDependency are in place, and the axe run is configured with tags `[wcag2a, wcag2aa]` (code inspection + run evidence). | FR-1 |
| AC-2 | The E2E accessibility specs cover all public routes (home, reviews index, review detail, reading lists, about) in both locales. | FR-2 |
| AC-3 | The accessibility specs pass on the fixed site in CI, and the zero-violations assertion is proven to fail when violations exist (scratch-page evidence recorded, scratch spec not committed). | FR-3, FR-4, NFR-1 |
| AC-4 | Standard verification (`bun run typecheck && bun run lint && bun test`) passes. | NFR-1 |

## Edge Cases

- First-run violations in shared layout components (header/footer) multiply across every scanned page — fixed once in the component (FR-4), not per page.
- Client-rendered content (comments, like buttons) must be present before scanning, or axe reports false negatives — readiness waits per NFR-1.
- Locale-specific strings (longer Indonesian labels) can expose overflow/contrast issues only in `id` — hence both-locale coverage (FR-2).

## Dependencies

- **Tracks:** none (promoted from roadmap RM-003, `depends_on: —`).
- **External:** `@axe-core/playwright` npm package (bundles the axe-core engine); existing Playwright E2E harness and seed data.

## Open Questions & Assumptions

- **Assumption A1:** Existing E2E seed data provides at least one published review with cover, comments-ready detail page, and reading lists in both locales; if a route lacks fixture coverage, the track adds the minimal seed needed rather than shrinking scope.
- **Assumption A2:** The `boom` route (error/offline page) is not a content page and is excluded from scans.

## References

- Roadmap item RM-003, `conductor/roadmap.md`.
- `e2e/related-reviews.spec.ts` — prior note that no axe runner existed; sibling admin/public spec patterns to reuse.
- `conductor/workflow.md` — Verification Strategy (E2E layer) and evidence conventions.
