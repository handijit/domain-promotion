import { fillText } from "@handijitcom/app-kit";
import { isServiceError, ServiceError } from "@handijitcom/data";
import type {
  FieldIssue,
  ServiceErrorOptions,
  ServiceFailure,
} from "@handijitcom/data";

import type { PromotionTexts } from "./texts";

/**
 * Why an operation was refused:
 *
 * - `INVALID`: an input to correct (`fields` names each field and what to do);
 * - `NOT_FOUND`: the rule does not exist (any more);
 * - `CONFLICT`: a code another live rule holds, an evaluation that no longer matches, a subject
 *   that already holds promotions, a return already taken off;
 * - `BLOCKED`: the subject has returns, so its promotions stay.
 *
 * `details.reason` names the refusal (`PromotionRefusal`). A stale `version` is data's
 * `VERSION_CONFLICT`.
 */
type PromotionErrorCode = "INVALID" | "NOT_FOUND" | "CONFLICT" | "BLOCKED";

/** The refusal behind an error: a sentence of `PROMOTION_TEXTS.errors`. */
type PromotionRefusal = keyof PromotionTexts["errors"];

/** The code of each refusal. */
const PROMOTION_REFUSAL_CODES: Readonly<
  Record<PromotionRefusal, PromotionErrorCode>
> = Object.freeze({
  invalid: "INVALID",
  ruleNotFound: "NOT_FOUND",
  ruleCodeTaken: "CONFLICT",
  evaluationStale: "CONFLICT",
  alreadyApplied: "CONFLICT",
  returnTaken: "CONFLICT",
  hasReturns: "BLOCKED",
});

/** The field errors of a form: field name to the sentence shown under it. */
type FieldErrors = Record<string, string>;

/**
 * A refusal with a sentence for the user (`message`, Turkish by default, from the program's
 * texts), a `code`, the fields to correct and `details.reason`: `@handijitcom/data`'s
 * `ServiceError`, so the data process's bridge carries it to a screen. A programmer's mistake (a
 * wrong type) is a `TypeError` instead.
 */
class PromotionError extends ServiceError<PromotionErrorCode> {
  constructor(
    message: string,
    code: PromotionErrorCode,
    options: ServiceErrorOptions = {}
  ) {
    super(message, code, options);
    this.name = "PromotionError";
  }
}

/** True for a `PromotionError`, also one from another copy of this package or another process. */
const isPromotionError = (value: unknown): value is PromotionError =>
  isServiceError(value, "PromotionError");

/** A form's field errors as the issues a `ServiceError` carries, in the form's order. */
const toFieldIssues = (fields: FieldErrors): FieldIssue[] =>
  Object.entries(fields).map(([field, message]) => ({ field, message }));

/** A `PromotionError` for a refusal: its sentence with the values filled in, code and fields. */
const promotionError = (
  texts: PromotionTexts,
  reason: PromotionRefusal,
  values: Readonly<Record<string, string | number>> = {},
  fields: FieldErrors = {}
): PromotionError =>
  new PromotionError(
    fillText(texts.errors[reason], values),
    PROMOTION_REFUSAL_CODES[reason],
    { fields: toFieldIssues(fields), details: { reason } }
  );

/** A `PromotionError` rebuilt from a failure that crossed a process (data's service client). */
const revivePromotionError = (failure: ServiceFailure): PromotionError =>
  new PromotionError(failure.message, failure.code as PromotionErrorCode, {
    fields: failure.fields,
    details: failure.details,
  });

export {
  isPromotionError,
  PROMOTION_REFUSAL_CODES,
  PromotionError,
  promotionError,
  revivePromotionError,
};
export type { FieldErrors, PromotionErrorCode, PromotionRefusal };
