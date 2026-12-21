#!/bin/sh
# The gate measures the source; this measures the tarball a consumer installs. It packs the built
# package, installs the tarball into an empty project with its peers, loads every entry by its
# published name as an ES module and as CommonJS, and runs real work through each: a rule saved,
# a basket worked out, applied and partly returned, and a refusal.
# Run it after `npm run build`. Network access is needed for the peers.
set -e

ROOT="$(pwd)"
TARBALL="$ROOT/$(npm pack --silent | tail -n 1)"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"; rm -f "$TARBALL"' EXIT
cd "$WORK"
npm init -y >/dev/null
npx --prefix "$ROOT" handijit-smoke-install "$ROOT" --tarball "$TARBALL" @handijitcom/app-kit \
  @handijitcom/data @handijitcom/date @handijitcom/decimal @handijitcom/tr @handijitcom/tr-codes

cat > esm.mjs <<'JS'
import { DatabaseSync } from "node:sqlite";

import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import { isPromotionError, returnShare } from "@handijitcom/domain-promotion";
import { createPromotionService, migratePromotionSchema } from "@handijitcom/domain-promotion/sqlite";

if (returnShare({ amount: 100, qty: 3, returning: 1 }) !== 33) throw new Error("ESM: the pure entry is broken");

const db = new DatabaseSync(":memory:");
migrateDataTables(db);
migratePromotionSchema(db);
const promotion = createPromotionService(createDataContext(db));
const id = (n) => `0193a3c4-7e21-7a3b-9c4d-00000000000${n}`;
promotion.rules.save({ name: "3 al 2 öde", effect: { kind: "buyXPayY", buy: 30_000, pay: 20_000 } });
const evaluation = promotion.evaluate({
  basket: { lines: [{ key: "a", item: { type: "product.product", id: id(1) }, qty: 30_000, amount: 3000 }] },
});
const sale = { type: "pos.sale", id: id(2) };
promotion.apply(sale, evaluation);
const [back] = promotion.returnLines(sale, { source: { type: "pos.return", id: id(3) }, lines: [{ key: "a", qty: 10_000 }] });
if (evaluation.total !== 2000 || back.amount !== 333 || promotion.applied(sale)[0].returned !== 333)
  throw new Error("ESM: the sqlite entry is broken");
try {
  promotion.apply(sale, evaluation);
  throw new Error("ESM: a second trace went through");
} catch (error) {
  if (!isPromotionError(error) || error.code !== "CONFLICT") throw error;
}
console.log("@handijitcom/domain-promotion, /sqlite: ESM OK");
JS

cat > cjs.cjs <<'JS'
const { EFFECT_KINDS, PROMOTION_TEXTS, PromotionError } = require("@handijitcom/domain-promotion");
const { PROMOTION_MODULE, PROMOTION_SCHEMA_VERSION } = require("@handijitcom/domain-promotion/sqlite");

if (EFFECT_KINDS.some((kind) => !PROMOTION_TEXTS.labels.effect[kind]) || new PromotionError("x", "INVALID").name !== "PromotionError")
  throw new Error("CJS: the pure entry is broken");
if (PROMOTION_SCHEMA_VERSION !== 1 || PROMOTION_MODULE.name !== "promotion")
  throw new Error("CJS: the sqlite entry is broken");
console.log("@handijitcom/domain-promotion, /sqlite: CJS OK");
JS

node esm.mjs
node cjs.cjs
