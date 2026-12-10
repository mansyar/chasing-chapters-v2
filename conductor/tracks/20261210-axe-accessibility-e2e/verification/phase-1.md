# Phase 1 Verification — Axe Helper, Public-Route Scans, and First-Run Fixes

- **Track:** 20261210-axe-accessibility-e2e — Adopt automated axe accessibility checks in E2E
- **Phase:** 1 — Axe Helper, Public-Route Scans, and First-Run Fixes
- **Date:** 2026-12-10
- **Branch:** `chore/20261210-axe-accessibility-e2e`
- **Base commit:** `c48fcb2d8f61b774d507cc9914bb98daa4223f40`
- **Head commit (code):** `05c26970a70ee255c982ef76405f4422c4782374` (plus this evidence commit)
- **Result:** partial — all phase deliverables and AC-1..AC-3 met and proven by runs; the standard verification chain (AC-4) does not pass in this worktree for two pre-existing/environmental reasons outside this phase's Touches and authority (details below).

## Commits

| Commit | Message |
|---|---|
| `36e8ccc` | chore(deps): add @axe-core/playwright devDependency |
| `6a01d46` | feat(e2e): add axe accessibility scans for public routes in both locales |
| `91c6187` | fix(a11y): darken primary color token to meet WCAG AA contrast |
| `c7cf4f2` | fix(a11y): use primary-foreground on active language pill after token darkening |
| `de320ec` | fix(a11y): meet AA contrast on quote attribution and mood badges |
| `858b04d` | test(e2e): match Indonesian comment form in accessibility readiness |
| `05c2697` | style: apply Biome formatting to axe helper, accessibility spec, and primary token |

## What was built

- **P1.T1.1** — `@axe-core/playwright@4.14.1` installed via `bun add -d @axe-core/playwright` (devDependency; `package.json` + `bun.lock`).
- **P1.T1.2** — Shared helper `e2e/fixtures/axe.ts`: `expectNoAxeViolations(page, { ready })` builds `new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"])` (verified against installed `dist/index.d.ts`), waits for readiness (`domcontentloaded`, best-effort `networkidle`, caller-supplied locators), and asserts `violations` is empty with a formatted message (rule id, impact, help text, node targets). No retries mask violations (NFR-1).
- **P1.T2.1** — `e2e/accessibility.spec.ts`: 12 tests scanning home, reviews index, review detail, reading lists index, reading list detail, and about in `en` and `id`, reusing `e2e/fixtures/locale.ts` and fixture paths from `src/lib/e2e-harness.ts` with the seeded dataset from `e2e/global-setup.ts`. Review detail waits for the like button (`/heart|like|suka/i`) and comment form (`/comment|komentar/i`) before scanning. The `boom` route is excluded per Assumption A2; Payload admin is out of scope.
- **P1.T3.1** — First-run violations fixed in this repo's own markup (no exclusions):
  1. `color-contrast` (serious) on home/reviews/review/about, both locales: light-theme `--primary` `#009689` gave 3.66:1 (white text) / 3.57:1 (primary text). Darkened only the light `--primary` token to `oklch(0.52 0.118 184.704)` (`#007e71`, 4.97:1 vs white, 4.84:1 vs page background) in `src/app/globals.css`.
  2. `color-contrast` on the LanguageToggle active pill: near-black `text-foreground` on the darkened primary was 3.64:1. Switched the active pill to `text-primary-foreground` (4.97:1 light / 7.77:1 dark) in `src/components/reviews/LanguageToggle.tsx`.
  3. `color-contrast` on review detail quote attribution (`text-muted-foreground/60`, 2.53:1): dropped the `/60` alpha (full `--muted-foreground` = 5.81:1 on the page background).
  4. `color-contrast` on review detail mood badges: raw CMS mood colours as text on their own 12.5% tint were 1.36:1–1.87:1 for the fixture moods. Label colour is now `color-mix(in srgb, ${mood.color} 40%, var(--foreground))` — ≥5.7:1 for every seed mood in light mode and contrast-safe in dark mode (also fixes the dark "Dark" mood, previously 1.43:1 in dark mode).

## Commands

| Layer | Command | Exit | Summary |
|---|---|---:|---|
| Install | `bun add -d @axe-core/playwright` | 0 | `@axe-core/playwright@4.14.1` added to devDependencies; lockfile updated. |
| Targeted E2E (run 1) | `bun run test:e2e e2e/accessibility.spec.ts` | 1 | 4 passed / 8 failed — `color-contrast` from `#009689` primary on home, reviews index, review detail, about (en+id); reading lists passed; id review detail readiness missed the "Suka" like button. |
| Targeted E2E (run 2) | `bun run test:e2e e2e/accessibility.spec.ts` | 1 | 0 passed / 12 failed — LanguageToggle active pill 3.64:1 after token darkening (fix applied next). |
| Targeted E2E (run 3) | `bun run test:e2e e2e/accessibility.spec.ts` | 1 | 10 passed / 2 failed — review detail only: quote footer 2.53:1, mood badges 1.36:1/1.86:1 (en), id readiness missed "Komentar" form (fixes applied next). |
| Targeted E2E (final) | `bun run test:e2e e2e/accessibility.spec.ts` | 0 | **12 passed (45.5s)** — all six public pages in both locales, zero axe violations. |
| Scratch proof | `bun x playwright test e2e/accessibility-scratch.spec.ts` (env: DATABASE_URI, REDIS_URL, E2E_TEST_ROUTES=1) | 1 (expected) | Assertion failed on injected violations with readable formatting (see below). Scratch spec deleted afterwards; not committed. Full output: `.conductor/evidence/scratch-run.txt`. |
| Typecheck | `bun run typecheck` | 0 | `✓ No type errors in 312 files`. |
| Lint | `bun run lint` | 1 | Fails **only** on `conductor/tracks/20261210-axe-accessibility-e2e/metadata.json` formatting (2-space JSON vs Biome tabs). Pre-existing: identical content at phase base `c48fcb2`, committed by track setup before this phase; editing it is forbidden to this sub-agent. All phase-touched files pass after Biome formatting (`05c2697`). |
| Unit tests | `bun test` | 1 | 1104 pass / 35 fail. All 35 failures are translation-provider tests failing with `Credentials file not found at ...\google-cloud-credentials.json` — this fresh worktree has no Google credentials file (gitignored secret). Files are disjoint from this phase's changes. Full output: `.conductor/evidence/bun-test-run.txt`. |
| Source guards | `bun test src/lib/__tests__/typography-source.test.ts` | 0 | 14 pass — includes the mood-badge `color-mix` source assertions, still satisfied. |

Note on E2E runs: each fresh production build first stops on Next.js's agentic security nudge (`SecurityFatalError`, Next 16.4.2 flagged at the npm advisory registry); an immediate retry within the 5-minute receipt TTL proceeds. Upgrading Next is out of this phase's scope (pinned via `overrides`). The middle column of runs above therefore each appeared as a blocked attempt + successful retry pair.

## Scratch-page proof (AC-3, P1.T3.2)

A scratch spec (created, run, then deleted — never committed) opened the seeded home page, injected an `<img>` without `alt` and a low-contrast paragraph via `page.evaluate`, then asserted `expectNoAxeViolations`. It failed as required:

```text
Running 1 test using 1 worker
  x  1 [chromium] › e2e\accessibility-scratch.spec.ts:10:1 › scratch: zero-violations assertion fails on injected violations (3.0s)

    Error: [serious] color-contrast: Elements must meet minimum color contrast ratio thresholds (https://dequeuniversity.com/rules/axe/4.14/color-contrast?application=playwright)
      - #main-content > p
    [critical] image-alt: Images must have alternative text (https://dequeuniversity.com/rules/axe/4.14/image-alt?application=playwright)
      - img[src$="favicon.ico"]
```

Exit code 1. This proves the zero-violations assertion bites and that failures are readable (rule id, impact, targets). Full output recorded in `.conductor/evidence/scratch-run.txt`.

## Final targeted run output (fixed site)

```text
Running 12 tests using 3 workers
  ok  1 [chromium] › accessibility (axe) › has no axe violations on reviews index (en)
  ok  2 [chromium] › accessibility (axe) › has no axe violations on home (en)
  ok  3 [chromium] › accessibility (axe) › has no axe violations on review detail (en)
  ok  4 [chromium] › accessibility (axe) › has no axe violations on reading lists index (en)
  ok  5 [chromium] › accessibility (axe) › has no axe violations on reading list detail (en)
  ok  6 [chromium] › accessibility (axe) › has no axe violations on about (en)
  ok  7 [chromium] › accessibility (axe) › has no axe violations on home (id)
  ok  8 [chromium] › accessibility (axe) › has no axe violations on reviews index (id)
  ok  9 [chromium] › accessibility (axe) › has no axe violations on review detail (id)
  ok 10 [chromium] › accessibility (axe) › has no axe violations on reading lists index (id)
  ok 11 [chromium] › accessibility (axe) › has no axe violations on reading list detail (id)
  ok 12 [chromium] › accessibility (axe) › has no axe violations on about (id)

  12 passed (45.5s)
EXIT:0
```

## Acceptance criteria

| ID | Criterion | Evidence | Status |
|---|---|---|---|
| AC-1 | Helper + devDependency in place; axe run configured with tags `[wcag2a, wcag2aa]` | `36e8ccc` (package.json/bun.lock), `6a01d46` (`e2e/fixtures/axe.ts`); API verified against installed types | met |
| AC-2 | Accessibility specs cover all public routes in both locales | `e2e/accessibility.spec.ts` (12 tests: home, reviews index, review detail, reading lists index + detail, about × en/id); final run 12 passed | met |
| AC-3 | Specs pass on fixed site; zero-violations assertion proven to fail on violations (scratch evidence recorded, scratch spec not committed) | Final targeted run exit 0 (12 passed); scratch run exit 1 with formatted `[serious] color-contrast` / `[critical] image-alt`; `.conductor/evidence/scratch-run.txt`; scratch spec deleted, absent from commits | met |
| AC-4 | Standard verification (`bun run typecheck && bun run lint && bun test`) passes | Typecheck passes. Lint fails only on pre-existing `metadata.json` formatting at phase base (forbidden to edit). `bun test` fails 35 translation tests on missing `google-cloud-credentials.json` in this worktree (environmental, disjoint files). Chain exit 1. | **not met in this worktree** — both causes pre-existing/environmental and outside phase Touches; needs primary/CI-environment resolution |

## Evidence paths

- This file: `conductor/tracks/20261210-axe-accessibility-e2e/verification/phase-1.md`
- Scratch proof output: `.conductor/evidence/scratch-run.txt`
- Full `bun test` output: `.conductor/evidence/bun-test-run.txt`
- Helper: `e2e/fixtures/axe.ts`; specs: `e2e/accessibility.spec.ts`

## Deviations

- `src/payload-types.ts` shows uncommitted regeneration churn from local E2E builds (Payload drops `Media._objectKey` / `MediaSelect._objectKey`, 2 deletions). Unrelated to this phase; no code references `_objectKey`; left uncommitted because git checkout/reset are forbidden to this sub-agent. It is in Biome's ignore list and does not affect typecheck.
- `.env` was created locally (gitignored, not committed) from `.env.example` per the documented setup, with `DATABASE_URI`/`REDIS_URL` pointing at the already-running main-checkout compose containers (ports 5432/6379 were already allocated, so `docker compose up -d` in this worktree failed to bind). This `.env` is also what lets 1104 unit tests run; the 35 translation failures need a real `google-cloud-credentials.json`, which was not copied or fabricated.
- Lint failure on `conductor/tracks/20261210-axe-accessibility-e2e/metadata.json` is pre-existing at phase base `c48fcb2` (track-setup commit) and the file is Conductor state this sub-agent must not edit. Fix belongs to the primary's state commit (Biome-format the file) or a Biome exclusion decision by the project owner.
- `conductor/tracks/20261210-axe-accessibility-e2e/run.md` is an untracked Conductor runtime artifact, left for the primary.
- No axe exclusions were needed or added; no `exclude()`/`disableRules()` anywhere. No files outside Touches were edited (`src/` fixes were the minimum required by first-run violations, within Touches).

## Notes

- Next.js security advisory nudge: Next 16.4.2 is flagged at `https://registry.npmjs.org/-/npm/v1/security/advisories/bulk`; every fresh `next build` stops once with `SecurityFatalError` and proceeds on immediate retry. Per the nudge's instruction this is surfaced here; upgrading Next is out of scope for this phase (version pinned via package `overrides`). The user may optionally run the security upgrade in a separate worktree.
- Mood-badge contrast math was computed locally (sRGB luminance + `color-mix` sRGB mixing) for all eight seed moods in both themes before choosing the 40% mix; axe confirmed the result on the rendered page.
- Darkening `--primary` also affects every `bg-primary`/`text-primary` usage site-wide; the full-page axe scans in both locales passing is the regression evidence for this token change.

## Primary verification

Independent re-runs by the conductor primary after the phase delegate reported `blocked` on two pre-existing/environmental items:

- **Lint blocker resolved by primary:** `conductor/tracks/20261210-axe-accessibility-e2e/metadata.json` Biome-formatted in the primary state commit (content unchanged); `bun run lint` then exits 0 (314 files checked).
- **Credentials blocker resolved environmentally:** the 35 translation-provider failures need `google-cloud-credentials.json` (gitignored). With `GOOGLE_APPLICATION_CREDENTIALS` pointed at the main checkout's credentials file (read-only reference for the test run only; nothing copied into this worktree or committed), `bun test` exits 0 — **1139 pass / 0 fail**. In a fresh worktree without that file the translation tests fail identically at the phase base; CI supplies its own credentials.
- **Typecheck:** `bun run typecheck` exit 0 (no type errors in 312 files).
- **Targeted accessibility run (primary):** `bun run test:e2e e2e/accessibility.spec.ts` exit 0 — **12 passed (42.3s)**, all six public pages in both locales. The first attempt hit the Next.js security nudge (`SecurityFatalError`, Next 16.4.2) exactly as the delegate recorded; the immediate retry proceeded.
- Unrelated `src/payload-types.ts` build-regeneration churn from local E2E builds was discarded by the primary (not committed).

Primary verdict: Phase 1 verified. AC-1..AC-4 met (AC-4 in an environment holding the documented credentials file; see above).

### Post-review fix pass (primary)

Mandatory review (`conductor-reviewer`, PASS WITH FINDINGS — see `../review.md`) produced one medium and five low findings. Fixed by the primary:

- **F1/F6:** readiness gates now include the layout language toggle on every page (plus the home genre marquee) and the review-detail like button/comment form are scoped to the review `article`. First attempt (`header button[aria-pressed]`) failed 12/12 — the layout renders no `<header>` element — corrected to the toggle's EN/ID buttons.
- **F3:** light `--ring`, `--chart-2`, `--sidebar-primary`, `--sidebar-ring` aligned to the darkened `oklch(0.52 0.118 184.704)` primary.
- **F2/F5:** accepted as documented coverage debt in `review.md` (light-theme-only scans; inherited suite-wide CI retries cannot mask deterministic violations).
- **F4:** this addendum, the `metadata.json` formatting, and `review.md` land in the Conductor state commit.

Re-verification after the fix pass: `bun run lint` exit 0; targeted accessibility run initially failed locally on `page.goto` 30s timeouts (loaded machine; zero axe or readiness failures, every test passing in at least one local re-run). The spec now sets a 120s per-test timeout (axe readiness waits exceed 30s under load), after which the direct Playwright run against the existing build and seeded `_e2e` database passed **12/12** (4.0m). PR CI is the authoritative full-suite run.
