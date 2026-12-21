import { describe, expect, test } from "vitest";

import {
  itemOf,
  line,
  MISSING,
  receipt,
  refusal,
  sale,
  setup,
} from "../support/promotion";

const lines = [line("a", 1000, 3), line("b", 500)];

/** A sale of 10,00 for 3 and 5,00 for 1 with %10 and then 1,00 off the basket. */
const sold = () => {
  const world = setup();
  const { rule, service } = world;
  const percent = rule({
    name: "Yüzde",
    effect: { kind: "percent", pct2: 1000 },
    condition: { items: [itemOf("a")] },
  });
  const basket = rule({
    name: "Sepet",
    effect: { kind: "amount", amount: 100, target: "basket" },
  });
  const evaluation = service.evaluate({ basket: { lines } });
  const promotions = service.apply(sale(), evaluation);
  return { ...world, percent, basket, evaluation, promotions };
};

describe("apply", () => {
  test("writes each rule's share of each line", () => {
    const { service, promotions, percent, events } = sold();
    expect(promotions).toMatchObject([
      {
        ruleId: percent.id,
        ruleName: "Yüzde",
        ruleVersion: 1,
        subject: sale(),
        amount: 100,
        returned: 0,
        currency: "TRY",
        lines: [
          { key: "a", qty: 30_000, amount: 100, returnedQty: 0, returned: 0 },
        ],
        revokedAt: null,
      },
      {
        ruleName: "Sepet",
        amount: 100,
        lines: [
          { key: "a", amount: 65 },
          { key: "b", amount: 35 },
        ],
      },
    ]);
    expect(service.applied(sale())).toEqual(promotions);
    expect(service.applied(sale(2))).toEqual([]);
    expect(events.at(-1)).toEqual({
      type: "promotion.applied",
      subject: sale(),
      promotions,
    });
  });

  test("keeps a foreign basket's rate and its day", () => {
    const { rule, service, db } = setup();
    rule({ effect: { kind: "percent", pct2: 1000 } });
    service.apply(
      sale(),
      service.evaluate({
        basket: {
          lines,
          currency: "EUR",
          rate: 48_000_000,
          rateDate: "2026-11-13",
        },
      })
    );
    expect(
      db
        .prepare("SELECT currency, rate, rate_date FROM promotion_applied")
        .get()
    ).toEqual({ currency: "EUR", rate: 48_000_000, rate_date: "2026-11-13" });
  });

  test("refuses an answer that no longer holds", () => {
    const { rule, service } = setup();
    const saved = rule({ effect: { kind: "percent", pct2: 1000 } });
    const evaluation = service.evaluate({ basket: { lines } });
    service.rules.save({ ...saved, note: "değişti" });
    expect(refusal(() => service.apply(sale(), evaluation))).toMatchObject({
      code: "CONFLICT",
      reason: "evaluationStale",
    });
    expect(service.applied(sale())).toEqual([]);
  });

  test("replaces an earlier trace only with a reason", () => {
    const { service, evaluation } = sold();
    expect(refusal(() => service.apply(sale(), evaluation))).toMatchObject({
      code: "CONFLICT",
      reason: "alreadyApplied",
    });
    expect(
      refusal(() => service.apply(sale(), evaluation, { replaceReason: " " }))
        .fields
    ).toEqual({ replaceReason: "Bu alan zorunlu." });
    service.apply(sale(), evaluation, { replaceReason: "Satır eklendi" });
    expect(service.applied(sale())).toHaveLength(2);
    const history = service.applied(sale(), { history: true });
    expect(history.map((each) => each.revokeReason)).toEqual([
      "Yeniden uygulandı: Satır eklendi",
      "Yeniden uygulandı: Satır eklendi",
      null,
      null,
    ]);
  });

  test("a subject that is no record is the program's mistake", () => {
    const { service, evaluation } = sold();
    expect(() =>
      service.apply({ type: "sale", id: MISSING }, evaluation)
    ).toThrow(TypeError);
  });
});

describe("partial returns", () => {
  test("give the discount back pro rata and to the kuruş in the end", () => {
    const { service, events, percent, basket } = sold();
    const one = (n: number) =>
      service.returnLines(sale(), {
        source: receipt(n),
        lines: [{ key: "a", qty: 10_000 }],
      });
    // 1,00 and 0,65 over three units.
    expect(one(1)).toEqual([
      {
        key: "a",
        qty: 10_000,
        amount: 55,
        rules: [
          { ruleId: percent.id, amount: 33 },
          { ruleId: basket.id, amount: 22 },
        ],
      },
    ]);
    expect(events.at(-1)).toMatchObject({
      type: "promotion.returned",
      source: receipt(1),
    });
    expect(one(2)[0]?.amount).toBe(34 + 21);
    expect(one(3)[0]?.amount).toBe(33 + 22);
    const [first, second] = service.applied(sale());
    expect(first).toMatchObject({
      amount: 100,
      returned: 100,
      lines: [{ returnedQty: 30_000, returned: 100 }],
    });
    expect(second).toMatchObject({ amount: 100, returned: 65 });
  });

  test("a line without a promotion gives nothing back", () => {
    const { service } = sold();
    expect(
      service.returnLines(sale(), {
        source: receipt(),
        lines: [{ key: "z", qty: 10_000 }],
      })
    ).toEqual([{ key: "z", qty: 10_000, amount: 0, rules: [] }]);
    expect(
      service.returnLines(sale(2), {
        source: receipt(),
        lines: [{ key: "a", qty: 10_000 }],
      })[0]?.amount
    ).toBe(0);
  });

  test("refuse more than is left, nothing, and the same return twice", () => {
    const { service } = sold();
    const give = (qty: number, n: number, key = "a") =>
      service.returnLines(sale(), {
        source: receipt(n),
        lines: [{ key, qty }],
      });
    give(20_000, 1);
    expect(refusal(() => give(10_001, 2))).toMatchObject({
      code: "INVALID",
      fields: { "lines.0.qty": "İade miktarı satırda kalandan fazla olamaz." },
    });
    expect(refusal(() => give(0, 2)).fields).toEqual({
      "lines.0.qty": "Sıfırdan büyük bir miktar girin.",
    });
    expect(refusal(() => give(10_000, 1, "b"))).toMatchObject({
      code: "CONFLICT",
      reason: "returnTaken",
    });
    expect(() => give(1.5, 2)).toThrow(TypeError);
    expect(() =>
      service.returnLines(sale(), {
        source: receipt(2),
        lines: [
          { key: "a", qty: 1 },
          { key: "a", qty: 1 },
        ],
      })
    ).toThrow(TypeError);
  });

  test("a subject with returns keeps its promotions until it is cancelled", () => {
    const { service, evaluation, db } = sold();
    service.returnLines(sale(), {
      source: receipt(),
      lines: [{ key: "a", qty: 10_000 }],
    });
    expect(
      refusal(() =>
        service.apply(sale(), evaluation, { replaceReason: "Düzeltme" })
      )
    ).toMatchObject({ code: "BLOCKED", reason: "hasReturns" });
    expect(service.revoke(sale(), "Satış iptal")).toBe(2);
    expect(service.applied(sale())).toEqual([]);
    expect(service.applied(sale(), { history: true })[0]).toMatchObject({
      amount: 100,
      returned: 33,
      revokeReason: "Satış iptal",
    });
    // Every row has its reversal: the ledger is flat.
    expect(
      db
        .prepare(
          "SELECT SUM(amount) AS amount, SUM(qty) AS qty FROM promotion_applied"
        )
        .get()
    ).toEqual({ amount: 0, qty: 0 });
  });
});

describe("revoke", () => {
  test("needs a reason and answers how many rules it took back", () => {
    const { service, events } = sold();
    expect(refusal(() => service.revoke(sale(), "")).fields).toEqual({
      reason: "Bu alan zorunlu.",
    });
    expect(refusal(() => service.revoke(sale(), null as never)).code).toBe(
      "INVALID"
    );
    expect(
      refusal(() => service.revoke(sale(), "x".repeat(501))).fields
    ).toEqual({ reason: "En çok 500 karakter olabilir." });
    expect(service.revoke(sale(), "İptal")).toBe(2);
    expect(events.at(-1)).toEqual({
      type: "promotion.revoked",
      subject: sale(),
      reason: "İptal",
    });
    const told = events.length;
    expect(service.revoke(sale(), "İptal")).toBe(0);
    expect(events).toHaveLength(told);
  });
});

describe("results", () => {
  test("count a period in the company's days, returns apart", () => {
    const { service, evaluation, setNow, percent } = sold();
    // 14 November in Istanbul, still the 13th in UTC.
    setNow("2026-11-13T21:00:00.000Z");
    service.apply(sale(2), evaluation);
    service.returnLines(sale(), {
      source: receipt(),
      lines: [{ key: "a", qty: 30_000 }],
    });
    service.apply(sale(3), evaluation);
    service.revoke(sale(3), "İptal");
    const of = (from?: string, to?: string) =>
      service
        .results({ from: from ?? null, to: to ?? null })
        .map((row) => [row.name, row.subjects, row.discount, row.returned]);
    expect(of(undefined, "2026-11-13")).toEqual([
      ["Sepet", 1, 100, 0],
      ["Yüzde", 1, 100, 0],
    ]);
    expect(of("2026-11-14", "2026-11-14")).toEqual([
      ["Sepet", 1, 100, 65],
      ["Yüzde", 1, 100, 100],
    ]);
    expect(of("2026-11-15")).toEqual([]);
    expect(service.results()).toContainEqual({
      ruleId: percent.id,
      name: "Yüzde",
      currency: "TRY",
      subjects: 2,
      discount: 200,
      returned: 100,
    });
    expect(() => service.results({ from: "13.11.2026" })).toThrow(TypeError);
  });
});
