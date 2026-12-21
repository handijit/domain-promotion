import { describe, expect, test } from "vitest";

import type { ConditionInput } from "../../lib/index";
import { createPromotionService } from "../../lib/sqlite";
import {
  discounts,
  itemOf,
  line,
  MISSING,
  setup,
  verdicts,
} from "../support/promotion";

const HALF = { kind: "percent", pct2: 5000 } as const;

/** The verdict of one %50 rule with `condition` at each wall time. */
const at = (condition: ConditionInput, ...times: string[]): string[] => {
  const { rule, service } = setup();
  rule({ effect: HALF, condition });
  return times.flatMap((time) =>
    verdicts(
      service.evaluate({ basket: { lines: [line("a", 100)], at: time } })
    )
  );
};

describe("dates and hours", () => {
  test("both days are whole", () => {
    expect(
      at(
        { validFrom: "2026-11-13", validTo: "2026-11-14" },
        "2026-11-12T23:59",
        "2026-11-13T00:00",
        "2026-11-14T23:59",
        "2026-11-15T00:00"
      )
    ).toEqual(["blocked notStarted", "applied", "applied", "blocked ended"]);
  });

  test("an hour window starts on its first minute and ends before its last", () => {
    expect(
      at(
        { timeFrom: "12:00", timeTo: "14:00", days: [5] },
        "2026-11-13T11:59",
        "2026-11-13T12:00",
        "2026-11-13T13:59",
        "2026-11-13T14:00",
        "2026-11-14T12:00"
      )
    ).toEqual([
      "blocked wrongTime",
      "applied",
      "applied",
      "blocked wrongTime",
      "blocked wrongDay",
    ]);
  });

  test("a window past midnight belongs to the day it starts on", () => {
    // Friday 22:00 to 02:00, on 13 November only.
    expect(
      at(
        {
          timeFrom: "22:00",
          timeTo: "02:00",
          days: [5],
          validFrom: "2026-11-13",
          validTo: "2026-11-13",
        },
        "2026-11-13T01:00",
        "2026-11-13T21:59",
        "2026-11-13T22:00",
        "2026-11-14T01:59",
        "2026-11-14T02:00",
        "2026-11-14T22:00"
      )
    ).toEqual([
      "blocked notStarted wrongDay",
      "blocked wrongTime",
      "applied",
      "applied",
      "blocked ended wrongDay wrongTime",
      "blocked ended wrongDay",
    ]);
  });

  test("the day is the company's, not UTC's", () => {
    const condition = { validFrom: "2026-11-14" };
    const lines = [line("a", 100)];
    for (const [timeZone, expected] of [
      [undefined, "applied"],
      ["Europe/London", "blocked notStarted"],
    ] as const) {
      const { rule, service, setNow } = setup(
        timeZone === undefined ? {} : { timeZone }
      );
      rule({ effect: HALF, condition });
      setNow("2026-11-13T20:59:59.000Z");
      expect(verdicts(service.evaluate({ basket: { lines } }))).toEqual([
        "blocked notStarted",
      ]);
      setNow("2026-11-13T21:00:00.000Z");
      const evaluation = service.evaluate({ basket: { lines } });
      expect(verdicts(evaluation)).toEqual([expected]);
      expect(evaluation.input.basket.at).toBe(
        timeZone === undefined ? "2026-11-14T00:00" : "2026-11-13T21:00"
      );
    }
  });

  test("the sentences name the day, the days and the hours", () => {
    const { rule, service } = setup();
    rule({
      effect: HALF,
      condition: {
        validFrom: "2026-12-01",
        days: [6, 7],
        timeFrom: "09:00",
        timeTo: "11:00",
      },
    });
    const [candidate] = service.evaluate({
      basket: { lines: [line("a", 100)], at: "2026-11-13T12:00" },
    }).candidates;
    expect(candidate?.reasons.map((reason) => reason.message)).toEqual([
      "01.12.2026 tarihinde başlıyor.",
      "Yalnız şu günlerde geçerli: Cmt, Paz.",
      "Yalnız 09:00–11:00 saatleri arasında geçerli.",
    ]);
  });
});

describe("scope", () => {
  test("items, variants, groups below a group and brands", () => {
    const { rule, service, group, product } = setup();
    const food = group("Gıda");
    const dairy = group("Süt", food);
    const milk = product(dairy, "Işık");
    const soap = product(null, "Temiz");
    const evaluate = (condition: ConditionInput) => {
      const saved = rule({ effect: HALF, condition });
      const answer = discounts(
        service.evaluate({
          basket: {
            lines: [
              line("a", 100, 1, { item: milk.product }),
              line("b", 100, 1, { item: milk.variant }),
              line("c", 100, 1, { item: soap.variant }),
              line("d", 100, 1, { groupId: dairy, brand: " ışık " }),
              line("e", 100, 1, {
                item: { type: "product.variant", id: MISSING },
              }),
              line("f", 100, 1, {
                item: { type: "membership.service", id: MISSING },
              }),
            ],
          },
        })
      );
      service.rules.remove(saved.id, saved.version);
      return Object.keys(answer)
        .filter((key) => (answer[key] as number) > 0)
        .join("");
    };
    expect(evaluate({ items: [milk.product] })).toBe("ab");
    expect(evaluate({ items: [milk.variant] })).toBe("b");
    expect(evaluate({ groups: [food] })).toBe("abd");
    expect(evaluate({ brands: ["IŞIK"] })).toBe("abd");
    expect(evaluate({ excludeItems: [milk.product] })).toBe("cdef");
    expect(evaluate({ excludeGroups: [food] })).toBe("cef");
    expect(evaluate({ groups: [food], excludeItems: [milk.variant] })).toBe(
      "ad"
    );
    expect(evaluate({})).toBe("abcdef");
  });

  test("a group tree a merge left with a cycle still ends", () => {
    const { rule, service } = setup({
      catalog: {
        groups: {
          list: () => [
            { id: "g1", parentId: "g2" },
            { id: "g2", parentId: "g1" },
          ],
        },
        products: { get: () => ({ groupId: "g1", brand: "" }) },
        variants: { get: () => null },
      },
    });
    rule({ effect: HALF });
    expect(
      service.evaluate({ basket: { lines: [line("a", 100)] } }).discount
    ).toBe(50);
  });

  test("a flag a rule leaves out, and a line no rule may touch", () => {
    const { rule, service } = setup();
    rule({
      effect: { kind: "amount", amount: 1000, target: "basket" },
      condition: { minAmount: 5000, excludeFlags: ["alcohol", "tobacco"] },
    });
    const wine = line("b", 4000, 1, { flags: ["alcohol"] });
    const basket = (amount: number, more = {}) => ({
      basket: { lines: [line("a", amount, 1, more), wine] },
    });
    // Neither the threshold nor the discount sees the wine.
    expect(verdicts(service.evaluate(basket(4999)))).toEqual([
      "blocked minAmount",
    ]);
    expect(discounts(service.evaluate(basket(5000)))).toEqual({
      a: 1000,
      b: 0,
    });
    expect(
      verdicts(service.evaluate(basket(5000, { excluded: true })))
    ).toEqual(["blocked noLines"]);
  });
});

describe("thresholds, currency, facts and choice", () => {
  test("the least amount and quantity of the matching lines", () => {
    const { rule, service } = setup();
    rule({
      effect: HALF,
      condition: { items: [itemOf("a")], minAmount: 1000, minQty: 25_000 },
    });
    const evaluation = service.evaluate({
      basket: { lines: [line("a", 999, 2), line("b", 9999, 9)] },
    });
    expect(evaluation.candidates[0]?.reasons).toEqual([
      {
        code: "minAmount",
        message: expect.stringMatching(/en az .*10,00/) as string,
      },
      { code: "minQty", message: "Kapsamdaki miktar en az 2,5 olmalı." },
    ]);
    expect(
      verdicts(service.evaluate({ basket: { lines: [line("a", 1000, 2.5)] } }))
    ).toEqual(["applied"]);
  });

  test("a rule with money applies in its own currency only", () => {
    const { rule, service } = setup();
    rule({ order: 1, effect: HALF });
    rule({ order: 2, effect: { kind: "amount", amount: 1 } });
    rule({ order: 3, effect: { kind: "fixedPrice", price: 1 } });
    rule({ order: 4, effect: HALF, condition: { minAmount: 1 } });
    const parts = [
      { qty: 10_000, items: [itemOf("a")] },
      { qty: 10_000, items: [itemOf("a")] },
    ];
    rule({ order: 5, effect: { kind: "bundle", parts, price: 1 } });
    rule({ order: 6, effect: { kind: "bundle", parts, pct2: 100 } });
    rule({
      order: 7,
      effect: { kind: "amount", amount: 1 },
      currency: "EUR",
    });
    expect(
      verdicts(
        service.evaluate({
          basket: {
            lines: [line("a", 100, 2)],
            currency: "EUR",
            rate: 48_000_000,
            rateDate: "2026-11-13",
          },
        })
      )
    ).toEqual([
      "applied",
      "blocked currency",
      "blocked currency",
      "blocked currency",
      "blocked currency",
      "applied",
      "applied",
    ]);
  });

  test("facts the program declares, and a rule the user picks", () => {
    const { rule, service } = setup({ facts: { hasSibling: "Kardeş kaydı" } });
    const { id } = rule({
      effect: HALF,
      mode: "optional",
      condition: { facts: ["hasSibling"] },
    });
    const basket = { lines: [line("a", 100)] };
    expect(service.evaluate({ basket }).candidates[0]).toMatchObject({
      status: "blocked",
      reasons: [{ code: "fact", message: "Koşul sağlanmıyor: Kardeş kaydı." }],
    });
    const facts = { hasSibling: true };
    expect(verdicts(service.evaluate({ basket, facts }))).toEqual([
      "available pick",
    ]);
    expect(
      verdicts(service.evaluate({ basket, facts, selected: [id, id] }))
    ).toEqual(["applied"]);
  });

  test("a fact a program no longer declares keeps the rule off", () => {
    const { rule, service, data } = setup({ facts: { gone: "Eski" } });
    rule({ effect: HALF, condition: { facts: ["gone"] } });
    expect(service.rules.list().total).toBe(1);
    const later = createPromotionService(data);
    expect(
      later.evaluate({ basket: { lines: [line("a", 100)] } }).candidates[0]
        ?.reasons[0]?.message
    ).toBe("Koşul sağlanmıyor: gone.");
  });

  test("an empty basket and a rule switched off", () => {
    const { rule, service } = setup();
    rule({ effect: HALF });
    rule({ effect: HALF, active: false });
    const evaluation = service.evaluate({ basket: { lines: [] } });
    expect(evaluation).toMatchObject({ subtotal: 0, discountPct2: 0 });
    expect(verdicts(evaluation)).toEqual(["blocked noLines"]);
  });
});

describe("the program's mistakes", () => {
  test("a wrong shape is a TypeError", () => {
    const { service } = setup({ facts: { known: "Bilinen" } });
    const good = line("a", 100);
    const wrong = (basket: object, more: object = {}) =>
      expect(() => service.evaluate({ basket, ...more } as never)).toThrow(
        TypeError
      );
    wrong(null as never);
    wrong({});
    wrong({ lines: Array.from({ length: 1001 }, () => good) });
    wrong({ lines: [null] });
    wrong({ lines: [good, good] });
    for (const bad of [
      { key: "" },
      { key: 1 },
      { item: { type: "Product", id: MISSING } },
      { item: { type: "product.product", id: "1" } },
      { item: null },
      { productId: "1" },
      { groupId: "1" },
      { flags: "alcohol" },
      { flags: [1] },
      { qty: 0 },
      { qty: 1.5 },
      { amount: -1 },
    ])
      wrong({ lines: [{ ...good, ...bad }] });
    for (const bad of [
      { at: "2026-11-13" },
      { at: "2026-02-30T10:00" },
      { at: "2026-11-13T24:00" },
      { at: 5 },
      { currency: "XXX" },
      { currency: "QQQ" },
      { currency: "EUR" },
      { currency: "EUR", rate: 0, rateDate: "2026-11-13" },
      { currency: "EUR", rate: 1, rateDate: "x" },
      { rate: 1 },
      { rateDate: "2026-11-13" },
    ])
      wrong({ lines: [good], ...bad });
    for (const bad of [
      { facts: [] },
      { facts: { other: true } },
      { facts: { toString: true } },
      { facts: { known: "yes" } },
      { selected: "x" },
      { selected: [1] },
    ])
      wrong({ lines: [good] }, bad);
  });
});
