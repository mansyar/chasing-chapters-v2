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

<!--
The primary appends after acceptance:
**Result:** verified
**Checkpoint:** <short-sha>
**Evidence:** conductor/tracks/20261210-isbn-book-enrichment/verification/phase-<n>.md
-->
