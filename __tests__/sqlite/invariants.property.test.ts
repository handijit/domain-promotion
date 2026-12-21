import { describe, expect, test } from "vitest";

import type { BasketLine, Evaluation, RuleInput } from "../../lib/index";
import { itemOf, line, receipt, sale, setup } from "../support/promotion";

/** A small seeded generator (mulberry32): the same worlds on every run. */
const randomOf = (seed: number) => {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  const int = (from: number, to: number) =>
    from + Math.floor(next() * (to - from + 1));
  return {
    int,
    pick: <T>(list: readonly T[]): T => list[int(0, list.length - 1)] as T,
    shuffle: <T>(list: readonly T[]): T[] =>
      list
        .map((value) => ({ value, at: next() }))
        .sort((a, b) => a.at - b.at)
        .map(({ value }) => value),
  };
};
type Random = ReturnType<typeof randomOf>;

const KEYS = [..."abcdef"];

const randomEffect = (r: Random): RuleInput["effect"] => {
  const target = r.pick(["lines", "basket"] as const);
  const whole = (from: number, to: number) => r.int(from, to) * 10_000;
  switch (r.int(0, 5)) {
    case 0:
      return { kind: "percent", pct2: r.int(1, 10_000), target };
    case 1:
      return { kind: "amount", amount: r.int(1, 5000), target };
    case 2:
      return { kind: "fixedPrice", price: r.int(0, 200_000) };
    case 3: {
      const pay = r.int(1, 3);
      return { kind: "buyXPayY", buy: whole(pay + 1, 4), pay: pay * 10_000 };
    }
    case 4:
      return { kind: "nthUnit", nth: whole(2, 3), pct2: r.int(1, 10_000) };
    default:
      return {
        kind: "bundle",
        parts: Array.from({ length: r.int(2, 3) }, () => ({
          qty: whole(1, 2),
          items: r.shuffle(KEYS).slice(0, r.int(1, 4)).map(itemOf),
        })),
        ...(r.int(0, 1) === 0
          ? { price: r.int(0, 3000) }
          : { pct2: r.int(1, 10_000) }),
      };
  }
};

const randomLines = (r: Random): BasketLine[] =>
  r
    .shuffle(KEYS)
    .slice(0, r.int(1, 6))
    .map((key) =>
      line(
        key,
        r.pick([0, 1, r.int(1, 99), r.int(100, 20_000)]),
        r.pick([1, 1, 2, 3, 5, 0.75, 1.333]),
        { excluded: r.int(0, 9) === 0 }
      )
    );

const byKey = (evaluation: Evaluation) => ({
  lines: evaluation.lines.toSorted((a, b) => (a.key < b.key ? -1 : 1)),
  applied: evaluation.applied.map((rule) => ({
    ...rule,
    lines: rule.lines.toSorted((a, b) => (a.key < b.key ? -1 : 1)),
  })),
  candidates: evaluation.candidates,
});

describe.each(["combine", "onePerLine"] as const)("%s", (stacking) => {
  test("random worlds keep every kuruş, whatever the lines' order", () => {
    for (let seed = 1; seed <= 150; seed += 1) {
      const r = randomOf(seed);
      const { rule, service } = setup({ stacking });
      for (let n = r.int(1, 5); n > 0; n -= 1)
        rule({
          name: `K${String(n)}`,
          order: r.int(0, 2),
          combine: r.pick(["sequential", "sequential", "best"] as const),
          effect: randomEffect(r),
          condition:
            r.int(0, 1) === 0
              ? {}
              : { items: r.shuffle(KEYS).slice(0, 3).map(itemOf) },
        });
      for (let round = 0; round < 8; round += 1) {
        const lines = randomLines(r);
        const evaluation = service.evaluate({ basket: { lines } });
        const where = `seed ${String(seed)}, round ${String(round)}`;
        expect(
          byKey(service.evaluate({ basket: { lines: r.shuffle(lines) } })),
          where
        ).toEqual(byKey(evaluation));

        let discount = 0;
        for (const [index, each] of evaluation.lines.entries()) {
          const shares = evaluation.applied.flatMap((rule) =>
            rule.lines.filter((own) => own.key === each.key)
          );
          expect(each.key, where).toBe(lines[index]?.key);
          expect(each.net, where).toBeGreaterThanOrEqual(0);
          expect(each.discount, where).toBeGreaterThanOrEqual(0);
          expect(each.discount + each.net, where).toBe(each.amount);
          expect(
            shares.reduce((sum, own) => sum + own.amount, 0),
            where
          ).toBe(each.discount);
          if (lines[index]?.excluded === true)
            expect(each.discount, where).toBe(0);
          if (stacking === "onePerLine")
            expect(shares.length, where).toBeLessThanOrEqual(1);
          discount += each.discount;
        }
        expect(evaluation.discount, where).toBe(discount);
        expect(evaluation.total, where).toBe(evaluation.subtotal - discount);
        expect(
          evaluation.applied.every((rule) => rule.amount > 0),
          where
        ).toBe(true);

        // Returned in random steps, the whole discount comes back and no more.
        const subject = sale(round);
        service.apply(subject, evaluation);
        const left = new Map(lines.map((each) => [each.key, each.qty]));
        let back = 0;
        for (let step = 0; left.size > 0; step += 1) {
          const [key, qty] = r.pick([...left]);
          const now = r.pick([qty, r.int(1, qty)]);
          const [given] = service.returnLines(subject, {
            source: receipt(round * 1000 + step),
            lines: [{ key, qty: now }],
          });
          back += given?.amount as number;
          if (now === qty) left.delete(key);
          else left.set(key, qty - now);
        }
        expect(back, where).toBe(discount);
      }
    }
  }, 60_000);
});

/** The most that sets at `price` can save, by trying every way to fill the parts unit by unit. */
const bestBundle = (
  units: readonly { key: string; price: number }[],
  parts: readonly string[],
  price: number
): number => {
  let best = 0;
  const fill = (used: ReadonlySet<number>, saved: number): void => {
    best = Math.max(best, saved);
    const place = (part: number, taken: Set<number>, value: number): void => {
      if (part === parts.length) {
        if (value > price) fill(taken, saved + value - price);
        return;
      }
      units.forEach((unit, index) => {
        if (!taken.has(index) && parts[part]?.includes(unit.key) === true)
          place(part + 1, new Set(taken).add(index), value + unit.price);
      });
    };
    place(0, new Set(used), 0);
  };
  fill(new Set(), 0);
  return best;
};

test("a set price saves as much as trying every combination would", () => {
  let compared = 0;
  for (let seed = 1; seed <= 150; seed += 1) {
    const r = randomOf(seed);
    const { rule, service } = setup();
    const isShared = r.int(0, 1) === 0;
    const parts = isShared ? ["abc", "bcd"] : ["ab", "cd"];
    const price = r.int(100, 1500);
    rule({
      effect: {
        kind: "bundle",
        price,
        parts: parts.map((keys) => ({
          qty: 10_000,
          items: [...keys].map(itemOf),
        })),
      },
    });
    const goods = [..."abcd"].map((key) => ({
      key,
      price: r.int(1, 1000),
      qty: r.int(1, isShared ? 1 : 2),
    }));
    const { discount } = service.evaluate({
      basket: {
        lines: goods.map((each) =>
          line(each.key, each.price * each.qty, each.qty)
        ),
      },
    });
    const units = goods.flatMap((each) =>
      Array.from({ length: each.qty }, () => each)
    );
    expect(discount, `seed ${String(seed)}`).toBe(
      bestBundle(units, parts, price)
    );
    compared += 1;
  }
  expect(compared).toBe(150);
}, 60_000);
