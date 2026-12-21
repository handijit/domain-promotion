import { describe, expect, test } from "vitest";

import { discounts, itemOf, line, setup, verdicts } from "../support/promotion";

describe("effects", () => {
  test("a percentage is rounded once and spread to the kuruş", () => {
    const { rule, service } = setup();
    rule({ effect: { kind: "percent", pct2: 1000 } });
    const evaluation = service.evaluate({
      basket: { lines: [line("a", 333), line("b", 333), line("c", 333)] },
    });
    // %10 of 9,99 is 1,00: 0,33 + 0,33 + 0,33 and the kuruş left over.
    expect(evaluation).toMatchObject({
      subtotal: 999,
      discount: 100,
      total: 899,
      discountPct2: 1001,
    });
    expect(discounts(evaluation)).toEqual({ a: 34, b: 33, c: 33 });
    expect(evaluation.lines[0]).toEqual({
      key: "a",
      qty: 10_000,
      amount: 333,
      discount: 34,
      net: 299,
    });
  });

  test("an amount follows ORTAK's example and never passes the lines", () => {
    const { rule, service } = setup();
    rule({ effect: { kind: "amount", amount: 1000, target: "basket" } });
    const at = (...amounts: number[]) =>
      service.evaluate({
        basket: {
          lines: amounts.map((amount, index) =>
            line("abc"[index] as string, amount)
          ),
        },
      });
    expect(discounts(at(1000, 2000, 3000))).toEqual({ a: 166, b: 334, c: 500 });
    expect(at(300, 0, 200)).toMatchObject({ discount: 500, total: 0 });
  });

  test("a fixed price never raises a line, also for weighed goods", () => {
    const { rule, service } = setup();
    rule({ effect: { kind: "fixedPrice", price: 90_000 } }); // 9,00 TL
    expect(
      discounts(
        service.evaluate({
          basket: {
            lines: [line("a", 2400, 2), line("b", 800), line("c", 1235, 1.235)],
          },
        })
      )
    ).toEqual({ a: 600, b: 0, c: 123 });
    expect(
      verdicts(service.evaluate({ basket: { lines: [line("b", 800)] } }))
    ).toEqual(["idle idle"]);
  });

  test("buy 3 pay 2 frees the cheapest units", () => {
    const { rule, service } = setup();
    rule({ effect: { kind: "buyXPayY", buy: 30_000, pay: 20_000 } });
    const at = (qtyA: number, qtyB: number) =>
      service.evaluate({
        basket: {
          lines: [line("a", 1000 * qtyA, qtyA), line("b", 700 * qtyB, qtyB)],
        },
      });
    expect(discounts(at(2, 1))).toEqual({ a: 0, b: 700 });
    expect(discounts(at(5, 1))).toEqual({ a: 1000, b: 700 });
    expect(discounts(at(3, 2))).toEqual({ a: 0, b: 700 });
    expect(verdicts(at(1, 1))).toEqual(["idle incomplete"]);
  });

  test("a discount on the second unit takes the cheapest of each pair", () => {
    const { rule, service } = setup();
    rule({ effect: { kind: "nthUnit", nth: 20_000, pct2: 5000 } });
    const at = (qtyA: number, qtyB: number) =>
      service.evaluate({
        basket: {
          lines: [line("a", 1000 * qtyA, qtyA), line("b", 700 * qtyB, qtyB)],
        },
      });
    expect(discounts(at(1, 1))).toEqual({ a: 0, b: 350 });
    expect(discounts(at(2, 0.5))).toEqual({ a: 250, b: 175 });
    expect(discounts(at(3, 1))).toEqual({ a: 500, b: 350 });
    expect(verdicts(at(1, 0.5))).toEqual(["idle incomplete"]);
  });

  describe("bought together", () => {
    const part = (keys: string, qty = 10_000) => ({
      qty,
      items: [...keys].map(itemOf),
    });

    test("at a set price, spread by what each line gave", () => {
      const { rule, service } = setup();
      rule({
        effect: { kind: "bundle", parts: [part("a"), part("bc")], price: 1000 },
      });
      const evaluation = service.evaluate({
        basket: {
          lines: [
            line("a", 900),
            line("b", 300),
            line("c", 400),
            line("d", 500),
          ],
        },
      });
      // The dearer drink makes the set: 13,00 for 10,00.
      expect(discounts(evaluation)).toEqual({ a: 208, b: 0, c: 92, d: 0 });
    });

    test("a set that would cost more than its lines is not made", () => {
      const { rule, service } = setup();
      rule({
        effect: { kind: "bundle", parts: [part("ab"), part("c")], price: 1500 },
      });
      const at = (cheap: number) =>
        service.evaluate({
          basket: {
            lines: [line("a", 2000), line("b", cheap), line("c", 600, 2)],
          },
        });
      expect(at(900).discount).toBe(800);
      expect(at(1300).discount).toBe(900);
      expect(
        verdicts(
          service.evaluate({
            basket: { lines: [line("b", 100), line("c", 100)] },
          })
        )
      ).toEqual(["idle idle"]);
    });

    test("a menu of groups: any burger with any drink", () => {
      const { rule, service, group, product } = setup();
      const [burgers, drinks] = [group("Burger"), group("İçecek")];
      const cola = group("Kola", drinks);
      rule({
        effect: {
          kind: "bundle",
          parts: [
            { qty: 10_000, groups: [burgers] },
            { qty: 10_000, groups: [drinks] },
          ],
          price: 20_000,
        },
      });
      const evaluation = service.evaluate({
        basket: {
          lines: [
            line("a", 18_000, 1, { item: product(burgers).variant }),
            line("b", 6000, 1, { item: product(cola).variant }),
            line("c", 9000, 1, { item: product().variant }),
          ],
        },
      });
      expect(discounts(evaluation)).toEqual({ a: 3000, b: 1000, c: 0 });
    });

    test("with a percentage, and a line that fits two parts", () => {
      const { rule, service } = setup();
      rule({
        effect: {
          kind: "bundle",
          parts: [part("ab"), part("a", 20_000)],
          pct2: 1000,
        },
      });
      const at = (qtyA: number, qtyB: number) =>
        service.evaluate({
          basket: {
            lines: [line("a", 1000 * qtyA, qtyA), line("b", 100 * qtyB, qtyB)],
          },
        });
      // The dearest units must not starve the second part.
      expect(discounts(at(2, 1))).toEqual({ a: 200, b: 10 });
      expect(discounts(at(3, 1))).toEqual({ a: 300, b: 0 });
      expect(discounts(at(5, 1))).toEqual({ a: 500, b: 10 });
      expect(verdicts(at(2, 0.5))).toEqual(["idle incomplete"]);
      expect(
        verdicts(service.evaluate({ basket: { lines: [line("d", 100)] } }))
      ).toEqual(["blocked noLines"]);
    });
  });
});
