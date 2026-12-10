# Phase 1 Verification — ISBN Field, Normalization, and Open Library Lookup Endpoint

- Track: 20261210-isbn-book-enrichment — Enrich book metadata and covers via ISBN lookup
- Phase: 1
- Date: 2026-12-10
- Branch: feat/20261210-isbn-book-enrichment
- Base commit: 041b4affdde3dec76e8efdbdc134ea9b01dc365c
- Head commit: c870fc8f42bd6565b479423897f89beedcf8d094 (this evidence file is committed immediately after)
- Task commits: c0f7eba (P1.T1), f773ade (P1.T2), dcb8d58 (primary: ISBN migration + regenerated types), c870fc8 (round 2: endpoint-handler coverage)
- Result: verified — all acceptance criteria met and the diff-coverage gate passes. Round 1's environmental blockers were resolved by the primary (metadata.json Biome formatting in 42a0e01; migration + types in dcb8d58). Caveat: under placeholder env vars the full `bun test` run has one pre-existing, unrelated failure in the DB-dependent `publish reliability under a starved pool` suite (real-Postgres auth rejection with the placeholder `DATABASE_URI`); the coverage gate is judged on its own PASS line.

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| targeted tests | `bun test src/lib/__tests__/isbn.test.ts src/lib/__tests__/open-library.test.ts` | 0 | 57 pass, 0 fail (51 original + 6 new endpoint-handler tests) |
| typecheck | `bun run typecheck` | 0 | No type errors in 289 files |
| lint | `bun run lint` | 0 | Biome clean, 306 files (metadata.json fixed by primary commit 42a0e01) |
| full tests (placeholder env) | `bun test` | 1 | 1063 pass, 1 fail — sole failure is the pre-existing DB-dependent publish-reliability suite rejecting the placeholder Postgres credentials; unrelated to this phase |
| coverage capture | `bun test --coverage --coverage-reporter=lcov` (placeholder env) | 1 | Same sole DB-suite failure; `coverage/lcov.info` produced |
| coverage gate | `bun run src/scripts/coverage-gate.ts --base main` | 0 | PASS — overall 90.9% (threshold 80%): `src/lib/isbn.ts` 100.0% (60/60), `src/lib/open-library.ts` 89.3% (200/224), `src/collections/Reviews.ts` 83.3% (20/24) |

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| FR-1 | Reviews carry an optional ISBN field in the sidebar | `isbn` text field with `admin.position: "sidebar"` in `src/collections/Reviews.ts`; storage normalized via `beforeValidate` hook + `validateIsbnField`; empty values pass; migration committed by primary in dcb8d58 | Met |
| FR-3 | ISBN-10/13 resolves to title, authors, and largest cover | `lookupBookByIsbn` in `src/lib/open-library.ts` maps the Books API record (title, joined authors, largest on-host cover + cover id) | Met |
| FR-6 | Clean, typed errors for invalid ISBN / no match / no cover / upstream failure | `OpenLibraryResult` with `errorCode` (`invalid_isbn`, `not_found`, `upstream_failure`, …) and `warningCode: "no_cover"` on successful no-cover lookups; pinned by mocked-fetch tests | Met |
| FR-7 | Book metadata enrichment happens server-side via a fixed-host, time-bounded fetch | Fixed `https://openlibrary.org/api/books` URL with validated digits only; `AbortSignal.timeout` (10s default); cover URLs restricted to `https://covers.openlibrary.org` | Met |
| AC-3 | ISBN normalization/validation unit tests (valid/invalid/hyphenated/X) | `src/lib/__tests__/isbn.test.ts` | Met |
| AC-4 | Lookup mapping and typed failures proven with mocked fetch | `src/lib/__tests__/open-library.test.ts` (injected fetch; URL, signal, mapping, all failure codes, no-cover success) plus `handleIsbnLookupRequest` adapter tests (invalid JSON, non-object bodies, successful delegation, pre-parsed body fallback, auth/error passthrough) added in round 2 | Met |
| AC-6 | Endpoint requires an authenticated admin/writer; writer only own review | `lookupBookForUser` guard (401/403) mirroring the retranslate endpoint; authorization proven before any fetch in tests, including through the HTTP adapter | Met |

## Evidence paths

- `src/lib/isbn.ts`
- `src/lib/open-library.ts`
- `src/lib/__tests__/isbn.test.ts`
- `src/lib/__tests__/open-library.test.ts`
- `src/collections/Reviews.ts`
- `conductor/tracks/20261210-isbn-book-enrichment/verification/phase-1.md` (this file)

## Deviations

- Endpoint shape: `POST /isbn-lookup` on Reviews with JSON body `{ "isbn": "...", "reviewId"?: number }` instead of a `/:id/...` path, so a not-yet-saved review can be looked up during creation. When `reviewId` is given, the writer-owns-review guard applies; without it, any authenticated admin/writer may look up (read-only public metadata).
- Round 2 coverage fix: the endpoint's body parsing and delegation were extracted unchanged into the exported `handleIsbnLookupRequest` helper in `src/lib/open-library.ts`, and the Reviews handler is now a one-line delegation. Importing the Reviews collection config in tests would drag in heavy env-dependent imports; the helper is tested directly with mock requests instead. Behavior is identical.
- Round 1 blockers resolved by the primary and no longer deviations: `metadata.json` was Biome-formatted (42a0e01) and the ISBN migration plus regenerated payload types were committed (dcb8d58).

## Notes

- Lookup response shape for Phase 2: success returns HTTP 200 with top-level `isbn13`, `normalizedIsbn`, `title`, `authors` (array), `author` (joined string), `coverUrl`, `coverId`, `hasCover`, plus a nested `book` object with the same fields; a record with no usable cover still succeeds with `coverUrl: null`, `hasCover: false`, and `warningCode: "no_cover"`. Failures return `{ ok: false, httpStatus, errorCode, error }` with matching HTTP status (400 invalid ISBN/request, 401 unauthenticated, 403 forbidden, 404 no match/review, 502 upstream).
- Verification used placeholder env vars (`DATABASE_URI`, `PAYLOAD_SECRET`, `R2_*`). The full-suite exit code is 1 solely because of the pre-existing DB-dependent publish-reliability suite; the diff-coverage gate itself passes (90.9% overall).
