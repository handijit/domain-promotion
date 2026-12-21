import { describe, expect, test } from "vitest";

import { discounts, itemOf, line, setup, verdicts } from "../support/promotion";

const pct = (pct2: number) => ({ kind: "percent", pct2 }) as const;

describe("sequential and exclusive rules", () => {
  test("each discount comes off what the earlier one left (membership S01)", () => {
    const { rule, service } = setup();
    rule({ name: "Erken kayıt", order: 2, effect: pct(500) });
    rule({ name: "Kardeş", order: 1, effect: pct(1000) });
    const evaluation = service.evaluate({
      basket: { lines: [line("a", 1_001_000)] },
    });
    expect(evaluation.applied.map((each) => [each.name, each.amount])).toEqual([
      ["Kardeş", 100_100],
      ["Erken kayıt", 45_045],
    ]);
    expect(evaluation.total).toBe(855_855);
  });

  test("%10 then %20 of 10.000 TL leaves 7.200 TL, and never below zero", () => {
    const { rule, service } = setup();
    rule({ order: 1, effect: pct(1000) });
    rule({ order: 2, effect: pct(2000) });
    const basket = { lines: [line("a", 1_000_000)] };
    expect(service.evaluate({ basket }).total).toBe(720_000);
    rule({ order: 3, effect: { kind: "amount", amount: 9_000_000 } });
    rule({ order: 4, effect: pct(100) });
    const evaluation = service.evaluate({ basket });
    expect(evaluation.total).toBe(0);
    expect(verdicts(evaluation).at(-1)).toBe("outdone nothingLeft");
  });

  test("a rule that does not combine wins only when it takes more", () => {
    const { rule, service } = setup();
    rule({ name: "Kardeş", order: 1, effect: pct(1000) });
    rule({ name: "Peşin", order: 2, effect: pct(1000) });
    const burs = rule({
      name: "Burs",
      order: 3,
      combine: "best",
      effect: pct(1800),
    });
    const basket = { lines: [line("a", 10_000)] };
    const stacked = service.evaluate({ basket });
    expect(stacked.total).toBe(8100);
    expect(verdicts(stacked)).toEqual([
      "applied",
      "applied",
      "outdone outdoneStack",
    ]);
    service.rules.save({ ...burs, effect: pct(5000) });
    const alone = service.evaluate({ basket });
    expect(alone.total).toBe(5000);
    expect(alone.candidates[0]?.reasons).toEqual([
      { code: "outdoneBy", message: "Burs daha çok indirim sağlıyor." },
    ]);
  });

  test("a tie goes to the option that comes first", () => {
    const { rule, service } = setup();
    rule({ name: "Birleşen", order: 5, effect: pct(1000) });
    const own = { combine: "best", effect: pct(1000) } as const;
    rule({ ...own, name: "Çilek", order: 1 });
    rule({ ...own, name: "Ceviz", order: 1 });
    const evaluation = service.evaluate({
      basket: { lines: [line("a", 100)] },
    });
    expect(evaluation.applied.map((each) => each.name)).toEqual(["Ceviz"]);
  });

  test("buy X pay Y, then the basket's discount on what is left (retail S02)", () => {
    const { rule, service } = setup();
    // Named first in priority, still after the line rules.
    rule({
      name: "Sepet",
      order: 0,
      effect: { kind: "amount", amount: 1000, target: "basket" },
      condition: { minAmount: 10_000 },
    });
    rule({
      name: "3 al 2 öde",
      order: 9,
      effect: { kind: "buyXPayY", buy: 30_000, pay: 20_000 },
      condition: { items: [itemOf("a")] },
    });
    const evaluation = service.evaluate({
      basket: { lines: [line("a", 9000, 3), line("b", 4000)] },
    });
    expect(evaluation.applied).toMatchObject([
      { name: "3 al 2 öde", amount: 3000, lines: [{ key: "a", amount: 3000 }] },
      {
        name: "Sepet",
        amount: 1000,
        lines: [
          { key: "a", amount: 600 },
          { key: "b", amount: 400 },
        ],
      },
    ]);
    expect(discounts(evaluation)).toEqual({ a: 3600, b: 400 });
  });
});

describe("one rule per line (restaurant)", () => {
  test("each line takes its own best rule", () => {
    const { rule, service } = setup({ stacking: "onePerLine" });
    rule({ name: "Öğle", order: 1, effect: pct(1000) });
    rule({
      name: "İçecek",
      order: 2,
      effect: { kind: "fixedPrice", price: 200_000 },
      condition: { items: [itemOf("b")] },
    });
    rule({ name: "Aynı oran", order: 3, effect: pct(1000) });
    const evaluation = service.evaluate({
      basket: { lines: [line("a", 10_000), line("b", 4000), line("c", 0)] },
    });
    expect(evaluation.applied.map((each) => [each.name, each.lines])).toEqual([
      ["Öğle", [{ key: "a", amount: 1000 }]],
      ["İçecek", [{ key: "b", amount: 2000 }]],
    ]);
    expect(verdicts(evaluation)).toEqual([
      "applied",
      "applied",
      "outdone outdoneLines",
    ]);
  });

  test("a menu holds its lines only when it beats their own rules", () => {
    const { rule, service } = setup({ stacking: "onePerLine" });
    rule({ name: "Öğle", order: 1, effect: pct(2000) });
    const menu = rule({
      name: "Menü",
      order: 2,
      effect: {
        kind: "bundle",
        parts: [
          { qty: 10_000, items: [itemOf("a")] },
          { qty: 10_000, items: [itemOf("b")] },
        ],
        price: 10_000,
      },
    });
    rule({
      name: "2 al 1 öde",
      order: 3,
      effect: { kind: "buyXPayY", buy: 20_000, pay: 10_000 },
      condition: { items: [itemOf("d")] },
    });
    const basket = {
      lines: [
        line("a", 10_000),
        line("b", 4000),
        line("c", 1000),
        line("d", 6000, 2),
      ],
    };
    const evaluation = service.evaluate({ basket });
    // Menu 40,00 off against 28,00; the rest of the basket keeps the lunch discount.
    expect(discounts(evaluation)).toEqual({
      a: 2858,
      b: 1142,
      c: 200,
      d: 3000,
    });
    for (const each of evaluation.lines)
      expect(
        evaluation.applied.filter((rule) =>
          rule.lines.some((own) => own.key === each.key)
        ).length
      ).toBeLessThanOrEqual(1);
    service.rules.save({
      ...menu,
      effect: { ...menu.effect, price: 12_000 } as never,
    });
    expect(verdicts(service.evaluate({ basket }))).toEqual([
      "applied",
      "outdone outdoneLines",
      "applied",
    ]);
    expect(
      verdicts(service.evaluate({ basket: { lines: [line("d", 100)] } }))
    ).toEqual(["applied", "blocked noLines", "idle incomplete"]);
  });

  test("two rules that need several lines: the greater saving first", () => {
    const { rule, service } = setup({ stacking: "onePerLine" });
    rule({ name: "5 TL", order: 1, effect: { kind: "amount", amount: 500 } });
    rule({ name: "8 TL", order: 2, effect: { kind: "amount", amount: 800 } });
    const evaluation = service.evaluate({
      basket: { lines: [line("a", 1000), line("b", 1000)] },
    });
    expect(discounts(evaluation)).toEqual({ a: 400, b: 400 });
    expect(verdicts(evaluation)).toEqual(["outdone outdoneLines", "applied"]);
  });

  test("the stacking is one the package knows", () => {
    expect(() => setup({ stacking: "all" as never })).toThrow(TypeError);
  });
});
