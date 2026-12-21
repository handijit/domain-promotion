import { DatabaseSync } from "node:sqlite";

import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import type { GroupId } from "@handijitcom/domain-product";
import {
  createProductService,
  migrateProductSchema,
  systemUnitId,
} from "@handijitcom/domain-product/sqlite";

import type {
  BasketLine,
  Evaluation,
  PromotionEvent,
  RuleInput,
} from "../../lib/index";
import {
  createPromotionService,
  migratePromotionSchema,
} from "../../lib/sqlite";
import type { PromotionServiceOptions } from "../../lib/sqlite";

/** 13 November 2026, 10:00 in Istanbul (a Friday). */
const NOW = Date.parse("2026-11-13T07:00:00.000Z");

/** An id no record has. */
const MISSING = "0193a3c4-7e21-7a3b-9c4d-2f1e0b9a8c7f";

/** A UUIDv7-shaped id for a test's item, sale or return. */
const idOf = (n: number): string =>
  `0193a3c4-7e21-7a3b-9c4d-${n.toString(16).padStart(12, "0")}`;

const sale = (n = 1) => ({ type: "pos.sale", id: idOf(0xa000 + n) });
const receipt = (n = 1) => ({ type: "pos.return", id: idOf(0xb000 + n) });

const openDb = (): DatabaseSync => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  migrateDataTables(db);
  migrateProductSchema(db);
  migratePromotionSchema(db);
  return db;
};

/** The service over a fresh file with domain-product's real catalog, and a clock at `NOW`. */
const setup = (options: PromotionServiceOptions = {}) => {
  const db = openDb();
  let time = NOW;
  const data = createDataContext(db, { now: () => time });
  const catalog = createProductService(data);
  const events: PromotionEvent[] = [];
  const service = createPromotionService(data, {
    catalog,
    onEvent: (event) => events.push(event),
    ...options,
  });
  let products = 0;
  return {
    db,
    data,
    events,
    service,
    setNow: (next: string) => {
      time = Date.parse(next);
    },
    group: (name: string, parentId: string | null = null): string =>
      catalog.groups.save({
        id: null,
        parentId: parentId as GroupId | null,
        name,
      }),
    product: (groupId: string | null = null, brand = "") => {
      products += 1;
      const code = `P${String(products)}`;
      const id = catalog.products.save({
        id: null,
        code,
        name: code,
        groupId: groupId as GroupId | null,
        brand,
        baseUnitId: systemUnitId("adet"),
        variants: [{ id: null, key: "v", sku: code }],
      });
      return {
        product: { type: "product.product", id: id as string },
        variant: {
          type: "product.variant",
          id: catalog.variants.list(id)[0]?.id as string,
        },
      };
    },
    rule: (input: Partial<RuleInput> & Pick<RuleInput, "effect">) =>
      service.rules.save({ name: "Kampanya", ...input }),
  };
};

/** A basket line: `amount` in kuruş for `qty` units, on the test's item number `n`. */
const line = (
  key: string,
  amount: number,
  qty = 1,
  more: Partial<BasketLine> = {}
): BasketLine => ({
  key,
  item: { type: "product.product", id: idOf(key.charCodeAt(0)) },
  qty: Math.round(qty * 10_000),
  amount,
  ...more,
});

const itemOf = (key: string) => line(key, 0).item;

/** Each line's discount, by key. */
const discounts = (evaluation: Evaluation): Record<string, number> =>
  Object.fromEntries(evaluation.lines.map((each) => [each.key, each.discount]));

/** Each candidate's status and reason codes, in priority. */
const verdicts = (evaluation: Evaluation): string[] =>
  evaluation.candidates.map((each) =>
    [each.status, ...each.reasons.map((reason) => reason.code)].join(" ")
  );

/** What a refusal carries. */
const refusal = (work: () => unknown) => {
  try {
    work();
  } catch (error) {
    const { code, message, details, fields } = error as {
      code: string;
      message: string;
      details: { reason: string };
      fields: { field: string; message: string }[];
    };
    return {
      code,
      message,
      reason: details.reason,
      fields: Object.fromEntries(
        fields.map((each) => [each.field, each.message])
      ),
    };
  }
  throw new Error("nothing was refused");
};

export {
  discounts,
  idOf,
  itemOf,
  line,
  MISSING,
  openDb,
  receipt,
  refusal,
  sale,
  setup,
  verdicts,
};
