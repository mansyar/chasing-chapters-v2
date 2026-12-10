# Enrich book metadata and covers via ISBN lookup — Implementation Plan

> **Branch:** `feat/20261210-isbn-book-enrichment`
> **Base:** `main` @ `1868da9093b4a7374d1c3c89dba9a9feb52a192a`
>
> Phase states are `pending`, `in_progress`, `verified`, `failed`, or `blocked`.
> Only the primary agent writes this file. Phase subagents report results and the
> primary records them.

## Phase 1: ISBN Field, Normalization, and Open Library Lookup Endpoint

- **Goal:** Reviews carry a normalized optional ISBN, and an authenticated server endpoint resolves ISBN-10/13 to Open Library title, authors, and largest cover with clean, testable errors.
- **Depends on:** none
- **Covers:** FR-1, FR-3, FR-6, FR-7, AC-3, AC-4, AC-6
- **Touches:** `src/lib/isbn.ts`, `src/lib/open-library.ts`, `src/lib/__tests__/isbn.test.ts`, `src/lib/__tests__/open-library.test.ts`, `src/collections/Reviews.ts`
- **Verification:** `bun run typecheck && bun run lint && bun test`
- **Status:** verified

- [x] **P1.T1: ISBN normalization/validation library** — covers: FR-7
  - [x] **P1.T1.1: Normalize and validate** — strip hyphens/spaces, accept ISBN-10 (incl. `X` check digit) and ISBN-13, verify checksums, convert ISBN-10 → ISBN-13 for lookup; unit tests for valid/invalid/hyphenated fixtures (AC-3)
- [x] **P1.T2: ISBN field and lookup endpoint** — covers: FR-1, FR-3, FR-6
  - [x] **P1.T2.1: Add the `isbn` field** — optional sidebar text field on Reviews storing the normalized value (FR-1)
  - [x] **P1.T2.2: Open Library lookup endpoint** — authenticated admin/writer guard (AC-6); fixed-host fetch with bounded timeout; maps title, joined author names, and largest cover; typed errors for invalid ISBN, no match, no cover, and upstream failure (AC-4), proven with mocked-fetch tests

**Result:** verified
**Checkpoint:** 1ed5fa3
**Evidence:** conductor/tracks/20261210-isbn-book-enrichment/verification/phase-1.md

## Phase 2: Admin Fetch Button, Fill-Empties Apply, and Cover Import

- **Goal:** Clicking “Fetch by ISBN” in Payload admin fills empty title/author and imports the cover into Media only when `coverImage` is empty, with inline errors and no partial changes on failure.
- **Depends on:** Phase 1
- **Covers:** FR-2, FR-4, FR-5, AC-1, AC-2, AC-5
- **Touches:** `src/collections/Reviews/admin/IsbnFetchButton.tsx`, `src/lib/cover-import.ts`, `src/lib/__tests__/cover-import.test.ts`, `src/collections/Reviews.ts`
- **Verification:** `bun run typecheck && bun run lint && bun test` (admin-only surface; no public user-facing flow changes, so the E2E layer is not required)
- **Status:** verified

- [x] **P2.T1: Admin fetch button component** — covers: FR-2
  - [x] **P2.T1.1: Build and wire the button** — custom UI field component next to the existing admin actions pattern; reads the form's ISBN, disables while in flight or when ISBN is empty, surfaces success/error inline
- [x] **P2.T2: Fill-empties apply and cover import** — covers: FR-4, FR-5
  - [x] **P2.T2.1: Apply fetched values fill-empties-only** — default-locale title and author filled only when empty; existing values preserved (AC-2)
  - [x] **P2.T2.2: Import cover into Media** — server-side download into the normal Payload upload pipeline with title/author alt text, assigned only when `coverImage` is empty; download failure leaves the review unchanged (AC-1, AC-5); unit tests over empty vs prefilled fixtures

**Result:** verified
**Checkpoint:** 02e375f
**Evidence:** conductor/tracks/20261210-isbn-book-enrichment/verification/phase-2.md

## Phase R1: Review Round 1 Fixes (strict mode)

- **Goal:** Resolve review round 1 findings F1–F6 (see `review.md`); re-review round 2 must PASS before PR.
- **Depends on:** Phases 1–2 (review round 1)
- **Covers:** FR-1, FR-2, FR-3, FR-4, FR-6, NFR-1, NFR-2, AC-1, AC-2
- **Touches:** `src/lib/cover-import.ts`, `src/lib/__tests__/cover-import.test.ts`, `src/lib/isbn.ts`, `src/lib/__tests__/isbn.test.ts`, `src/lib/open-library.ts`, `src/lib/__tests__/open-library.test.ts`, `src/collections/Reviews/admin/IsbnFetchButton.tsx`, `e2e/admin/isbn-fetch.spec.ts`, `playwright.config.ts` (project registration only)
- **Verification:** `bun run typecheck && bun run lint && bun test` + coverage gate PASS + isbn-fetch e2e spec PASS
- **Status:** verified

- [x] **R1.T1: Mid-flight overwrite race (F1)** — re-read fresh form snapshot before cover import and before patch build; patch built from freshest snapshot; tests mutating fields during injected fetch (FR-4, AC-2)
- [x] **R1.T2: Redirect hardening (F2)** — cover download uses `redirect: "error"`; 3xx treated as upstream failure; 302-to-foreign-host test creates no Media (NFR-1)
- [x] **R1.T3: Whitespace-only ISBN (F4)** — trim-empty treated as empty in normalize/validate; tests (FR-1)
- [x] **R1.T4: Userinfo cover URL consistency (F5)** — lookup validator rejects userinfo like import validator; fallback test (FR-3, FR-6)
- [x] **R1.T5: Streaming cover size cap (F6)** — stream body with reader, cancel past cap instead of full buffering; chunked oversize test (NFR-2)
- [x] **R1.T6: Admin dispatch evidence (F3)** — Playwright admin spec with route-intercepted lookup/import-cover asserting fill + save persistence on empty and prefilled reviews; run it and record result (FR-2, AC-1). Spec + project written and typecheck/lint-clean, but the e2e chain is blocked by the Next.js security-advisory build gate; primary manual browser verification (real OL, dev server) instead surfaced a defect: live cover URLs 302-redirect `covers.openlibrary.org` → `archive.org`, which R1.T2's `redirect: "error"` rejects, so cover import fails against the real service. Fix in Phase R2; manual verification rerun is R2's gate. **Completed 2026-12-10 via primary manual browser verification PASS (post-R2 rerun)** — see verification/phase-r1.md addendum; automated spec remains for CI once the Next gate is resolved.

**Result:** verified (R1.T1–R1.T5; R1.T6 completed via manual browser verification after R2 fix)
**Checkpoint:** d66e7bf
**Evidence:** conductor/tracks/20261210-isbn-book-enrichment/verification/phase-r1.md

## Phase R2: Cover Redirect Allowlist (manual-verification defect)

- **Goal:** Cover download follows Open Library's real redirect chain (`covers.openlibrary.org` → `archive.org` / `*.archive.org`) with per-hop host validation, so import works against the live service while redirects to any other host still fail closed (preserves the F2 intent).
- **Depends on:** Phase R1
- **Covers:** FR-5, AC-1, NFR-1
- **Touches:** `src/lib/cover-import.ts`, `src/lib/__tests__/cover-import.test.ts`
- **Verification:** targeted tests + `bun run typecheck && bun run lint` + coverage gate + primary manual browser rerun (real OL lookup + cover import + save persistence on the e2e fixture draft) PASS
- **Status:** verified

- [x] **R2.T1: Bounded manual redirect following with hop allowlist** — fetch with `redirect: "manual"`, max 5 hops; each hop (and the `Location` resolution) must be `https:` with no userinfo and hostname in {`covers.openlibrary.org`, `archive.org`, `*.archive.org`}; initial-URL validation unchanged (strict covers host, request-supplied URLs never point at archive.org directly); terminal response keeps existing content-length/content-type/streaming-cap handling; update the `redirect: "error"` test; add tests: archive.org hop success, `*.archive.org` hop success, foreign-host 302 fails without fetching the foreign URL, excessive hops fail (FR-5, AC-1, NFR-1)

**Result:** verified
**Checkpoint:** 8d51cf5
**Evidence:** conductor/tracks/20261210-isbn-book-enrichment/verification/phase-r2.md

<!--

The primary appends after acceptance:
**Result:** verified
**Checkpoint:** <short-sha>
**Evidence:** conductor/tracks/20261210-isbn-book-enrichment/verification/phase-<n>.md
-->
