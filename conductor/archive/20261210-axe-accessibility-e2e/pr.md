## Summary

Adopts automated axe accessibility checking in the Playwright E2E suite: a shared helper runs axe (wcag2a + wcag2aa) with readiness waits and readable violation reports, twelve specs scan every public page in both locales, and the first-run color-contrast violations in this repo's own templates were fixed with token/component changes and no exclusions.

## Track

- **ID:** `20261210-axe-accessibility-e2e`
- **Type:** `chore`
- **Spec:** [`conductor/archive/20261210-axe-accessibility-e2e/spec.md`](conductor/archive/20261210-axe-accessibility-e2e/spec.md)
- **Plan:** [`conductor/archive/20261210-axe-accessibility-e2e/plan.md`](conductor/archive/20261210-axe-accessibility-e2e/plan.md)
- **Review:** [`conductor/archive/20261210-axe-accessibility-e2e/review.md`](conductor/archive/20261210-axe-accessibility-e2e/review.md)

## What happened

| Phase | Goal | Result | Checkpoint | Notes |
| --- | --- | --- | --- | --- |
| 1: Axe helper, scans, first-run fixes | FR-1..FR-4, AC-1..AC-4 | verified | `140d1a3` | Delegate reported blocked on two pre-existing/environmental items (track `metadata.json` formatting, missing Google credentials file in the fresh worktree); both resolved by the primary without touching phase code. Post-review fixes in `cc5fbd3` and `6cf514c`. |

## Requirements

- [x] `FR-1` — `@axe-core/playwright` devDependency and a shared axe helper with tags `[wcag2a, wcag2aa]` and readable violation reports (rule id, impact, targets) (test: `e2e/fixtures/axe.ts`)
- [x] `FR-2` — E2E specs scan home, reviews index, review detail, reading lists, and about in both `en` and `id`, reusing seed/fixtures (test: `e2e/accessibility.spec.ts`)
- [x] `FR-3` — Zero-violations assertion fails CI on any violation (test: `e2e/accessibility.spec.ts`)
- [x] `FR-4` — First-run template/component violations fixed; no exclusions (fixes in `src/app/globals.css`, `src/components/reviews/LanguageToggle.tsx`, review detail page)
- [x] `AC-1` — Helper and dependency in place with correct tags
- [x] `AC-2` — All public routes scanned in both locales (12 tests)
- [x] `AC-3` — Passes on the fixed site; assertion proven to fail against a deliberate-violation scratch page (evidence in `verification/phase-1.md`, scratch spec not committed)
- [x] `AC-4` — `bun run typecheck && bun run lint && bun test` passes

## Verification

| Layer | Command | Result | Evidence |
| --- | --- | --- | --- |
| unit | `bun test` | pass (1139 pass / 0 fail, with `GOOGLE_APPLICATION_CREDENTIALS` set) | `conductor/archive/20261210-axe-accessibility-e2e/verification/phase-1.md` |
| lint | `bun run lint` | pass | `conductor/archive/20261210-axe-accessibility-e2e/verification/phase-1.md` |
| typecheck | `bun run typecheck` | pass | `conductor/archive/20261210-axe-accessibility-e2e/verification/phase-1.md` |
| e2e | `bun run test:e2e e2e/accessibility.spec.ts` | pass (12 passed) | `conductor/archive/20261210-axe-accessibility-e2e/verification/phase-1.md` |

## Review

- **Verdict:** `PASS WITH FINDINGS`
- **Rounds:** 1
- **Fixed:** 3 findings (F1 readiness gating, F3 light token family, F6 article-scoped locators)
- **Accepted/deferred:** 2 (F2 light-theme-only scans, F5 inherited suite-wide CI retries — deterministic violations fail every retry) (see `review.md`)

## Deviations and risks

- `bun test` needs the gitignored `google-cloud-credentials.json` (via `GOOGLE_APPLICATION_CREDENTIALS`); without it the 35 translation-provider tests fail identically at the base commit. CI supplies its own credentials.
- Local builds intermittently stop on the Next.js 16.4.2 security-advisory nudge (`SecurityFatalError`); an immediate retry proceeds per the nudge's own instruction. Upgrading Next is out of scope for this track.
- The accessibility specs use a 120s per-test timeout: readiness waits (including the helper's best-effort networkidle settle) can exceed the default 30s on a loaded machine. The scans themselves are fast.

## Follow-ups

- none

## Rollback

```bash
# Merge commit
git revert --no-edit -m 1 <merge-commit>

# Squash commit
git revert --no-edit <squash-commit>
```

No migrations, feature flags, or data changes: reverting removes the axe devDependency, the specs/helper, and the token/component contrast changes, returning the site to its previous styling.
