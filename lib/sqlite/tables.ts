import { defineTable, schemaTable } from "@handijitcom/data";

const PREFIX = "promotion_";

// The module's tables as `@handijitcom/data`'s table registry knows them;
// `PROMOTION_SCHEMA_SQL` makes the same tables. A product, a group and the subject that holds a
// promotion are referred to by id only: they are other packages' records.

const rule = defineTable({
  name: "promotion_rule",
  prefix: PREFIX,
  class: "main",
  columns: {
    code: { type: "text", nullable: true },
    code_key: { type: "text", nullable: true, businessKey: "code" },
    name: { type: "text" },
    note: { type: "text" },
    is_active: { type: "boolean" },
    mode: { type: "text" },
    combine: { type: "text" },
    sort_order: { type: "integer" },
    currency: { type: "text" },
    effect_kind: { type: "text" },
    effect_target: { type: "text", nullable: true },
    effect_pct2: { type: "integer", nullable: true, scale: "pct2" },
    effect_amount: { type: "integer", nullable: true, scale: "kurus" },
    effect_price: { type: "integer", nullable: true, scale: "price4" },
    buy_qty: { type: "integer", nullable: true, scale: "qty4" },
    pay_qty: { type: "integer", nullable: true, scale: "qty4" },
    nth_qty: { type: "integer", nullable: true, scale: "qty4" },
    bundle_price: { type: "integer", nullable: true, scale: "kurus" },
    bundle_parts: { type: "json" },
    valid_from: { type: "date", nullable: true },
    valid_to: { type: "date", nullable: true },
    weekdays: { type: "json" },
    time_from: { type: "time-of-day", nullable: true },
    time_to: { type: "time-of-day", nullable: true },
    min_amount: { type: "integer", nullable: true, scale: "kurus" },
    min_qty: { type: "integer", nullable: true, scale: "qty4" },
    facts: { type: "json" },
  },
  search: ["code", "name"],
  description:
    "A campaign or discount rule: its condition, its effect, its priority and how it combines.",
});

const ruleScope = defineTable({
  name: "promotion_rule_scope",
  prefix: PREFIX,
  class: "main",
  columns: {
    rule_id: { type: "id", references: "promotion_rule" },
    kind: { type: "text" },
    is_excluded: { type: "boolean" },
    ref_type: { type: "text", nullable: true },
    ref_id: { type: "text" },
  },
  description:
    "One entry of a rule's lists: an item, a product group or a brand it takes, or an item, a group or a flag it leaves out.",
});

const applied = defineTable({
  name: "promotion_applied",
  prefix: PREFIX,
  class: "ledger",
  columns: {
    batch_id: { type: "id" },
    subject_type: { type: "text" },
    subject_id: { type: "id" },
    rule_id: { type: "id", references: "promotion_rule" },
    rule_version: { type: "integer" },
    rule_name: { type: "text" },
    line_key: { type: "text" },
    qty: { type: "integer", scale: "qty4" },
    amount: { type: "integer", scale: "kurus" },
    currency: { type: "text" },
    rate: { type: "integer", nullable: true, scale: "rate6" },
    rate_date: { type: "date", nullable: true },
    return_of: {
      type: "id",
      nullable: true,
      references: "promotion_applied",
    },
    source_type: { type: "text", nullable: true },
    source_id: { type: "id", nullable: true },
    reason: { type: "text", nullable: true },
    reverses: { type: "id", nullable: true, references: "promotion_applied" },
    reversed_by: {
      type: "id",
      nullable: true,
      link: true,
      references: "promotion_applied",
    },
  },
  description:
    "The promotions a subject holds: one row per rule and line with its share. A partial return adds a row below zero (`return_of`), a cancellation reverses every row (`reversed_by`).",
});

const PROMOTION_TABLES = Object.freeze({
  rule,
  ruleScope,
  applied,
  schema: schemaTable(PREFIX),
});

export { PROMOTION_TABLES };
