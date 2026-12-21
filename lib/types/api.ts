import type {
  AppliedPromotion,
  AppliedQuery,
  ApplyOptions,
  EvaluateInput,
  Evaluation,
  PromotionResult,
  RecordRef,
  ResultQuery,
  ReturnedLine,
  ReturnInput,
  Rule,
  RuleInput,
  RuleList,
  RuleQuery,
  RuleSeed,
} from "./model";

/** The rule table. */
type RuleApi = {
  /** Adds (`id` left out) or changes a rule; answers it as saved. */
  save: (input: RuleInput) => Rule;
  /** The rule, or null (a rule in the bin with `{ deleted: true }`). */
  get: (id: string, options?: { deleted?: boolean }) => Rule | null;
  /** A page of rules, in `order`, then Turkish order of the name. */
  list: (query?: RuleQuery) => RuleList;
  /**
   * Adds the shipped rules a program comes with that are missing, each on an id its code fixes; a
   * rule already there (also one in the bin) is left as the user changed it. Answers the rules in
   * the order given.
   */
  ensure: (seeds: readonly RuleSeed[]) => Rule[];
  /** Moves a rule to the bin; the subjects that hold it keep their trace. */
  remove: (id: string, version: number) => void;
  /** Brings a rule back from the bin. */
  restore: (id: string, version: number) => Rule;
};

/** The promotion service the basket's owner calls. */
type PromotionService = {
  rules: RuleApi;
  /**
   * Works out a basket's promotions: every live, active rule checked against the basket and the
   * facts, the winners combined, the discount spread over the lines. Reads only; the answer is
   * plain data a screen can show and `apply` takes. It does not depend on the lines' order.
   */
  evaluate: (input: EvaluateInput) => Evaluation;
  /**
   * Writes an evaluation's promotions to the ledger for a subject (a sale, an enrolment) in one
   * transaction. It works the evaluation's input out again and refuses an answer that no longer
   * matches (`evaluationStale`), and a subject that already holds promotions unless
   * `replaceReason` is given (`alreadyApplied`).
   */
  apply: (
    subject: RecordRef,
    evaluation: Evaluation,
    options?: ApplyOptions
  ) => AppliedPromotion[];
  /** The promotions a subject holds, by rule, in the order they were applied. */
  applied: (subject: RecordRef, query?: AppliedQuery) => AppliedPromotion[];
  /**
   * Takes the returned quantity's share of the discounts back, line by line: pro rata, and to the
   * kuruş exact once the whole line has come back in any number of steps.
   */
  returnLines: (subject: RecordRef, input: ReturnInput) => ReturnedLine[];
  /** Takes back every promotion a subject holds (a cancelled sale); answers how many rules. */
  revoke: (subject: RecordRef, reason: string) => number;
  /** What each rule gave in a period, the most first: the campaign result report. */
  results: (query?: ResultQuery) => PromotionResult[];
};

export type { PromotionService, RuleApi };
