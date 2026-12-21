import { fillText } from "@handijitcom/app-kit";
import { isCalendarDate, isId, uniqueKey } from "@handijitcom/data";
import { isTimeOfDay } from "@handijitcom/date";
import type { Kurus, Pct2, Price4, Qty4, Rate6 } from "@handijitcom/decimal";
import { isCurrencyCode, minorUnitOf } from "@handijitcom/tr-codes";

import type {
  BundlePart,
  CheckedInput,
  CheckedLine,
  Condition,
  ConditionInput,
  Effect,
  EvaluateInput,
  RecordRef,
  Rule,
  RuleInput,
} from "../types/model";
import {
  BASE_CURRENCY,
  COMBINE_MODES,
  EFFECT_TARGETS,
  LIMITS,
  RULE_MODES,
} from "./constants";
import type { FieldErrors } from "./errors";
import type { PromotionTexts } from "./texts";

/** A rule's fields as checked, ready for the table. */
type CheckedRule = Omit<Rule, "id" | "version" | "createdAt" | "updatedAt">;

const RECORD_TYPE = /^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/;
const FLAG = /^[a-z][a-z0-9_]{0,39}$/;
const CODE = /^[\p{L}\p{N}_-]+$/u;
const WALL_TIME = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/;
/** One whole unit as a `Qty4`, and 100 % as a `Pct2`. */
const UNIT = 10_000;

const isSafe = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value);

const isPct = (value: unknown): boolean =>
  isSafe(value) && value >= 1 && value <= UNIT;

const isWhole = (value: unknown): value is number =>
  isSafe(value) && value >= UNIT && value % UNIT === 0;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Whether a value is a currency an amount can be kept in (it has a minor unit). */
const isMoneyCurrency = (value: unknown): value is string => {
  if (!isCurrencyCode(value)) return false;
  try {
    minorUnitOf(value);
    return true;
  } catch {
    return false;
  }
};

/** Whether a value is a local wall time, `YYYY-MM-DDTHH:MM`. */
const isWallTime = (value: unknown): value is string => {
  const match = typeof value === "string" ? WALL_TIME.exec(value) : null;
  return match !== null && isCalendarDate(match[1]) && isTimeOfDay(match[2]);
};

/** Whether a value is a record reference: a polymorphic type and a UUIDv7 id. */
const isRecordRef = (value: unknown): value is RecordRef =>
  isObject(value) &&
  typeof value.type === "string" &&
  value.type.length <= LIMITS.refType &&
  RECORD_TYPE.test(value.type) &&
  isId(value.id);

const copyRef = ({ type, id }: RecordRef): RecordRef => ({ type, id });

/** A text trimmed, or "" for a value that is not one. */
const textOf = (value: unknown): string =>
  typeof value === "string" ? value.trim() : "";

/** The values without repeats, by a key; the first of equals stays. */
const distinct = <T>(
  values: readonly T[],
  key: (value: T) => unknown = (value) => value
): T[] => {
  const seen = new Set<unknown>();
  return values.filter((value) => {
    const own = key(value);
    return !seen.has(own) && seen.add(own);
  });
};

const refKey = (ref: RecordRef): string => `${ref.type}|${ref.id}`;

/** Checks a rule form; `value` is meaningful only when `fields` is empty. */
const validateRuleInput = (
  input: RuleInput,
  texts: PromotionTexts,
  facts: Readonly<Record<string, string>>
): { value: CheckedRule; fields: FieldErrors } => {
  if (!isObject(input)) throw new TypeError("rules.save: expected a rule");
  const t = texts.fields;
  const fields: FieldErrors = {};
  const text = (field: "code" | "note", max: number): string => {
    const value = textOf(input[field]);
    if (value.length > max) fields[field] = fillText(t.tooLong, { max });
    return value;
  };
  const choice = <T extends string>(
    field: "mode" | "combine",
    list: readonly T[],
    fallback: T
  ): T => {
    const value = (input[field] ?? fallback) as T;
    if (!list.includes(value)) fields[field] = t.invalidChoice;
    return value;
  };

  const name = textOf(input.name);
  if (name === "") fields.name = t.required;
  else if (name.length > LIMITS.name)
    fields.name = fillText(t.tooLong, { max: LIMITS.name });
  const code = text("code", LIMITS.code);
  if (code !== "" && !CODE.test(code)) fields.code = t.invalidCode;
  const note = text("note", LIMITS.note);
  const mode = choice("mode", RULE_MODES, "automatic");
  const combine = choice("combine", COMBINE_MODES, "sequential");
  const order = input.order ?? 0;
  if (!isSafe(order) || order < 0 || order > LIMITS.order)
    fields.order = fillText(t.invalidOrder, { max: LIMITS.order });
  const currency = input.currency ?? BASE_CURRENCY;
  if (!isMoneyCurrency(currency)) fields.currency = t.invalidCurrency;

  return {
    value: {
      code: code === "" ? null : code,
      name,
      note,
      active: input.active !== false,
      mode,
      condition: checkCondition(input.condition ?? {}, t, fields, facts),
      effect: checkEffect(input.effect, t, fields),
      combine,
      order,
      currency,
    },
    fields,
  };
};

/** The effect of a form, with its field errors. */
const checkEffect = (
  given: unknown,
  t: PromotionTexts["fields"],
  fields: FieldErrors
): Effect => {
  const input = isObject(given) ? given : {};
  const need = (name: string, isValid: boolean, message: string): void => {
    if (!isValid) fields[`effect.${name}`] = message;
  };
  const kind = input.kind as Effect["kind"];
  switch (kind) {
    case "percent":
    case "amount": {
      const target = (input.target ?? "lines") as "lines";
      need("target", EFFECT_TARGETS.includes(target), t.invalidChoice);
      if (kind === "percent") {
        need("pct2", isPct(input.pct2), t.invalidPct);
        return { kind, pct2: input.pct2 as Pct2, target };
      }
      need(
        "amount",
        isSafe(input.amount) && input.amount >= 1,
        t.invalidAmount
      );
      return { kind, amount: input.amount as Kurus, target };
    }
    case "fixedPrice":
      need("price", isSafe(input.price) && input.price >= 0, t.invalidPrice);
      return { kind, price: input.price as Price4 };
    case "buyXPayY": {
      const { buy, pay } = input;
      need("buy", isWhole(buy), t.wholeUnits);
      need("pay", isWhole(pay), t.wholeUnits);
      if (isWhole(buy) && isWhole(pay)) need("pay", pay < buy, t.buyPay);
      return { kind, buy: buy as Qty4, pay: pay as Qty4 };
    }
    case "nthUnit":
      need("nth", isWhole(input.nth) && input.nth >= 2 * UNIT, t.nthUnit);
      need("pct2", isPct(input.pct2), t.invalidPct);
      return { kind, nth: input.nth as Qty4, pct2: input.pct2 as Pct2 };
    case "bundle": {
      const price = (input.price ?? null) as Kurus | null;
      const pct2 = (input.pct2 ?? null) as Pct2 | null;
      if ((price === null) === (pct2 === null))
        need("price", false, t.bundleValue);
      else if (price !== null)
        need("price", isSafe(price) && price >= 0, t.invalidPrice);
      else need("pct2", isPct(pct2), t.invalidPct);
      const given = Array.isArray(input.parts)
        ? (input.parts as unknown[])
        : [];
      need(
        "parts",
        given.length >= 2 && given.length <= LIMITS.parts,
        fillText(t.bundleParts, { max: LIMITS.parts })
      );
      const parts = given.map((each, index): BundlePart => {
        const part = isObject(each) ? each : {};
        const items = (part.items ?? []) as RecordRef[];
        const groups = (part.groups ?? []) as string[];
        need(`parts.${String(index)}.qty`, isWhole(part.qty), t.wholeUnits);
        const isListed =
          Array.isArray(items) &&
          Array.isArray(groups) &&
          items.length + groups.length > 0 &&
          items.length <= LIMITS.scope &&
          groups.length <= LIMITS.scope &&
          items.every(isRecordRef) &&
          groups.every((id) => isId(id));
        need(`parts.${String(index)}.items`, isListed, t.bundlePart);
        return {
          qty: part.qty as Qty4,
          items: isListed ? distinct(items.map(copyRef), refKey) : [],
          groups: isListed ? distinct(groups) : [],
        };
      });
      return { kind, parts, price, pct2 };
    }
    default:
      need("kind", false, kind === undefined ? t.required : t.invalidChoice);
      return input as Effect;
  }
};

/** The condition of a form, every part filled in, with its field errors. */
const checkCondition = (
  input: ConditionInput,
  t: PromotionTexts["fields"],
  fields: FieldErrors,
  facts: Readonly<Record<string, string>>
): Condition => {
  if (!isObject(input))
    throw new TypeError("rules.save: condition must be an object");
  const refuse = (name: keyof Condition, message: string): void => {
    fields[`condition.${name}`] = message;
  };
  /** A value left out as null, a wrong one as null with its error. */
  const optional = <T>(
    name: keyof Condition,
    isValid: (value: unknown) => boolean,
    message: string
  ): T | null => {
    const value = (input[name] ?? null) as T | null;
    if (value === null || isValid(value)) return value;
    refuse(name, message);
    return null;
  };
  const list = <T>(
    name: keyof Condition,
    isValid: (value: T) => boolean,
    message: string,
    key?: (value: T) => unknown,
    max: number = LIMITS.scope
  ): T[] => {
    const value = (input[name] ?? []) as T[];
    if (!Array.isArray(value) || !value.every(isValid)) {
      refuse(name, message);
      return [];
    }
    if (value.length > max) refuse(name, fillText(t.tooMany, { max }));
    return distinct(value, key);
  };
  const isDay = (value: unknown): boolean => isCalendarDate(value);
  const isPositive = (value: unknown): boolean => isSafe(value) && value >= 1;
  const refs = (name: "items" | "excludeItems"): RecordRef[] =>
    list<RecordRef>(name, isRecordRef, t.invalidId, refKey).map(copyRef);
  const ids = (name: "groups" | "excludeGroups"): string[] =>
    list<string>(name, (id) => isId(id), t.invalidId);

  const validFrom = optional<string>("validFrom", isDay, t.invalidDay);
  const validTo = optional<string>("validTo", isDay, t.invalidDay);
  if (validFrom !== null && validTo !== null && validTo < validFrom)
    refuse("validTo", t.untilBeforeFrom);
  const timeFrom = optional<string>("timeFrom", isTimeOfDay, t.invalidTime);
  const timeTo = optional<string>("timeTo", isTimeOfDay, t.invalidTime);
  if (
    fields["condition.timeFrom"] === undefined &&
    fields["condition.timeTo"] === undefined
  ) {
    if ((timeFrom === null) !== (timeTo === null)) refuse("timeTo", t.timePair);
    else if (timeFrom !== null && timeFrom === timeTo)
      refuse("timeTo", t.sameTimes);
  }
  const unknown = Array.isArray(input.facts)
    ? input.facts.find((name) => !Object.hasOwn(facts, name))
    : undefined;

  return {
    validFrom,
    validTo,
    days: list<number>(
      "days",
      (value) => isSafe(value) && value >= 1 && value <= 7,
      t.invalidWeekday
    ).sort((a, b) => a - b),
    timeFrom,
    timeTo,
    items: refs("items"),
    groups: ids("groups"),
    brands: list<string>(
      "brands",
      (brand) => textOf(brand) !== "" && brand.trim().length <= LIMITS.brand,
      fillText(t.tooLong, { max: LIMITS.brand }),
      (brand) => uniqueKey(brand.trim())
    ).map((brand) => brand.trim()),
    excludeItems: refs("excludeItems"),
    excludeGroups: ids("excludeGroups"),
    excludeFlags: list<string>(
      "excludeFlags",
      (flag) => FLAG.test(flag),
      t.invalidChoice
    ),
    minAmount: optional<Kurus>("minAmount", isPositive, t.invalidAmount),
    minQty: optional<Qty4>("minQty", isPositive, t.invalidQty),
    facts: list<string>(
      "facts",
      (name) => Object.hasOwn(facts, name),
      fillText(t.unknownFact, { name: String(unknown) }),
      undefined,
      LIMITS.facts
    ),
  };
};

/**
 * Checks the input of an evaluation. It comes from the program, so a wrong shape is its mistake
 * (`TypeError`). `now` is the company's wall time, the basket's default.
 */
const checkEvaluateInput = (
  input: EvaluateInput,
  facts: Readonly<Record<string, string>>,
  now: string
): CheckedInput => {
  const need: (isValid: boolean, what: string) => asserts isValid = (
    isValid,
    what
  ) => {
    if (!isValid) throw new TypeError(`evaluate: ${what}`);
  };
  need(isObject(input) && isObject(input.basket), "expected { basket }");
  const { basket } = input;
  need(
    Array.isArray(basket.lines) && basket.lines.length <= LIMITS.lines,
    `basket.lines must be a list of at most ${String(LIMITS.lines)} lines`
  );

  const keys = new Set<string>();
  const lines = basket.lines.map((line, index): CheckedLine => {
    const where = `basket.lines[${String(index)}]`;
    need(isObject(line), `${where} is not a line`);
    const { key, item, qty, amount } = line;
    need(
      typeof key === "string" && key !== "" && key.length <= LIMITS.lineKey,
      `${where}.key must be a text of 1 to ${String(LIMITS.lineKey)} characters`
    );
    need(!keys.has(key), `${where}.key is used twice: ${key}`);
    keys.add(key);
    need(
      isRecordRef(item),
      `${where}.item must be { type: "<short name>.<entity>", id }`
    );
    const productId = line.productId ?? null;
    const groupId = line.groupId ?? null;
    need(
      productId === null || isId(productId),
      `${where}.productId must be an id or null`
    );
    need(
      groupId === null || isId(groupId),
      `${where}.groupId must be an id or null`
    );
    const flags = line.flags ?? [];
    need(
      Array.isArray(flags) && flags.every((flag) => typeof flag === "string"),
      `${where}.flags must be a list of names`
    );
    need(isSafe(qty) && qty > 0, `${where}.qty must be a Qty4 above zero`);
    need(
      isSafe(amount) && amount >= 0,
      `${where}.amount must be a Kurus of zero or more`
    );
    return {
      key,
      item: copyRef(item),
      productId,
      groupId,
      brand: textOf(line.brand) || null,
      flags: [...flags],
      excluded: line.excluded === true,
      qty: qty as Qty4,
      amount: amount as Kurus,
    };
  });

  const at = basket.at ?? now;
  need(isWallTime(at), "basket.at must be a wall time, YYYY-MM-DDTHH:MM");
  const currency = basket.currency ?? BASE_CURRENCY;
  need(isMoneyCurrency(currency), "basket.currency must be a currency code");
  const rate = basket.rate ?? null;
  const rateDate = basket.rateDate ?? null;
  need(
    currency === BASE_CURRENCY
      ? rate === null && rateDate === null
      : isSafe(rate) && rate > 0 && isCalendarDate(rateDate),
    `a basket has a rate and its day when, and only when, it is not in ${BASE_CURRENCY}`
  );

  const given = input.facts ?? {};
  need(isObject(given), "facts must be an object");
  for (const [name, value] of Object.entries(given)) {
    need(Object.hasOwn(facts, name), `facts.${name} is not declared`);
    need(typeof value === "boolean", `facts.${name} must be true or false`);
  }
  const selected = input.selected ?? [];
  need(
    Array.isArray(selected) && selected.every((id) => typeof id === "string"),
    "selected must be a list of rule ids"
  );
  return {
    basket: { lines, at, currency, rate: rate as Rate6 | null, rateDate },
    facts: { ...given },
    selected: distinct(selected),
  };
};

export { checkEvaluateInput, isRecordRef, validateRuleInput };
export type { CheckedRule };
