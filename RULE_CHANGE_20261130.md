# Rule change 2026-11-30: crossed-below support zones no longer count as support danger

Approved by Liu on 2026-11-30 (chat "模型回测方法"), after the 301000 / 300395 cases:
a support zone whose close sits below its lower edge was still counted as
support danger while within the 0.5% crossed-edge tolerance, even after the
zone had been broken for months (301000: 167 closes below the edge).

New rule (support side only; resistance side unchanged):
- Support danger counts only support zones with the close inside or above the
  zone, plus flipped supports (former resistance, close above the zone).
- An intact support zone (dir S) with position crossed_below (close below lo)
  does NOT count toward in_support_danger or nearest_support_distance,
  regardless of breaks_after.
- The zone itself is still listed and drawn; only its danger counting changes.
- Distance threshold unchanged (3%). Zones, touches, ATR and flip rules unchanged.

Effect on the 2026-11-30 A snapshot (same bars, same zones, flags recomputed):
support danger 376 -> 306 (70 removed, incl. 301000 and 300395);
volume variant: expansion 110 -> 88, contraction 4 unchanged.
Resistance danger unchanged (581).

Implementation: scan_a.py build_record (countable_support_zones) in both repos;
volume variant fast_engine.py danger_flags uses the same predicate.
The frozen specs (SPEC_FROZEN_20261122.md / SPEC_FROZEN_VARIANT_20261129.md)
are left untouched; this note is the amendment record.
