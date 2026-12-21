import { expect, test } from "vitest";

import * as pure from "../lib/index";
import * as sqlite from "../lib/sqlite";

// The public surface of every entry, name for name (NPM_PACKAGE.md section 12).
test("each entry exposes exactly the documented names", () => {
  expect(Object.keys(pure).sort()).toEqual([
    "BASE_CURRENCY",
    "CANDIDATE_STATUSES",
    "COMBINE_MODES",
    "DEFAULT_PAGE",
    "EFFECT_KINDS",
    "EFFECT_TARGETS",
    "ITEM_TYPES",
    "LIMITS",
    "PROMOTION_RECORD_TYPES",
    "PROMOTION_REFUSAL_CODES",
    "PROMOTION_TEXTS",
    "PromotionError",
    "RULE_MODES",
    "STACKING_MODES",
    "byPriority",
    "checkEvaluateInput",
    "evaluateRules",
    "isPromotionError",
    "isRecordRef",
    "promotionError",
    "returnShare",
    "revivePromotionError",
    "validateRuleInput",
  ]);
  expect(Object.keys(sqlite).sort()).toEqual([
    "PROMOTION_MODULE",
    "PROMOTION_SCHEMA_SQL",
    "PROMOTION_SCHEMA_STEPS",
    "PROMOTION_SCHEMA_VERSION",
    "PROMOTION_TABLES",
    "createPromotionService",
    "migratePromotionSchema",
    "promotionSchemaVersion",
  ]);
});

test("every kind has its label", () => {
  const { labels } = pure.PROMOTION_TEXTS;
  expect(Object.keys(labels.effect)).toEqual([...pure.EFFECT_KINDS]);
  expect(Object.keys(labels.combine)).toEqual([...pure.COMBINE_MODES]);
  expect(Object.keys(labels.mode)).toEqual([...pure.RULE_MODES]);
  expect(Object.keys(labels.target)).toEqual([...pure.EFFECT_TARGETS]);
  expect(Object.keys(labels.status)).toEqual([...pure.CANDIDATE_STATUSES]);
});
