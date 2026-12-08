"""
What-If Scenario Simulator:
Recalculates safety stock, reorder point, EOQ, and action recommendations
given interactive overrides for lead time delta/multiplier, service level (90/95/99%),
demand change (+/- %), and ordering/holding costs.
"""
from __future__ import annotations

from typing import Dict, List

from core.inventory import (
    calculate_eoq,
    calculate_reorder_point,
    calculate_safety_stock,
    classify_inventory_action,
)


def run_what_if_simulation(
    baseline_skus: List[Dict[str, object]],
    lead_time_delta_days: int = 0,
    service_level_pct: int = 95,
    demand_change_pct: float = 0.0,
    ordering_cost: float = 45.0,
    holding_cost_pct: float = 0.22,
    dead_stock_threshold_days: int = 60,
) -> Dict[str, object]:
    """
    Recompute inventory decisions under simulated operational conditions.
    Returns simulated SKU table plus summary comparison deltas vs. baseline.
    """
    demand_mult = max(0.0, 1.0 + (float(demand_change_pct) / 100.0))
    simulated_rows: List[Dict[str, object]] = []

    base_reorder_now = 0
    sim_reorder_now = 0
    base_order_spend = 0.0
    sim_order_spend = 0.0
    base_total_ss = 0.0
    sim_total_ss = 0.0

    for row in baseline_skus:
        base_avg_d = float(row.get("avg_daily_demand", 0.0))
        base_std_d = float(row.get("std_daily_demand", 0.0))
        base_lt = max(1, int(row.get("lead_time_days", 7)))
        stock = float(row.get("current_stock", 0.0))
        unit_cost = float(row.get("unit_cost", 10.0))
        days_since_sale = int(row.get("days_since_last_sale", 0))

        if str(row.get("action")) == "REORDER NOW":
            base_reorder_now += 1
        base_order_spend += float(row.get("suggested_order_qty", 0)) * unit_cost
        base_total_ss += float(row.get("safety_stock", 0.0))

        sim_avg_d = round(base_avg_d * demand_mult, 3)
        sim_std_d = round(base_std_d * demand_mult, 3)
        sim_lt = max(1, base_lt + int(lead_time_delta_days))

        sim_ss = calculate_safety_stock(sim_std_d, sim_lt, service_level_pct=service_level_pct)
        sim_rop = calculate_reorder_point(sim_avg_d, sim_lt, sim_ss)
        sim_eoq = calculate_eoq(
            annual_demand=sim_avg_d * 365.0,
            ordering_cost=ordering_cost,
            unit_cost=unit_cost,
            holding_cost_pct=holding_cost_pct,
        )
        decision = classify_inventory_action(
            current_stock=stock,
            reorder_point=sim_rop,
            safety_stock=sim_ss,
            avg_daily_demand=sim_avg_d,
            eoq=sim_eoq,
            lead_time_days=sim_lt,
            days_since_last_sale=days_since_sale,
            dead_stock_threshold_days=dead_stock_threshold_days,
        )

        if decision["action"] == "REORDER NOW":
            sim_reorder_now += 1
        sim_order_cost = float(decision["suggested_order_qty"]) * unit_cost
        sim_order_spend += sim_order_cost
        sim_total_ss += sim_ss

        updated = dict(row)
        updated.update({
            "sim_avg_daily_demand": sim_avg_d,
            "sim_lead_time_days": sim_lt,
            "sim_safety_stock": sim_ss,
            "sim_reorder_point": sim_rop,
            "sim_eoq": sim_eoq,
            "sim_action": decision["action"],
            "sim_suggested_order_qty": decision["suggested_order_qty"],
            "sim_days_of_stock_remaining": decision["days_of_stock_remaining"],
            "sim_order_cost": round(sim_order_cost, 2),
        })
        simulated_rows.append(updated)

    return {
        "rows": simulated_rows,
        "summary": {
            "baseline_reorder_now_count": base_reorder_now,
            "simulated_reorder_now_count": sim_reorder_now,
            "delta_reorder_now_count": sim_reorder_now - base_reorder_now,
            "baseline_order_spend": round(base_order_spend, 2),
            "simulated_order_spend": round(sim_order_spend, 2),
            "delta_order_spend": round(sim_order_spend - base_order_spend, 2),
            "baseline_safety_stock_units": round(base_total_ss, 1),
            "simulated_safety_stock_units": round(sim_total_ss, 1),
            "delta_safety_stock_units": round(sim_total_ss - base_total_ss, 1),
        },
    }
