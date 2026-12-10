# Phase R1 verification — review round 1 fixes F1–F6

Track: `20261210-isbn-book-enrichment` · Branch: `feat/20261210-isbn-book-enrichment`
Commits: `f3b2bfe` (T3/T4), `a9ad28e` (T1/T2/T5), `b2b5c74` (format), `a95974a` (T6 spec+config)

## Findings fixed

- **F1 (Medium, R1.T1)** — `fetchIsbnBook` now accepts optional `getFreshSnapshot`; a
  `rereadSnapshot()` helper re-reads it (try/catch, falls back to the click-time snapshot)
  before the cover-import decision and again before `buildIsbnFillPatch`, so edits made
  during the lookup are never overwritten. `IsbnFetchButton` wires `getFields()` from
  `useForm()` as the fresh source (initial snapshot unchanged). Tests: title typed during
  lookup preserved, cover picked during fetch not overwritten, fresh cover skips import,
  throwing re-read falls back to click-time values.
- **F2 (Medium, R1.T2)** — Cover download fetches with `redirect: "error"` and treats any
  3xx response as `upstream_failure` (502) before creating Media. Test asserts the
  `redirect: "error"` init and the 3xx mapping; no Media created.
- **F4 (Low, R1.T3)** — Whitespace-only ISBN treated as empty: `normalizeStoredIsbn("   ")`
  returns `""`; `validateIsbnField("   ")` returns `true`. Tests added both sides.
- **F5 (Low, R1.T4)** — `isAllowedCoverUrl` rejects URLs with userinfo, mirroring
  `validatedCoverUrl`; a userinfo `large` URL falls back to `medium`. Test added.
- **F6 (Medium, R1.T5)** — Cover body streamed via `response.body.getReader()`; the stream
  is cancelled as soon as the running total exceeds the byte cap; `arrayBuffer()` fallback
  kept for body-less responses (mocks). Test: chunked oversize body cancelled, no Media.
- **F3 (Medium, R1.T6)** — `e2e/admin/isbn-fetch.spec.ts`: route-intercepted
  `isbn-lookup`/`import-cover`; case 1 clears title/author/cover of the seeded draft
  review in the edit form, fills via intercepted lookup + import (fixture cover media id
  resolved over REST), saves, reloads, asserts persistence; case 2 proves prefilled
  fields are preserved and import is never called. Project `admin-isbn-fetch` registered
  in `playwright.config.ts`, chained after `admin-review-schedule`.

## Verification commands (brief env recipe)

Env: `DATABASE_URI=postgres://postgres:postgrespassword@127.0.0.1:5432/chasing-chapters`,
32-char dummy `PAYLOAD_SECRET`, dummy R2 vars. The brief's recipe named
`R2_BUCKET_NAME`/`R2_ACCOUNT_ID`; `src/lib/env.ts` actually requires `R2_BUCKET` and
`R2_ENDPOINT` (valid URL) — corrected names used.

| Command | Result |
| --- | --- |
| `bun test src/lib/__tests__/isbn.test.ts src/lib/__tests__/open-library.test.ts src/lib/__tests__/cover-import.test.ts` | PASS — 124 pass / 0 fail |
| `bun run typecheck` | PASS — no errors |
| `bun run lint` | PASS — 310 files clean (after `bunx biome check --write` on 4 touched files, commit `b2b5c74`) |
| `bun test --coverage --coverage-reporter=lcov` | 1130 pass / 2 fail — both failures are the pre-existing `publish reliability under a starved pool` (`column "isbn" of relation "reviews" does not exist` on the local main DB, which lacks the track's migration); expected per brief, unrelated to R1 |
| `bun run src/scripts/coverage-gate.ts --base main` | **PASS** — overall 81.2% (849 changed lines); `src/lib/cover-import.ts` 92.7%, `src/lib/isbn.ts` 100%, `src/lib/open-library.ts` 89.4%; `IsbnFetchButton.tsx` 0% (client component excluded from coverage by design — gate judges overall) |
| `bun run test:e2e -- --project=admin-isbn-fetch` | **Blocked (honest report below)** |

`coverage/` deleted after the gate, per brief.

## E2E attempt (R1.T6) — blocked, unrelated to R1 changes

One attempt per brief, with the corrected env (`REDIS_URL=redis://:redispassword@127.0.0.1:6379`
per `docker-compose.yml`; unauthenticated Redis was refused by the probe). The run
progressed through Redis probe → e2e database (already existed) → `payload migrate`
applied `20261210_043107_add_review_isbn` → fixture seed, then stopped at the production
build step: `next build` exits 1 on a Next.js security-advisory gate ("Your version of
Next.js is affected by a known security vulnerability... This command stopped to show the
upgrade recommendation"). The spec did not execute. This is a toolchain block, not a
spec/code failure; the spec and project registration typecheck and lint clean and should
be run once the Next security gate is resolved (upgrade) in CI/a follow-up. No Next
upgrade was attempted (out of scope; would touch lockfiles).

## Notes / deviations

- The button's initial snapshot is unchanged; `getFields()` is wired as the fresh
  re-read source (`getFreshSnapshot`), satisfying F1's "button wires getFields()".
- The e2e spec reuses seeded fixture reviews (clear-in-form for the empty case) because
  no empty-review fixture exists.
- `payload migrate` during the e2e attempt regenerated `src/payload-types.ts`;
  restored to HEAD untouched (never-edit file).
- The `publish reliability under a starved pool` failures reproduce on this machine's
  main DB only (missing `isbn` column); the e2e database received the migration.

## Addendum (primary, 2026-12-10): R1.T6 completed via manual browser verification

The automated spec remains blocked by the pre-existing Next.js security-advisory
build gate (above), so the primary executed the spec's flow manually: dev server
(port 3100) against the migrated/seeded e2e database, fixture admin login,
scripted Playwright driving the real admin UI with real Open Library calls
(no route interception).

- First ISBN tried (`9780132350884`) has a vandalized Open Library record
  (spam title, no authors, no cover); the app filled only that title and
  reported no cover — correct behavior.
- With `9780451524935` (1984 / George Orwell): pre-R2 run showed lookup 200
  then `POST /api/reviews/import-cover 502` — live cover URLs 302-redirect
  `covers.openlibrary.org` → `archive.org`, rejected by R1.T2's
  `redirect: "error"`. That defect became Phase R2 (allowlist-following).
- Post-R2 run (final HEAD `8d51cf5` code): cleared the fixture draft's
  title/author/cover in-form, entered the ISBN, clicked Fetch by ISBN →
  title `1984`, author `George Orwell`, cover imported and rendered
  (inline feedback "Filled title, bookAuthor, coverImage"); Save Draft;
  reload → edit mode shows persisted title/author and the cover thumbnail +
  remove button; REST draft (`?draft=true&depth=1`) confirms
  author/isbn/cover filename `isbn-9780451524938.jpg`; DB draft version row
  carries the imported `cover_image_id`. **VERDICT PASS.**

The automated `admin-isbn-fetch` spec stays registered for CI once the Next
security gate is resolved; this manual run is the R1.T6/R2 verification gate.

## Addendum 2 (primary, 2026-12-10): CI rework — spec locators fixed

CI run 48489125402 executed the spec (145 passed) and failed only case 1 at
`isbn-fetch.spec.ts:119`: `locator.fill` timed out waiting for
`#field-title input` on all retries. The Next.js advisory hypothesis does not
hold in CI — the sibling `admin-review-schedule` specs passed seconds earlier
on the same server, and the failure is locator-specific. Local probe against
the dev server (e2e DB) confirmed the cause: the `#field-title`,
`#field-bookAuthor`, and `#field-isbn` wrappers exist but contain zero
`input` descendants in this Payload version, while `getByLabel("Title")`,
`getByLabel("Book Author")`, and `getByLabel("ISBN")` resolve visible with
correct values (the same label locators the manual verification used). The
spec now uses label locators throughout; no feature code changed. Automated
execution in CI is the verifying gate for this fix.
