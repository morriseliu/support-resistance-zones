#!/usr/bin/env python3
"""Publish a validated snapshot into docs/data/ (GitHub Pages source).

Only ever run after validate_snapshot.py exits 0. Copies the fresh scan
JSON/CSV + kline files under stable names and writes the combined
docs/data/manifest.json that the site banner reads (snapshot dates,
generated_at, per-market counts, validation status). Old files are
replaced only here, so a failed gate can never publish stale data as new.

Scan JSONs are annotated with "is_new_danger" before writing: a row in
danger today (either side) that was in neither danger list in the
previously published snapshot, and only when the benchmark date advanced
(same-day republication never marks anything new, so a re-scan of the
same day cannot manufacture "new" entries). The previously published
scan file is read before it is overwritten.
"""
import argparse
import glob
import json
import shutil
from datetime import datetime, timezone
from pathlib import Path


def normalize_kline(src_path, dst_path):
    """Normalize a per-ticker kline file to the site format:
    {date:[], open:[], high:[], low:[], close:[], volume:[]} (last 250 bars).
    Accepts a bare list of bar dicts, a {bars:[...]} dict, or arrays."""
    with open(src_path, encoding="utf-8") as f:
        d = json.load(f)
    if isinstance(d, list):
        bars = d
    elif isinstance(d, dict) and isinstance(d.get("bars"), list):
        bars = d["bars"]
    elif isinstance(d, dict) and isinstance(d.get("date"), list):
        shutil.copyfile(src_path, dst_path)
        return
    else:
        raise SystemExit("unrecognized kline format: %s" % src_path)
    out = {k: [] for k in ("date", "open", "high", "low", "close", "volume")}
    for b in bars:
        out["date"].append(str(b["date"])[:10])
        for k in ("open", "high", "low", "close"):
            out[k].append(round(float(b[k]), 2))
        out["volume"].append(float(b.get("volume") or 0))
    with open(dst_path, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False)


def danger_symbols(rows):
    """Symbols in either danger list (support or resistance)."""
    out = set()
    for r in rows:
        if r.get("in_support_danger") or r.get("in_resistance_danger"):
            out.add(r.get("symbol"))
    return out


def load_rows(path):
    try:
        with open(path, encoding="utf-8") as f:
            d = json.load(f)
        return d if isinstance(d, list) else []
    except Exception:
        return []


def annotate_new_danger(new_scan_path, prev_scan_path, out_path, entry_kline_dir=None):
    """Write the new scan JSON with an "is_new_danger" flag per row.

    True only when the row is in danger today, was in neither danger list
    in the previously published snapshot, and the benchmark date advanced
    past the previous snapshot's date. A missing/unreadable previous file
    (first publish) or a same/earlier benchmark date marks nothing new.
    """
    with open(new_scan_path, encoding="utf-8") as f:
        rows = json.load(f)
    new_date = rows[0].get("benchmark_date") if rows else None
    prev_rows = load_rows(prev_scan_path) if Path(prev_scan_path).exists() else []
    prev_date = prev_rows[0].get("benchmark_date") if prev_rows else None
    advanced = bool(prev_rows) and bool(new_date) and bool(prev_date) and new_date > prev_date
    prev_danger = danger_symbols(prev_rows) if advanced else set()
    # Same-day republication (e.g. a display-field rollout re-running the
    # same benchmark day) must not wipe the 新增 marks the first publish of
    # the day computed: carry the previous flags forward for rows still in
    # danger. It never creates new marks, only preserves them.
    same_day = bool(prev_rows) and bool(new_date) and new_date == prev_date
    prev_new = {r.get("symbol") for r in prev_rows if r.get("is_new_danger")} if same_day else set()
    n_new = 0
    for r in rows:
        in_danger = bool(r.get("in_support_danger") or r.get("in_resistance_danger"))
        is_new = in_danger and (
            (advanced and r.get("symbol") not in prev_danger)
            or (same_day and r.get("symbol") in prev_new)
        )
        r["is_new_danger"] = is_new
        n_new += int(is_new)
    if entry_kline_dir is not None:
        annotate_entry(rows, prev_rows, new_date, entry_kline_dir)
        update_removed_intact(rows, prev_rows, new_date, prev_date, Path(out_path).parent)
    else:
        update_removed_intact(rows, prev_rows, new_date, prev_date, Path(out_path).parent,
                              filename="removed_us.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(rows, f, ensure_ascii=False, separators=(",", ":"))
    # Danger-only sibling (a_danger.json / us_danger.json): the pages load
    # this first so the danger lists render without downloading the full
    # universe scan (~1/4 the bytes). Same rows/fields, danger rows only.
    danger_rows = [r for r in rows if r.get("in_support_danger") or r.get("in_resistance_danger")]
    danger_path = Path(out_path).with_name(Path(out_path).name.replace("_scan.json", "_danger.json"))
    with open(danger_path, "w", encoding="utf-8") as f:
        json.dump(danger_rows, f, ensure_ascii=False, separators=(",", ":"))
    return n_new



def _is_intact_support(r):
    """完好支撑: in support danger with no hold-valid flipped zone in range."""
    if not r.get("in_support_danger"):
        return False
    for z in r.get("flipped_supports") or []:
        if z.get("hold_status") == "valid" and (r.get("close") or 0) >= z.get("lo", 0) and (z.get("distance") or 9) <= 0.01:
            return False
    return True


def update_removed_intact(rows, prev_rows, new_date, prev_date, out_dir, filename="removed.json"):
    """今日移走 (2026-12-17, Liu): A-share stocks that were in the intact
    support list in the previous snapshot and are not in it today, with
    the reason. Appended to data/removed.json keyed by snapshot date so
    the 历史回顾 view can show any day. Same-day republication keeps the
    entry the first publish of the day computed. Display only."""
    path = Path(out_dir) / filename
    try:
        hist = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(hist, dict):
            hist = {}
    except Exception:
        hist = {}
    if prev_rows and new_date and prev_date and new_date > prev_date and new_date not in hist:
        cur_intact = {r.get("symbol") for r in rows if _is_intact_support(r)}
        by_symbol = {r.get("symbol"): r for r in rows}
        removed = []
        for p in prev_rows:
            if not _is_intact_support(p) or p.get("symbol") in cur_intact:
                continue
            r = by_symbol.get(p.get("symbol")) or {}
            close, prev_close = r.get("close"), p.get("close")
            zones = [z for z in (p.get("supports") or []) if z.get("distance") is not None and z["distance"] <= 0.01]
            zone_lo = min((z["lo"] for z in zones), default=None)
            if r.get("in_support_danger"):
                reason = "转入翻转支撑"
            elif close is not None and zone_lo is not None and close < zone_lo:
                reason = "跌穿支撑区"
            elif r.get("nearest_support_distance") is None:
                reason = "支撑区作废"
            else:
                reason = "涨离支撑区"
            removed.append({
                "symbol": p.get("symbol"), "name": p.get("name"),
                "prev_close": prev_close, "close": close,
                "pct": (close / prev_close - 1.0) if close and prev_close else None,
                "reason": reason,
                "distance": r.get("nearest_support_distance"),
            })
        hist[new_date] = {"prev_date": prev_date, "removed": removed}
    with open(path, "w", encoding="utf-8") as f:
        json.dump(hist, f, ensure_ascii=False, separators=(",", ":"))


def kline_today_pct(kline_dir, symbol, benchmark_date):
    """Today's close change vs the previous bar, from the scan kline file.

    None when the file is missing, has fewer than two usable bars, or its
    last bar is not the benchmark date: a stale move is never presented
    as today's."""
    if not kline_dir or not symbol:
        return None
    path = Path(kline_dir) / ("%s.json" % symbol)
    try:
        with open(path, encoding="utf-8") as f:
            d = json.load(f)
    except Exception:
        return None
    if isinstance(d, list):
        bars = d
    elif isinstance(d, dict) and isinstance(d.get("bars"), list):
        bars = d["bars"]
    elif isinstance(d, dict) and isinstance(d.get("date"), list):
        bars = [{"date": dt, "close": c}
                for dt, c in zip(d["date"], d.get("close") or [])]
    else:
        return None
    bars = [b for b in bars if isinstance(b, dict) and b.get("close") is not None]
    if len(bars) < 2 or str(bars[-1].get("date"))[:10] != benchmark_date:
        return None
    prev_close = float(bars[-2]["close"])
    if not prev_close:
        return None
    return float(bars[-1]["close"]) / prev_close - 1.0


def annotate_entry(rows, prev_rows, new_date, kline_dir):
    """入选价跟踪 (2026-12-14, Liu): A-share support-danger rows only.

    entry_date/entry_close anchor at the close of the first day the stock
    appears in the support danger list, carried forward from the previous
    published snapshot while it stays in the list. Leaving the list and
    coming back re-anchors at the return day (the previous snapshot has
    it outside the list, or without entry fields on first rollout).
    Same-day republication keeps the existing anchor. today_pct is the
    close change vs the previous trading day, from the scan kline file.
    The site shows both: 今日涨跌 and 较入选价累计涨跌. Display only;
    no score, no signal."""
    prev_by_symbol = {r.get("symbol"): r for r in prev_rows}
    for r in rows:
        if r.get("in_support_danger") and r.get("close") is not None:
            prev = prev_by_symbol.get(r.get("symbol")) or {}
            if (prev.get("in_support_danger") and prev.get("entry_date")
                    and prev.get("entry_close")):
                r["entry_date"] = prev["entry_date"]
                r["entry_close"] = prev["entry_close"]
            else:
                r["entry_date"] = new_date
                r["entry_close"] = r.get("close")
            r["today_pct"] = kline_today_pct(kline_dir, r.get("symbol"), new_date)
        else:
            r["entry_date"] = None
            r["entry_close"] = None
            r["today_pct"] = None

def one(pattern):
    hits = sorted(glob.glob(pattern))
    if not hits:
        raise SystemExit("no file matches %s" % pattern)
    return Path(hits[0])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--scan-dir", required=True, help="refresh_out/")
    ap.add_argument("--data-dir", required=True, help="docs/data/")
    ap.add_argument("--validation", required=True)
    args = ap.parse_args()

    scan = Path(args.scan_dir)
    data = Path(args.data_dir)
    (data / "kline" / "us").mkdir(parents=True, exist_ok=True)
    (data / "kline" / "a").mkdir(parents=True, exist_ok=True)

    with open(args.validation, encoding="utf-8") as f:
        val = json.load(f)
    if val.get("status") not in ("PASS", "PARTIAL"):
        raise SystemExit("refusing to publish: validation status is %s" % val.get("status"))
    market_status = val.get("market_status") or {"US": "PASS", "A": "PASS"}
    prev_manifest = {}
    try:
        with open(data / "manifest.json", encoding="utf-8") as f:
            prev_manifest = json.load(f)
    except Exception:
        prev_manifest = {}

    us_scan = one(str(scan / "us" / "us_scan_*.json"))
    a_scan = one(str(scan / "a" / "a_scan_*.json"))
    with open(scan / "us" / "us_manifest.json", encoding="utf-8") as f:
        um = json.load(f)
    with open(scan / "a" / "a_manifest.json", encoding="utf-8") as f:
        am = json.load(f)

    # Per-market publish (2026-12-18, Liu): a market that failed its gate
    # keeps its previous published files untouched; the passing market
    # publishes fresh. Manifest dates/rates for the held market carry
    # over from the previous manifest, never presented as fresh.
    n_new_us = n_new_a = 0
    if market_status.get("US") == "PASS":
        n_new_us = annotate_new_danger(us_scan, data / "us_scan.json", data / "us_scan.json")
        for src in glob.glob(str(scan / "us" / "us_scan_*.csv")):
            shutil.copyfile(src, data / "us_scan.csv")
        for src in glob.glob(str(scan / "kline" / "us" / "*.json")):
            normalize_kline(src, data / "kline" / "us" / Path(src).name)
    if market_status.get("A") == "PASS":
        n_new_a = annotate_new_danger(a_scan, data / "a_scan.json", data / "a_scan.json",
                                      entry_kline_dir=scan / "kline" / "a")
        for src in glob.glob(str(scan / "a" / "a_scan_*.csv")):
            shutil.copyfile(src, data / "a_scan.csv")
        for src in glob.glob(str(scan / "kline" / "a" / "*.json")):
            normalize_kline(src, data / "kline" / "a" / Path(src).name)

    manifest = {
        "snapshot_date_us": um["snapshot_date"] if market_status.get("US") == "PASS" else prev_manifest.get("snapshot_date_us"),
        "snapshot_date_a": am["snapshot_date"] if market_status.get("A") == "PASS" else prev_manifest.get("snapshot_date_a"),
        "generated_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "us_universe": um.get("universe_count") if market_status.get("US") == "PASS" else prev_manifest.get("us_universe"),
        "a_universe": am.get("universe_count") if market_status.get("A") == "PASS" else prev_manifest.get("a_universe"),
        "us_success": um.get("success") if market_status.get("US") == "PASS" else prev_manifest.get("us_success"),
        "a_success": am.get("success") if market_status.get("A") == "PASS" else prev_manifest.get("a_success"),
        "us_success_rate": val.get("success_rate_us") if market_status.get("US") == "PASS" else prev_manifest.get("us_success_rate"),
        "a_success_rate": val.get("success_rate_a") if market_status.get("A") == "PASS" else prev_manifest.get("a_success_rate"),
        "market_status": market_status,
        "hold_validation_version": am.get("hold_validation_version"),
        "near_pct": am.get("near_pct"),
    "near_pct_resistance": am.get("near_pct_resistance"),
        "validation": {
            "status": val["status"],
            "checked_at": val["checked_at"],
            "details": val.get("details", ""),
            "failures": val.get("failures", []),
        },
    }
    with open(data / "manifest.json", "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
    print("published snapshot US %s / A %s status %s market %s (new danger: US %d, A %d)" % (manifest["snapshot_date_us"], manifest["snapshot_date_a"], val["status"], market_status, n_new_us, n_new_a))


if __name__ == "__main__":
    main()
