# Hold validation for flipped support zones — adopted 2026-11-30

Adopted by Liu on the evening of 2026-11-30 ("这个筛得特别好，同步吧"),
after the 300748 金力永磁 case in the voice call: a flipped zone that was
only broken through and never actually held price must not count as
support. This note is the amendment record. The frozen specs
(SPEC_FROZEN_20261122.md / SPEC_FROZEN_VARIANT_20261129.md) and the zone
engine (engine.py) are left untouched; only danger counting changes,
following the pattern of RULE_CHANGE_20261130.md.

## The rule (Liu's words, in substance)

1. After a flip, a flipped support zone counts only after at least one
   genuine retest hold: the day's low touches the zone's top edge and
   the close is back above the zone. One hold is enough.
2. A close below the zone's lower edge invalidates the flipped support
   (reverts to resistance or void); it must hold again to count.

## Precise caliber (as screened, adopted with the screening)

- Object: each flipped support zone in `flipped_supports`, with lo/hi/
  last_touch. Flip day = first close above hi after last_touch.
- Hold day: `lo <= low <= hi` and `close > hi` (ends inclusive, A2).
- Invalidation day: `close < lo`, strictly (A3).
- Pierce-and-reclaim day (`low < lo`, `close > hi`) is counted separately
  and is NEITHER a hold NOR an invalidation (A4). Liu's wording ("低点碰到
  区间上沿") supports this; the sensitivity is large (see below) and was
  stated to him before adoption.
- The flip day itself is not a hold (A1). Distance ties take record order
  (A5, never observed to matter).
- State machine per zone, in date order after the flip day: hold -> valid,
  invalidation -> invalid (overwrites). The final state at the benchmark
  date is the zone's verdict. Unverifiable (missing lo/hi/last_touch, or
  no flip day in the 600-bar window) counts as NOT countable and is
  recorded, never defaulted to valid.
- Per-zone application: each flipped zone is validated independently. A
  stock stays in support danger if ANY countable zone (intact support or
  validated flipped support) is within 3% of the close. This differs
  from the screening review list, whose stock verdict used only the
  NEAREST flipped zone: 5 of the 159 review-list stocks stay in danger
  via a different, validated flipped zone (002011, 600352, 600623,
  600908, 600998). The review list's other-zone column already showed
  those zones as conforming.

## Effect on the 2026-11-30 A-share snapshot (same bars, same zones)

- Flipped zones: 1100 valid / 1228 invalid / 0 unverifiable (2328 total).
- Support danger: 306 -> 152. Resistance danger: 581, unchanged.
- Website classification (any validated flipped zone within 3%):
  intact 49 -> 51, flipped 257 -> 101.
- Nearest-countable-zone split (paper test): intact 51 -> 53,
  flipped 255 -> 99.
- Volume variant: expansion 88 -> 37, contraction 4 -> 2.
- Sensitivity (stated before adoption): if pierce-and-reclaim days counted
  as holds, 147 of the 159 review-list stocks would flip to conforming
  and only 12 would remain non-conforming. If the flip day counted as a
  hold, 3 more stocks would conform. The adopted caliber is A4/A1 as above.

## Implementation

- `scan_a.py`: `validate_flipped_zone()` (port of the screening state
  machine, verified 592/592 zones identical to the screening output);
  `countable_support_zones()` additionally excludes flipped zones whose
  `hold_status` is invalid/unverifiable. Zones keep their full
  `hold_*` audit fields in the scan JSON; only danger counting changes.
  Scan manifest carries `hold_validation_version: 1`, passed through by
  both publish scripts into `docs/data/manifest.json`.
- `docs/app.js` (both sites): classification requires a validated flipped
  zone; invalid flipped zones are tagged 未托住 in lists and drawn
  grey/dashed in the detail chart. US records carry no `hold_status` and
  are unaffected.
- Intraday hook (`sr-intraday-check.py`): the zones cache skips invalid
  flipped zones and crossed-below intact supports, and rebuilds when
  the manifest's `hold_validation_version` changes, so a same-date
  republication under a new rule takes effect.
- NOT changed: US scan (`scan_us.py`, no hold validation; US flipped zones
  keep the old counting); `fast_engine.py` / `backtest.py` (the fast
  engine's zones carry no `last_touch`, so the state machine cannot run
  there; its danger predicate stays geometric + crossed-below only, and
  backtest figures made with it do not reflect this rule).

## Screening artifacts (read-only analysis, 2026-11-30)

- `hold-validation-20261130/HOLD_VALIDATION_SPEC_DRAFT.md` (draft spec)
- `hold-validation-20261130/screen_flipped_hold.py` (screening script)
- `hold-validation-20261130/screen_results_20261130.json` (per-zone detail)
- `hold-validation-20261130/fail_list_20261130.md` (159-stock review list)
- `hold-validation-20261130/summary_20261130.md` (summary + sensitivity)
