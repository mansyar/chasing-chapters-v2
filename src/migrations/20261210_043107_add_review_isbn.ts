import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "reviews" ADD COLUMN "isbn" varchar;
  ALTER TABLE "_reviews_v" ADD COLUMN "version_isbn" varchar;`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "reviews" DROP COLUMN "isbn";
  ALTER TABLE "_reviews_v" DROP COLUMN "version_isbn";`)
}
