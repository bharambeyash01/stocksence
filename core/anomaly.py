"""
Dead-Stock, Stock-Out Risk Date, and Sales Anomaly Detection (Z-Score, IQR, and Isolation Forest).
"""
from __future__ import annotations

import math
from datetime import datetime, timedelta
from typing import Dict, List, Sequence

try:
    from sklearn.ensemble import IsolationForest as _SklearnIForest  # type: ignore
    HAS_SKLEARN = True
except Exception:
    HAS_SKLEARN = False


def evaluate_dead_stock_and_stockout_risk(
    sku: str,
    product_name: str,
    category: str,
    dates: Sequence[str],
    quantities: Sequence[float],
    current_stock: float,
    unit_cost: float,
    avg_daily_demand: float,
    lead_time_days: int,
    dead_stock_threshold_days: int = 60,
    reference_date: str | None = None,
) -> Dict[str, object]:
    """
    Calculate days since last positive sale, dead/slow-moving status, capital locked up,
    and projected stock-out date.
    """
    if not dates:
        ref_dt = datetime.strptime(reference_date, "%Y-%m-%d") if reference_date else datetime(2026, 12, 1)
        days_since_sale = 999
    else:
        ref_str = reference_date or dates[-1]
        ref_dt = datetime.strptime(ref_str, "%Y-%m-%d")
        last_sale_str = None
        for d, q in zip( reversed(dates), reversed(quantities) ):
            if float(q) > 0:
                last_sale_str = d
                break
        if last_sale_str is None:
            days_since_sale = len(dates)
        else:
            last_dt = datetime.strptime(last_sale_str, "%Y-%m-%d")
            days_since_sale = max(0, (ref_dt - last_dt).days)

    locked_capital = round(max(0.0, float(current_stock)) * max(0.0, float(unit_cost)), 2)

    if days_since_sale >= dead_stock_threshold_days and current_stock > 0:
        dead_status = "DEAD STOCK"
    elif days_since_sale >= max(21, dead_stock_threshold_days // 2) and current_stock > 0:
        dead_status = "SLOW MOVING"
    else:
        dead_status = "ACTIVE"

    if avg_daily_demand > 0.001:
        days_left = float(current_stock) / float(avg_daily_demand)
        stockout_dt = (ref_dt + timedelta(days=int(math.floor(days_left)))).strftime("%Y-%m-%d")
        at_stockout_risk = days_left <= float(lead_time_days)
    else:
        days_left = 999.0
        stockout_dt = None
        at_stockout_risk = False

    return {
        "sku": sku,
        "product_name": product_name,
        "category": category,
        "days_since_last_sale": days_since_sale,
        "dead_stock_status": dead_status,
        "locked_capital": locked_capital,
        "days_of_stock_left": round(days_left, 1),
        "projected_stockout_date": stockout_dt,
        "at_stockout_risk": at_stockout_risk,
    }


def detect_sales_anomalies(
    sku: str,
    product_name: str,
    dates: Sequence[str],
    quantities: Sequence[float],
    method: str = "zscore",
    z_threshold: float = 2.8,
) -> List[Dict[str, object]]:
    """
    Detect sales spikes and drops using Z-score, IQR fencing, or Isolation Forest.
    Returns list of flagged anomaly events.
    """
    n = len(quantities)
    if n < 10:
        return []

    vals = [float(q) for q in quantities]
    mean_v = sum(vals) / float(n)
    std_v = math.sqrt(sum((v - mean_v) ** 2 for v in vals) / float(max(1, n - 1)))
    if std_v < 0.01:
        return []

    s_vals = sorted(vals)
    q1 = s_vals[int(0.25 * (n - 1))]
    q3 = s_vals[int(0.75 * (n - 1))]
    iqr = max(1.0, q3 - q1)

    iforest_flags: List[bool] = [False] * n
    if method.lower() == "isolation_forest" and HAS_SKLEARN:
        try:
            clf = _SklearnIForest(contamination=0.03, random_state=42)
            preds = clf.fit_predict([[v] for v in vals])
            iforest_flags = [p == -1 for p in preds]
        except Exception:
            pass

    anomalies: List[Dict[str, object]] = []
    for idx, (d, q) in enumerate(zip(dates, vals)):
        z = (q - mean_v) / std_v
        is_flagged = False
        if method.lower() == "iqr":
            is_flagged = (q > q3 + 2.5 * iqr) or (mean_v >= 4.0 and q < max(0.0, q1 - 1.5 * iqr))
        elif method.lower() == "isolation_forest" and HAS_SKLEARN:
            is_flagged = iforest_flags[idx] and abs(z) >= 2.2
        else:
            is_flagged = abs(z) >= z_threshold

        if is_flagged:
            direction = "SPIKE" if q >= mean_v else "DROP"
            anomalies.append({
                "date": d,
                "sku": sku,
                "product_name": product_name,
                "quantity_sold": round(q, 1),
                "baseline_avg": round(mean_v, 1),
                "z_score": round(z, 2),
                "type": direction,
            })

    anomalies.sort(key=lambda x: abs(float(x["z_score"])), reverse=True)
    return anomalies[:15]
