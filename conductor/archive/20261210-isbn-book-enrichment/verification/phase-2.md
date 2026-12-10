# Phase 2 verification — ISBN cover import + admin "Fetch by ISBN" button

Track: `20261210-isbn-book-enrichment` · Branch: `feat/20261210-isbn-book-enrichment`
Base: Phase 1 verified at `90d2e8e`.

## Tasks

### P2.T2 — server-side cover import (`src/lib/cover-import.ts`) — done

Commit `8534362` "feat(books): add cover import service and fill-empties patch builder".

Exports:

- `importCoverForUser({ payload, req?, user, coverUrl, isbn13, title, author, reviewId?, fetchFn?, timeoutMs?, maxBytes? })`
  — never throws; always returns a result object with `httpStatus`.
- `handleImportCoverRequest(req)` — thin adapter mirroring Phase 1's
  `handleIsbnLookupRequest` (prefers `req.json()`, falls back to pre-parsed body,
  invalid JSON / non-object body → 400 `invalid_request`).
- `buildCoverAlt(title, author)` — `Cover of {title} by {author}`, dropping empty
  parts; title-only → `Cover of {title}`; author-only → bare author (the brief's
  literal rule); neither → `Book cover`.
- `buildIsbnFillPatch(snapshot, fetched)` — pure fill-empties patch builder.
- `isEmptyTextValue`, `isEmptyUploadValue` — reused by the admin component.
- `COVER_DOWNLOAD_TIMEOUT_MS` (10_000), `MAX_COVER_BYTES` (10 MB).

Behavior:

- Guard mirrors Phase 1, all before any fetch: no user → 401 `unauthorized`;
  role not admin/writer → 403 `forbidden`; `reviewId` given must be a positive
  integer (else 400 `invalid_request`); payload missing → 500 `server_error`;
  review not found (findByID throws) → 404 `review_not_found`; writer must own
  the review → 403.
- URL validation (SSRF): must parse as https, hostname exactly
  `covers.openlibrary.org`, no userinfo — else 400 `invalid_cover_url`.
- Download: `AbortSignal.timeout(10s)` (guarded for runtimes without it),
  content-length pre-check and assembled-byte cap at 10 MB, non-empty body,
  declared content-type must be image — else 502 `upstream_failure`. A missing
  content-type header falls back to `image/jpeg` (Open Library always sends one;
  tolerate absence rather than failing the import).
- Media create: `payload.create({ collection: "media", data: { alt },
  file: { data: Buffer, size, mimetype, name }, req })`; filename
  `isbn-{isbn13}.jpg` when isbn13 is digits-only, else `cover.jpg`;
  create failure → 500 `server_error`.
- Fill logic (pure): snapshot `{ title, bookAuthor, coverImage,
  titleIsDefaultLocale }` + fetched `{ title, author, hasCover, mediaId? }` →
  `{ entries, filled }` where each entry is
  `{ value, initialValue: <current>, valid: true }`. Whitespace-only counts as
  empty; non-empty fields are never overwritten; title fills only in the
  default locale; cover fills only when `hasCover && mediaId != null` and the
  current cover is empty.

### P2.T1 — endpoint wiring + admin button — done

Commit `00b1020` "feat(books): wire Fetch by ISBN button and cover import endpoint".

- `src/collections/Reviews.ts`: `POST /import-cover` endpoint delegating to
  `handleImportCoverRequest(req)` (body `{ coverUrl, isbn13?, title?, author?,
  reviewId? }`); new `isbnFetchAction` ui field (sidebar) →
  `/collections/Reviews/admin/IsbnFetchButton#IsbnFetchButton`, mirroring
  `retranslateAction`.
- `src/collections/Reviews/admin/IsbnFetchButton.tsx` (new): mirrors
  `RetranslateButton` (small secondary Button, inline feedback span,
  busy-disables). Flow:
  1. Snapshot current form values via `getFields()` at click time.
  2. Empty ISBN → inline error `Enter an ISBN first`, no request.
  3. `POST /api/reviews/isbn-lookup { isbn, reviewId }`; failure → inline
     error, dispatches nothing.
  4. If `hasCover && coverUrl` and the cover field is empty →
     `POST /api/reviews/import-cover`; import failure → inline error and
     returns WITHOUT dispatching anything (FR-6 — text fields stay untouched).
  5. Success → a single `UPDATE_MANY` dispatch built by `buildIsbnFillPatch`
     (title only when the edited locale is the default locale — determined by
     comparing `useLocale().code` with
     `useConfig().config.localization.defaultLocale`; the admin Edit view is
     locale-scoped, so the FormState `title` key holds the current locale's
     string).
  6. Disabled while busy or when the ISBN field is empty (reactive via
     `useFormFields`); labels `Fetch by ISBN` / `Fetching…`.

## Verification

Placeholder env was set in the shell session only (no `.env` files, nothing
committed): `DATABASE_URI`, `PAYLOAD_SECRET`, `R2_BUCKET`, `R2_ENDPOINT`,
`R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_PUBLIC_URL`. The
`PAYLOAD_SECRET` placeholder must be at least 32 characters or `env.ts`
throws at import.

| Command | Result |
| --- | --- |
| `bun test src/lib/__tests__/cover-import.test.ts` | 57 pass, 0 fail, 162 expect() calls |
| `bun run typecheck` | ✓ No type errors in 292 files |
| `bun run lint` | clean — checked 309 files, no fixes (after `bunx biome check --write` formatting of the two new/edited TS files) |
| `bun test` (full suite) | 1120 pass, 1 fail, 4209 expect() calls (1121 tests, 76 files) — the single failure is the known pre-existing DB-dependent `publish reliability under a starved pool` (`28P01` under placeholder env), unrelated to this phase |
| `bun run src/scripts/coverage-gate.ts --base main` | **PASS** on fix commit `863ab55` — threshold 80%, overall 82.7% (630/762). `src/lib/cover-import.ts` 94.6% (333/352), `src/collections/Reviews.ts` 90.2% (37/41), `IsbnFetchButton.tsx` 85 changed / 0 covered (gate rule F2 counts logic-bearing files with no coverage entry as fully uncovered; the button's logic lives in `cover-import.ts`, see Round 2 below) |

Test coverage added (`src/lib/__tests__/cover-import.test.ts`, 57 tests):
guard matrix (401/403 role/writer-ownership/404/400 invalid reviewId, all
asserting zero fetch calls), URL validation (http, wrong host, lookalike
subdomain, userinfo, unparseable), download failures (network throw, non-2xx,
non-image content-type, oversize via content-length and via body, empty body,
timeout abort), happy-path Media create asserting collection/alt/file
name/size/mimetype and req passthrough, filename rules, all alt-text variants,
adapter body handling, and the pure fill matrix (fill empties, never
overwrite, whitespace-only = empty, non-default-locale title skip, cover
requires hasCover+mediaId+empty cover), and the `fetchIsbnBook` orchestrator
matrix with injected fake fetches (success fill with lookup/import request-body
assertions, prefilled fields preserved with no import call, non-default-locale
title skip, lookup HTTP failure surfacing the server error, malformed lookup
bodies, thrown lookup/import fetches, import-cover failure returning NO patch
(FR-6), no-cover path, nothing-to-fill path, empty-ISBN short-circuit) plus
`documentIdToReviewId` coercion cases.

## Round 2 — coverage gate fix

Round 1 reported the gate PASS at 92.2% (523/567). That run predated
`IsbnFetchButton.tsx` entering the diff vs `main`: rule F2
(`computeDiffCoverage` in `src/scripts/coverage-gate.ts`) counts every added
line of a logic-bearing file under `src/collections/` with no bun-coverage
entry as uncovered, so with the 210-line component included the primary's
independent rerun on HEAD `38949c5` measured 67.3% — FAIL. The covered count
(523) matched exactly; only the denominator was wrong in round 1. Honest
correction recorded here.

Fix (commit `863ab55`): the button's fetch flow moved into `cover-import.ts`
as `fetchIsbnBook` (precedent: `src/components/admin/translation-poll.ts`) —
an orchestrator taking the form snapshot (`isbn`, `title`, `bookAuthor`,
`coverImage`, raw `localeCode` + `localization` for default-locale resolution,
which now happens inside the orchestrator), a coerced `reviewId`, and an
injectable fetch function; it returns a discriminated filled-patch/error
result and never throws. The component is now thin wiring only (hooks, busy/
feedback state, one `UPDATE_MANY` dispatch) at 85 lines, so the F2-uncovered
denominator stays within budget while all logic is covered by the 12 new
orchestrator tests. Gate on `863ab55`: PASS, 82.7% overall (630/762);
`cover-import.ts` 94.6% (333/352).

## Deviations

- `src/app/(payload)/admin/importMap.js` (+3 lines) — outside the brief's
  `Touches` list but mechanically required: Payload resolves string component
  paths (`/collections/Reviews/admin/IsbnFetchButton#IsbnFetchButton`) through
  the generated import map, so without regeneration the new ui field would not
  render in admin. Regenerated with `bunx payload generate:importmap` (never
  hand-edited) and formatted with `bunx biome check --write`; the resulting
  diff is exactly the `IsbnFetchButton` import + map entry.

## Notes

- The author-only alt falls back to the bare author string per the brief's
  literal composition rule; in practice the component always passes the
  fetched title when available.
- Content-type: a present non-image header → 502; a missing header falls back
  to `image/jpeg`.
- Media create failures return 500 `server_error` (the download succeeded;
  persisting failed) — distinct from upstream 502s so the admin error text
  stays accurate.
- No changes to `src/lib/open-library.ts`, `src/lib/isbn.ts`, migrations, or
  `payload-types.ts`.
