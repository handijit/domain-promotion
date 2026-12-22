# @handijitcom/domain-promotion

[![npm version](https://img.shields.io/npm/v/@handijitcom/domain-promotion.svg)](https://www.npmjs.com/package/@handijitcom/domain-promotion)
[![license](https://img.shields.io/npm/l/@handijitcom/domain-promotion.svg)](./LICENSE)

Campaigns and discounts of Han Dijit's desktop programs: rules with a scope, dates, days and hours;
their effects (percent, amount, fixed price, buy X pay Y, a discount on the nth unit, items bought
together); how they combine; the discount spread over the lines without losing a kuruş; and the
ledger of what a sale or an enrolment holds, with its partial returns.

- **Exact.** Scaled integers and `@handijitcom/decimal` throughout. A rule's discount is rounded once
  and spread with `largestShare`; no line goes below zero and the shares add up to the discount.
- **Deterministic.** The same basket gives every line the same discount whatever the order of its
  lines, on every computer.
- **Says why.** Every active rule comes back with its status and reason codes.
- **Knows no engine.** Flags, facts, stacking and words come in as options; the product catalog is a
  port `@handijitcom/domain-product`'s service fits as it is.

It does not set the price before a promotion, limit a cashier's own discount or work out tax: those
are the pricing package's, the engine's and `@handijitcom/domain-tax`'s.

## Installation

```sh
npm install @handijitcom/domain-promotion @handijitcom/app-kit @handijitcom/data @handijitcom/date @handijitcom/decimal @handijitcom/tr @handijitcom/tr-codes
```

Node.js 24 or later, or Electron's utility process.

| Entry                                  | Runs in                            | What                                                       |
| -------------------------------------- | ---------------------------------- | ---------------------------------------------------------- |
| `@handijitcom/domain-promotion`        | anywhere                           | types, lists, texts, `PromotionError`, the pure evaluation |
| `@handijitcom/domain-promotion/sqlite` | the process that owns the database | tables, migration, `createPromotionService`                |

## Quick start

```ts
import { DatabaseSync } from "node:sqlite";

import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import {
  createPromotionService,
  migratePromotionSchema,
} from "@handijitcom/domain-promotion/sqlite";

const db = new DatabaseSync(":memory:");
migrateDataTables(db);
migratePromotionSchema(db);
const promotion = createPromotionService(createDataContext(db));

promotion.rules.save({
  name: "İkinci üründe %50",
  effect: { kind: "nthUnit", nth: 20_000, pct2: 5000 },
  condition: { validTo: "2026-12-31", excludeFlags: ["alcohol"] },
});

const evaluation = promotion.evaluate({
  basket: {
    at: "2026-12-22T18:30",
    lines: [
      { key: "1", item: coffee, qty: 20_000, amount: 40_000 },
      { key: "2", item: wine, qty: 10_000, amount: 90_000, flags: ["alcohol"] },
    ],
  },
});
evaluation.discount; // 10_000: half of the second coffee, 100,00 TL
promotion.apply(sale, evaluation);
```

An `item`, a `sale` and a return are record references: `{ type: "product.variant", id }`.

## Rules

`rules.save({ name, effect, condition, combine, order, mode, … })`; also `get`, `list`, `remove`,
`restore` and `ensure` (the rules a program ships, added once and then left to the user).

| Effect       | Takes off                                                                              |
| ------------ | -------------------------------------------------------------------------------------- |
| `percent`    | `pct2` of the matching lines (`target: "lines"`) or after every line rule (`"basket"`) |
| `amount`     | `amount`, with the same `target`                                                       |
| `fixedPrice` | what a line costs above the unit `price`                                               |
| `buyXPayY`   | for every `buy` units, the cheapest `buy − pay`                                        |
| `nthUnit`    | `pct2` of one unit, the cheapest, in every `nth` ("ikinci üründe indirim")             |
| `bundle`     | each full set of `parts` ("birlikte al", a menu) for `price`, or `pct2` off            |

A bundle's part is `{ qty, items, groups }`. The dearest units that fill the parts make the sets, a
line may fill several parts, and at a set price a set that would save nothing is not made.

A **condition** holds when all its given parts hold: `validFrom` and `validTo` (whole days, both
included), `days`, `timeFrom` and `timeTo`, `items`, `groups` (and those below them), `brands`,
`excludeItems`, `excludeGroups`, `excludeFlags`, `minAmount`, `minQty` and `facts`. An hour window
that ends before it starts runs past midnight and belongs to the day it starts on: Friday 22:00–02:00
holds on Saturday at 01:00. A line with `excluded: true` is out of every rule.

A rule in `mode: "optional"` waits until its id is in `selected`.

## How rules combine

With the default `stacking: "combine"`, the line rules run first, then the basket's. On each level
`sequential` rules apply in `order`, each on what the earlier ones left (10.000 TL, %10 then %20, is
7.200 TL). A `best` rule does not combine: it wins alone when it takes more than the others together.

With `createPromotionService(data, { stacking: "onePerLine" })` a line holds at most one rule, the
one that takes the most off. A rule that needs several lines takes them when it saves more than their
own best rules would.

## Reasons

`evaluation.candidates` lists every active rule: `applied`, `available`, `blocked`, `outdone` or
`idle`, with `reasons: [{ code, message }]`. The codes are the keys of `PROMOTION_TEXTS.reasons`:
`notStarted`, `ended`, `wrongDay`, `wrongTime`, `currency`, `noLines`, `minAmount`, `minQty`, `fact`,
`pick`, `outdoneBy`, `outdoneStack`, `outdoneLines`, `nothingLeft`, `incomplete`, `idle`.

## Tax

Amounts go in as the prices are, with or without VAT. A basket discount is spread by the lines'
amounts, so each VAT rate's base falls by its own share: give every line's `discount` to
`@handijitcom/domain-tax`'s `calculateDocument` as `discountAmount`.

## Ledger and partial returns

- `apply(subject, evaluation, { replaceReason })` works the evaluation out again and refuses one that
  no longer holds.
- `returnLines(subject, { source, lines: [{ key, qty }] })` takes back the returned quantity's share
  of each discount, pro rata; the last piece brings back the last kuruş. The refund is
  `returnShare({ amount: net, qty, returnedQty, returnedAmount, returning })` of the line's net.
- `revoke(subject, reason)` takes everything back; `applied(subject, { history })` reads it.
- `results({ from, to })` is what each rule gave in a period, in the company's days.

Every write runs in the data context's transaction, inside the caller's own when it has one. A refusal
is a `PromotionError` with `code` (`INVALID`, `NOT_FOUND`, `CONFLICT`, `BLOCKED`), `fields` and
`details.reason`; a stale version is data's `VERSION_CONFLICT`.

## Tables

`promotion_rule`, `promotion_rule_scope` and the ledger `promotion_applied`. An engine adds
`PROMOTION_MODULE` to its migration chain with `@handijitcom/engine-kit`'s `defineEngineModule`.

## Merged cards

When two cards become one, `moveSubject(type, fromId, toId, reason?)` moves the subjects a promotion
was applied to and the records its codes and uses name. Call it from domain-party's hooks, inside
the merge's transaction; a merge refused later takes everything back.

```ts
const party = createPartyStore(data, {
  onContactMerge: (from, to) => {
    service.moveSubject("party.contact", from, to);
  },
  onAccountMerge: (from, to) => {
    service.moveSubject("party.account", from, to);
  },
});
```

It answers `{ moved, merged }`; each moved row is journaled and keeps its version.

## License

MIT
