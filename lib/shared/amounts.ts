import { allocate, mulDiv, sum } from "@handijitcom/decimal";
import type { Kurus, Qty4 } from "@handijitcom/decimal";

/**
 * Splits a discount over lines by their amounts (decimal's `largestShare`), nothing lost and no
 * line past its amount. The caller keeps `discount` within the amounts' sum.
 */
const spread = (discount: number, amounts: readonly number[]): number[] =>
  discount === 0
    ? amounts.map(() => 0)
    : allocate(discount, amounts, "largestShare");

/** What `returnShare` works on. */
type ReturnShareInput = {
  /** The whole line's amount: its net, or one discount on it. */
  amount: number;
  /** The whole line's quantity (`Qty4`, above zero). */
  qty: number;
  /** What came back before: the quantity, and the amount already given for it. */
  returnedQty?: number;
  returnedAmount?: number;
  /** The quantity coming back now. */
  returning: number;
};

/**
 * The share of a line's amount that goes with a returned quantity: pro rata on everything returned
 * so far, less what was given before, so any number of partial returns adds up to the line's
 * amount exactly. A refund is this share of the line's net.
 */
const returnShare = ({
  amount,
  qty,
  returnedQty = 0,
  returnedAmount = 0,
  returning,
}: ReturnShareInput): Kurus => {
  const after = returnedQty + returning;
  if (
    ![amount, qty, returnedQty, returnedAmount, returning].every(
      (value) => Number.isSafeInteger(value) && value >= 0
    ) ||
    after > qty ||
    returnedAmount > amount ||
    qty === 0
  )
    throw new RangeError(
      "returnShare: expected whole amounts and quantities of zero or more, within the line"
    );
  return Math.max(0, mulDiv(amount, after, qty) - returnedAmount) as Kurus;
};

/** A total kept a plain number; past the safe integer range it is decimal's `RangeError`. */
const total = (values: readonly number[]): number => sum(values);

/** Compares two lines by their price per unit, exactly: below zero when `a` is cheaper. */
const compareUnitPrice = (
  a: { net: number; qty: Qty4 },
  b: { net: number; qty: Qty4 }
): number => {
  const left = BigInt(a.net) * BigInt(b.qty);
  const right = BigInt(b.net) * BigInt(a.qty);
  return left < right ? -1 : left > right ? 1 : 0;
};

export { compareUnitPrice, returnShare, spread, total };
export type { ReturnShareInput };
