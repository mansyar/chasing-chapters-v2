# Review — 20261210-axe-accessibility-e2e

- **Track:** Adopt automated axe accessibility checks in E2E
- **Branch:** chore/20261210-axe-accessibility-e2e
- **Reviewed:** 2026-12-11
- **Reviewer:** conductor-reviewer (inherited target: opencode / opencode-go/muse-ember-1.1-free; session ses_da093b5ebffeRkWINg4alCbbnM)
- **Diff reviewed:** c48fcb2..140d1a3, plus the primary fix commit for F1/F3/F6 (see Findings)
- **Verdict:** PASS WITH FINDINGS (approve-with-fixes, non-blocking) - primary fix pass applied for F1, F3, F6; F2/F5 recorded as accepted coverage debt; F4 resolved by the state commit including this file
- **Doc sync:** updated (`conductor/tech-stack.md` Testing row; no product/guideline changes)

## Requirements coverage

| ID | Status | Evidence |
|---|---|---|
| FR-1 / AC-1 | covered | `@axe-core/playwright` devDependency; `AXE_TAGS=["wcag2a","wcag2aa"]` and id/impact/target formatter in `e2e/fixtures/axe.ts`; no `exclude()`/`disableRules()` anywhere in `e2e/` |
| FR-2 / AC-2 | covered | 6 public routes × en/id = 12 tests in `e2e/accessibility.spec.ts`, reusing seed/fixture paths and `localePath`; route set is exactly the `(public)/[locale]` page tree minus `boom` (A2) |
| FR-3 / AC-3 | covered | Zero-violations assertion with formatted report; 12 passed on the fixed site (delegate + primary runs); scratch-page proof failed as expected (exit 1) and was not committed |
| FR-4 | covered | Three first-run contrast fixes in `globals.css`, `LanguageToggle.tsx`, review detail `page.tsx`; no exclusions added |
| AC-4 | covered (with environment note) | typecheck 0, lint 0 after primary Biome-formatting the pre-existing `metadata.json`, `bun test` 1139/0 with `GOOGLE_APPLICATION_CREDENTIALS` set (35 translation failures without the gitignored credentials file are environmental, identical at base; CI supplies its own) |
| NFR-1 | covered with noted debt | Readiness gates strengthened by F1/F6 fixes; F2 (light-theme-only scans) and F5 (inherited CI retries) accepted as coverage debt below |

## Findings

### F1 (Medium) — readiness gating — FIXED (primary)
Five of six pages gated only on `getByRole("main")` while the helper swallows the `networkidle` timeout, so late client regions could scan pre-mount. Fix: every page now also gates on the layout language toggle (client island), home additionally gates on the genre marquee, mirroring the review-detail entry. First attempt used `header button[aria-pressed]` and failed 12/12 (the layout renders no `<header>` element); corrected to the toggle's EN/ID buttons after reading the Playwright error-context snapshot.

### F2 (Low) — light-theme-only scans — accepted
Scans run light-theme only; dark-mode mood-badge safety rests on contrast math (reviewer recomputed all 8 seed moods ≥5.74:1 light, ≥7.22:1 dark) recorded in `verification/phase-1.md`. Future-regression coverage debt, not a shipped defect.

### F3 (Low) — token-family drift — FIXED (primary)
Light `--ring`, `--chart-2`, `--sidebar-primary`, `--sidebar-ring` stayed at the old `oklch(0.6 …)` while `--primary` darkened to 0.52. Aligned all four to `oklch(0.52 0.118 184.704)` in `src/app/globals.css`.

### F4 (Low) — uncommitted primary verification — FIXED (state commit)
The primary verification addendum and `metadata.json` formatting were working-tree only at review time; both land in the Conductor state commit with this review.

### F5 (Low) — inherited CI retries — accepted
`playwright.config.ts` sets `retries: process.env.CI ? 2 : 0` suite-wide (pre-existing). Deterministic axe violations fail every retry, so violations cannot be masked; retries only absorb readiness flakes. Accepted as-is.

### F6 (Low) — fragile readiness locators — FIXED (primary)
Review-detail like-button locator was page-wide; now scoped to the review `article` (comment form scoped likewise), so unrelated buttons cannot satisfy or break the gate.

## Checks run by reviewer

- `git log`/`git status`/`git diff --stat` over c48fcb2..140d1a3 — pass
- `bunx biome check` on the five changed code files — pass
- grep for `exclude(`/`disableRules`/`withRules` in `e2e/` — no matches
- Independent WCAG contrast recomputation — all author claims confirmed (white/new-primary 4.98:1, new-primary/page-bg 4.84:1, dark toggle 7.78:1, worst seed mood 5.74:1 light / 7.22:1 dark)
- typecheck/lint/unit/e2e suites — not re-run by the read-only reviewer; primary runs recorded in `verification/phase-1.md` (Primary verification section) and re-confirmed after the F1/F3/F6 fix pass
