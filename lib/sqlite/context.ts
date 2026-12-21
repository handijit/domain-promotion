import { mergeTexts } from "@handijitcom/app-kit";
import type { Row } from "@handijitcom/data";
import { createStore } from "@handijitcom/data/sqlite";
import type {
  DataContext,
  SqlStatement,
  SqlValue,
  Store,
} from "@handijitcom/data/sqlite";
import { instantToZonedTime } from "@handijitcom/date";

import {
  PROMOTION_TEXTS,
  promotionError,
  STACKING_MODES,
} from "@handijitcom/domain-promotion";
import type {
  FieldErrors,
  PromotionEvent,
  PromotionRefusal,
  PromotionTextOverrides,
  PromotionTexts,
  StackingMode,
} from "@handijitcom/domain-promotion";

import { PROMOTION_TABLES } from "./tables";

/**
 * The product catalog (`@handijitcom/domain-product`'s service fits as it is): a product's group
 * and brand for a line that does not carry them, the group tree for a rule that names a group
 * above the line's, and a variant's product.
 */
type PromotionCatalogPort = {
  readonly groups: {
    list(): readonly { id: string; parentId: string | null }[];
  };
  readonly products: {
    get(id: string): { groupId: string | null; brand: string } | null;
  };
  readonly variants: { get(id: string): { productId: string } | null };
};

/** Options of `createPromotionService`. */
type PromotionServiceOptions = {
  /** The product catalog; without it a line's product, group and brand are what it carries. */
  catalog?: PromotionCatalogPort;
  /**
   * The facts the program passes to `evaluate`, by name, with the words a reason shows
   * (`{ hasSibling: "Kardeş kaydı" }`). A rule may only name one of these.
   */
  facts?: Readonly<Record<string, string>>;
  /**
   * How the rules of a basket stand together: `combine` (the default: each rule's own setting) or
   * `onePerLine` (a line holds at most the one rule that takes the most off).
   */
  stacking?: StackingMode;
  /** The company's time zone, where a basket's day and hour are read. Default `Europe/Istanbul`. */
  timeZone?: string;
  /** The program's words over `PROMOTION_TEXTS` (app-kit's `mergeTexts`). */
  texts?: PromotionTextOverrides;
  /** Told of every saved rule and every applied, returned or revoked promotion, in its transaction. */
  onEvent?: (event: PromotionEvent) => void;
};

/** What the parts of the service share. */
type Context = {
  data: DataContext;
  catalog: PromotionCatalogPort | undefined;
  facts: Readonly<Record<string, string>>;
  stacking: StackingMode;
  timeZone: string;
  texts: PromotionTexts;
  stores: { rule: Store; ruleScope: Store; applied: Store };
  all: <T>(sql: string, ...params: SqlValue[]) => T[];
  /** The company's wall time now, `YYYY-MM-DDTHH:MM`. */
  wallNow: () => string;
  emit: (event: PromotionEvent) => void;
  fail: (
    reason: PromotionRefusal,
    values?: Readonly<Record<string, string | number>>,
    fields?: FieldErrors
  ) => never;
  /** Refuses with `INVALID` when the form has errors. */
  invalid: (fields: FieldErrors) => void;
};

const createContext = (
  data: DataContext,
  options: PromotionServiceOptions
): Context => {
  const { stacking = "combine", timeZone = "Europe/Istanbul" } = options;
  if (!STACKING_MODES.includes(stacking))
    throw new TypeError(
      `createPromotionService: stacking must be one of ${STACKING_MODES.join(", ")}`
    );
  // A wrong zone is the program's mistake, told at once rather than at the first basket.
  instantToZonedTime(0, { timeZone });
  const texts = mergeTexts(PROMOTION_TEXTS, options.texts);
  // Prepared once per SQL text: the service's statements are a small, fixed set.
  const statements = new Map<string, SqlStatement>();
  const fail: Context["fail"] = (reason, values, fields) => {
    throw promotionError(texts, reason, values, fields);
  };
  return {
    data,
    catalog: options.catalog,
    facts: options.facts ?? {},
    stacking,
    timeZone,
    texts,
    stores: {
      rule: createStore<Row>(data, PROMOTION_TABLES.rule),
      ruleScope: createStore<Row>(data, PROMOTION_TABLES.ruleScope),
      applied: createStore<Row>(data, PROMOTION_TABLES.applied),
    },
    all: <T>(sql: string, ...params: SqlValue[]) => {
      const statement = statements.get(sql) ?? data.db.prepare(sql);
      statements.set(sql, statement);
      return statement.all(...params) as T[];
    },
    wallNow: () => {
      const zoned = instantToZonedTime(Date.parse(data.now()), { timeZone });
      return `${zoned.date}T${zoned.time.slice(0, 5)}`;
    },
    emit: (event) => options.onEvent?.(event),
    fail,
    invalid: (fields) => {
      if (Object.keys(fields).length > 0) fail("invalid", {}, fields);
    },
  };
};

export { createContext };
export type { Context, PromotionCatalogPort, PromotionServiceOptions };
