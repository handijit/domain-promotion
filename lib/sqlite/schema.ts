import {
  COMMON_COLUMNS_SQL,
  migrateModule,
  moduleSchemaVersion,
  SEARCH_COLUMN_SQL,
} from "@handijitcom/data/sqlite";
import type { SqlConnection, Transaction } from "@handijitcom/data/sqlite";

import { PROMOTION_TABLES } from "./tables";

const CURRENCY =
  "currency TEXT NOT NULL CHECK (length(currency) BETWEEN 3 AND 8)";

/**
 * Version 1 of the module's tables (declared in `PROMOTION_TABLES`).
 *
 * - The one unique key, a rule's folded `code_key`, holds among live rows only.
 * - A rule's lists are rows of `promotion_rule_scope`; its weekdays, its fact names and the parts
 *   of a "bought together" effect are short JSON lists kept with the rule.
 * - Money is `Kurus` in the rule's (or the basket's) currency, a unit price `Price4`, a quantity
 *   `Qty4`, a rate `Pct2`; no column is derived.
 * - The ledger `promotion_applied` is only ever added to; its link column is `reversed_by` (the
 *   row that took it back). A return's row carries the returned quantity and an amount below
 *   zero.
 */
const PROMOTION_SCHEMA_SQL = `
CREATE TABLE promotion_rule (
  ${COMMON_COLUMNS_SQL},
  code TEXT,
  code_key TEXT,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  note TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  mode TEXT NOT NULL CHECK (mode IN ('automatic', 'optional')),
  combine TEXT NOT NULL CHECK (combine IN ('sequential', 'best')),
  sort_order INTEGER NOT NULL DEFAULT 0 CHECK (sort_order BETWEEN 0 AND 1000000),
  ${CURRENCY},
  effect_kind TEXT NOT NULL CHECK (effect_kind IN
    ('percent', 'amount', 'fixedPrice', 'buyXPayY', 'nthUnit', 'bundle')),
  effect_target TEXT CHECK (effect_target IN ('lines', 'basket')),
  effect_pct2 INTEGER CHECK (effect_pct2 BETWEEN 1 AND 10000),
  effect_amount INTEGER CHECK (effect_amount > 0),
  effect_price INTEGER CHECK (effect_price >= 0),
  buy_qty INTEGER CHECK (buy_qty > 0),
  pay_qty INTEGER CHECK (pay_qty > 0),
  nth_qty INTEGER CHECK (nth_qty >= 20000),
  bundle_price INTEGER CHECK (bundle_price >= 0),
  bundle_parts TEXT NOT NULL DEFAULT '[]',
  valid_from TEXT,
  valid_to TEXT,
  weekdays TEXT NOT NULL DEFAULT '[]',
  time_from TEXT,
  time_to TEXT,
  min_amount INTEGER CHECK (min_amount > 0),
  min_qty INTEGER CHECK (min_qty > 0),
  facts TEXT NOT NULL DEFAULT '[]',
  ${SEARCH_COLUMN_SQL},
  CHECK ((code IS NULL) = (code_key IS NULL)),
  CHECK ((time_from IS NULL) = (time_to IS NULL)),
  CHECK (valid_to IS NULL OR valid_from IS NULL OR valid_to >= valid_from),
  CHECK (CASE effect_kind
    WHEN 'percent' THEN effect_pct2 IS NOT NULL AND effect_target IS NOT NULL
    WHEN 'amount' THEN effect_amount IS NOT NULL AND effect_target IS NOT NULL
    WHEN 'fixedPrice' THEN effect_price IS NOT NULL
    WHEN 'buyXPayY' THEN pay_qty < buy_qty
    WHEN 'nthUnit' THEN nth_qty IS NOT NULL AND effect_pct2 IS NOT NULL
    ELSE (bundle_price IS NULL) <> (effect_pct2 IS NULL)
  END)
);
CREATE UNIQUE INDEX promotion_rule_code_idx ON promotion_rule (code_key)
  WHERE deleted_at IS NULL AND code_key IS NOT NULL;

CREATE TABLE promotion_rule_scope (
  ${COMMON_COLUMNS_SQL},
  rule_id TEXT NOT NULL REFERENCES promotion_rule (id),
  kind TEXT NOT NULL CHECK (kind IN ('item', 'group', 'brand', 'flag')),
  is_excluded INTEGER NOT NULL DEFAULT 0 CHECK (is_excluded IN (0, 1)),
  ref_type TEXT,
  ref_id TEXT NOT NULL CHECK (length(ref_id) BETWEEN 1 AND 80),
  CHECK ((kind = 'item') = (ref_type IS NOT NULL)),
  CHECK (kind <> 'brand' OR is_excluded = 0),
  CHECK (kind <> 'flag' OR is_excluded = 1)
);
CREATE INDEX promotion_rule_scope_rule_idx ON promotion_rule_scope (rule_id)
  WHERE deleted_at IS NULL;

CREATE TABLE promotion_applied (
  ${COMMON_COLUMNS_SQL},
  batch_id TEXT NOT NULL CHECK (length(batch_id) = 36),
  subject_type TEXT NOT NULL CHECK (length(subject_type) BETWEEN 3 AND 64),
  subject_id TEXT NOT NULL CHECK (length(subject_id) = 36),
  rule_id TEXT NOT NULL REFERENCES promotion_rule (id),
  rule_version INTEGER NOT NULL CHECK (rule_version >= 1),
  rule_name TEXT NOT NULL,
  line_key TEXT NOT NULL,
  qty INTEGER NOT NULL,
  amount INTEGER NOT NULL,
  ${CURRENCY},
  rate INTEGER CHECK (rate > 0),
  rate_date TEXT,
  return_of TEXT REFERENCES promotion_applied (id),
  source_type TEXT,
  source_id TEXT,
  reason TEXT,
  reverses TEXT REFERENCES promotion_applied (id),
  reversed_by TEXT REFERENCES promotion_applied (id),
  CHECK ((rate IS NULL) = (rate_date IS NULL)),
  CHECK ((return_of IS NULL) = (source_type IS NULL)),
  CHECK ((source_type IS NULL) = (source_id IS NULL))
);
CREATE INDEX promotion_applied_subject_idx ON promotion_applied (subject_type, subject_id);
CREATE INDEX promotion_applied_rule_idx ON promotion_applied (rule_id);
CREATE INDEX promotion_applied_created_idx ON promotion_applied (created_at);
`;

/** The module's steps, one per version. */
const PROMOTION_SCHEMA_STEPS: readonly string[] = Object.freeze([
  PROMOTION_SCHEMA_SQL,
]);

/** The version this package's service expects. */
const PROMOTION_SCHEMA_VERSION = PROMOTION_SCHEMA_STEPS.length;

/** Options of `migratePromotionSchema`. */
type MigratePromotionOptions = {
  /** The host's transaction helper; default savepoints, which nest in the host's transaction. */
  transaction?: Transaction;
};

/**
 * Brings the module's tables to `PROMOTION_SCHEMA_VERSION` with `@handijitcom/data`'s module
 * migration (version in `promotion_schema`), inside one transaction. Idempotent. Call it from a
 * step of the host's migration chain after `migrateDataTables`. A database newer than this package
 * throws data's `SchemaTooNewError` instead of being changed.
 */
const migratePromotionSchema = (
  db: SqlConnection,
  { transaction }: MigratePromotionOptions = {}
): { from: number; to: number } =>
  migrateModule(db, {
    name: "promotion",
    steps: PROMOTION_SCHEMA_STEPS,
    ...(transaction === undefined ? {} : { transaction }),
  });

/**
 * The module as an engine's migration chain takes it (`@handijitcom/engine-kit`'s
 * `defineEngineModule`): its name, layer, tables and steps.
 */
const PROMOTION_MODULE = Object.freeze({
  name: "promotion",
  layer: "domain",
  tables: Object.freeze(Object.values(PROMOTION_TABLES)),
  steps: PROMOTION_SCHEMA_STEPS,
} as const);

/** The version of the module's tables in `db` (0: none). Reads only. */
const promotionSchemaVersion = (db: SqlConnection): number =>
  moduleSchemaVersion(db, "promotion");

export {
  migratePromotionSchema,
  PROMOTION_MODULE,
  PROMOTION_SCHEMA_SQL,
  PROMOTION_SCHEMA_STEPS,
  PROMOTION_SCHEMA_VERSION,
  promotionSchemaVersion,
};
export type { MigratePromotionOptions };
