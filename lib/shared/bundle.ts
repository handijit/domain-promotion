import { mulDiv, percentOf } from "@handijitcom/decimal";
import type { Kurus, Pct2, Qty4 } from "@handijitcom/decimal";

import { compareUnitPrice, total } from "./amounts";

/** A line a bundle may take units of: `parts` has bit `n` set when it can fill part `n`. */
type BundleLine = { net: number; qty: Qty4; parts: number };

/** What the sets take: the value of the units taken from each line, and the discount. */
type BundleTake = { values: number[]; discount: number };

/** A group of parts, as bits, and what one set needs of them together. */
type PartGroup = { parts: number; need: number };

/** Every group of one or more of the parts. */
const partGroups = (needs: readonly number[]): PartGroup[] =>
  Array.from({ length: 2 ** needs.length - 1 }, (_, index) => {
    const parts = index + 1;
    return {
      parts,
      need: total(needs.filter((_need, at) => (parts & (1 << at)) !== 0)),
    };
  });

/**
 * How many full sets the lines make when a line may fill several parts: every group of parts must
 * find its need among the lines that can fill any of them, and that is also enough (Hall's
 * condition).
 */
const countSets = (
  lines: readonly BundleLine[],
  groups: readonly PartGroup[]
): number =>
  Math.min(
    ...groups.map(({ parts, need }) => {
      const usable = lines.filter((line) => (line.parts & parts) !== 0);
      return Math.floor(total(usable.map((line) => line.qty)) / need);
    })
  );

/**
 * The units `count` sets take: the dearest ones that still leave every part fillable (the
 * customer's favour). The lines that fill no part outside a group may give that group no more
 * than its need, and taking the dearest first within those bounds is the greatest total.
 */
const takeUnits = (
  lines: readonly BundleLine[],
  groups: readonly PartGroup[],
  count: number
): number[] => {
  const taken = lines.map(() => 0);
  const room = groups.map((group) => group.need * count);
  const dearest = [...lines.keys()].sort(
    (a, b) =>
      compareUnitPrice(lines[b] as BundleLine, lines[a] as BundleLine) || a - b
  );
  for (const index of dearest) {
    const { qty, parts } = lines[index] as BundleLine;
    const holding = [...groups.keys()].filter(
      (at) => (parts & ~(groups[at] as PartGroup).parts) === 0
    );
    const take = Math.min(qty, ...holding.map((at) => room[at] as number));
    taken[index] = take;
    for (const at of holding) room[at] = (room[at] as number) - take;
  }
  return taken;
};

/**
 * What a "bought together" rule takes off the lines, each part needing `needs[n]` for one set: as
 * many sets as they make, or, at a set price, as many as each save something (a set cheaper than
 * its price is not made). Null when the lines do not make one set.
 */
const takeBundle = (
  lines: readonly BundleLine[],
  needs: readonly number[],
  effect: { price: Kurus | null; pct2: Pct2 | null }
): BundleTake | null => {
  const groups = partGroups(needs);
  const most = countSets(lines, groups);
  if (most === 0) return null;
  const at = (count: number): BundleTake => {
    const taken = takeUnits(lines, groups, count);
    const values = lines.map((line, index) =>
      mulDiv(line.net, taken[index] as number, line.qty)
    );
    const base = total(values);
    const discount =
      effect.price === null
        ? percentOf(base as Kurus, effect.pct2 as Pct2)
        : base - count * effect.price;
    return { values, discount };
  };
  if (effect.price === null) return at(most);
  // The dearest units go first, so each further set saves no more than the one before it: the
  // last set that still saves something is found by halving.
  let kept = 0;
  let over = most + 1;
  while (over - kept > 1) {
    const middle = Math.floor((kept + over) / 2);
    if (at(middle).discount > at(middle - 1).discount) kept = middle;
    else over = middle;
  }
  return at(kept);
};

export { takeBundle };
