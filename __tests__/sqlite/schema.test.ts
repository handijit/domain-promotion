import { DatabaseSync } from "node:sqlite";

import { columnsOf } from "@handijitcom/data";
import { migrateDataTables } from "@handijitcom/data/sqlite";
import {
  defineEngineModule,
  migrateModules,
} from "@handijitcom/engine-kit/sqlite";
import { expect, test } from "vitest";

import {
  migratePromotionSchema,
  PROMOTION_MODULE,
  PROMOTION_SCHEMA_VERSION,
  PROMOTION_TABLES,
  promotionSchemaVersion,
} from "../../lib/sqlite";
import { openDb } from "../support/promotion";

test("one step, idempotent, versioned in promotion_schema", () => {
  const db = new DatabaseSync(":memory:");
  migrateDataTables(db);
  expect(promotionSchemaVersion(db)).toBe(0);
  expect(migratePromotionSchema(db)).toEqual({ from: 0, to: 1 });
  expect(migratePromotionSchema(db, { transaction: (work) => work() })).toEqual(
    { from: 1, to: 1 }
  );
  expect(promotionSchemaVersion(db)).toBe(PROMOTION_SCHEMA_VERSION);
});

test("the declarations and the tables have the same columns", () => {
  const db = openDb();
  for (const table of Object.values(PROMOTION_TABLES))
    expect(
      db
        .prepare(`SELECT name FROM pragma_table_info('${table.name}')`)
        .all()
        .map((row) => row.name as string)
        .sort()
    ).toEqual(Object.keys(columnsOf(table)).sort());
});

test("an engine's migration chain takes the module", () => {
  const db = new DatabaseSync(":memory:");
  migrateDataTables(db);
  migrateModules(db, [defineEngineModule(PROMOTION_MODULE)]);
  expect(promotionSchemaVersion(db)).toBe(PROMOTION_SCHEMA_VERSION);
});
