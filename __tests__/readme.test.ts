import { DatabaseSync } from "node:sqlite";

import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import { expect, test } from "vitest";

import { createPromotionService, migratePromotionSchema } from "../lib/sqlite";
import { idOf, itemOf, sale } from "./support/promotion";

// The README's quick start, as written there.
test("quick start", () => {
  const coffee = itemOf("a");
  const wine = { type: "product.variant", id: idOf(1) };
  const db = new DatabaseSync(":memory:");
  migrateDataTables(db);
  migratePromotionSchema(db);
  const promotion = createPromotionService(createDataContext(db));

  promotion.rules.save({
    name: "İkinci üründe %50",
    effect: { kind: "nthUnit", nth: 20_000, pct2: 5000 },
    condition: { validTo: "2026-12-31", excludeFlags: ["alcohol"] },
  });

  const evaluation = promotion.evaluate({
    basket: {
      at: "2026-12-22T18:30",
      lines: [
        { key: "1", item: coffee, qty: 20_000, amount: 40_000 },
        {
          key: "2",
          item: wine,
          qty: 10_000,
          amount: 90_000,
          flags: ["alcohol"],
        },
      ],
    },
  });
  expect(evaluation.discount).toBe(10_000);
  expect(promotion.apply(sale(), evaluation)).toHaveLength(1);
});
