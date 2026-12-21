import { fillText } from "@handijitcom/app-kit";
import { canonicalJson, isCalendarDate, newId } from "@handijitcom/data";
import type { Row } from "@handijitcom/data";
import { addDays, zonedTimeToInstant } from "@handijitcom/date";
import { sum } from "@handijitcom/decimal";
import type { Kurus, Qty4 } from "@handijitcom/decimal";

import {
  isRecordRef,
  LIMITS,
  returnShare,
} from "@handijitcom/domain-promotion";
import type {
  AppliedPromotion,
  BatchId,
  Evaluation,
  PromotionResult,
  PromotionService,
  RecordRef,
  ReturnedLine,
  RuleId,
} from "@handijitcom/domain-promotion";

import type { Context } from "./context";

/** A row of `promotion_applied`: a rule's share of a line, or a return's share of that. */
type AppliedRow = {
  id: string;
  created_at: string;
  batch_id: string;
  subject_type: string;
  subject_id: string;
  rule_id: RuleId;
  rule_version: number;
  rule_name: string;
  line_key: string;
  qty: Qty4;
  amount: Kurus;
  currency: string;
  rate: number | null;
  rate_date: string | null;
  return_of: string | null;
  source_type: string | null;
  source_id: string | null;
};

/** An original row with the reversal that took it back, if any. */
type HistoryRow = AppliedRow & {
  revoked_at: string | null;
  revoke_reason: string | null;
};

/** A share with what returns took back of it. */
type Holding = { row: HistoryRow; returnedQty: Qty4; returned: Kurus };

/** What an evaluation promises: `apply` writes only an answer that is still this. */
const promise = ({ lines, applied }: Evaluation): string =>
  canonicalJson({ lines, applied });

/** The rows as shares, each with its returns summed, in the order they were written. */
const holdingsOf = (rows: readonly HistoryRow[]): Holding[] =>
  rows
    .filter((row) => row.return_of === null)
    .map((row) => {
      const returns = rows.filter((each) => each.return_of === row.id);
      return {
        row,
        returnedQty: sum(returns.map((each) => each.qty)) as Qty4,
        returned: (0 - sum(returns.map((each) => each.amount))) as Kurus,
      };
    });

/** The shares by `apply` call and rule. */
const promotionsOf = (rows: readonly HistoryRow[]): AppliedPromotion[] =>
  [
    ...Map.groupBy(
      holdingsOf(rows),
      ({ row }) => `${row.batch_id}|${row.rule_id}`
    ).values(),
  ].map((holdings) => {
    const { row } = holdings[0] as Holding;
    return {
      batchId: row.batch_id as BatchId,
      subject: { type: row.subject_type, id: row.subject_id },
      ruleId: row.rule_id,
      ruleVersion: row.rule_version,
      ruleName: row.rule_name,
      amount: sum(holdings.map((each) => each.row.amount)),
      returned: sum(holdings.map((each) => each.returned)),
      currency: row.currency,
      lines: holdings.map((each) => ({
        key: each.row.line_key,
        qty: each.row.qty,
        amount: each.row.amount,
        returnedQty: each.returnedQty,
        returned: each.returned,
      })),
      appliedAt: row.created_at,
      revokedAt: row.revoked_at,
      revokeReason: row.revoke_reason,
    };
  });

/** The columns a reversal and a return copy from the row they stand on. */
const copied = (row: AppliedRow): Row => ({
  batch_id: row.batch_id,
  subject_type: row.subject_type,
  subject_id: row.subject_id,
  rule_id: row.rule_id,
  rule_version: row.rule_version,
  rule_name: row.rule_name,
  line_key: row.line_key,
  currency: row.currency,
  rate: row.rate,
  rate_date: row.rate_date,
});

/** The ledger part of the service. */
type LedgerPart = Omit<PromotionService, "rules" | "evaluate">;

const createLedger = (
  x: Context,
  evaluate: PromotionService["evaluate"]
): LedgerPart => {
  const { stores, texts } = x;

  const refOf = (ref: RecordRef, where: string): RecordRef => {
    if (!isRecordRef(ref))
      throw new TypeError(
        `${where} must be { type: "<short name>.<entity>", id }`
      );
    return { type: ref.type, id: ref.id };
  };

  const rows = (subject: RecordRef, history = false): HistoryRow[] =>
    x.all<HistoryRow>(
      `SELECT a.*, r.created_at AS revoked_at, r.reason AS revoke_reason
         FROM promotion_applied a
         LEFT JOIN promotion_applied r ON r.id = a.reversed_by
        WHERE a.subject_type = ? AND a.subject_id = ? AND a.reverses IS NULL
          ${history ? "" : "AND a.reversed_by IS NULL"}
        ORDER BY a.created_at, a.id`,
      subject.type,
      subject.id
    );

  const reasonOf = (reason: unknown, field: string): string => {
    const text = typeof reason === "string" ? reason.trim() : "";
    if (text === "") x.invalid({ [field]: texts.fields.required });
    if (text.length > LIMITS.reason)
      x.invalid({
        [field]: fillText(texts.fields.tooLong, { max: LIMITS.reason }),
      });
    return text;
  };

  /** Writes a reversing row for every live row given. */
  const reverse = (live: readonly HistoryRow[], reason: string): void => {
    for (const row of live) {
      const reversal = stores.applied.insert({
        ...copied(row),
        qty: -row.qty,
        amount: 0 - row.amount,
        return_of: row.return_of,
        source_type: row.source_type,
        source_id: row.source_id,
        reason,
        reverses: row.id,
        reversed_by: null,
      });
      stores.applied.link(row.id, "reversed_by", reversal.id as string);
    }
  };

  const apply: LedgerPart["apply"] = (subject, evaluation, options = {}) => {
    const target = refOf(subject, "apply: the subject");
    const replace =
      options.replaceReason === undefined
        ? null
        : reasonOf(options.replaceReason, "replaceReason");
    return x.data.transaction(() => {
      // Worked out again before anything is written: a rule changed since the screen showed the
      // answer makes it stale.
      const fresh = evaluate(evaluation.input);
      if (promise(fresh) !== promise(evaluation)) x.fail("evaluationStale");
      const live = rows(target);
      if (live.length > 0) {
        if (replace === null) return x.fail("alreadyApplied");
        if (live.some((row) => row.return_of !== null)) x.fail("hasReturns");
        reverse(live, fillText(texts.replacedBy, { reason: replace }));
      }
      const { basket } = fresh.input;
      const qtyOf = new Map(fresh.lines.map((line) => [line.key, line.qty]));
      const batchId = newId();
      for (const rule of fresh.applied)
        for (const line of rule.lines)
          stores.applied.insert({
            batch_id: batchId,
            subject_type: target.type,
            subject_id: target.id,
            rule_id: rule.ruleId,
            rule_version: rule.version,
            rule_name: rule.name,
            line_key: line.key,
            qty: qtyOf.get(line.key),
            amount: line.amount,
            currency: basket.currency,
            rate: basket.rate,
            rate_date: basket.rateDate,
            return_of: null,
            source_type: null,
            source_id: null,
            reason: null,
            reverses: null,
            reversed_by: null,
          });
      const promotions = promotionsOf(rows(target));
      x.emit({ type: "promotion.applied", subject: target, promotions });
      return promotions;
    });
  };

  const returnLines: LedgerPart["returnLines"] = (subject, input) => {
    const target = refOf(subject, "returnLines: the subject");
    const source = refOf(input.source, "returnLines: the source");
    const keys = new Set(input.lines.map((line) => line.key));
    if (
      keys.size !== input.lines.length ||
      !input.lines.every((line) => Number.isSafeInteger(line.qty))
    )
      throw new TypeError(
        "returnLines: each line must be given once, with a Qty4"
      );
    return x.data.transaction(() => {
      const live = rows(target);
      if (
        live.some(
          (row) =>
            row.source_type === source.type && row.source_id === source.id
        )
      )
        x.fail("returnTaken");
      const byLine = Map.groupBy(holdingsOf(live), ({ row }) => row.line_key);
      const fields: Record<string, string> = {};
      input.lines.forEach(({ key, qty }, index) => {
        const field = `lines.${String(index)}.qty`;
        if (qty < 1) fields[field] = texts.fields.invalidQty;
        for (const { row, returnedQty } of byLine.get(key) ?? [])
          if (returnedQty + qty > row.qty)
            fields[field] = texts.fields.returnTooMuch;
      });
      x.invalid(fields);
      const returned = input.lines.map(({ key, qty }): ReturnedLine => {
        const rules = (byLine.get(key) ?? []).map((holding) => {
          const { row } = holding;
          const amount = returnShare({
            amount: row.amount,
            qty: row.qty,
            returnedQty: holding.returnedQty,
            returnedAmount: holding.returned,
            returning: qty,
          });
          stores.applied.insert({
            ...copied(row),
            qty,
            amount: 0 - amount,
            return_of: row.id,
            source_type: source.type,
            source_id: source.id,
            reason: null,
            reverses: null,
            reversed_by: null,
          });
          return { ruleId: row.rule_id, amount };
        });
        return {
          key,
          qty: qty as Qty4,
          amount: sum(rules.map((rule) => rule.amount)),
          rules,
        };
      });
      x.emit({
        type: "promotion.returned",
        subject: target,
        source,
        lines: returned,
      });
      return returned;
    });
  };

  const revoke: LedgerPart["revoke"] = (subject, reason) => {
    const target = refOf(subject, "revoke: the subject");
    const why = reasonOf(reason, "reason");
    return x.data.transaction(() => {
      const live = rows(target);
      if (live.length === 0) return 0;
      reverse(live, why);
      x.emit({ type: "promotion.revoked", subject: target, reason: why });
      return promotionsOf(live).length;
    });
  };

  const results: LedgerPart["results"] = ({ from = null, to = null } = {}) => {
    for (const day of [from, to])
      if (day !== null && !isCalendarDate(day))
        throw new TypeError("results: from and to must be YYYY-MM-DD");
    /** The first instant of a day in the company's time zone. */
    const startOf = (day: string): string =>
      new Date(
        zonedTimeToInstant(day, "00:00", { timeZone: x.timeZone })
      ).toISOString();
    return x
      .all<{
        ruleId: RuleId;
        name: string;
        currency: string;
        subjects: number;
        discount: Kurus;
        returned: Kurus;
      }>(
        `SELECT a.rule_id AS ruleId, r.name AS name, a.currency AS currency,
                COUNT(DISTINCT CASE WHEN a.return_of IS NULL
                  THEN a.subject_type || '|' || a.subject_id END) AS subjects,
                SUM(CASE WHEN a.return_of IS NULL THEN a.amount ELSE 0 END) AS discount,
                SUM(CASE WHEN a.return_of IS NULL THEN 0 ELSE -a.amount END) AS returned
           FROM promotion_applied a
           JOIN promotion_rule r ON r.id = a.rule_id
          WHERE a.reverses IS NULL AND a.reversed_by IS NULL
            AND a.created_at >= ? AND a.created_at < ?
          GROUP BY a.rule_id, a.currency
          ORDER BY discount DESC, r.name, a.rule_id, a.currency`,
        from === null ? "" : startOf(from),
        to === null ? "9" : startOf(addDays(to, 1))
      )
      .map((row): PromotionResult => ({ ...row }));
  };

  return {
    apply,
    applied: (subject, { history = false } = {}) =>
      promotionsOf(rows(refOf(subject, "applied: the subject"), history)),
    returnLines,
    revoke,
    results,
  };
};

export { createLedger };
