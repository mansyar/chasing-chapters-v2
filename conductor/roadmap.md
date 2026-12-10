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

## Next

| id | title | type | priority | depends_on | track | origin |
| --- | --- | --- | --- | --- | --- | --- |
| RM-003 | Adopt automated axe accessibility checks in E2E | chore | medium | — | 20261210-axe-accessibility-e2e | user |

## Later

| id | title | type | priority | depends_on | track | origin |
| --- | --- | --- | --- | --- | --- | --- |
| RM-007 | Add local bookmarks and reading progress without accounts | feature | low | — | — | user |
| RM-009 | Send and receive Webmentions on review posts | feature | low | — | — | user |
| RM-010 | Add PR performance-budget checks to CI | chore | low | — | — | user |

## Dropped

| id | title | reason |
| --- | --- | --- |
| RM-002 | Automate verified Postgres backups and restore drills | abandoned after 20261210-postgres-backups-restore-drills (Coolify already automates Postgres backups to R2; user judged the verification/drill track unnecessary) |
| RM-004 | Add email capture and new-comment notifications | dropped by user 2026-12-10 (email capture and comment notifications judged unnecessary) |
| RM-005 | Auto-translate Indonesian taxonomy and review titles | dropped by user 2026-12-10 (auto-translating Indonesian taxonomy/titles judged unnecessary; hand-supplied ID values kept) |
