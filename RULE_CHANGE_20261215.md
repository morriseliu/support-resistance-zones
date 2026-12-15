# Rule change 2026-12-15 — support zone minimum time span (Liu)

Support zones (intact and flipped, A-share and US) now require the first-to-last
touch span to be at least 30 calendar days. Sub-month platforms no longer form
support zones. Resistance zones are unchanged. All other frozen-spec rules
(SPEC_FROZEN_20261122.md) are unchanged: swing definition, >=2 touches >=5
trading days apart, width <= 1.0x ATR(14), close-based breaks, near distances
(support 1%, resistance 3%), hold validation for flipped supports.

Reason (Liu, 2026-12-15): two touches a few weeks apart (e.g. 601166
2026-11-12/12-04, 601601 2026-11-13/11-27, 600825 2026-11-18/12-07) formed
"support" with no time depth. Offline check on the 2026-12-15 snapshot:
A-share support danger 59 -> 30, US support danger 44 -> 26; resistance
unchanged. Zone-width rule discussed the same evening and left unchanged.
