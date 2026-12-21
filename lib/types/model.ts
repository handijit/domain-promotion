import type { Kurus, Pct2, Price4, Qty4, Rate6 } from "@handijitcom/decimal";

import type {
  CANDIDATE_STATUSES,
  COMBINE_MODES,
  EFFECT_KINDS,
  EFFECT_TARGETS,
  RULE_MODES,
  STACKING_MODES,
} from "../shared/constants";
import type { ReasonCode } from "../shared/texts";
import type { BatchId, RuleId } from "./ids";

/** How a rule's discount stands beside the others (`COMBINE_MODES`). */
type CombineMode = (typeof COMBINE_MODES)[number];

/** How the rules of a basket stand together (`STACKING_MODES`). */
type StackingMode = (typeof STACKING_MODES)[number];

/** Whether a rule applies by itself or when picked (`RULE_MODES`). */
type RuleMode = (typeof RULE_MODES)[number];

/** What a rule takes off (`EFFECT_KINDS`). */
type EffectKind = (typeof EFFECT_KINDS)[number];

/** Where a percentage or an amount is taken off (`EFFECT_TARGETS`). */
type EffectTarget = (typeof EFFECT_TARGETS)[number];

/** Where a rule stands in an evaluation (`CANDIDATE_STATUSES`). */
type CandidateStatus = (typeof CANDIDATE_STATUSES)[number];

/** A record of another package: its polymorphic type (`product.product`, `pos.sale`) and id. */
type RecordRef = { type: string; id: string };

/** One part of a "bought together" rule: `qty` units of any of the items or groups. */
type BundlePart = {
  /** Whole units, above zero (`Qty4`: one is 10000). */
  qty: Qty4;
  items: RecordRef[];
  /** Product groups; a line in a group below one counts. */
  groups: string[];
};

/** What a rule takes off, by kind; scaled integers. */
type Effect =
  /** A percentage of the matching lines (`Pct2`: %10 is 1000). */
  | { kind: "percent"; pct2: Pct2; target: EffectTarget }
  /** An amount off the matching lines, in the rule's currency (`Kurus`). */
  | { kind: "amount"; amount: Kurus; target: EffectTarget }
  /** The matching lines at a unit price (`Price4`), never above their own. */
  | { kind: "fixedPrice"; price: Price4 }
  /** For every `buy` units of the matching lines, `pay` are paid: the cheapest are free. */
  | { kind: "buyXPayY"; buy: Qty4; pay: Qty4 }
  /** For every `nth` units of the matching lines, one (the cheapest) is `pct2` off. */
  | { kind: "nthUnit"; nth: Qty4; pct2: Pct2 }
  /**
   * Every full set of `parts` costs `price` (`Kurus`, never more than its own lines), or is
   * `pct2` off: one of the two is set.
   */
  | {
      kind: "bundle";
      parts: BundlePart[];
      price: Kurus | null;
      pct2: Pct2 | null;
    };

/** An effect as a form gives it: numbers as the scaled integers they are. */
type EffectInput =
  | { kind: "percent"; pct2: number; target?: EffectTarget }
  | { kind: "amount"; amount: number; target?: EffectTarget }
  | { kind: "fixedPrice"; price: number }
  | { kind: "buyXPayY"; buy: number; pay: number }
  | { kind: "nthUnit"; nth: number; pct2: number }
  | {
      kind: "bundle";
      parts: readonly {
        qty: number;
        items?: readonly RecordRef[];
        groups?: readonly string[];
      }[];
      price?: number | null;
      pct2?: number | null;
    };

/**
 * When a rule holds and on which lines. Every part left empty holds; the parts given must all
 * hold.
 *
 * - `validFrom`, `validTo`: the calendar days the basket's day must fall between, both whole days
 *   included.
 * - `days`, `timeFrom`, `timeTo`: the ISO weekdays (1 Monday … 7 Sunday) and the hour window
 *   (`HH:MM`, `timeTo` exclusive) of the basket's local time. A window whose end is before its
 *   start runs past midnight and belongs to the day it starts on: Friday 22:00–02:00 holds on
 *   Saturday at 01:00.
 * - `items`, `groups`, `brands`: the lines a rule takes; a line matches when its item (or its
 *   product), its product group or a group above it, or its brand is listed. No list: every line.
 * - `excludeItems`, `excludeGroups`, `excludeFlags`: lines taken back out; a flag is a name the
 *   basket's owner puts on a line (`alcohol`).
 * - `minAmount`, `minQty`: the least total (`Kurus`, before any rule) and quantity (`Qty4`) of the
 *   matching lines.
 * - `facts`: the caller's facts that must be true, from the program's list.
 */
type Condition = {
  validFrom: string | null;
  validTo: string | null;
  days: number[];
  timeFrom: string | null;
  timeTo: string | null;
  items: RecordRef[];
  groups: string[];
  brands: string[];
  excludeItems: RecordRef[];
  excludeGroups: string[];
  excludeFlags: string[];
  minAmount: Kurus | null;
  minQty: Qty4 | null;
  facts: string[];
};

/** A condition as a form gives it: every part optional. */
type ConditionInput = {
  [Key in keyof Condition]?: Condition[Key] extends Kurus | Qty4 | null
    ? number | null
    : Condition[Key];
};

/** A campaign or discount rule. */
type Rule = {
  id: RuleId;
  /** The optimistic lock: pass it back to change or remove the rule. */
  version: number;
  createdAt: string;
  updatedAt: string;
  /** The user's code, unique among live rules; a shipped rule's key. */
  code: string | null;
  name: string;
  note: string;
  /** An inactive rule is kept but never evaluated. */
  active: boolean;
  mode: RuleMode;
  condition: Condition;
  effect: Effect;
  combine: CombineMode;
  /** Priority: the lower first. */
  order: number;
  /** The currency of its amounts; a rule with an amount applies to baskets in it only. */
  currency: string;
};

/** Adds (`id` left out) or changes (`id` and `version`) a rule; the whole rule is given. */
type RuleInput = {
  id?: string | null;
  version?: number;
  code?: string | null;
  name: string;
  note?: string;
  active?: boolean;
  mode?: RuleMode;
  condition?: ConditionInput;
  effect: EffectInput;
  combine?: CombineMode;
  order?: number;
  currency?: string;
};

/** A shipped rule (`rules.ensure`): its code is its key and its id comes from the code. */
type RuleSeed = Omit<RuleInput, "id" | "version" | "code"> & { code: string };

/** What `rules.list` filters by. */
type RuleQuery = {
  /** Words of the name or the code. */
  search?: string;
  /** Only active (true) or inactive (false) rules; default both. */
  active?: boolean;
  mode?: RuleMode;
  /** Rules in the bin instead of live ones. */
  deleted?: boolean;
  offset?: number;
  limit?: number;
};

/** A page of rules, in `order`, then Turkish order of the name. */
type RuleList = { rows: Rule[]; total: number };

/** A line of a basket, as its owner (a sale, an order, an enrolment) has it. */
type BasketLine = {
  /** The owner's key of the line, unique in the basket and kept with it (a line id). */
  key: string;
  /** What is sold. */
  item: RecordRef;
  /** The product of a variant line, when the catalog port does not give it. */
  productId?: string | null;
  /** The line's group, when the catalog port does not give it. */
  groupId?: string | null;
  brand?: string | null;
  /** Names a rule may leave out by (`excludeFlags`). */
  flags?: readonly string[];
  /** No rule may touch the line (a sales restriction, a treat, a hand-made price). */
  excluded?: boolean;
  /** The quantity in the item's base unit (`Qty4`, above zero). */
  qty: number;
  /** The line's amount before promotions, in the basket's currency (`Kurus`, zero or more). */
  amount: number;
};

/** What a promotion is worked out on. */
type Basket = {
  lines: readonly BasketLine[];
  /** The basket's local time, `YYYY-MM-DDTHH:MM` in the company's time zone; default now. */
  at?: string;
  /** The currency of the amounts; default `TRY`. */
  currency?: string;
  /** A foreign currency's rate (`Rate6`) and its day, for the ledger. */
  rate?: number | null;
  rateDate?: string | null;
};

/** The caller's facts, by the names the program declares (`facts` of the service). */
type Facts = Readonly<Record<string, boolean>>;

/** What `evaluate` works out. */
type EvaluateInput = {
  basket: Basket;
  facts?: Facts;
  /** The optional rules the user picked. */
  selected?: readonly string[];
};

/** A basket line as checked: numbers as the scaled integers they are. */
type CheckedLine = {
  key: string;
  item: RecordRef;
  productId: string | null;
  groupId: string | null;
  brand: string | null;
  flags: string[];
  excluded: boolean;
  qty: Qty4;
  amount: Kurus;
};

/** The input of an evaluation as checked, with the basket's time filled in. */
type CheckedInput = {
  basket: {
    lines: CheckedLine[];
    at: string;
    currency: string;
    rate: Rate6 | null;
    rateDate: string | null;
  };
  facts: Record<string, boolean>;
  selected: string[];
};

/** One line after the promotions. */
type EvaluatedLine = {
  key: string;
  qty: Qty4;
  amount: Kurus;
  discount: Kurus;
  net: Kurus;
};

/** A rule an evaluation applied, with its share of each line. */
type AppliedRule = {
  ruleId: RuleId;
  /** The rule's version the evaluation read: `apply` refuses a rule changed since. */
  version: number;
  code: string | null;
  name: string;
  kind: EffectKind;
  combine: CombineMode;
  amount: Kurus;
  lines: { key: string; amount: Kurus }[];
};

/** Why a rule is not applied: a code to branch on and the sentence to show. */
type Reason = { code: ReasonCode; message: string };

/** A rule as the evaluation saw it: applied, offered, blocked and why, or outdone. */
type Candidate = {
  ruleId: RuleId;
  code: string | null;
  name: string;
  mode: RuleMode;
  status: CandidateStatus;
  /** Empty for an applied rule. */
  reasons: Reason[];
};

/** What `evaluate` answers: the basket after its promotions, and why. */
type Evaluation = {
  input: CheckedInput;
  currency: string;
  subtotal: Kurus;
  discount: Kurus;
  total: Kurus;
  /** The discount as a percentage of the subtotal (`Pct2`, rounded). */
  discountPct2: Pct2;
  /** In the basket's order. */
  lines: EvaluatedLine[];
  /** In the order the rules took effect. */
  applied: AppliedRule[];
  /** Every active rule, in priority. */
  candidates: Candidate[];
};

/** Options of `apply`. */
type ApplyOptions = {
  /** Why an earlier live trace of the subject is taken back and replaced. */
  replaceReason?: string;
};

/** A line's share of a promotion a subject holds, and what returns took back of it. */
type AppliedLine = {
  key: string;
  qty: Qty4;
  amount: Kurus;
  returnedQty: Qty4;
  returned: Kurus;
};

/** One rule held by a subject, from the ledger. */
type AppliedPromotion = {
  /** The `apply` call that wrote it. */
  batchId: BatchId;
  subject: RecordRef;
  ruleId: RuleId;
  ruleVersion: number;
  ruleName: string;
  /** The discount given when it was applied. */
  amount: Kurus;
  /** The part of it partial returns took back. */
  returned: Kurus;
  currency: string;
  lines: AppliedLine[];
  appliedAt: string;
  /** When and why it was taken back whole; null while it holds. */
  revokedAt: string | null;
  revokeReason: string | null;
};

/** Options of `applied`. */
type AppliedQuery = {
  /** Also what was taken back, oldest first. */
  history?: boolean;
};

/** A partial return: which lines of the subject come back, and how much of each. */
type ReturnInput = {
  /** The record of the return (a return receipt); it takes its share once. */
  source: RecordRef;
  /** `qty` in the line's base unit (`Qty4`); a line that holds no promotion may be given too. */
  lines: readonly { key: string; qty: number }[];
};

/** What a returned line gives back of its discounts. */
type ReturnedLine = {
  key: string;
  qty: Qty4;
  /** The discount taken back: the refund is the line's gross share less this. */
  amount: Kurus;
  rules: { ruleId: RuleId; amount: Kurus }[];
};

/** The days `results` counts, both included, in the company's time zone. */
type ResultQuery = { from?: string | null; to?: string | null };

/** What a rule gave in a period, per currency. */
type PromotionResult = {
  ruleId: RuleId;
  name: string;
  currency: string;
  /** How many subjects (sales, enrolments) it was applied to. */
  subjects: number;
  discount: Kurus;
  /** What returns in the period took back. */
  returned: Kurus;
};

/** What the service tells the program, inside the write's transaction. */
type PromotionEvent =
  | { type: "promotion.rule.saved"; rule: Rule; created: boolean }
  | { type: "promotion.rule.removed"; ruleId: RuleId }
  | { type: "promotion.rule.restored"; rule: Rule }
  | {
      type: "promotion.applied";
      subject: RecordRef;
      promotions: AppliedPromotion[];
    }
  | {
      type: "promotion.returned";
      subject: RecordRef;
      source: RecordRef;
      lines: ReturnedLine[];
    }
  | { type: "promotion.revoked"; subject: RecordRef; reason: string };

export type {
  AppliedLine,
  AppliedPromotion,
  AppliedQuery,
  AppliedRule,
  ApplyOptions,
  Basket,
  BasketLine,
  BundlePart,
  Candidate,
  CandidateStatus,
  CheckedInput,
  CheckedLine,
  CombineMode,
  Condition,
  ConditionInput,
  Effect,
  EffectInput,
  EffectKind,
  EffectTarget,
  EvaluatedLine,
  EvaluateInput,
  Evaluation,
  Facts,
  PromotionEvent,
  PromotionResult,
  Reason,
  RecordRef,
  ResultQuery,
  ReturnedLine,
  ReturnInput,
  Rule,
  RuleInput,
  RuleList,
  RuleMode,
  RuleQuery,
  RuleSeed,
  StackingMode,
};
