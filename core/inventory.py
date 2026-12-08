"""
Inventory Decision Engine:
- Average daily demand & demand standard deviation
- Z-score safety stock (90%, 95%, 99% service levels)
- Reorder Point (ROP = demand during lead time + safety stock)
- Economic Order Quantity (EOQ)
- Action classifier: REORDER NOW / REORDER SOON / HEALTHY / OVERSTOCKED
"""
from __future__ import annotations

import math
from typing import Dict, Sequence

SERVICE_LEVEL_Z: Dict[int, float] = {
    90: 1.2816,
    95: 1.6449,
    99: 2.3263,
}


def get_z_score(service_level_pct: int | float) -> float:
    """Return standard normal Z-score for 90%, 95%, or 99% service level."""
    rounded = int(round(float(service_level_pct)))
    if rounded in SERVICE_LEVEL_Z:
        return SERVICE_LEVEL_Z[rounded]
    if rounded <= 90:
        return 1.2816
    if rounded >= 99:
        return 2.3263
    return 1.6449


def compute_demand_stats(daily_quantities: Sequence[float]) -> Dict[str, float]:
    """Compute average daily demand and sample standard deviation."""
    n = len(daily_quantities)
    if n == 0:
        return {"avg_daily_demand": 0.0, "std_daily_demand": 0.0}
    mean_val = max(0.0, sum(float(x) for x in daily_quantities) / float(n))
    if n < 2:
        return {"avg_daily_demand": round(mean_val, 3), "std_daily_demand": 0.0}
    variance = sum((float(x) - mean_val) ** 2 for x in daily_quantities) / float(n - 1)
    return {
        "avg_daily_demand": round(mean_val, 3),
        "std_daily_demand": round(math.sqrt(max(0.0, variance)), 3),
    }


def calculate_safety_stock(
    std_daily_demand: float,
    lead_time_days: float,
    service_level_pct: int | float = 95,
) -> float:
    """
    Safety Stock = Z * sigma_d * sqrt(lead_time_days).
    """
    if std_daily_demand <= 0 or lead_time_days <= 0:
        return 0.0
    z = get_z_score(service_level_pct)
    ss = z * float(std_daily_demand) * math.sqrt(float(lead_time_days))
    return round(max(0.0, ss), 2)


def calculate_reorder_point(
    avg_daily_demand: float,
    lead_time_days: float,
    safety_stock: float,
) -> float:
    """
    Reorder Point (ROP) = (avg_daily_demand * lead_time_days) + safety_stock.
    """
    ddlt = max(0.0, float(avg_daily_demand)) * max(0.0, float(lead_time_days))
    return round(ddlt + max(0.0, float(safety_stock)), 2)


def calculate_eoq(
    annual_demand: float,
    ordering_cost: float = 45.0,
    unit_cost: float = 10.0,
    holding_cost_pct: float = 0.22,
) -> float:
    """
    Economic Order Quantity: EOQ = sqrt((2 * D * S) / H)
    where D = annual unit demand, S = fixed cost per order, H = unit_cost * holding_cost_pct.
    """
    if annual_demand <= 0 or ordering_cost <= 0:
        return 0.0
    holding_cost_per_unit = max(0.01, float(unit_cost) * max(0.01, float(holding_cost_pct)))
    eoq = math.sqrt((2.0 * float(annual_demand) * float(ordering_cost)) / holding_cost_per_unit)
    return round(max(1.0, eoq), 2)


def classify_inventory_action(
    current_stock: float,
    reorder_point: float,
    safety_stock: float,
    avg_daily_demand: float,
    eoq: float,
    lead_time_days: float,
    days_since_last_sale: int = 0,
    dead_stock_threshold_days: int = 60,
) -> Dict[str, object]:
    """
    Determine SKU inventory status and recommended reorder quantity:
    - OVERSTOCKED: No sales in >= dead_stock_threshold_days OR days_of_stock > max(90, 3.5 * lead_time) and stock > 2.2 * ROP
    - REORDER NOW: current_stock <= reorder_point (and positive demand)
    - REORDER SOON: reorder_point < current_stock <= reorder_point * 1.25 (or days_of_stock <= lead_time_days + 5)
    - HEALTHY: balanced stock level
    """
    stock = max(0.0, float(current_stock))
    rop = max(0.0, float(reorder_point))
    avg_d = max(0.0, float(avg_daily_demand))

    if avg_d > 0.001:
        days_of_stock = round(stock / avg_d, 1)
    else:
        days_of_stock = 999.0 if stock > 0 else 0.0

    is_dead = (days_since_last_sale >= dead_stock_threshold_days) and stock > 0
    overstock_days_limit = max(75.0, float(lead_time_days) * 4.5)

    if is_dead or (stock > max(rop * 2.2, 25.0) and days_of_stock > overstock_days_limit):
        action = "OVERSTOCKED"
        suggested_qty = 0
        priority_rank = 3
    elif avg_d > 0.001 and stock <= rop:
        action = "REORDER NOW"
        deficit = max(0.0, rop - stock)
        suggested_qty = int(math.ceil(max(eoq, deficit + safety_stock)))
        priority_rank = 1
    elif avg_d > 0.001 and (stock <= rop * 1.25 or days_of_stock <= float(lead_time_days) + 5.0):
        action = "REORDER SOON"
        suggested_qty = int(math.ceil(max(eoq, rop * 1.25 - stock)))
        priority_rank = 2
    else:
        action = "HEALTHY"
        suggested_qty = 0
        priority_rank = 4

    return {
        "action": action,
        "suggested_order_qty": suggested_qty,
        "days_of_stock_remaining": days_of_stock,
        "priority_rank": priority_rank,
    }
