# Phase 1 Verification — Coverage Gate Script, CI Enforcement, Local Verification

- Track: `20261210-coverage-gate-ci` — Enforce the 80% New-Code Coverage Gate in CI
- Phase: 1 — Coverage Gate Script, CI Enforcement, Local Verification
- Date: 2026-12-10
- Branch: `t3/coverage-gate-ci`
- Base commit: `2c12207c48314d3231a54e216016a696be3b6583`
- Head commit (phase code): `8480d88` (task commits `d0456c9` P1.T1, `7e3a032` P1.T2, `8480d88` P1.T3; this evidence file is committed on top)
- Result: **verified** — the exact verification chain now exits 0 (primary formatted the
  primary-owned `metadata.json` in the worktree; left uncommitted for the primary state
  commit) and the self-gate rework passes on this PR. See "Rework 1" below. (Original
  result was `blocked` solely on that pre-existing `metadata.json` lint formatting.)

## Commands

| Layer | Command | Exit | Summary |
| --- | --- | ---: | --- |
| probe | `bun --version` + `bun test --help` | 0 | Local Bun 1.4.5 (CI pins 1.4.3). `--coverage`, `--coverage-reporter=<val>` with `text` and/or `lcov`, `--coverage-dir=<val>` (default `coverage`). No `json` reporter. |
| probe | `bun test --coverage --coverage-reporter=lcov --coverage-dir=.conductor/evidence/coverage-probe src/scripts/__tests__/copy-standalone-assets.test.ts` | 0 | 4 pass / 0 fail. Produces `coverage/lcov.info`-shaped output: `TN:`, `SF:`, `FNF/FNH`, `DA:<line>,<hits>`, `LF/LH`, `end_of_record`. `SF` paths are cwd-relative and use Windows backslashes off POSIX (e.g. `scripts\copy-standalone-assets.ts`) — the gate normalizes `\` → `/` and suffix-matches against repo-relative diff paths. Decision: **lcov** is the machine-readable format (no text-table parse fallback needed). |
| unit | `bun test src/scripts/__tests__/coverage-gate.test.ts` | 0 | 13 pass / 0 fail, 40 expect() calls. Covers: below-threshold fail, at-threshold pass, above-threshold pass, docs-only vacuous pass, deletions-only pass, rename mapping to new path, absent-from-coverage line treated as non-executable, generated-file exclusion (`src/payload-types.ts`), missing coverage throws, malformed lcov throws, unparsable diff throws, Windows-backslash SF suffix match, markdown summary content. |
| fixture pass (P1.T3.2) | `bun run src/scripts/coverage-gate.ts --base 2c12207c48314d3231a54e216016a696be3b6583 --diff-file .conductor/evidence/coverage-gate-fixtures/pass.diff --coverage .conductor/evidence/coverage-gate-fixtures/pass.lcov` | 0 | `PASS`, `src/lib/example.ts` 5 changed / 4 covered / 80.0%, overall 80.0%. |
| fixture fail (P1.T3.2) | `bun run src/scripts/coverage-gate.ts --base 2c12207c48314d3231a54e216016a696be3b6583 --diff-file .conductor/evidence/coverage-gate-fixtures/fail.diff --coverage .conductor/evidence/coverage-gate-fixtures/fail.lcov` | 1 | `FAIL`, 2 changed / 1 covered / 50.0%; stderr names `src/lib/example.ts` below gate with an actionable message. |
| step summary (FR-4) | `$env:GITHUB_STEP_SUMMARY=".conductor/evidence/coverage-gate-fixtures/step-summary.md"` + pass-fixture run above | 0 | Appends markdown table (per-file changed/covered/% plus overall) to the named file; verified by reading it back. |
| typecheck | `bun run typecheck` | 0 | No type errors in 284 files. |
| lint (phase files) | `bunx biome check src/scripts/coverage-gate.ts src/scripts/__tests__/coverage-gate.test.ts .github/workflows/ci.yml package.json conductor/workflow.md` | 0 | Clean after `bunx biome check --write` formatting of the two new files. |
| lint (repo) | `bun run lint` | 1 | Sole error: format of `conductor/tracks/20261210-coverage-gate-ci/metadata.json` (pre-existing on base `2c12207`, untouched by this phase, primary-owned/forbidden to edit). Checked 301 files, 1 error. |
| verification | `bun run typecheck && bun run lint && bun test --coverage` | 1 | Typecheck passes; chain stops at repo-wide lint on `metadata.json` only (see above). Test component run separately below because `&&` short-circuits. |
| tests (no env) | `bun test --coverage` | 1 | 644 pass / 47 fail / 3 skip. Every failure is the pre-existing env-validation throw in `src/lib/env.ts` (`DATABASE_URI`, `PAYLOAD_SECRET`, `R2_*` unset in this worktree shell) — unrelated to phase files. |
| tests (CI env) | CI placeholder env (`DATABASE_URI`, `PAYLOAD_SECRET`, `R2_BUCKET`, `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, same values as the `ci` job) + `bun test --coverage` | 0 | **968 pass / 0 fail / 3789 expect() calls** across 73 files, including the 13 new gate tests. |
| setup | `bun install --frozen-lockfile` | 0 | 700 packages installed. The worktree had no `node_modules` at all (initial typecheck failed `TS2688: Cannot find type definition file for 'bun'`). Frozen lockfile: `bun.lock` unchanged (`git status` clean for the lockfile). |

## Acceptance criteria

| ID | Criterion | Evidence | Status |
| --- | --- | --- | --- |
| AC-1 | Below-threshold diff-coverage fails; at-or-above 80% passes | Unit tests (below/at/above) + fixture demos: pass fixture exit 0 at exactly 80.0%, fail fixture exit 1 at 50.0% | Pass |
| AC-2 | Distinct required CI check on PRs to `main` publishes per-file changed/covered/% + overall; failure names files below gate | `.github/workflows/ci.yml` new `coverage-gate` job (name `Coverage Gate`), full-history checkout, gate script against PR base sha, `$GITHUB_STEP_SUMMARY` markdown from the script (no duplication), fail output names below-gate files. Required-check membership in branch protection is external GitHub config (Assumption A2) — YAML makes the check distinct; protection settings are out of repo control. | Pass (protection membership external) |
| AC-3 | Local enforcement via `verify_phase`: single coverage pass + gate; both exit paths demonstrated locally | `conductor/workflow.md` `verify_phase` + Before Committing snippet + Verification Strategy synced; fixture pass/fail demos with exit codes 0/1 above; suite runs once (A1) | Pass |
| AC-4 | Edge cases: docs-only/deletions-only vacuous pass, renames handled, missing/malformed coverage fails closed | Unit tests for each case (13/13 pass); gate exits non-zero with stderr on missing/malformed coverage, unavailable base ref, unparsable diff; vacuous pass states 0 changed lines | Pass |
| NFR-1 | Secret-free placeholder env stance identical to existing `ci` job | `coverage-gate` job mirrors the `ci` job env placeholders + postgres service + migrate step; no real secrets | Pass |
| NFR-2 | `bun test --coverage` exactly once in the gate job (single pass, A1) | One `bun test --coverage --coverage-reporter=lcov` step in `.github/workflows/ci.yml`; `verify_phase` likewise single pass | Pass |
| NFR-3 | Fail closed (non-zero, actionable stderr) on missing/malformed coverage, unavailable base, unparsable diff; never exit 0 on error paths | Unit tests throw-paths + CLI error handling (stderr + exit 1 + FAILED-TO-RUN step summary when env set); fixture demo stderr verified | Pass |

Phase-level gate: the exact verification chain cannot exit 0 until the primary formats
`metadata.json` (repo-wide lint) — see Blockers in the JSON report. All phase-owned checks pass.

## Evidence paths

- `conductor/tracks/20261210-coverage-gate-ci/verification/phase-1.md` (this file)
- `.conductor/evidence/coverage-probe/lcov.info` — Bun lcov probe output (worktree-local; `.conductor/evidence/` is gitignored, artifacts are not committed)
- `.conductor/evidence/coverage-gate-fixtures/pass.diff`, `pass.lcov` — at-threshold fixture (4/5 = 80.0%)
- `.conductor/evidence/coverage-gate-fixtures/fail.diff`, `fail.lcov` — below-threshold fixture (1/2 = 50.0%)
- `.conductor/evidence/coverage-gate-fixtures/step-summary.md` — `$GITHUB_STEP_SUMMARY` output from the pass fixture

## Deviations

- Local Bun is 1.4.5 while CI pins 1.4.3. The lcov reporter was probed on 1.4.5
  (`--coverage-reporter=lcov` present and producing parseable `lcov.info`). Risk: if 1.4.3
  lacked the lcov reporter, the CI job would fail loudly (missing/malformed coverage fails
  closed per NFR-3) rather than silently pass — but the first CI run should confirm lcov
  output exists under 1.4.3.
- Ran `bun install --frozen-lockfile` because the worktree had no `node_modules` (typecheck
  could not run at all). Frozen lockfile guarantees no lockfile change; verified clean in
  `git status`.
- Applied the permitted `bunx biome check --write` formatter to the two new phase files
  after lint flagged only formatting there. No hand-edits to generated files or lockfiles.
- The fixture demonstration caught a real parser bug (trailing newline after a completed
  hunk was consumed as a context line and threw); fixed in `parseUnifiedDiff` by ending the
  hunk when both remaining counts reach 0. Covered by the fixture files having trailing
  newlines exactly like real `git diff` output.

## Notes

- Existing `ci`, `e2e`, and `docker-build` jobs were not modified; the new job is additive.
- `package.json` change is additive only: `"coverage:gate": "bun run src/scripts/coverage-gate.ts"`.
- `conductor/workflow.md` `verify_phase` is now
  `bun run typecheck && bun run lint && bun test --coverage --coverage-reporter=lcov && bun run src/scripts/coverage-gate.ts --base main`,
  consistent with A1 (one coverage pass feeds the gate).
- Gate CLI: `--base <ref>` (required unless `--diff-file` given), `--coverage <path>`
  (default `coverage/lcov.info`), `--diff-file <path>`, `--threshold <pct>` (default 80).
- To unblock: primary runs the Biome formatter on
  `conductor/tracks/20261210-coverage-gate-ci/metadata.json` (or in the state commit), after
  which the exact verification chain should exit 0 (typecheck 0, lint 0, tests 0 with CI env).

## Rework 1 — self-gate failure (CLI half uncovered)

Primary independent verification found the gate script failing its own PR: the CLI half
(`parseArgs`, `readCoverageText`, `readDiffText`, `appendStepSummary`, `main`,
`formatTextSummary`) was never exercised in-process, so
`src/scripts/coverage-gate.ts` measured 62.0% (225/363) against the track base and the
`Coverage Gate` CI job would have failed on its own PR.

### Refactor

- Extracted the CLI flow from `main()` into an exported
  `runGate(argv: string[], env: Record<string, string | undefined>): number` that returns
  the exit code instead of calling `process.exit`. `main()` delegates with
  `process.argv`/`process.env`; observable behavior is unchanged (stdout summary table,
  stderr messages, `$GITHUB_STEP_SUMMARY` markdown append, FAILED TO RUN on error, exit
  codes 0/1). The env parameter is a structural `Record` rather than `NodeJS.ProcessEnv`
  because Next's augmentation makes `NODE_ENV` required on `ProcessEnv`, which test
  literals cannot satisfy (caught by typecheck during the rework).

### New tests (46 total in the file, up from 13)

In-process via `runGate` with console capture and temp dirs under `os.tmpdir()` (cleaned
up in `afterEach`; no dependence on uncommitted worktree state):

- `formatTextSummary`: pass table, fail with below-gate list (text + markdown), vacuous.
- `parseArgs` via `runGate`: spaced and `--flag=value` forms for
  `--base`/`--coverage`/`--diff-file`/`--threshold`; unknown argument error; missing
  value at end of argv and before another flag.
- `runGate` paths: passing fixture exit 0, below-threshold fixture exit 1 naming the
  file, `--base HEAD` accepted with `--diff-file`, missing coverage file, missing diff
  file, no `--base`/`--diff-file`, unavailable base ref (both flag forms, bogus ref
  name), invalid `--threshold` (101).
- `$GITHUB_STEP_SUMMARY`: markdown append on success; `FAILED TO RUN` append on error.
- Parser branches: empty `SF:` record, `DA:` with checksum suffix, hunk header outside
  a file diff, hunk overrun, `/dev/null` deletion, new file from `/dev/null` without a
  `diff --git` header, paths from `---`/`+++` without `diff --git`, malformed
  `diff --git` line, stray `rename to`, `\ No newline` marker inside a hunk, quoted diff
  paths, invalid thresholds (-1/101/NaN) in `computeDiffCoverage`, `./` and `/` path
  normalization, partial-directory `SF:` suffix match, changed file absent from coverage.

### Results

| Command | Exit | Summary |
| --- | ---: | --- |
| `bun test --coverage src/scripts/__tests__/coverage-gate.test.ts` | 0 | 46 pass / 0 fail, 111 expect() calls. `src\scripts\coverage-gate.ts`: **95.83% funcs / 95.97% lines** (uncovered: `main`/`import.meta.main` lines and the live-`git diff` success/failure internals in `readDiffText`, plus one `+++`-without-current branch). |
| `bun test --coverage --coverage-reporter=lcov src/scripts/__tests__/coverage-gate.test.ts` | 0 | 46 pass / 0 fail; writes `coverage/lcov.info`. |
| `bun run src/scripts/coverage-gate.ts --base 6efcf637c2b3d109da3be94f462a2cef83d839ad` | 0 | Self-gate PASS: `src/scripts/coverage-gate.ts` 372 changed / 357 covered / **96.0%**; overall 96.0%. (The dirty `metadata.json` contributes 0 executable changed lines.) |
| `bun run typecheck && bun run lint && bun test --coverage` (CI placeholder env) | 0 | Typecheck clean (284 files); lint clean (301 files — `metadata.json` formatted by primary in the worktree, left uncommitted for the primary state commit); **1001 pass / 0 fail**, 3861 expect() calls across 73 files. |

One intermediate typecheck failure during the rework (3 errors: test literals missing
`NODE_ENV` against `NodeJS.ProcessEnv`) was fixed by the structural env type above;
retried once and the chain then exited 0.

## Primary verification

Primary (orchestrator) independently re-ran, after rework 1:

| Command | Exit | Summary |
| --- | ---: | --- |
| `bun run typecheck` | 0 | No type errors in 284 files |
| `bun run lint` | 0 | Checked 301 files, no fixes (after primary formatted primary-owned `metadata.json`) |
| `bun test --coverage` (CI placeholder env) | 0 | 1001 pass / 0 fail, 73 files; `src/scripts/coverage-gate.ts` 95.97% lines |
| `bun test --coverage --coverage-reporter=lcov src/scripts/__tests__/coverage-gate.test.ts` | 0 | 46 pass / 0 fail |
| `bun run src/scripts/coverage-gate.ts --base 6efcf637…` | 0 | Self-gate PASS, 372 changed / 357 covered / 96.0% |

Deviation accepted by primary: `conductor/workflow.md` is listed in plan Touches
(P1.T3.1 explicitly requires the `verify_phase` update there), so the state-guard
flag on that file is expected and sanctioned, not a violation. Phase commits
squashed one per task: `6d8f1cf` (P1.T1), `b2d79fa` (P1.T2), `243be21` (P1.T3).

**Result:** verified
**Checkpoint:** 243be21
**Evidence:** conductor/tracks/20261210-coverage-gate-ci/verification/phase-1.md

## Review fix round 1 (F2/F3/F4)

Conductor review round 1 returned PASS WITH FINDINGS (see `review.md`). F1 was resolved
by the primary's Bun 1.4.3 Docker probe (no CI change). F2–F4 fixed in
`src/scripts/coverage-gate.ts` + tests only:

- **F2 (FR-1)** — A changed file with NO coverage entry no longer passes vacuously when
  it is logic-bearing source: `.ts/.tsx/.js/.jsx` under `src/lib`, `src/hooks`,
  `src/app/actions`, `src/collections`, or non-test `src/scripts`, excluding A3
  generated files and test files (`*.test.*`, `__tests__/`). Such a file's added lines
  count as changed and uncovered, so the gate fails and names the file. Docs, test
  files, and non-logic paths with no entry stay vacuous. Implemented as exported
  `isLogicBearingSourcePath` (via new `isTestPath`) consulted in `computeDiffCoverage`
  only when the coverage entry is null. Also: `parseLcov` now fails closed on a
  truncated report — an `SF:` record not terminated by `end_of_record` (EOF or a
  following `SF:`) throws "malformed coverage data: truncated lcov …".
- **F3 (FR-3)** — `readDiffText`'s `--base` path now resolves
  `git merge-base <base> HEAD` first (fail closed with a clear "merge base" error when
  no merge base resolves) and diffs the working tree against that merge-base commit,
  so an advanced base branch cannot pollute the count. `--diff-file` mode untouched;
  in CI the merge base of the PR base sha and the merge commit is the base sha, so CI
  behavior is unchanged.
- **F4 (NFR-3)** — `parseArgs` rejects an empty resolved value for every flag (`--threshold=`,
  `--base=`, `--threshold ""`) with the existing `missing value for <flag>` error, so
  `Number("") === 0` can no longer silently validate as threshold 0.

### New/changed tests (52 total in the file, up from 46)

- Updated the codified-vacuous test: added lines in an absent-from-lcov
  `src/lib/example.ts` now count 2 changed / 0 covered and fail the gate (named in
  `belowThresholdFiles`). New companion: absent docs and `__tests__/*.test.ts` files
  stay vacuous.
- `parseLcov` truncated-record throws (EOF and SF-before-end_of_record).
- `isLogicBearingSourcePath` classification table (logic prefixes true; test files,
  A3 paths, components, docs, `.css` false).
- `runGate`: `--threshold=` and `--base=` exit 1 ("missing value"); spaced
  `--threshold ""` exit 1.
- Temp-git-repo F3 proof: branch from a common base, advance `main` by deleting lines
  `b`/`c` of `src/lib/example.ts`, add one uncovered branch line; `runGate --base main`
  in that repo counts exactly 1 changed / 0 covered (exit 1) — the lines main deleted
  do not pollute the count (two-dot diffing would have counted 3). With the branch
  line covered it passes 1/1. Plus a fail-closed case: unborn `HEAD` → exit 1 with
  "merge base" on stderr. (Both F3 tests carry explicit 30–60s timeouts; the git-repo
  setup exceeds Bun's 5s default per-test timeout on Windows — one intermediate
  failure from that timeout was diagnosed and fixed this way.)

### Results

| Command | Exit | Summary |
| --- | ---: | --- |
| `bun test --coverage src/scripts/__tests__/coverage-gate.test.ts` | 0 | 52 pass / 0 fail, 145 expect() calls. `src\scripts\coverage-gate.ts`: **96.43% funcs / 97.85% lines** (uncovered: `main` entry lines, live-git diff-error branch, one minor parser branch). |
| `bun test --coverage --coverage-reporter=lcov src/scripts/__tests__/coverage-gate.test.ts` | 0 | 52 pass / 0 fail; writes `coverage/lcov.info`. |
| `bun run src/scripts/coverage-gate.ts --base 6efcf637c2b3d109da3be94f462a2cef83d839ad` | 0 | Self-gate PASS: `src/scripts/coverage-gate.ts` 419 changed / 410 covered / **97.9%**; overall 97.9%. The gate's own tests are test files, so under F2 they stay vacuous. |
| `bun run typecheck && bun run lint && bun test --coverage` (CI placeholder env) | 0 | Typecheck clean (301 files); lint clean (301 files); **1007 pass / 0 fail**, 3895 expect() calls across 73 files. |
