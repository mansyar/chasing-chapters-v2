# Integrated verification — ISBN book enrichment

Track: `20261210-isbn-book-enrichment` · Branch: `feat/20261210-isbn-book-enrichment`
Verified at HEAD `3a174b0` (phase checkpoints `1ed5fa3`, `02e375f`).

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | --- | --- |
| unit (targeted) | `bun test src/lib/__tests__/isbn.test.ts src/lib/__tests__/open-library.test.ts src/lib/__tests__/cover-import.test.ts` | 0 | 114 pass, 0 fail |
| static | `bun run typecheck` | 0 | No type errors in 292 files |
| static | `bun run lint` | 0 | Biome clean, 309 files |
| unit (full) | `bun test --coverage --coverage-reporter=lcov` (placeholder env) | 1 | 1120 pass, 1 fail — sole failure is the pre-existing DB-dependent `publish reliability under a starved pool` suite (Postgres `28P01` under placeholder credentials); unrelated to this track |
| coverage gate | `bun run src/scripts/coverage-gate.ts --base main` | 0 | PASS — 82.7% overall (630/762): `isbn.ts` 100%, `cover-import.ts` 94.6%, `open-library.ts` 89.3%, `Reviews.ts` 90.2%; `IsbnFetchButton.tsx` 0/85 (thin client wiring, logic extracted to tested `cover-import.ts` orchestrator in round 2) |
| static (build) | `bun run build` against a scratch Postgres migrated with `bunx payload migrate` (all migrations incl. `20261210_043107_add_review_isbn`) | 0 | Build succeeds; scratch DB dropped afterwards. First attempts failed on the shared dev DB (schema behind this branch's migration — `errorMissingColumn`) and on an unreachable placeholder DB; both environmental, not branch code |
| e2e | `bun run test:e2e` | n/a | Not required: admin-only surface, no public user-facing flow changes (per Phase 2 plan) |

Placeholder env note: local verification used non-secret placeholder values for
`DATABASE_URI`/`PAYLOAD_SECRET` (≥32 chars)/`R2_*` in-shell only; nothing
committed, no `.env` files created. The build layer used the project's local
Docker Postgres scratch database (created, migrated, dropped by this run).

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| AC-1 | Fetch by ISBN fills empty fields and imports cover only when empty | phase-2.md; `src/lib/cover-import.ts` orchestrator + fill-empties tests | Met |
| AC-2 | Existing values never overwritten | phase-2.md fill matrix tests | Met |
| AC-3 | ISBN-10/13 normalization + validation tests | phase-1.md; `isbn.test.ts` | Met |
| AC-4 | Typed lookup errors (invalid/no-match/no-cover/upstream) | phase-1.md; `open-library.test.ts` mocked-fetch tests | Met |
| AC-5 | Failed cover import leaves review unchanged (FR-6) | phase-2.md; orchestrator tests assert no patch on import failure | Met |
| AC-6 | Endpoints require authenticated admin/writer (writer owns review) | phase-1.md + phase-2.md guard matrices | Met |

## Doc sync

No documentation updates required: `conductor/product.md` and
`conductor/tech-stack.md` contain no review-field/ISBN documentation to sync
(grepped 2026-12-10). Public behavior is unchanged (admin-only feature).

## Deviations

- Endpoint shape `POST /api/reviews/isbn-lookup` with body `{isbn, reviewId?}`
  (not `/:id/...`) so unsaved reviews can be looked up during creation.
- `src/app/(payload)/admin/importMap.js` regenerated (+3 lines) — mechanically
  required for the new admin ui field to render; generated, never hand-edited.
