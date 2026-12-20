# Rule change 2026-12-20 (Liu): new drawing for A-share intact support only

Scope: A-share intact support zones only. Flipped support, US, and
resistance keep the frozen drawing. Paper-test caliber changes with the
list; ledger restart is Liu's decision, not automatic.

Five rules (thresholds from 2026-12-19 backtests):
1. qfq (前复权) prices (Tencent fqkline).
2. Zone width <= 3% of price.
3. Touch lows level within 1% (declining lows are not a platform).
4. Genuine retest: approached from above, low enters zone, close back
   above zone hi.
5. Bounce >= 3% after a touch validates it.

Kept: >=2 touches, >=5 trading days apart, >=30 calendar-day touch span,
support danger distance <=1%. On qfq fetch failure a stock keeps its old
intact supports (flagged old_fallback_qfq_fail) so the A-share publish
never breaks.

Volume-ratio 1.2-1.5 (mild expansion) is labelled 温和放量 on A-share
support rows (field mild_volume; volume_ratio = today / prior-20d mean).
