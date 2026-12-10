# Phase 1 Verification — ISBN Field, Normalization, and Open Library Lookup Endpoint

- Track: 20261210-isbn-book-enrichment — Enrich book metadata and covers via ISBN lookup
- Phase: 1
- Date: 2026-12-10
- Branch: feat/20261210-isbn-book-enrichment
- Base commit: 041b4affdde3dec76e8efdbdc134ea9b01dc365c
- Head commit: f773ade82acce5fc5842485876ec92b7deb62bac
- Task commits: c0f7eba (P1.T1), f773ade (P1.T2)
- Result: partial — implementation complete and targeted verification passes; the full plan verification cannot pass in this worktree for two reasons outside the phase touches: a pre-existing Biome format error in `conductor/tracks/20261210-isbn-book-enrichment/metadata.json` (a file the executor is forbidden to edit) and missing environment variables (`DATABASE_URI`, `PAYLOAD_SECRET`, `R2_*`) that pre-existing test suites import at load time.

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| targeted tests | `bun test src/lib/__tests__/isbn.test.ts src/lib/__tests__/open-library.test.ts` | 0 | 51 pass, 0 fail (after fixing two initial fixture errors) |
| typecheck | `bun run typecheck` | 0 | No type errors in 288 files (required `bun install --frozen-lockfile` first; lockfile unchanged) |
| targeted lint | `bunx biome check src/lib/isbn.ts src/lib/open-library.ts src/lib/__tests__/isbn.test.ts src/lib/__tests__/open-library.test.ts src/collections/Reviews.ts` | 0 | All 5 touched files clean |
| plan verification | `bun run typecheck && bun run lint && bun test` | 1 | Typecheck passes; lint fails on the sole pre-existing `metadata.json` format error (Biome wants tabs); `bun test` not reached in the chain |
| full tests | `bun test` | 1 | 734 pass, 3 skip, 47 fail, 17 errors — failures are missing-env-var import errors in pre-existing suites (`src/lib/env.ts`); the two phase suites pass within this run |
| verify_phase | `bun run typecheck && bun run lint && bun test --coverage --coverage-reporter=lcov && bun run src/scripts/coverage-gate.ts --base main` | 1 | Stops at the same `metadata.json` lint error; coverage gate not reached |
| migration generation | `bunx payload migrate:create add_review_isbn` | 1 | Fails: `DATABASE_URI`, `PAYLOAD_SECRET`, and `R2_*` env vars are not set in this worktree |

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| FR-1 | Reviews carry an optional ISBN field in the sidebar | `isbn` text field with `admin.position: "sidebar"` in `src/collections/Reviews.ts`; storage normalized via `beforeValidate` hook + `validateIsbnField`; empty values pass | Met in code — DB migration still to be generated (see Deviations) |
| FR-3 | ISBN-10/13 resolves to title, authors, and largest cover | `lookupBookByIsbn` in `src/lib/open-library.ts` maps the Books API record (title, joined authors, largest on-host cover + cover id) | Met |
| FR-6 | Clean, typed errors for invalid ISBN / no match / no cover / upstream failure | `OpenLibraryResult` with `errorCode` (`invalid_isbn`, `not_found`, `upstream_failure`, …) and `warningCode: "no_cover"` on successful no-cover lookups; pinned by mocked-fetch tests | Met |
| FR-7 | Book metadata enrichment happens server-side via a fixed-host, time-bounded fetch | Fixed `https://openlibrary.org/api/books` URL with validated digits only; `AbortSignal.timeout` (10s default); cover URLs restricted to `https://covers.openlibrary.org` | Met |
| AC-3 | ISBN normalization/validation unit tests (valid/invalid/hyphenated/X) | `src/lib/__tests__/isbn.test.ts` | Met |
| AC-4 | Lookup mapping and typed failures proven with mocked fetch | `src/lib/__tests__/open-library.test.ts` (injected fetch; URL, signal, mapping, all failure codes, no-cover success) | Met |
| AC-6 | Endpoint requires an authenticated admin/writer; writer only own review | `lookupBookForUser` guard (401/403) mirroring the retranslate endpoint; authorization proven before any fetch in tests | Met |

## Evidence paths

- `src/lib/isbn.ts`
- `src/lib/open-library.ts`
- `src/lib/__tests__/isbn.test.ts`
- `src/lib/__tests__/open-library.test.ts`
- `src/collections/Reviews.ts`
- `conductor/tracks/20261210-isbn-book-enrichment/verification/phase-1.md` (this file)

## Deviations

- Endpoint shape: `POST /isbn-lookup` on Reviews with JSON body `{ "isbn": "...", "reviewId"?: number }` instead of a `/:id/...` path, so a not-yet-saved review can be looked up during creation. When `reviewId` is given, the writer-owns-review guard applies; without it, any authenticated admin/writer may look up (read-only public metadata).
- No database migration or regenerated `src/payload-types.ts`: `bunx payload migrate:create add_review_isbn` was attempted and failed because `DATABASE_URI`, `PAYLOAD_SECRET`, and `R2_*` are unset in this worktree (generated migration files are also outside the phase touches). The primary must run `bunx payload migrate:create add_review_isbn` and `bunx payload generate:types` in an environment with those variables before this field exists in the database.
- `bun install --frozen-lockfile` was run to populate `node_modules` (the worktree had none); the lockfile is unchanged and no tracked file was modified by it.
- The pre-existing `metadata.json` Biome format error was not fixed: `metadata.json` is Conductor state owned by the primary agent and listed as never-edit for this executor.

## Notes

- Lookup response shape for Phase 2: success returns HTTP 200 with top-level `isbn13`, `normalizedIsbn`, `title`, `authors` (array), `author` (joined string), `coverUrl`, `coverId`, `hasCover`, plus a nested `book` object with the same fields; a record with no usable cover still succeeds with `coverUrl: null`, `hasCover: false`, and `warningCode: "no_cover"`. Failures return `{ ok: false, httpStatus, errorCode, error }` with matching HTTP status (400 invalid ISBN/request, 401 unauthenticated, 403 forbidden, 404 no match/review, 502 upstream).
- Full-suite and `verify_phase` failures are environmental/pre-existing (missing env vars; `metadata.json` formatting) and reproduce independently of the phase changes; targeted tests, typecheck, and targeted lint on all touched files pass.
