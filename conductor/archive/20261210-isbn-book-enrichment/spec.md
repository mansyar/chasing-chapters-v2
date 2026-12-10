# Enrich book metadata and covers via ISBN lookup — Specification

> Requirements are stable. Once an `FR`, `NFR`, or `AC` ID is approved, do not
> renumber it. If a requirement is removed, mark it `Withdrawn` instead of
> deleting it.

## Overview

Authors repeatedly source a book cover file and retype the title and author
for every review. This track adds an optional ISBN field to Reviews and a
“Fetch by ISBN” admin button backed by an authenticated server endpoint that
queries Open Library. On success it fills empty title/author fields and
imports the cover into Payload Media when no cover is set yet — manually
entered values are never overwritten.

## Problem / Motivation

A review cannot be published without a cover (`coverImage` is a required
upload), so every review starts with hunting down cover art and uploading it
by hand, plus retyping title and author (error-prone, inconsistent). If
unsolved, this per-review friction stays, and covers are sourced ad hoc
instead of from a canonical book record identified by ISBN.

## Goals & Success Metrics

- **Goal:** From an ISBN alone, a new review's cover, title, and author can be
  populated inside Payload admin without leaving the page or touching existing
  manual values.
- **Metric:** Valid ISBN with empty fields → title/author filled and cover
  imported and assigned (AC-1); prefilled manual values survive a fetch
  untouched (AC-2); bad/unknown ISBNs fail cleanly with no data changes
  (AC-3, AC-4).

## Scope

### In Scope

- Optional `isbn` text field on Reviews (admin sidebar), normalized and
  validated as ISBN-10 or ISBN-13.
- Admin “Fetch by ISBN” button on the Reviews edit view calling an
  authenticated server endpoint.
- Open Library lookup by normalized ISBN-13 returning title, authors, and the
  largest available cover.
- Fill-empties-only apply: default-locale `title` and `bookAuthor` filled
  only when empty; cover downloaded into Media and assigned only when
  `coverImage` is empty.
- Graceful, admin-visible failures with no partial changes.

### Out of Scope

- Bulk backfill tooling for existing reviews.
- New bibliographic fields (publisher, year, page count) or public display
  changes.
- Google Books fallback or multi-source lookup.
- Auto-fill on save; overwriting manually entered title/author/cover values.
- Hotlinking externally hosted covers.

## Functional Requirements

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-1 | Reviews carry an optional `isbn` text field (admin sidebar). The stored value is normalized: hyphens/spaces stripped, ISBN-10 check digit `X` preserved. | must |
| FR-2 | The Reviews admin edit view offers a “Fetch by ISBN” button (custom UI component) that triggers the lookup for the currently entered ISBN and reports loading, success, and error states inline. | must |
| FR-3 | A server endpoint queries Open Library by normalized ISBN-13 and returns the record's title, author name(s), and largest available cover reference for the matched edition. | must |
| FR-4 | Fetched values apply fill-empties-only: `title` (default locale) and `bookAuthor` are filled only when currently empty; the imported cover is assigned only when `coverImage` is empty. Existing manual values are never overwritten. | must |
| FR-5 | An accepted cover is downloaded server-side and created as a Payload Media document through the normal upload pipeline (sizes/blur derived like a manual upload), with alt text based on the fetched title/author, and assigned to `coverImage`. | must |
| FR-6 | Invalid ISBN, no Open Library match, no available cover, cover download failure, or upstream failure produces a clear admin-visible error and leaves all fields unchanged; the review remains manually savable. | must |
| FR-7 | ISBN handling accepts ISBN-10 and ISBN-13 with optional hyphens/spaces, validates the checksum, and converts ISBN-10 to ISBN-13 for lookup. | must |

## Non-Functional Requirements

| ID | Requirement |
| --- | --- |
| NFR-1 | Security: the lookup endpoint requires an authenticated admin/writer (same privilege as editing the review). User-supplied ISBN is validated before any outbound fetch, and the fetch targets a fixed Open Library host (no user-controlled URLs). |
| NFR-2 | UX/performance: the lookup has a bounded timeout and the button shows a loading/disabled state while in flight, so double-clicks cannot double-import covers. |
| NFR-3 | Reliability: upstream or download failures never block or corrupt manual editing; a failed cover import leaves no half-assigned cover on the review. |

## Acceptance Criteria

| ID | Criterion | Verifies |
| --- | --- | --- |
| AC-1 | With empty title/author/cover and a valid ISBN-13 that Open Library knows, fetching fills title and author and imports the cover into Media, assigning it to `coverImage`. | FR-2, FR-3, FR-4, FR-5 |
| AC-2 | With prefilled title, author, and/or cover, fetching preserves those values exactly (fill-empties-only). | FR-4 |
| AC-3 | A hyphenated ISBN-10 is normalized, checksum-validated, and converted for lookup; a bad-checksum or malformed ISBN is rejected with an error and no field changes. | FR-1, FR-7 |
| AC-4 | An unknown ISBN with no Open Library match surfaces a clear error, changes nothing, and the review can still be saved manually. | FR-6 |
| AC-5 | A cover download/upstream failure surfaces an error and leaves `coverImage` unassigned (no partial assignment). | FR-5, FR-6, NFR-3 |
| AC-6 | Unauthenticated or insufficiently privileged calls to the lookup endpoint are rejected. | NFR-1 |

## Edge Cases

- Open Library record has multiple authors: join all author names for `bookAuthor`.
- Record exists but has no cover: metadata may still fill empties; cover step reports that no cover was available without failing the whole fetch silently (error/notice surfaced per FR-6 behaviour decided in implementation, covered by tests).
- Wrong-edition risk: an ISBN identifies an edition; fill-empties-only plus manual values remaining authoritative limits damage.
- Repeated fetch clicks: while `coverImage` is empty and a fetch is in flight, the button is disabled (NFR-2); after a successful import the filled cover prevents duplicate imports (FR-4).
- Very large cover download: bounded timeout/size handling fails cleanly per FR-6.

## Dependencies

- **Tracks:** none (promoted from roadmap RM-008, `depends_on: —`).
- **External:** Open Library ISBN API and cover archive (`covers.openlibrary.org`, public, no API key); existing Payload Media storage/upload pipeline (S3/R2) and image processing.

## Open Questions & Assumptions

- **Assumption A1:** The author has the book's ISBN at hand (physical copy or publisher page) when creating a review.
- **Assumption A2:** Filling the default-locale `title` only is correct: book titles are deliberately not machine-translated in the existing pipeline.
- **Assumption A3:** Open Library coverage is sufficient for the catalogue (mostly English-language books); Indonesian local editions missing from Open Library fall back to the existing manual upload flow.
- **Assumption A4:** The lookup is implemented as a Payload custom endpoint associated with Reviews (a route handler is acceptable only if the same authenticated admin/writer access control is enforced).

## References

- Roadmap item RM-008, `conductor/roadmap.md`.
- `src/collections/Reviews.ts` — `coverImage` required upload; `retranslateAction` custom admin button pattern.
- `conductor/product.md` — Reviews core feature; book titles never machine-translated.
- `conductor/workflow.md` — Verification Strategy and evidence conventions.
