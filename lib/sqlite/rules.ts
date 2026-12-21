import { isId, searchWords, uniqueKey } from "@handijitcom/data";
import { fixedId } from "@handijitcom/data/sqlite";
import type { SqlValue } from "@handijitcom/data/sqlite";
import type { Kurus, Pct2, Price4, Qty4 } from "@handijitcom/decimal";

import {
  byPriority,
  DEFAULT_PAGE,
  LIMITS,
  PROMOTION_RECORD_TYPES,
  validateRuleInput,
} from "@handijitcom/domain-promotion";
import type {
  BundlePart,
  CheckedRule,
  CombineMode,
  Condition,
  Effect,
  EffectTarget,
  RecordRef,
  Rule,
  RuleApi,
  RuleId,
  RuleMode,
} from "@handijitcom/domain-promotion";

import type { Context } from "./context";

/** A row of `promotion_rule`. */
type RuleRow = {
  id: string;
  version: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  code: string | null;
  name: string;
  note: string;
  is_active: number;
  mode: RuleMode;
  combine: CombineMode;
  sort_order: number;
  currency: string;
  effect_kind: Effect["kind"];
  effect_target: EffectTarget | null;
  effect_pct2: Pct2 | null;
  effect_amount: Kurus | null;
  effect_price: Price4 | null;
  buy_qty: Qty4 | null;
  pay_qty: Qty4 | null;
  nth_qty: Qty4 | null;
  bundle_price: Kurus | null;
  bundle_parts: string;
  valid_from: string | null;
  valid_to: string | null;
  weekdays: string;
  time_from: string | null;
  time_to: string | null;
  min_amount: Kurus | null;
  min_qty: Qty4 | null;
  facts: string;
};

/** One entry of a rule's lists, as kept. */
type ScopeEntry = {
  kind: "item" | "group" | "brand" | "flag";
  is_excluded: 0 | 1;
  ref_type: string | null;
  ref_id: string;
};

/** A row of `promotion_rule_scope`. */
type ScopeRow = ScopeEntry & { id: string; version: number; rule_id: string };

const effectOf = (row: RuleRow): Effect => {
  const kind = row.effect_kind;
  const target = row.effect_target as EffectTarget;
  const pct2 = row.effect_pct2 as Pct2;
  switch (kind) {
    case "percent":
      return { kind, pct2, target };
    case "amount":
      return { kind, amount: row.effect_amount as Kurus, target };
    case "fixedPrice":
      return { kind, price: row.effect_price as Price4 };
    case "buyXPayY":
      return { kind, buy: row.buy_qty as Qty4, pay: row.pay_qty as Qty4 };
    case "nthUnit":
      return { kind, nth: row.nth_qty as Qty4, pct2 };
    default:
      return {
        kind,
        parts: JSON.parse(row.bundle_parts) as BundlePart[],
        price: row.bundle_price,
        pct2: row.effect_pct2,
      };
  }
};

/** The effect's columns: the ones its kind does not use are emptied. */
const effectColumns = (effect: Effect): Record<string, unknown> => ({
  effect_kind: effect.kind,
  effect_target: "target" in effect ? effect.target : null,
  effect_pct2: "pct2" in effect ? effect.pct2 : null,
  effect_amount: effect.kind === "amount" ? effect.amount : null,
  effect_price: effect.kind === "fixedPrice" ? effect.price : null,
  buy_qty: effect.kind === "buyXPayY" ? effect.buy : null,
  pay_qty: effect.kind === "buyXPayY" ? effect.pay : null,
  nth_qty: effect.kind === "nthUnit" ? effect.nth : null,
  bundle_price: effect.kind === "bundle" ? effect.price : null,
  bundle_parts: effect.kind === "bundle" ? effect.parts : [],
});

const itemEntry =
  (excluded: 0 | 1) =>
  (ref: RecordRef): ScopeEntry => ({
    kind: "item",
    is_excluded: excluded,
    ref_type: ref.type,
    ref_id: ref.id,
  });
const nameEntry =
  (kind: "group" | "brand" | "flag", excluded: 0 | 1) =>
  (id: string): ScopeEntry => ({
    kind,
    is_excluded: excluded,
    ref_type: null,
    ref_id: id,
  });

/** A rule's lists as scope entries, in the form's order. */
const scopeOf = (condition: Condition): ScopeEntry[] => [
  ...condition.items.map(itemEntry(0)),
  ...condition.groups.map(nameEntry("group", 0)),
  ...condition.brands.map(nameEntry("brand", 0)),
  ...condition.excludeItems.map(itemEntry(1)),
  ...condition.excludeGroups.map(nameEntry("group", 1)),
  ...condition.excludeFlags.map(nameEntry("flag", 1)),
];

/** Two scope entries are the same entry (a brand by its folded text). */
const entryKey = (scope: ScopeEntry): string =>
  [
    scope.kind,
    scope.is_excluded,
    scope.ref_type,
    scope.kind === "brand" ? uniqueKey(scope.ref_id) : scope.ref_id,
  ].join("|");

const columns = (rule: CheckedRule): Record<string, unknown> => ({
  code: rule.code,
  code_key: rule.code === null ? null : uniqueKey(rule.code),
  name: rule.name,
  note: rule.note,
  is_active: rule.active,
  mode: rule.mode,
  combine: rule.combine,
  sort_order: rule.order,
  currency: rule.currency,
  ...effectColumns(rule.effect),
  valid_from: rule.condition.validFrom,
  valid_to: rule.condition.validTo,
  weekdays: rule.condition.days,
  time_from: rule.condition.timeFrom,
  time_to: rule.condition.timeTo,
  min_amount: rule.condition.minAmount,
  min_qty: rule.condition.minQty,
  facts: rule.condition.facts,
});

const toRule = (row: RuleRow, scope: readonly ScopeRow[]): Rule => {
  const of = (kind: ScopeEntry["kind"], excluded: 0 | 1): ScopeRow[] =>
    scope.filter((each) => each.kind === kind && each.is_excluded === excluded);
  const names = (kind: ScopeEntry["kind"], excluded: 0 | 1): string[] =>
    of(kind, excluded).map((each) => each.ref_id);
  const refs = (excluded: 0 | 1): RecordRef[] =>
    of("item", excluded).map((each) => ({
      type: each.ref_type as string,
      id: each.ref_id,
    }));
  return {
    id: row.id as RuleId,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    code: row.code,
    name: row.name,
    note: row.note,
    active: row.is_active === 1,
    mode: row.mode,
    condition: {
      validFrom: row.valid_from,
      validTo: row.valid_to,
      days: JSON.parse(row.weekdays) as number[],
      timeFrom: row.time_from,
      timeTo: row.time_to,
      items: refs(0),
      groups: names("group", 0),
      brands: names("brand", 0),
      excludeItems: refs(1),
      excludeGroups: names("group", 1),
      excludeFlags: names("flag", 1),
      minAmount: row.min_amount,
      minQty: row.min_qty,
      facts: JSON.parse(row.facts) as string[],
    },
    effect: effectOf(row),
    combine: row.combine,
    order: row.sort_order,
    currency: row.currency,
  };
};

/** The rule part, and the lookup the evaluation reads. */
type RulesPart = {
  api: RuleApi;
  /** The live, active rules, with their lists. */
  active: () => Rule[];
};

const createRules = (x: Context): RulesPart => {
  const { stores, texts } = x;

  const scopeRows = (ruleIds: readonly string[]): ScopeRow[] =>
    x.all<ScopeRow>(
      `SELECT * FROM promotion_rule_scope
        WHERE deleted_at IS NULL AND rule_id IN (SELECT value FROM json_each(?))
        ORDER BY created_at, id`,
      JSON.stringify(ruleIds)
    );

  const rulesOf = (rows: readonly RuleRow[]): Rule[] => {
    const scope = Map.groupBy(
      scopeRows(rows.map((row) => row.id)),
      (row) => row.rule_id
    );
    return rows
      .map((row) => toRule(row, scope.get(row.id) ?? []))
      .sort(byPriority);
  };

  /** The rule's row: a live one, or with `deleted` one in the bin too. */
  const find = (id: unknown, deleted = false): RuleRow | undefined =>
    isId(id)
      ? x.all<RuleRow>(
          `SELECT * FROM promotion_rule WHERE id = ? ${deleted ? "" : "AND deleted_at IS NULL"}`,
          id
        )[0]
      : undefined;

  const read = (row: RuleRow): Rule => rulesOf([row])[0] as Rule;

  const refuseTakenCode = (code: string | null, id: string | null): void => {
    if (code === null) return;
    const [taken] = x.all<{ id: string }>(
      "SELECT id FROM promotion_rule WHERE code_key = ? AND deleted_at IS NULL",
      uniqueKey(code)
    );
    if (taken !== undefined && taken.id !== id)
      x.fail("ruleCodeTaken", { code });
  };

  /** The rule's live lists made to match the form: missing entries added, gone ones removed. */
  const syncScope = (ruleId: string, wanted: readonly ScopeEntry[]): void => {
    const missing = new Map(wanted.map((scope) => [entryKey(scope), scope]));
    for (const row of scopeRows([ruleId]))
      // An entry already kept (a brand typed again in another case) keeps its row.
      if (!missing.delete(entryKey(row)))
        stores.ruleScope.remove(row.id, row.version);
    for (const scope of missing.values())
      stores.ruleScope.insert({ rule_id: ruleId, ...scope });
  };

  /** Writes a checked rule: a new one (on `id` when given) or a change at `version`. */
  const write = (
    rule: CheckedRule,
    id: string | null,
    version: number | null
  ): Rule => {
    refuseTakenCode(rule.code, id);
    const row =
      version === null
        ? stores.rule.insert({
            ...(id === null ? {} : { id }),
            ...columns(rule),
          })
        : stores.rule.update(id as string, version, columns(rule));
    syncScope(row.id as string, scopeOf(rule.condition));
    const saved = read(row as unknown as RuleRow);
    x.emit({
      type: "promotion.rule.saved",
      rule: saved,
      created: version === null,
    });
    return saved;
  };

  const save: RuleApi["save"] = (input) => {
    const { value, fields } = validateRuleInput(input, texts, x.facts);
    x.invalid(fields);
    return x.data.transaction(() => {
      if (input.id === undefined || input.id === null)
        return write(value, null, null);
      if (!Number.isSafeInteger(input.version))
        throw new TypeError("rules.save: a change needs the rule's version");
      const row = find(input.id) ?? x.fail("ruleNotFound");
      return write(value, row.id, input.version as number);
    });
  };

  const ensure: RuleApi["ensure"] = (seeds) => {
    if (!Array.isArray(seeds) || seeds.length > LIMITS.seeds)
      throw new TypeError(
        `rules.ensure: expected at most ${String(LIMITS.seeds)} seeds`
      );
    const checked = seeds.map((seed, index) => {
      const { value, fields } = validateRuleInput(seed, texts, x.facts);
      // The seeds are the program's own: a wrong one is its mistake.
      const [wrong] = value.code === null ? ["code"] : Object.keys(fields);
      if (wrong !== undefined)
        throw new TypeError(
          `rules.ensure: seeds[${String(index)}].${wrong} is not valid`
        );
      return value;
    });
    return x.data.transaction(() =>
      checked.map((rule) => {
        const id = fixedId(
          PROMOTION_RECORD_TYPES.rule,
          uniqueKey(rule.code as string)
        );
        const existing = find(id, true);
        return existing === undefined ? write(rule, id, null) : read(existing);
      })
    );
  };

  const list: RuleApi["list"] = (query = {}) => {
    const words = searchWords(query.search ?? "", 8);
    const where = [
      `deleted_at IS ${query.deleted === true ? "NOT " : ""}NULL`,
      ...words.map(() => "(' ' || search) LIKE ?"),
      ...(query.active === undefined ? [] : ["is_active = ?"]),
      ...(query.mode === undefined ? [] : ["mode = ?"]),
    ];
    const params: SqlValue[] = [
      ...words.map((word) => `% ${word}%`),
      ...(query.active === undefined ? [] : [query.active ? 1 : 0]),
      ...(query.mode === undefined ? [] : [query.mode]),
    ];
    const rows = rulesOf(
      x.all<RuleRow>(
        `SELECT * FROM promotion_rule WHERE ${where.join(" AND ")}`,
        ...params
      )
    );
    const offset = Math.max(0, query.offset ?? 0);
    const limit = Math.min(
      LIMITS.page,
      Math.max(1, query.limit ?? DEFAULT_PAGE)
    );
    return { rows: rows.slice(offset, offset + limit), total: rows.length };
  };

  return {
    active: () =>
      rulesOf(
        x.all<RuleRow>(
          "SELECT * FROM promotion_rule WHERE deleted_at IS NULL AND is_active = 1"
        )
      ),
    api: {
      save,
      ensure,
      list,
      get: (id, { deleted = false } = {}) => {
        const row = find(id, deleted);
        return row === undefined ? null : read(row);
      },
      remove: (id, version) => {
        x.data.transaction(() => {
          const row = find(id) ?? x.fail("ruleNotFound");
          stores.rule.remove(row.id, version);
          x.emit({ type: "promotion.rule.removed", ruleId: row.id as RuleId });
        });
      },
      restore: (id, version) =>
        x.data.transaction(() => {
          const row = find(id, true);
          if (row === undefined || row.deleted_at === null)
            return x.fail("ruleNotFound");
          refuseTakenCode(row.code, row.id);
          const rule = read(
            stores.rule.restore(row.id, version) as unknown as RuleRow
          );
          x.emit({ type: "promotion.rule.restored", rule });
          return rule;
        }),
    },
  };
};

export { createRules };
export type { RulesPart };
