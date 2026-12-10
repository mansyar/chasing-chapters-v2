import * as migration_20251204_082129_add_commenters_and_update_comments from './20251204_082129_add_commenters_and_update_comments';
import * as migration_20251206_170543 from './20251206_170543';
import * as migration_20251206_191512 from './20251206_191512';
import * as migration_20251214_135240 from './20251214_135240';
import * as migration_20251217_095543_add_blur_data_url_to_media from './20251217_095543_add_blur_data_url_to_media';
import * as migration_20261008_015213_payload_390_schema_delta from './20261008_015213_payload_390_schema_delta';
import * as migration_20261008_060518_add_translation_status_fields from './20261008_060518_add_translation_status_fields';
import * as migration_20261008_131000_commenters_email_hash_fix from './20261008_131000_commenters_email_hash_fix';
import * as migration_20261009_195737_add_spam_signals_to_comments from './20261009_195737_add_spam_signals_to_comments';
import * as migration_20261021_140330_add_english_updated_at from './20261021_140330_add_english_updated_at';
import * as migration_20261023_193922_localize_taxonomy_and_reading_list_content from './20261023_193922_localize_taxonomy_and_reading_list_content';
import * as migration_20261023_195302_relax_localized_name_columns from './20261023_195302_relax_localized_name_columns';
import * as migration_20261024_023532_add_publish_at from './20261024_023532_add_publish_at';
import * as migration_20261210_043107_add_review_isbn from './20261210_043107_add_review_isbn';

export const migrations = [
  {
    up: migration_20251204_082129_add_commenters_and_update_comments.up,
    down: migration_20251204_082129_add_commenters_and_update_comments.down,
    name: '20251204_082129_add_commenters_and_update_comments',
  },
  {
    up: migration_20251206_170543.up,
    down: migration_20251206_170543.down,
    name: '20251206_170543',
  },
  {
    up: migration_20251206_191512.up,
    down: migration_20251206_191512.down,
    name: '20251206_191512',
  },
  {
    up: migration_20251214_135240.up,
    down: migration_20251214_135240.down,
    name: '20251214_135240',
  },
  {
    up: migration_20251217_095543_add_blur_data_url_to_media.up,
    down: migration_20251217_095543_add_blur_data_url_to_media.down,
    name: '20251217_095543_add_blur_data_url_to_media',
  },
  {
    up: migration_20261008_015213_payload_390_schema_delta.up,
    down: migration_20261008_015213_payload_390_schema_delta.down,
    name: '20261008_015213_payload_390_schema_delta',
  },
  {
    up: migration_20261008_060518_add_translation_status_fields.up,
    down: migration_20261008_060518_add_translation_status_fields.down,
    name: '20261008_060518_add_translation_status_fields',
  },
  {
    up: migration_20261008_131000_commenters_email_hash_fix.up,
    down: migration_20261008_131000_commenters_email_hash_fix.down,
    name: '20261008_131000_commenters_email_hash_fix',
  },
  {
    up: migration_20261009_195737_add_spam_signals_to_comments.up,
    down: migration_20261009_195737_add_spam_signals_to_comments.down,
    name: '20261009_195737_add_spam_signals_to_comments',
  },
  {
    up: migration_20261021_140330_add_english_updated_at.up,
    down: migration_20261021_140330_add_english_updated_at.down,
    name: '20261021_140330_add_english_updated_at',
  },
  {
    up: migration_20261023_193922_localize_taxonomy_and_reading_list_content.up,
    down: migration_20261023_193922_localize_taxonomy_and_reading_list_content.down,
    name: '20261023_193922_localize_taxonomy_and_reading_list_content',
  },
  {
    up: migration_20261023_195302_relax_localized_name_columns.up,
    down: migration_20261023_195302_relax_localized_name_columns.down,
    name: '20261023_195302_relax_localized_name_columns',
  },
  {
    up: migration_20261024_023532_add_publish_at.up,
    down: migration_20261024_023532_add_publish_at.down,
    name: '20261024_023532_add_publish_at',
  },
  {
    up: migration_20261210_043107_add_review_isbn.up,
    down: migration_20261210_043107_add_review_isbn.down,
    name: '20261210_043107_add_review_isbn'
  },
];
