# Conductor Roadmap

<!-- next-rm-id: 11 -->

> Planned and future work. The roadmap stores **intent** — ordering, priority,
> and dependencies — not live state. `conductor-status` joins every entry whose
> `track` column is filled to that track's real metadata and registry state, so
> this file never has to be kept in sync by hand. Reorder rows within a bucket
> to set sequence. The roadmap is forward-looking: when a track completes, the
> completion commit removes its row — there is no Done bucket. Abandoned tracks
> move to `Dropped` with an `abandoned after <track-id>` reason. Use
> `conductor-roadmap` to add, refine, promote, or drop items; do not hand-edit
> the `id` or `track` columns.

## Now

| id | title | type | priority | depends_on | track | origin |
| --- | --- | --- | --- | --- | --- | --- |
| RM-001 | Enforce the 80% new-code coverage gate in CI | chore | high | — | [20261210-coverage-gate-ci](./tracks/20261210-coverage-gate-ci/index.md) | user |
| RM-002 | Automate verified Postgres backups and restore drills | chore | high | — | — | user |

## Next

| id | title | type | priority | depends_on | track | origin |
| --- | --- | --- | --- | --- | --- | --- |
| RM-003 | Adopt automated axe accessibility checks in E2E | chore | medium | — | — | user |
| RM-004 | Add email capture and new-comment notifications | feature | medium | — | — | user |
| RM-005 | Auto-translate Indonesian taxonomy and review titles | feature | medium | — | — | user |
| RM-006 | Add Dependabot for npm, GitHub Actions, and Docker updates | chore | medium | — | — | user |

## Later

| id | title | type | priority | depends_on | track | origin |
| --- | --- | --- | --- | --- | --- | --- |
| RM-007 | Add local bookmarks and reading progress without accounts | feature | low | — | — | user |
| RM-008 | Enrich book metadata and covers via ISBN lookup | feature | low | — | — | user |
| RM-009 | Send and receive Webmentions on review posts | feature | low | — | — | user |
| RM-010 | Add PR performance-budget checks to CI | chore | low | — | — | user |

## Dropped

| id | title | reason |
| --- | --- | --- |
