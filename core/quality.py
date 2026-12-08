"""
Data quality validation, missing-value imputation, duplicate removal,
negative value sanitization, and IQR outlier capping.
"""
from __future__ import annotations

import math
from datetime import datetime
from typing import Dict, List, Tuple


def _percentile(sorted_vals: List[float], q: float) -> float:
    if not sorted_vals:
        return 0.0
    if len(sorted_vals) == 1:
        return sorted_vals[0]
    pos = (len(sorted_vals) - 1) * q
    low = int(math.floor(pos))
    high = int(math.ceil(pos))
    if low == high:
        return sorted_vals[low]
    return sorted_vals[low] + (sorted_vals[high] - sorted_vals[low]) * (pos - low)


def clean_and_audit_sales(
    raw_rows: List[Dict[str, object]],
    outlier_iqr_multiplier: float = 4.0,
) -> Tuple[List[Dict[str, object]], Dict[str, object]]:
    """
    Clean sales rows:
    1. Parse dates & filter unparseable rows.
    2. Impute missing category/product_name or numeric values.
    3. Deduplicate on (date, sku) by keeping first valid occurrence.
    4. Clamp negative quantities/prices to 0 (or median positive price).
    5. Cap extreme quantity outliers per SKU via IQR fencing.
    Returns (cleaned_rows, quality_report).
    """
    total_input_rows = len(raw_rows)
    missing_values_fixed = 0
    invalid_dates_dropped = 0
    duplicates_removed = 0
    negatives_corrected = 0
    outliers_capped = 0

    seen_keys = set()
    intermediate: List[Dict[str, object]] = []

    for r in raw_rows:
        raw_date = str(r.get("date", "")).strip()
        sku = str(r.get("sku", "")).strip()
        if not raw_date or not sku:
            invalid_dates_dropped += 1
            continue

        # Normalize ISO date YYYY-MM-DD
        parsed_date = None
        for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%m/%d/%Y", "%Y/%m/%d"):
            try:
                parsed_date = datetime.strptime(raw_date[:10], fmt).strftime("%Y-%m-%d")
                break
            except ValueError:
                continue
        if not parsed_date:
            invalid_dates_dropped += 1
            continue

        key = (parsed_date, sku)
        if key in seen_keys:
            duplicates_removed += 1
            continue
        seen_keys.add(key)

        name = str(r.get("product_name", "")).strip()
        if not name:
            name = f"Product {sku}"
            missing_values_fixed += 1

        category = str(r.get("category", "")).strip()
        if not category:
            category = "Uncategorized"
            missing_values_fixed += 1

        # Parse quantity_sold
        raw_qty = r.get("quantity_sold")
        try:
            qty = float(raw_qty) if raw_qty not in (None, "") else 0.0
            if raw_qty in (None, ""):
                missing_values_fixed += 1
        except (ValueError, TypeError):
            qty = 0.0
            missing_values_fixed += 1

        if qty < 0:
            qty = 0.0
            negatives_corrected += 1

        # Parse unit_price
        raw_price = r.get("unit_price")
        try:
            price = float(raw_price) if raw_price not in (None, "") else 0.0
            if raw_price in (None, ""):
                missing_values_fixed += 1
        except (ValueError, TypeError):
            price = 0.0
            missing_values_fixed += 1

        if price < 0:
            price = abs(price)
            negatives_corrected += 1

        intermediate.append({
            "date": parsed_date,
            "sku": sku,
            "product_name": name,
            "quantity_sold": qty,
            "unit_price": round(price, 2),
            "category": category,
        })

    # Per-SKU IQR outlier capping on non-zero demand
    by_sku: Dict[str, List[float]] = {}
    for row in intermediate:
        s = str(row["sku"])
        q = float(row["quantity_sold"])
        if q > 0:
            by_sku.setdefault(s, []).append(q)

    sku_upper_fence: Dict[str, float] = {}
    for s, vals in by_sku.items():
        if len(vals) >= 10:
            s_vals = sorted(vals)
            q1 = _percentile(s_vals, 0.25)
            q3 = _percentile(s_vals, 0.75)
            iqr = max(1.0, q3 - q1)
            sku_upper_fence[s] = q3 + outlier_iqr_multiplier * iqr

    for row in intermediate:
        s = str(row["sku"])
        q = float(row["quantity_sold"])
        fence = sku_upper_fence.get(s)
        if fence is not None and q > fence:
            row["quantity_sold"] = round(fence, 2)
            outliers_capped += 1

    intermediate.sort(key=lambda x: (str(x["date"]), str(x["sku"])))

    unique_skus = sorted({str(r["sku"]) for r in intermediate})
    dates = [str(r["date"]) for r in intermediate]
    health_score = 100.0
    if total_input_rows > 0:
        issue_count = invalid_dates_dropped + duplicates_removed + negatives_corrected + outliers_capped + missing_values_fixed
        health_score = max(0.0, round(100.0 * (1.0 - min(0.5, issue_count / float(total_input_rows))), 1))

    report: Dict[str, object] = {
        "total_input_rows": total_input_rows,
        "valid_rows": len(intermediate),
        "unique_skus": len(unique_skus),
        "date_min": min(dates) if dates else None,
        "date_max": max(dates) if dates else None,
        "missing_values_fixed": missing_values_fixed,
        "invalid_dates_dropped": invalid_dates_dropped,
        "duplicates_removed": duplicates_removed,
        "negatives_corrected": negatives_corrected,
        "outliers_capped": outliers_capped,
        "quality_score_pct": health_score,
    }
    return intermediate, report
