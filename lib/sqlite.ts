// The campaign rules and their ledger over a program's node:sqlite file: table declarations,
// migration and the service. The list below IS the entry's public contract; this file holds no
// logic.
import type {
  PromotionCatalogPort,
  PromotionServiceOptions,
} from "./sqlite/context";
import {
  migratePromotionSchema,
  PROMOTION_MODULE,
  PROMOTION_SCHEMA_SQL,
  PROMOTION_SCHEMA_STEPS,
  PROMOTION_SCHEMA_VERSION,
  promotionSchemaVersion,
} from "./sqlite/schema";
import type { MigratePromotionOptions } from "./sqlite/schema";
import { createPromotionService } from "./sqlite/service";
import { PROMOTION_TABLES } from "./sqlite/tables";

export {
  createPromotionService,
  migratePromotionSchema,
  PROMOTION_MODULE,
  PROMOTION_SCHEMA_SQL,
  PROMOTION_SCHEMA_STEPS,
  PROMOTION_SCHEMA_VERSION,
  PROMOTION_TABLES,
  promotionSchemaVersion,
};
export type {
  MigratePromotionOptions,
  PromotionCatalogPort,
  PromotionServiceOptions,
};
export type { SubjectMove, SubjectMover } from "./sqlite/subject-move";
