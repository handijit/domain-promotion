import {
  checkEvaluateInput,
  evaluateRules,
  ITEM_TYPES,
} from "@handijitcom/domain-promotion";
import type {
  CheckedLine,
  PromotionService,
  ResolvedLine,
} from "@handijitcom/domain-promotion";

import type { Context } from "./context";
import type { RulesPart } from "./rules";

/** A line with its product, group, brand and the groups above its group, from the catalog. */
const resolveLine = (
  line: CheckedLine,
  catalog: Context["catalog"],
  parents: ReadonlyMap<string, string | null>
): ResolvedLine => {
  const { item } = line;
  const productId =
    line.productId ??
    (item.type === ITEM_TYPES.product
      ? item.id
      : item.type === ITEM_TYPES.variant
        ? (catalog?.variants.get(item.id)?.productId ?? null)
        : null);
  const product =
    productId === null ? null : (catalog?.products.get(productId) ?? null);
  const groups = new Set<string>();
  // Up the tree; a cycle a merge of two files made stops where it closes.
  let at = line.groupId ?? product?.groupId ?? null;
  while (at !== null && !groups.has(at)) {
    groups.add(at);
    at = parents.get(at) ?? null;
  }
  return {
    ...line,
    productId,
    brand: line.brand ?? (product?.brand || null),
    groups,
  };
};

const createEvaluate =
  (x: Context, rules: RulesPart): PromotionService["evaluate"] =>
  (input) => {
    const checked = checkEvaluateInput(input, x.facts, x.wallNow());
    const parents = new Map(
      x.catalog?.groups.list().map((group) => [group.id, group.parentId])
    );
    return evaluateRules({
      rules: rules.active(),
      input: checked,
      lines: checked.basket.lines.map((line) =>
        resolveLine(line, x.catalog, parents)
      ),
      facts: x.facts,
      texts: x.texts,
      stacking: x.stacking,
    });
  };

export { createEvaluate };
