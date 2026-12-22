import type { DataContext } from "@handijitcom/data/sqlite";

import type { PromotionService } from "@handijitcom/domain-promotion";

import { createContext } from "./context";
import type { PromotionServiceOptions } from "./context";
import { createEvaluate } from "./evaluate";
import { createLedger } from "./ledger";
import { createRules } from "./rules";
import { createSubjectMover } from "./subject-move";
import type { SubjectMover } from "./subject-move";

/**
 * The promotion service over the host's data context, in the process that owns the database: the
 * rule table, the evaluation a basket's owner asks for, and the ledger of the promotions a subject
 * holds. Every write runs in the context's transaction, inside the caller's own when it has one.
 */
const createPromotionService = (
  data: DataContext,
  options: PromotionServiceOptions = {}
): PromotionService & SubjectMover => {
  const context = createContext(data, options);
  const rules = createRules(context);
  const evaluate = createEvaluate(context, rules);
  return {
    ...createSubjectMover(data),
    rules: rules.api,
    evaluate,
    ...createLedger(context, evaluate),
  };
};

export { createPromotionService };
