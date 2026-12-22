# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the package follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.1.1] - 2026-12-22

### Changed

- `@handijitcom/app-kit` 8 is accepted beside 7: nothing this package uses changed in it.

## [1.1.0] - 2026-12-22

### Added

- `moveSubject(type, fromId, toId, reason?)`: when two cards become one, moves the subjects a
  promotion was applied to and the records its codes and uses name inside the merge's transaction
  (`SubjectMover`, `SubjectMove`).

## [1.0.0] - 2026-12-22

The first release under `@handijitcom`, rebuilt from the unpublished `@handijit/domain-promotion`
0.1.1 for the retail, restaurant and membership engines.

### Added

- The effects `nthUnit` ("ikinci üründe indirim") and `bundle` ("birlikte al", a menu price).
- `excludeFlags` on a rule and `flags` on a line; `excluded` takes a line out of every rule.
- Reason codes: `Candidate.reasons` is `{ code, message }[]`.
- `stacking: "onePerLine"`: a line holds only the rule that takes the most off.
- `returnLines` and the pure `returnShare`: a partial return takes back its share of each discount.
- `results({ from, to })`: what each rule gave in a period.
- `PROMOTION_MODULE` for an engine's migration chain.

### Changed

- The result no longer depends on the order of the basket's lines.
- The program declares its facts by name and label; every fact is true or false.
- Refusals use the codes `INVALID`, `NOT_FOUND`, `CONFLICT` and `BLOCKED`, with `details.reason`.

### Fixed

- An hour window that runs past midnight belongs to the day it starts on: after midnight its weekday
  and dates were read from the next day.

### Removed

- What none of the engines asks for: approvals and approval roles, the user's limit, coupons, the
  condition formula, gift items, customer groups, manual values, usage limits, caps, the additive
  combination, the enrolment window, the bridge and the `/testing` entry.

[Unreleased]: https://github.com/handijit/domain-promotion/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/handijit/domain-promotion/releases/tag/v1.0.0
