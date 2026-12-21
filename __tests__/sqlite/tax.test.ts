import { asKurus, asPct2, asPrice4, asQty4, sum } from "@handijitcom/decimal";
import { calculateDocument } from "@handijitcom/domain-tax";
import { expect, test } from "vitest";

import { line, setup } from "../support/promotion";

// The package spreads a discount over the lines; the tax of each line is domain-tax's, on the
// line's own rate. The two must agree to the kuruş on a receipt with several rates.
test("a basket discount on VAT-included prices lowers each rate's base", () => {
  const { rule, service } = setup();
  rule({ effect: { kind: "amount", amount: 1000, target: "basket" } });
  const goods = [
    { key: "a", amount: 10_100, vatRate: 100 },
    { key: "b", amount: 5_501, vatRate: 1000 },
    { key: "c", amount: 11_999, vatRate: 2000 },
  ];
  const evaluation = service.evaluate({
    basket: { lines: goods.map((each) => line(each.key, each.amount)) },
  });
  const document = calculateDocument({
    date: "2026-11-13",
    pricesIncludeVat: true,
    lines: goods.map((each, index) => ({
      quantity: asQty4(10_000),
      unitPrice: asPrice4(each.amount * 100),
      discountAmount: asKurus(evaluation.lines[index]?.discount as number),
      vatRate: asPct2(each.vatRate),
    })),
  });
  expect(document.issues).toEqual([]);
  expect(document.lines.map((each) => each.net)).toEqual(
    evaluation.lines.map((each) => each.net)
  );
  // Base and VAT of every rate add up to what the customer pays.
  expect(sum(document.lines.map((each) => each.base + each.vat))).toBe(
    evaluation.total
  );
  expect(evaluation.total).toBe(26_600);
});
