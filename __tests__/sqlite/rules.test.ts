import { describe, expect, test } from "vitest";

import type { RuleInput } from "../../lib/index";
import { createPromotionService } from "../../lib/sqlite";
import { idOf, itemOf, MISSING, refusal, setup } from "../support/promotion";

const effect = { kind: "percent", pct2: 1000 } as const;

describe("rules", () => {
  test("keep every part of a rule", () => {
    const { service, events } = setup({ facts: { isStaff: "Personel" } });
    const condition = {
      validFrom: "2026-11-01",
      validTo: "2026-11-30",
      days: [7, 6, 6],
      timeFrom: "22:00",
      timeTo: "02:00",
      items: [itemOf("a"), itemOf("a")],
      groups: [idOf(1), idOf(1)],
      brands: [" Işık ", "IŞIK"],
      excludeItems: [itemOf("b")],
      excludeGroups: [idOf(2)],
      excludeFlags: ["alcohol"],
      minAmount: 100,
      minQty: 20_000,
      facts: ["isStaff"],
    };
    const rule = service.rules.save({
      code: "Hafta_Sonu",
      name: " Hafta sonu ",
      note: "Not",
      mode: "optional",
      combine: "best",
      order: 3,
      currency: "EUR",
      effect,
      condition,
    });
    expect(rule).toMatchObject({
      version: 1,
      code: "Hafta_Sonu",
      name: "Hafta sonu",
      note: "Not",
      active: true,
      mode: "optional",
      combine: "best",
      order: 3,
      currency: "EUR",
      effect: { ...effect, target: "lines" },
      condition: {
        ...condition,
        days: [6, 7],
        items: [itemOf("a")],
        groups: [idOf(1)],
        brands: ["Işık"],
      },
    });
    expect(service.rules.get(rule.id)).toEqual(rule);
    expect(events).toEqual([
      { type: "promotion.rule.saved", rule, created: true },
    ]);
  });

  test.each<RuleInput["effect"]>([
    { kind: "percent", pct2: 1, target: "basket" },
    { kind: "amount", amount: 1, target: "lines" },
    { kind: "fixedPrice", price: 0 },
    { kind: "buyXPayY", buy: 20_000, pay: 10_000 },
    { kind: "nthUnit", nth: 20_000, pct2: 10_000 },
    {
      kind: "bundle",
      parts: [
        { qty: 10_000, items: [itemOf("a")], groups: [] },
        { qty: 20_000, items: [], groups: [idOf(1)] },
      ],
      price: 0,
      pct2: null,
    },
    {
      kind: "bundle",
      parts: [
        { qty: 10_000, items: [itemOf("a")], groups: [] },
        { qty: 10_000, items: [itemOf("b")], groups: [] },
      ],
      price: null,
      pct2: 500,
    },
  ])("keep the effect $kind", (given) => {
    const { rule, service } = setup();
    const { id } = rule({ effect: given });
    expect(service.rules.get(id)?.effect).toEqual(given);
  });

  test("a change replaces the lists and moves the version", () => {
    const { service, rule, db } = setup();
    const saved = rule({
      effect,
      condition: { items: [itemOf("a"), itemOf("b")], brands: ["Işık"] },
    });
    const changed = service.rules.save({
      ...saved,
      effect: { kind: "fixedPrice", price: 5 },
      condition: { items: [itemOf("b"), itemOf("c")], brands: ["IŞIK"] },
    });
    expect(changed.version).toBe(2);
    expect(changed.effect).toEqual({ kind: "fixedPrice", price: 5 });
    expect(changed.condition).toMatchObject({
      items: [itemOf("b"), itemOf("c")],
      brands: ["Işık"],
    });
    expect(
      db
        .prepare(
          "SELECT COUNT(*) AS n FROM promotion_rule_scope WHERE deleted_at IS NULL"
        )
        .get()
    ).toEqual({ n: 3 });
    expect(() => service.rules.save(saved)).toThrow(
      expect.objectContaining({ code: "VERSION_CONFLICT" })
    );
    expect(() =>
      service.rules.save({ ...saved, version: undefined } as never)
    ).toThrow(TypeError);
    expect(
      refusal(() => service.rules.save({ ...saved, id: MISSING }))
    ).toMatchObject({ code: "NOT_FOUND", reason: "ruleNotFound" });
  });

  test("a code is unique among live rules, by its folded text", () => {
    const { service, rule } = setup();
    const first = rule({ code: "KIŞ", effect });
    expect(refusal(() => rule({ code: "kış", effect }))).toEqual({
      code: "CONFLICT",
      reason: "ruleCodeTaken",
      message: "kış kodu başka bir kampanyada.",
      fields: {},
    });
    service.rules.save({ ...first, name: "Aynı kod" });
    service.rules.remove(first.id, 2);
    const second = rule({ code: "kış", effect });
    expect(refusal(() => service.rules.restore(first.id, 3)).reason).toBe(
      "ruleCodeTaken"
    );
    service.rules.remove(second.id, 1);
    expect(service.rules.restore(first.id, 3).name).toBe("Aynı kod");
  });

  test("the bin", () => {
    const { service, rule, events } = setup();
    const { id } = rule({ effect });
    expect(refusal(() => service.rules.restore(id, 1)).reason).toBe(
      "ruleNotFound"
    );
    service.rules.remove(id, 1);
    expect(service.rules.get(id)).toBeNull();
    expect(service.rules.get(id, { deleted: true })?.version).toBe(2);
    expect(service.rules.get("x")).toBeNull();
    expect(service.rules.list().total).toBe(0);
    expect(service.rules.list({ deleted: true }).total).toBe(1);
    expect(refusal(() => service.rules.remove(id, 2)).code).toBe("NOT_FOUND");
    expect(refusal(() => service.rules.restore(MISSING, 2)).code).toBe(
      "NOT_FOUND"
    );
    const rule2 = service.rules.restore(id, 2);
    expect(events.slice(1)).toEqual([
      { type: "promotion.rule.removed", ruleId: id },
      { type: "promotion.rule.restored", rule: rule2 },
    ]);
  });

  test("the list: priority, Turkish order, search, filters and pages", () => {
    const { service, rule } = setup();
    rule({ name: "Çilek", effect });
    rule({ name: "Ceviz", effect, mode: "optional" });
    rule({ name: "Ilık çay", order: 1, effect, active: false, code: "CAY" });
    const names = (query?: Parameters<typeof service.rules.list>[0]) =>
      service.rules.list(query).rows.map((each) => each.name);
    expect(names()).toEqual(["Ceviz", "Çilek", "Ilık çay"]);
    expect(names({ search: "ILIK" })).toEqual(["Ilık çay"]);
    expect(names({ search: "cay" })).toEqual(["Ilık çay"]);
    expect(names({ active: true })).toEqual(["Ceviz", "Çilek"]);
    expect(names({ active: false })).toEqual(["Ilık çay"]);
    expect(names({ mode: "optional" })).toEqual(["Ceviz"]);
    expect(service.rules.list({ offset: 1, limit: 1 })).toMatchObject({
      total: 3,
      rows: [{ name: "Çilek" }],
    });
  });

  test("shipped rules are added once and left as the user changed them", () => {
    const { service, data } = setup();
    const seeds = [
      { code: "kardes", name: "Kardeş indirimi", effect },
      { code: "pesin", name: "Peşin", effect },
    ];
    const [first] = service.rules.ensure(seeds);
    service.rules.save({
      ...(first as NonNullable<typeof first>),
      name: "Kardeş %10",
    });
    service.rules.remove(service.rules.ensure(seeds)[1]?.id as string, 1);
    expect(
      createPromotionService(data)
        .rules.ensure(seeds)
        .map((rule) => rule.name)
    ).toEqual(["Kardeş %10", "Peşin"]);
    expect(service.rules.list().total).toBe(1);
    for (const wrong of [
      "x",
      Array.from({ length: 201 }, () => seeds[0]),
      [{ name: "Kodsuz", effect }],
      [{ code: "x", name: "", effect }],
      [null],
    ])
      expect(() => service.rules.ensure(wrong as never)).toThrow(TypeError);
  });

  test("without a catalog, with other words and no listener", () => {
    const { data } = setup();
    const service = createPromotionService(data, {
      texts: { errors: { ruleNotFound: "Yok." } },
    });
    service.rules.save({ name: "Kural", effect });
    expect(refusal(() => service.rules.remove(MISSING, 1)).message).toBe(
      "Yok."
    );
    const item = { type: "product.variant", id: MISSING };
    expect(
      service.evaluate({
        basket: {
          lines: [
            { key: "a", item, qty: 1, amount: 100 },
            { key: "b", item: itemOf("b"), qty: 1, amount: 100 },
          ],
        },
      }).discount
    ).toBe(20);
    expect(() => createPromotionService(data, { timeZone: "Mars" })).toThrow(
      RangeError
    );
  });
});

describe("the form", () => {
  const errors = (input: object) => {
    const { service } = setup({ facts: { isStaff: "Personel" } });
    return refusal(() => {
      service.rules.save({ name: "Kural", effect, ...input } as never);
    }).fields;
  };

  test("the rule's own fields", () => {
    expect(
      errors({
        name: " ",
        code: "a b",
        note: "x".repeat(1001),
        mode: "x",
        combine: "additive",
        order: -1,
        currency: "XXX",
        effect: undefined,
      })
    ).toEqual({
      name: "Bu alan zorunlu.",
      code: "Kod harf, rakam, tire ve alt çizgiden oluşur.",
      note: "En çok 1000 karakter olabilir.",
      mode: "Listeden bir seçenek seçin.",
      combine: "Listeden bir seçenek seçin.",
      order: "Sıra 0 ile 1000000 arasında bir tam sayı olmalı.",
      currency: "Geçerli bir para birimi seçin.",
      "effect.kind": "Bu alan zorunlu.",
    });
    expect(
      Object.keys(errors({ name: "x".repeat(121), code: "x".repeat(41) }))
    ).toEqual(["name", "code"]);
    expect(() => errors({ condition: 1 })).toThrow();
    expect(() => setup().service.rules.save(null as never)).toThrow(TypeError);
  });

  test.each([
    [{ kind: "gift" }, ["kind"]],
    [{ kind: "percent", pct2: 0, target: "x" }, ["target", "pct2"]],
    [{ kind: "percent", pct2: 10_001 }, ["pct2"]],
    [{ kind: "amount", amount: 0 }, ["amount"]],
    [{ kind: "amount", amount: "5" }, ["amount"]],
    [{ kind: "fixedPrice", price: -1 }, ["price"]],
    [{ kind: "buyXPayY", buy: 15_000, pay: 0 }, ["buy", "pay"]],
    [{ kind: "buyXPayY", buy: 20_000, pay: 20_000 }, ["pay"]],
    [{ kind: "nthUnit", nth: 10_000, pct2: 0 }, ["nth", "pct2"]],
    [{ kind: "bundle" }, ["price", "parts"]],
    [{ kind: "bundle", price: 1, pct2: 1, parts: [] }, ["price", "parts"]],
    [
      {
        kind: "bundle",
        price: -1,
        parts: [null, { qty: 1, items: [{ type: "x", id: "1" }] }],
      },
      ["price", "parts.0.qty", "parts.0.items", "parts.1.qty", "parts.1.items"],
    ],
    [
      {
        kind: "bundle",
        pct2: 0,
        parts: [
          { qty: 10_000, groups: ["x"] },
          { qty: 10_000, items: "x" },
          { qty: 10_000, groups: "x" },
        ],
      },
      ["pct2", "parts.0.items", "parts.1.items", "parts.2.items"],
    ],
  ])("the effect %j", (given, fields) => {
    expect(Object.keys(errors({ effect: given }))).toEqual(
      fields.map((field) => `effect.${field}`)
    );
  });

  test.each([
    [{ validFrom: "x", validTo: "2026-02-30" }, ["validFrom", "validTo"]],
    [{ validFrom: "2026-11-02", validTo: "2026-11-01" }, ["validTo"]],
    [{ timeFrom: "9:00", timeTo: "10:00" }, ["timeFrom"]],
    [{ timeFrom: "09:00", timeTo: "24:00" }, ["timeTo"]],
    [{ timeFrom: "09:00" }, ["timeTo"]],
    [{ timeFrom: "09:00", timeTo: "09:00" }, ["timeTo"]],
    [{ days: [0] }, ["days"]],
    [{ days: 5 }, ["days"]],
    [{ items: [{ type: "product.product", id: "1" }] }, ["items"]],
    [{ groups: ["x"], excludeGroups: [1] }, ["groups", "excludeGroups"]],
    [{ groups: Array.from({ length: 501 }, (_, n) => idOf(n)) }, ["groups"]],
    [{ brands: [" "] }, ["brands"]],
    [{ brands: ["x".repeat(81)] }, ["brands"]],
    [{ excludeFlags: ["Alkol"] }, ["excludeFlags"]],
    [{ minAmount: 0, minQty: 0.5 }, ["minAmount", "minQty"]],
    [{ facts: "isStaff" }, ["facts"]],
  ])("the condition %j", (condition, fields) => {
    expect(Object.keys(errors({ condition }))).toEqual(
      fields.map((field) => `condition.${field}`)
    );
  });

  test("a fact the program does not declare is named", () => {
    expect(errors({ condition: { facts: ["isStaff", "isVip"] } })).toEqual({
      "condition.facts": "isVip adında bir koşul tanımlı değil.",
    });
  });
});
