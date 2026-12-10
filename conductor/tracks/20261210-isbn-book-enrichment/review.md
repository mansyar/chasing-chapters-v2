# Review — Enrich book metadata and covers via ISBN lookup

**Track:** 20261210-isbn-book-enrichment
**Round:** 1
**Verdict:** FAIL (fix pending — Phase R1 appended to plan.md)
**Mode:** strict (`review.strict: true`) — every finding must be fixed this round; no deferrals.
**Reviewer:** `conductor-reviewer` subagent (read-only), validated by primary against cited lines.
**Scope reviewed:** Phase 1 `041b4af..1ed5fa3`, Phase 2 `90d2e8e..02e375f`, cross-phase contracts; HEAD `d5e1aca` (docs-only since `3a174b0`).
**Checks (freshness-reused from `verification/integrated.md`):** targeted tests 114 pass; typecheck clean; lint clean; coverage gate PASS 82.7%; build PASS vs migrated scratch DB; full suite 1120 pass / 1 pre-existing DB-dependent failure under placeholder env.

## Requirements coverage

Covered: FR-1, FR-3, FR-5, FR-6, FR-7, NFR-2, NFR-3, AC-3, AC-4, AC-5, AC-6.
Partial (findings below): FR-2/F3 (admin dispatch wiring unproven), FR-4/AC-2/F1 (mid-flight overwrite race), NFR-1/F2 (redirect-following weakens fixed-host), AC-1/F3.

## Findings (all validated in-diff by primary)

### F1 — Medium — `IsbnFetchButton.tsx:26-50`, `cover-import.ts:651-654` — FR-4/AC-2
Click-time form snapshot is patched after two awaited POSTs without re-reading the form; values typed/uploaded during the flight are overwritten (and a wasted cover import can occur). Fix: re-read fresh snapshot before cover import and before patch build (orchestrator callback + button wiring); tests mutating fields during injected fetch.

### F2 — Medium — `cover-import.ts:230-232` — NFR-1
Cover download fetch sets no `redirect` option, so redirects leave the validated `covers.openlibrary.org` host (SSRF surface). Fix: `redirect: "error"` and treat 3xx as `upstream_failure`; test with 302 to a non-allowed host asserting no Media create.

### F3 — Medium — `IsbnFetchButton.tsx:47-50` — FR-2/AC-1
Localized-title/upload `UPDATE_MANY` dispatch shapes are exercised by no test (button 0/85 lines; e2e not run). Fix: Playwright admin spec (route-intercept lookup/import-cover) asserting title/bookAuthor/coverImage fill and persist on save; run it and record evidence (fallback: recorded manual admin verification).

### F4 — Low — `src/lib/isbn.ts:119-140` — FR-1
Whitespace-only ISBN is returned unchanged by normalization and rejected by the validator, blocking save of an optional field. Fix: trim-empty treated as empty in both helpers; tests.

### F5 — Low — `open-library.ts:105-114` vs `cover-import.ts:109-111` — FR-3/FR-6
Lookup cover validator accepts userinfo URLs that the import validator rejects, turning a usable metadata case into a total fetch failure. Fix: reject userinfo in `isAllowedCoverUrl`; test fallback to next size / no-cover.

### F6 — Low — `cover-import.ts:273-288` — NFR-2
Body fully buffered via `arrayBuffer()` before the size check; chunked oversized responses exhaust memory before rejection. Fix: stream with a reader, cancel past the cap; streamed-oversize test.

## Fix loop

Phase R1 appended to `plan.md` (R1.T1=F1, R1.T2=F2, R1.T3=F4, R1.T4=F5, R1.T5=F6, R1.T6=F3 e2e spec + run). Round 2 re-review required before PR.
