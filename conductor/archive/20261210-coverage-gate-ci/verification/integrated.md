# Integrated Verification — 20261210-coverage-gate-ci

- Track: Enforce the 80% New-Code Coverage Gate in CI
- Branch: `t3/coverage-gate-ci`
- Head at verification: `2592045` (phase 1 verified checkpoint `243be21` + state commit)
- Base: `main` @ `6efcf637c2b3d109da3be94f462a2cef83d839ad`
- Date: 2026-12-10
- Env: CI placeholder env from `.github/workflows/ci.yml` (secret-free values:
  `DATABASE_URI`, `PAYLOAD_SECRET`, `R2_*` placeholders only)
- Bun: local 1.4.5 (CI pins 1.4.3; lcov reporter probed locally — see phase-1 evidence)

## Results

| Layer | Command | Exit | Summary |
| --- | --- | ---: | --- |
| static | `bun run lint` | 0 | Checked 301 files, no fixes |
| static | `bun run typecheck` | 0 | No type errors in 284 files |
| static | `bun run build` | 0 | Production build completed |
| unit | `bun test --coverage --coverage-reporter=lcov` | 0 | 1001 pass / 0 fail, 3862 expect() calls, 73 files (single coverage pass) |
| gate | `bun run src/scripts/coverage-gate.ts --base main` | 0 | PASS — `src/scripts/coverage-gate.ts` 372 changed / 357 covered / 96.0%; overall 96.0% |
| e2e | `bun run test:e2e` | skipped | Not required: track touches CI/scripts/docs only, no user-facing flows (per `conductor/workflow.md` Commands table) |

**Result:** PASS — integrated verification on the track branch passes.
