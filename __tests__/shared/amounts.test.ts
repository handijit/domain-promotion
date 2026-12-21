import { expect, test } from "vitest";

import type { Rule } from "../../lib/index";
import {
  byPriority,
  isPromotionError,
  PROMOTION_TEXTS,
  promotionError,
  returnShare,
  revivePromotionError,
} from "../../lib/index";

test("partial returns of a line add up to its amount", () => {
  for (const amount of [0, 1, 2, 100, 9_999])
    for (const steps of [
      [1, 1, 1, 1, 1, 1, 1],
      [3, 4],
      [2, 2, 2, 1],
    ]) {
      let returnedQty = 0;
      let returnedAmount = 0;
      for (const step of steps) {
        const share = returnShare({
          amount,
          qty: 7,
          returnedQty,
          returnedAmount,
          returning: step,
        });
        expect(share).toBeGreaterThanOrEqual(0);
        returnedQty += step;
        returnedAmount += share;
      }
      expect(returnedAmount).toBe(amount);
    }
});

test("a share never goes below zero, and wrong numbers are refused", () => {
  expect(
    returnShare({
      amount: 10,
      qty: 10,
      returnedQty: 1,
      returnedAmount: 5,
      returning: 1,
    })
  ).toBe(0);
  for (const wrong of [
    { amount: 1, qty: 0, returning: 0 },
    { amount: 1, qty: 1, returning: 2 },
    { amount: -1, qty: 1, returning: 1 },
    { amount: 1, qty: 1, returning: 0.5 },
    { amount: 1, qty: 1, returnedAmount: 2, returning: 1 },
  ])
    expect(() => returnShare(wrong)).toThrow(RangeError);
});

test("a refusal crosses a process with its code, fields and reason", () => {
  const error = promotionError(
    PROMOTION_TEXTS,
    "invalid",
    {},
    { name: "Bu alan zorunlu." }
  );
  const revived = revivePromotionError(
    JSON.parse(JSON.stringify(error)) as never
  );
  expect(isPromotionError(revived)).toBe(true);
  expect(isPromotionError(new Error("x"))).toBe(false);
  expect(revived).toMatchObject({
    code: "INVALID",
    details: { reason: "invalid" },
    fields: [{ field: "name", message: "Bu alan zorunlu." }],
  });
});

test("rules of one order and name stand by their ids, either way round", () => {
  const rule = (id: string) =>
    ({ id, name: "Kış", order: 1 }) as unknown as Rule;
  expect(byPriority(rule("a"), rule("b"))).toBe(-1);
  expect(byPriority(rule("b"), rule("a"))).toBe(1);
});
