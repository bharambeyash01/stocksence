"""
Export & Reporting Generator:
- Reorder Plan CSV serialization
- One-Page Executive Markdown / Printable Summary Report
"""
from __future__ import annotations

import csv
import io
from datetime import datetime
from typing import Dict, List


def export_reorder_plan_csv(sku_rows: List[Dict[str, object]]) -> str:
    """Serialize SKU decision records into a downloadable CSV string."""
    fieldnames = [
        "sku",
        "product_name",
        "category",
        "abc_xyz_class",
        "current_stock",
        "avg_daily_demand",
        "lead_time_days",
        "safety_stock",
        "reorder_point",
        "eoq",
        "days_of_stock_remaining",
        "action",
        "suggested_order_qty",
        "unit_cost",
        "estimated_order_cost",
        "supplier",
    ]
    out = io.StringIO()
    writer = csv.DictWriter(out, fieldnames=fieldnames)
    writer.writeheader()
    for r in sku_rows:
        qty = int(r.get("suggested_order_qty", 0))
        cost = float(r.get("unit_cost", 0.0))
        writer.writerow({
            "sku": r.get("sku", ""),
            "product_name": r.get("product_name", ""),
            "category": r.get("category", ""),
            "abc_xyz_class": r.get("abc_xyz_class", ""),
            "current_stock": r.get("current_stock", 0),
            "avg_daily_demand": r.get("avg_daily_demand", 0.0),
            "lead_time_days": r.get("lead_time_days", 7),
            "safety_stock": r.get("safety_stock", 0.0),
            "reorder_point": r.get("reorder_point", 0.0),
            "eoq": r.get("eoq", 0.0),
            "days_of_stock_remaining": r.get("days_of_stock_remaining", 0.0),
            "action": r.get("action", ""),
            "suggested_order_qty": qty,
            "unit_cost": round(cost, 2),
            "estimated_order_cost": round(qty * cost, 2),
            "supplier": r.get("supplier", ""),
        })
    return out.getvalue()


def generate_markdown_summary_report(
    kpis: Dict[str, object],
    sku_rows: List[Dict[str, object]],
    explanation_text: str,
) -> str:
    """Generate a clean one-page Markdown Executive Reorder & Risk Report."""
    timestamp = datetime.utcnow().strftime("%Y-%m-%d %H:%M UTC")
    urgent = [r for r in sku_rows if r.get("action") in ("REORDER NOW", "REORDER SOON")]
    urgent.sort(key=lambda r: (int(r.get("priority_rank", 9)), float(r.get("days_of_stock_remaining", 999))))
    top_urgent = urgent[:10]

    dead = [r for r in sku_rows if r.get("dead_stock_status") in ("DEAD STOCK", "SLOW MOVING") or r.get("action") == "OVERSTOCKED"]
    dead.sort(key=lambda r: float(r.get("locked_capital", 0.0)), reverse=True)
    top_dead = dead[:5]

    lines = [
        "# StockSense: Executive Inventory & Demand Forecast Report",
        f"**Generated:** {timestamp} | **Vertical:** Campus & Industries — Smart Business Ecosystems",
        "",
        "## 1. Executive KPIs",
        f"- **Total Monitored SKUs:** {kpis.get('total_skus', 0)}",
        f"- **Stock-Out Risk Count (Reorder Now):** {kpis.get('stockout_risk_count', 0)} SKUs",
        f"- **Capital Locked in Dead / Overstocked Goods:** ${float(kpis.get('dead_stock_value', 0.0)):,.2f}",
        f"- **30-Day Forecast Revenue:** ${float(kpis.get('forecast_revenue', 0.0)):,.2f}",
        f"- **Annualized Inventory Turnover:** {float(kpis.get('inventory_turnover', 0.0)):.2f}x",
        f"- **Estimated Annual Working-Capital Savings:** ${float(kpis.get('estimated_savings', 0.0)):,.2f}",
        "",
        "## 2. Executive Briefing",
        explanation_text.strip(),
        "",
        "## 3. Priority Replenishment Actions (Top Urgent SKUs)",
        "| SKU | Product Name | Class | Stock | ROP | Days Left | Action | Order Qty | Est. Cost | Supplier |",
        "| :--- | :--- | :---: | ---: | ---: | ---: | :---: | ---: | ---: | :--- |",
    ]

    for r in top_urgent:
        qty = int(r.get("suggested_order_qty", 0))
        cost = float(r.get("unit_cost", 0.0))
        lines.append(
            f"| {r.get('sku')} | {r.get('product_name')} | {r.get('abc_xyz_class', '-')} | "
            f"{r.get('current_stock')} | {r.get('reorder_point')} | {r.get('days_of_stock_remaining')}d | "
            f"**{r.get('action')}** | {qty} | ${qty * cost:,.2f} | {r.get('supplier', '-')} |"
        )

    lines.extend([
        "",
        "## 4. Dead-Stock & Capital Release Opportunities",
        "| SKU | Product Name | Days Without Sale | Current Stock | Locked Capital | Recommended Liquidation Action |",
        "| :--- | :--- | ---: | ---: | ---: | :--- |",
    ])

    for r in top_dead:
        lines.append(
            f"| {r.get('sku')} | {r.get('product_name')} | {r.get('days_since_last_sale', 0)}d | "
            f"{r.get('current_stock')} | ${float(r.get('locked_capital', 0.0)):,.2f} | "
            "Freeze reorders; run 15-25% clearance bundle or B2B liquidation |"
        )

    lines.append("")
    lines.append("---")
    lines.append("*Prepared by StockSense Inventory Decision Engine (Holt-Winters / Croston SBA / Z-Score Safety Stock / EOQ).*")
    return "\n".join(lines)
