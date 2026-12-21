// The module's record ids: UUIDv7 strings, branded so that one kind of id is not passed where
// another is expected. A plain string from a screen or another process is checked by the service
// and accepted.

declare const brand: unique symbol;

/** An id of one kind of record. */
type Id<Kind extends string> = string & { readonly [brand]: Kind };

type RuleId = Id<"promotion.rule">;
/** One `apply` call: every ledger row it wrote carries it. */
type BatchId = Id<"promotion.batch">;

export type { BatchId, RuleId };
