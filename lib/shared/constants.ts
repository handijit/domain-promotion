// The module's closed vocabularies and limits. A value stored in a column is one of these; the
// sentences shown for them are the program's (`PROMOTION_TEXTS`).

/** The polymorphic type values of the module's records, the way another package names them. */
const PROMOTION_RECORD_TYPES = {
  rule: "promotion.rule",
  applied: "promotion.applied",
} as const;

/**
 * What the line of a basket usually is. A rule on a `product` also takes the lines of its
 * variants. Any other `<short name>.<entity>` is accepted as well (a course service).
 */
const ITEM_TYPES = {
  product: "product.product",
  variant: "product.variant",
} as const;

/**
 * How a rule's discount stands beside the others on the same level (line or basket), under the
 * `combine` stacking:
 *
 * - `sequential`: applied in `order`, each on what the earlier ones left (10.000 TL, %10 then
 *   %20, is 7.200 TL);
 * - `best`: does not combine; the single best of them, or the stack of every `sequential` rule,
 *   whichever takes more off.
 */
const COMBINE_MODES = ["sequential", "best"] as const;

/**
 * How the rules of a basket stand together, the program's choice:
 *
 * - `combine`: each rule's own `combine` and `order` decide;
 * - `onePerLine`: a line holds at most one rule, the one that takes the most off.
 */
const STACKING_MODES = ["combine", "onePerLine"] as const;

/**
 * Whether a rule applies by itself whenever its conditions hold (`automatic`: a shelf campaign)
 * or only when the user picks it from the list (`optional`: a scholarship).
 */
const RULE_MODES = ["automatic", "optional"] as const;

/**
 * What a rule takes off: a percentage, an amount, a fixed unit price, "buy X pay Y" (the cheapest
 * units free), a percentage off every nth unit ("ikinci üründe indirim", the cheapest units), or
 * a price or a percentage for items bought together ("birlikte al", a menu).
 */
const EFFECT_KINDS = [
  "percent",
  "amount",
  "fixedPrice",
  "buyXPayY",
  "nthUnit",
  "bundle",
] as const;

/**
 * Where a percentage or an amount is taken off: on the matching lines, with the line rules
 * (`lines`), or from the basket after every line rule (`basket`). Either way it is spread over
 * the matching lines with `@handijitcom/decimal`'s `largestShare`.
 */
const EFFECT_TARGETS = ["lines", "basket"] as const;

/**
 * Where a rule stands in an evaluation: `applied`; `available` (an optional rule the user has not
 * picked); `blocked` (a condition does not hold); `outdone` (it holds, but a better choice won,
 * or its lines were already free); `idle` (it holds and takes nothing off).
 */
const CANDIDATE_STATUSES = [
  "applied",
  "available",
  "blocked",
  "outdone",
  "idle",
] as const;

/** The currency a rule and a basket are in when none is given. */
const BASE_CURRENCY = "TRY";

/** The default page of a list. */
const DEFAULT_PAGE = 50;

/** The lengths and counts the module accepts. */
const LIMITS = {
  code: 40,
  name: 120,
  note: 1000,
  reason: 500,
  brand: 80,
  refType: 64,
  lineKey: 64,
  /** Items, groups, brands and flags of one list, each. */
  scope: 500,
  facts: 20,
  /** The parts of a "bought together" rule. */
  parts: 6,
  lines: 1000,
  order: 1_000_000,
  page: 500,
  seeds: 200,
} as const;

export {
  BASE_CURRENCY,
  CANDIDATE_STATUSES,
  COMBINE_MODES,
  DEFAULT_PAGE,
  EFFECT_KINDS,
  EFFECT_TARGETS,
  ITEM_TYPES,
  LIMITS,
  PROMOTION_RECORD_TYPES,
  RULE_MODES,
  STACKING_MODES,
};
