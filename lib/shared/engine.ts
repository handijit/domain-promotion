import {
  fillText,
  formatDay,
  formatMoney,
  formatQuantity,
} from "@handijitcom/app-kit";
import { uniqueKey } from "@handijitcom/data";
import { addDays, getIsoWeekday } from "@handijitcom/date";
import { lineAmount, mulDiv, percentOf } from "@handijitcom/decimal";
import type { Kurus, Pct2 } from "@handijitcom/decimal";
import { compareTr } from "@handijitcom/tr";
import { minorUnitOf } from "@handijitcom/tr-codes";

import type { RuleId } from "../types/ids";
import type {
  AppliedRule,
  BundlePart,
  Candidate,
  CandidateStatus,
  CheckedInput,
  CheckedLine,
  Evaluation,
  Reason,
  RecordRef,
  Rule,
  StackingMode,
} from "../types/model";
import { compareUnitPrice, spread, total } from "./amounts";
import { takeBundle } from "./bundle";
import { ITEM_TYPES } from "./constants";
import type { PromotionTexts, ReasonCode } from "./texts";

/** A basket line with what its rules match it by. */
type ResolvedLine = CheckedLine & {
  /** The line's product group and every group above it. */
  groups: ReadonlySet<string>;
};

/** What an evaluation needs beside the checked input. */
type EngineInput = {
  /** The live, active rules. */
  rules: readonly Rule[];
  input: CheckedInput;
  /** The input's lines, in its order, with their groups. */
  lines: readonly ResolvedLine[];
  /** The declared facts' names in a reason, by fact. */
  facts: Readonly<Record<string, string>>;
  texts: PromotionTexts;
  stacking: StackingMode;
};

/** A rule's share of each line (by index) and what it was worked out on. */
type Share = {
  amounts: number[];
  base: number;
  /** The lines the rule holds: no other rule touches them under `onePerLine`. */
  held: readonly number[];
  /** The lines do not make one full "buy X", nth unit or set. */
  incomplete: boolean;
};

/** One way a level can go: the stack of combinable rules, or one exclusive rule. */
type Outcome = { nets: number[]; shares: Map<RuleId, Share>; first: Rule };

/** 100 % as a `Pct2`. */
const HUNDRED = 10_000;

/** Two different texts by their code units, the same on every computer. */
const compareText = (a: string, b: string): number => (a < b ? -1 : 1);

/** Rules in their priority: `order`, then Turkish order of the name, then id. */
const byPriority = (a: Rule, b: Rule): number =>
  a.order - b.order || compareTr(a.name, b.name) || compareText(a.id, b.id);

/** Whether a line is what a list names: its item, or the product it belongs to. */
const isItem =
  (line: ResolvedLine) =>
  (ref: RecordRef): boolean =>
    (ref.type === line.item.type && ref.id === line.item.id) ||
    (ref.type === ITEM_TYPES.product && ref.id === line.productId);

/** Whether a rule is worked out with the line rules (else on the basket, after them). */
const isLineRule = ({ effect }: Rule): boolean =>
  !("target" in effect && effect.target === "basket");

/**
 * A rule's share of each line on `nets` (the lines' amounts left so far). Every share stays
 * within its line; the rule's discount is rounded once and spread to the kuruş.
 */
const shareOf = (
  { effect }: Rule,
  matching: readonly number[],
  nets: readonly number[],
  lines: readonly ResolvedLine[],
  minorDigits: number
): Share => {
  const own = matching.map((index) => ({
    net: nets[index] as number,
    qty: (lines[index] as ResolvedLine).qty,
  }));
  const caps = own.map((line) => line.net);
  const base = total(caps);
  const answer = (
    shares: readonly number[],
    more: Partial<Share> = {}
  ): Share => {
    const amounts = nets.map(() => 0);
    matching.forEach((index, at) => {
      amounts[index] = shares[at] as number;
    });
    return { amounts, base, held: matching, incomplete: false, ...more };
  };
  /** The value of the cheapest `units` of the lines, line by line. */
  const cheapest = (units: number): number[] => {
    const values = own.map(() => 0);
    let left = units;
    const order = own
      .map((line, at) => ({ line, at }))
      .sort((a, b) => compareUnitPrice(a.line, b.line) || a.at - b.at);
    for (const { line, at } of order) {
      const take = Math.min(left, line.qty);
      values[at] = mulDiv(line.net, take, line.qty);
      left -= take;
    }
    return values;
  };
  const quantity = total(own.map((line) => line.qty));
  switch (effect.kind) {
    case "percent":
      return answer(spread(percentOf(base as Kurus, effect.pct2), caps));
    case "amount":
      return answer(spread(Math.min(effect.amount, base), caps));
    case "fixedPrice":
      return answer(
        own.map(({ net, qty }) =>
          Math.max(0, net - lineAmount(qty, effect.price, { minorDigits }))
        )
      );
    case "buyXPayY": {
      const times = Math.floor(quantity / effect.buy);
      return answer(cheapest(times * (effect.buy - effect.pay)), {
        incomplete: times === 0,
      });
    }
    case "nthUnit": {
      const times = Math.floor(quantity / effect.nth);
      const values = cheapest(times * HUNDRED);
      return answer(
        spread(percentOf(total(values) as Kurus, effect.pct2), values),
        { incomplete: times === 0 }
      );
    }
    default: {
      const sets = takeBundle(
        own.map((line, at) => ({
          ...line,
          parts: partsOf(
            effect.parts,
            lines[matching[at] as number] as ResolvedLine
          ),
        })),
        effect.parts.map((part) => part.qty),
        effect
      );
      if (sets === null)
        return answer(
          own.map(() => 0),
          { incomplete: true }
        );
      return answer(spread(sets.discount, sets.values), {
        held: matching.filter((_, at) => (sets.values[at] as number) > 0),
      });
    }
  }
};

/** The parts of a bundle a line can fill, as bits. */
const partsOf = (parts: readonly BundlePart[], line: ResolvedLine): number =>
  parts.reduce(
    (bits, part, at) =>
      part.items.some(isItem(line)) ||
      part.groups.some((group) => line.groups.has(group))
        ? bits | (1 << at)
        : bits,
    0
  );

/** The lines a rule takes, by index. */
const matchingLines = (
  { condition: c, effect }: Rule,
  lines: readonly ResolvedLine[]
): number[] => {
  const brands = new Set(c.brands.map((brand) => uniqueKey(brand)));
  const isListed = c.items.length + c.groups.length + c.brands.length > 0;
  return lines.flatMap((line, index) => {
    const isIncluded =
      !isListed ||
      c.items.some(isItem(line)) ||
      c.groups.some((group) => line.groups.has(group)) ||
      (line.brand !== null && brands.has(uniqueKey(line.brand)));
    const isExcluded =
      line.excluded ||
      c.excludeItems.some(isItem(line)) ||
      c.excludeGroups.some((group) => line.groups.has(group)) ||
      c.excludeFlags.some((flag) => line.flags.includes(flag));
    const isPart =
      effect.kind !== "bundle" || partsOf(effect.parts, line) !== 0;
    return isIncluded && !isExcluded && isPart ? [index] : [];
  });
};

/**
 * Works out a basket's promotions from the rules, pure: no database, no clock. The service calls
 * it with the rules it read and the lines' groups; a screen may call it for a preview with the
 * same inputs. The lines are taken in the order of their keys, so the same basket with its lines
 * in another order gives every line the same discount.
 */
const evaluateRules = ({
  rules,
  input,
  lines: given,
  facts,
  texts,
  stacking,
}: EngineInput): Evaluation => {
  const { currency, at } = input.basket;
  const minorDigits = minorUnitOf(currency);
  const day = at.slice(0, 10);
  const time = at.slice(11, 16);
  const selected = new Set(input.selected);
  const lines = [...given].sort((a, b) => compareText(a.key, b.key));
  const start: number[] = lines.map((line) => line.amount);

  const reason = (
    code: ReasonCode,
    values: Readonly<Record<string, string | number>> = {}
  ): Reason => ({ code, message: fillText(texts.reasons[code], values) });

  /** Why a rule does not hold (none: it holds). */
  const check = (rule: Rule, matching: readonly number[]): Reason[] => {
    const c = rule.condition;
    const reasons: Reason[] = [];
    const { timeFrom, timeTo } = c;
    const isOvernight =
      timeFrom !== null && timeTo !== null && timeTo < timeFrom;
    // After midnight an overnight window still belongs to the day it started on.
    const ruleDay =
      isOvernight && time < (timeTo as string) ? addDays(day, -1) : day;
    if (c.validFrom !== null && ruleDay < c.validFrom)
      reasons.push(reason("notStarted", { day: formatDay(c.validFrom) }));
    if (c.validTo !== null && ruleDay > c.validTo)
      reasons.push(reason("ended", { day: formatDay(c.validTo) }));
    if (c.days.length > 0 && !c.days.includes(getIsoWeekday(ruleDay)))
      reasons.push(
        reason("wrongDay", {
          days: c.days
            .map((each) => texts.weekdays[each - 1] as string)
            .join(", "),
        })
      );
    if (timeFrom !== null && timeTo !== null) {
      const isInside = isOvernight
        ? time >= timeFrom || time < timeTo
        : time >= timeFrom && time < timeTo;
      if (!isInside)
        reasons.push(reason("wrongTime", { from: timeFrom, to: timeTo }));
    }
    const { effect } = rule;
    const hasMoney =
      effect.kind === "amount" ||
      effect.kind === "fixedPrice" ||
      (effect.kind === "bundle" && effect.price !== null) ||
      c.minAmount !== null;
    const isOtherCurrency = hasMoney && rule.currency !== currency;
    if (isOtherCurrency)
      reasons.push(reason("currency", { currency: rule.currency }));
    if (matching.length === 0) reasons.push(reason("noLines"));
    else {
      if (
        c.minAmount !== null &&
        !isOtherCurrency &&
        total(matching.map((index) => start[index] as number)) < c.minAmount
      )
        reasons.push(
          reason("minAmount", {
            amount: formatMoney(c.minAmount, rule.currency),
          })
        );
      if (
        c.minQty !== null &&
        total(matching.map((index) => (lines[index] as ResolvedLine).qty)) <
          c.minQty
      )
        reasons.push(reason("minQty", { qty: formatQuantity(c.minQty, 4) }));
    }
    for (const name of c.facts)
      if (input.facts[name] !== true)
        reasons.push(reason("fact", { label: facts[name] ?? name }));
    return reasons;
  };

  const sorted = [...rules].sort(byPriority);
  const candidates = new Map<RuleId, Candidate>();
  const matchingOf = new Map<RuleId, number[]>();
  const eligible: Rule[] = [];
  for (const rule of sorted) {
    const matching = matchingLines(rule, lines);
    const reasons = check(rule, matching);
    const isWaiting =
      reasons.length === 0 &&
      rule.mode === "optional" &&
      !selected.has(rule.id);
    candidates.set(rule.id, {
      ruleId: rule.id,
      code: rule.code,
      name: rule.name,
      mode: rule.mode,
      status: isWaiting ? "available" : "blocked",
      reasons: isWaiting ? [reason("pick")] : reasons,
    });
    if (reasons.length > 0 || isWaiting) continue;
    matchingOf.set(rule.id, matching);
    eligible.push(rule);
  }
  const settle = (
    id: RuleId,
    status: CandidateStatus,
    reasons: Reason[] = []
  ): void => {
    Object.assign(candidates.get(id) as Candidate, { status, reasons });
  };
  const share = (
    rule: Rule,
    nets: readonly number[],
    among?: ReadonlySet<number>
  ): Share => {
    const matching = matchingOf.get(rule.id) as number[];
    return shareOf(
      rule,
      among === undefined
        ? matching
        : matching.filter((index) => among.has(index)),
      nets,
      lines,
      minorDigits
    );
  };
  /** Why a rule that holds took nothing off. */
  const settleEmpty = (id: RuleId, empty: Share): void => {
    if (empty.base === 0) settle(id, "outdone", [reason("nothingLeft")]);
    else settle(id, "idle", [reason(empty.incomplete ? "incomplete" : "idle")]);
  };

  /** The rules one after another, each on what the earlier ones left. */
  const run = (stack: readonly Rule[], from: readonly number[]): Outcome => {
    const nets = [...from];
    const shares = new Map<RuleId, Share>();
    for (const rule of stack) {
      const taken = share(rule, nets);
      taken.amounts.forEach((amount, index) => {
        nets[index] = (nets[index] as number) - amount;
      });
      shares.set(rule.id, taken);
    }
    return { nets, shares, first: stack[0] as Rule };
  };

  /** One level (the line rules, or the basket's): the stack or the best exclusive rule. */
  const runLevel = (
    level: readonly Rule[],
    from: readonly number[],
    applied: Map<RuleId, Share>
  ): readonly number[] => {
    const stack = level.filter((rule) => rule.combine !== "best");
    const options = [
      ...(stack.length > 0 ? [run(stack, from)] : []),
      ...level
        .filter((rule) => rule.combine === "best")
        .map((rule) => run([rule], from)),
    ];
    if (options.length === 0) return from;
    // The most off wins; on a tie, the option whose first rule comes first in priority.
    const chosen = options.reduce((best, option) => {
      const more = total(best.nets) - total(option.nets);
      return more > 0 ||
        (more === 0 && byPriority(option.first, best.first) < 0)
        ? option
        : best;
    });
    for (const option of options) {
      if (option === chosen) continue;
      for (const id of option.shares.keys())
        settle(id, "outdone", [
          chosen.first.combine === "best"
            ? reason("outdoneBy", { name: chosen.first.name })
            : reason("outdoneStack"),
        ]);
    }
    for (const [id, taken] of chosen.shares)
      if (total(taken.amounts) > 0) applied.set(id, taken);
      else settleEmpty(id, taken);
    return chosen.nets;
  };

  /**
   * Every line on the one rule that takes the most off it. A percentage and a fixed price are
   * weighed line by line; a rule that needs several lines together takes them when it takes more
   * off than the best of those would on the same lines.
   */
  const runOnePerLine = (applied: Map<RuleId, Share>): void => {
    const isSolo = ({ effect }: Rule): boolean =>
      effect.kind === "percent" || effect.kind === "fixedPrice";
    const free = new Set(lines.keys());
    const best = lines.map((_, index) => {
      let found: { rule: Rule; amount: number } | null = null;
      for (const rule of eligible.filter(isSolo)) {
        const amount = total(share(rule, start, new Set([index])).amounts);
        if (amount > (found?.amount ?? 0)) found = { rule, amount };
      }
      return found;
    });
    const joint = new Set(eligible.filter((rule) => !isSolo(rule)));
    for (;;) {
      let winner: { rule: Rule; taken: Share; gain: number } | null = null;
      for (const rule of joint) {
        const taken = share(rule, start, free);
        const gain =
          total(taken.amounts) -
          total(taken.held.map((index) => best[index]?.amount ?? 0));
        if (gain > (winner?.gain ?? 0)) winner = { rule, taken, gain };
      }
      if (winner === null) break;
      applied.set(winner.rule.id, winner.taken);
      joint.delete(winner.rule);
      for (const index of winner.taken.held) free.delete(index);
    }
    for (const rule of eligible.filter(isSolo)) {
      const own = new Set(
        [...free].filter((index) => best[index]?.rule === rule)
      );
      if (own.size > 0) applied.set(rule.id, share(rule, start, own));
    }
    for (const rule of eligible) {
      if (applied.has(rule.id)) continue;
      const alone = share(rule, start);
      if (total(alone.amounts) > 0)
        settle(rule.id, "outdone", [reason("outdoneLines")]);
      else settleEmpty(rule.id, alone);
    }
  };

  const applied = new Map<RuleId, Share>();
  if (stacking === "onePerLine") runOnePerLine(applied);
  else
    runLevel(
      eligible.filter((rule) => !isLineRule(rule)),
      runLevel(eligible.filter(isLineRule), start, applied),
      applied
    );

  const discountOf = new Map(lines.map((line) => [line.key, 0]));
  const shareByKey = new Map<RuleId, Map<string, number>>();
  for (const [id, { amounts }] of applied) {
    settle(id, "applied");
    shareByKey.set(
      id,
      new Map(lines.map((line, index) => [line.key, amounts[index] as number]))
    );
    lines.forEach((line, index) => {
      discountOf.set(
        line.key,
        (discountOf.get(line.key) as number) + (amounts[index] as number)
      );
    });
  }
  // In the order they took effect: under `combine` the line rules come before the basket's.
  const isLater = (rule: Rule): number =>
    stacking === "combine" && !isLineRule(rule) ? 1 : 0;
  const appliedRules = eligible
    .filter((rule) => applied.has(rule.id))
    .sort((a, b) => isLater(a) - isLater(b))
    .map((rule): AppliedRule => {
      const byKey = shareByKey.get(rule.id) as Map<string, number>;
      return {
        ruleId: rule.id,
        version: rule.version,
        code: rule.code,
        name: rule.name,
        kind: rule.effect.kind,
        combine: rule.combine,
        amount: total([...byKey.values()]) as Kurus,
        lines: given.flatMap(({ key }) => {
          const amount = byKey.get(key) as Kurus;
          return amount > 0 ? [{ key, amount }] : [];
        }),
      };
    });

  const subtotal = total(start);
  const discount = total([...discountOf.values()]);
  return {
    input,
    currency,
    subtotal: subtotal as Kurus,
    discount: discount as Kurus,
    total: (subtotal - discount) as Kurus,
    discountPct2: (subtotal === 0
      ? 0
      : mulDiv(discount, HUNDRED, subtotal)) as Pct2,
    lines: given.map((line) => {
      const taken = discountOf.get(line.key) as number;
      return {
        key: line.key,
        qty: line.qty,
        amount: line.amount,
        discount: taken as Kurus,
        net: (line.amount - taken) as Kurus,
      };
    }),
    applied: appliedRules,
    candidates: sorted.map((rule) => candidates.get(rule.id) as Candidate),
  };
};

export { byPriority, evaluateRules };
export type { EngineInput, ResolvedLine };
