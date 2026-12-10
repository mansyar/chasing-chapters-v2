# Phase R2 verification — cover redirect allowlist

Track: `20261210-isbn-book-enrichment` · Branch: `feat/20261210-isbn-book-enrichment`
Code commit: `567a2d25a8dd25617d09212262ec4b8672c13cd9` (`fix(covers): follow allowlisted Open Library cover redirects`)

## Result

R2.T1 done. Live Open Library cover URLs 302 from `covers.openlibrary.org`
to `archive.org` (onward to an `ia*.us.archive.org` host), so the R1
`redirect: "error"` handling rejected every real cover download with 502.
`importCoverForUser` in `src/lib/cover-import.ts` now follows redirects
manually, hop by hop (`redirect: "manual"`):

- Bound: at most 5 redirect responses followed (`MAX_COVER_REDIRECT_HOPS`,
  documented at the constant) — initial request plus up to 5 hops.
- Each hop is resolved with `new URL(location, currentUrl)` and validated
  BEFORE fetching: `https:` only, empty username/password, hostname is
  `covers.openlibrary.org`, `archive.org`, or ends with `.archive.org`.
  A hop that fails validation is never fetched.
- A 3xx without a `Location`, an unparseable `Location`, a disallowed hop,
  or exceeding the hop bound returns the existing typed
  `502 upstream_failure` result (same message shape).
- The initial-URL validation (`validatedCoverUrl`, strict covers host) is
  unchanged: request-supplied URLs can never point directly at archive.org.
- Terminal (non-3xx) handling is unchanged: status check, content-length
  cap, content-type check, F6 streaming read with cap. The single timeout
  `AbortSignal` spans all hops.

Tests (`src/lib/__tests__/cover-import.test.ts`, mocked `fetchFn` with
sequenced `Response`s, assertions on the recorded call list):

- Updated the former `redirect: "error"` assertion to `redirect: "manual"`.
- covers 302 → `https://archive.org/download/...` 200 `image/jpeg` →
  success, Media created, fetch called twice with the archive URL second
  (same AbortSignal on both hops).
- covers 302 → `https://ia600603.us.archive.org/...` 200 → success.
- covers 302 → `https://evil.example/steal.jpg` → 502 and the evil URL was
  never fetched (call list contains only the covers URL; no Media).
- Redirect loop to `*.archive.org` → 502 after the initial fetch + 5
  followed redirects (6 calls total, no Media).
- 302 with `http:` Location to archive.org → 502, not fetched.
- 302 Location with userinfo on an archive.org host → 502, not fetched.
- Relative Location (`/download/...` on the covers host) resolves against
  the current URL and succeeds.
- Plus: 3xx without `Location` → 502; unparseable `Location` → 502.

## Verification commands (brief env recipe, shell-local only)

Env: `DATABASE_URI=postgres://postgres:postgrespassword@127.0.0.1:5432/chasing-chapters`,
32+-char dummy `PAYLOAD_SECRET`, dummy `R2_ACCOUNT_ID`/`R2_ACCESS_KEY_ID`/
`R2_SECRET_ACCESS_KEY`, `R2_BUCKET=dummy`,
`R2_ENDPOINT=https://example.r2.cloudflarestorage.com`,
`REDIS_URL` with password. No `.env` files written; no dev server or e2e run
(primary-owned dev server on port 3100 untouched — primary reruns the
real-browser manual check).

| Command | Result |
| --- | --- |
| `bun test src/lib/__tests__/cover-import.test.ts` | PASS — 72 pass / 0 fail |
| `bun test src/lib/__tests__/isbn.test.ts src/lib/__tests__/open-library.test.ts src/lib/__tests__/cover-import.test.ts` | PASS — 132 pass / 0 fail |
| `bun run typecheck` | PASS — no errors in 311 files |
| `bun run lint` | PASS — 310 files clean (after one Biome formatter wrap fix in the test file) |
| `bun test --coverage --coverage-reporter=lcov` | 1138 pass / 2 fail — both failures are the pre-existing `publish reliability under a starved pool` suite (`column "isbn" of relation "reviews" does not exist`, 42703, on the local main DB lacking the track migration); expected per brief, unrelated to R2 |
| `bun run src/scripts/coverage-gate.ts --base main` | **PASS** — overall 82.0% (890 changed lines vs main, track-inclusive); `src/lib/cover-import.ts` 93.4% |

`coverage/` deleted after the gate, per brief.

## Notes / deviations

- No deviations from the brief's touch list: only
  `src/lib/cover-import.ts`, `src/lib/__tests__/cover-import.test.ts`, and
  this evidence file changed.
- Two tests beyond the brief's list (3xx without `Location`, unparseable
  `Location`) cover the remaining new 502 branches.
- The full-suite failures surfaced as Postgres 42703 (missing `isbn`
  column) rather than the brief's predicted 28P01 placeholder-env variant;
  same known pre-existing suite, judged by the gate's PASS line as instructed.
- Real-browser manual verification (admin "Fetch by ISBN" against live
  Open Library) is left to the primary per brief; not run here.
