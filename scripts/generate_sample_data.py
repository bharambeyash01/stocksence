"""
Synthetic dataset generator for StockSense: Smart Inventory & Demand Forecaster.
Generates 30 realistic SKUs across 5 categories over 18 months (540 days)
with trend, seasonality, promotional spikes, stock-out events, dead stock,
and intermittent demand patterns. Keeps total file size well under 1 MB.
"""
from __future__ import annotations

import csv
import math
import os
import random
from datetime import date, timedelta
from pathlib import Path
from typing import Dict, List, Tuple

SKU_CATALOG: List[Dict[str, object]] = [
    # Category: Fasteners
    {"sku": "SKU-101", "name": "M8 Hex Bolt 100ct", "category": "Fasteners", "price": 18.5, "cost": 9.2, "lead_time": 7, "stock": 42, "supplier": "Bharat Metals", "pattern": "seasonal_high", "base_demand": 14.0},
    {"sku": "SKU-102", "name": "Anchor Sleeve 12mm", "category": "Fasteners", "price": 24.0, "cost": 12.8, "lead_time": 10, "stock": 85, "supplier": "Bharat Metals", "pattern": "trending_up", "base_demand": 11.0},
    {"sku": "SKU-103", "name": "Washer Box Set", "category": "Fasteners", "price": 14.0, "cost": 6.5, "lead_time": 5, "stock": 210, "supplier": "Apex Supplies", "pattern": "steady", "base_demand": 16.0},
    {"sku": "SKU-104", "name": "Flange Locknut M10", "category": "Fasteners", "price": 42.0, "cost": 25.0, "lead_time": 14, "stock": 18, "supplier": "AeroFast Corp", "pattern": "intermittent", "base_demand": 3.5},
    {"sku": "SKU-105", "name": "Brass Insert Kit", "category": "Fasteners", "price": 31.0, "cost": 16.0, "lead_time": 12, "stock": 340, "supplier": "Apex Supplies", "pattern": "dead_stock", "base_demand": 4.0},
    {"sku": "SKU-106", "name": "Stud Bolt Set", "category": "Fasteners", "price": 29.5, "cost": 15.2, "lead_time": 9, "stock": 65, "supplier": "Bharat Metals", "pattern": "seasonal_high", "base_demand": 8.5},

    # Category: Electrical
    {"sku": "SKU-201", "name": "Proximity Sensor NPN", "category": "Electrical", "price": 68.0, "cost": 38.0, "lead_time": 14, "stock": 24, "supplier": "VoltEdge Auto", "pattern": "trending_up", "base_demand": 6.5},
    {"sku": "SKU-202", "name": "24V Power Supply 120W", "category": "Electrical", "price": 95.0, "cost": 54.0, "lead_time": 15, "stock": 19, "supplier": "VoltEdge Auto", "pattern": "steady", "base_demand": 4.8},
    {"sku": "SKU-203", "name": "Control Cable 50m", "category": "Electrical", "price": 110.0, "cost": 64.0, "lead_time": 10, "stock": 52, "supplier": "KabelTech", "pattern": "seasonal_high", "base_demand": 5.2},
    {"sku": "SKU-204", "name": "Overload Relay 18A", "category": "Electrical", "price": 54.0, "cost": 29.0, "lead_time": 12, "stock": 15, "supplier": "VoltEdge Auto", "pattern": "intermittent", "base_demand": 2.8},
    {"sku": "SKU-205", "name": "RS-232 Serial Module", "category": "Electrical", "price": 45.0, "cost": 26.0, "lead_time": 14, "stock": 190, "supplier": "KabelTech", "pattern": "dead_stock", "base_demand": 2.5},
    {"sku": "SKU-206", "name": "LED Pilot Light Pack", "category": "Electrical", "price": 22.0, "cost": 10.5, "lead_time": 7, "stock": 120, "supplier": "KabelTech", "pattern": "steady", "base_demand": 11.5},

    # Category: Packaging
    {"sku": "SKU-301", "name": "Master Carton 24x18", "category": "Packaging", "price": 16.0, "cost": 8.4, "lead_time": 4, "stock": 45, "supplier": "PackRight", "pattern": "seasonal_high", "base_demand": 28.0},
    {"sku": "SKU-302", "name": "Stretch Wrap 500m", "category": "Packaging", "price": 27.0, "cost": 14.5, "lead_time": 5, "stock": 38, "supplier": "PackRight", "pattern": "trending_up", "base_demand": 19.0},
    {"sku": "SKU-303", "name": "Poly Strapping Coil", "category": "Packaging", "price": 38.0, "cost": 20.0, "lead_time": 6, "stock": 95, "supplier": "PackRight", "pattern": "steady", "base_demand": 10.5},
    {"sku": "SKU-304", "name": "Bubble Pouch 200ct", "category": "Packaging", "price": 34.0, "cost": 17.5, "lead_time": 7, "stock": 410, "supplier": "SafeShip", "pattern": "overstocked", "base_demand": 5.5},
    {"sku": "SKU-305", "name": "Export Crate 48in", "category": "Packaging", "price": 145.0, "cost": 88.0, "lead_time": 14, "stock": 12, "supplier": "SafeShip", "pattern": "intermittent", "base_demand": 1.8},
    {"sku": "SKU-306", "name": "Security Tape 6pk", "category": "Packaging", "price": 26.0, "cost": 13.0, "lead_time": 5, "stock": 75, "supplier": "PackRight", "pattern": "steady", "base_demand": 9.0},

    # Category: Safety
    {"sku": "SKU-401", "name": "Nitrile Gloves 12pr", "category": "Safety", "price": 32.0, "cost": 16.5, "lead_time": 6, "stock": 28, "supplier": "ShieldGuard", "pattern": "trending_up", "base_demand": 15.0},
    {"sku": "SKU-402", "name": "Anti-Fog Goggles", "category": "Safety", "price": 15.0, "cost": 7.2, "lead_time": 5, "stock": 140, "supplier": "ShieldGuard", "pattern": "steady", "base_demand": 12.5},
    {"sku": "SKU-403", "name": "FFP2 Respirator 50ct", "category": "Safety", "price": 44.0, "cost": 23.0, "lead_time": 8, "stock": 35, "supplier": "ShieldGuard", "pattern": "seasonal_high", "base_demand": 9.8},
    {"sku": "SKU-404", "name": "Hi-Vis Vest XL", "category": "Safety", "price": 12.5, "cost": 5.8, "lead_time": 6, "stock": 520, "supplier": "SafeWork", "pattern": "overstocked", "base_demand": 4.2},
    {"sku": "SKU-405", "name": "Arc-Flash Visor", "category": "Safety", "price": 78.0, "cost": 44.0, "lead_time": 12, "stock": 16, "supplier": "SafeWork", "pattern": "intermittent", "base_demand": 2.1},
    {"sku": "SKU-406", "name": "Shoe Covers 2000ct", "category": "Safety", "price": 52.0, "cost": 29.0, "lead_time": 10, "stock": 260, "supplier": "SafeWork", "pattern": "dead_stock", "base_demand": 3.0},

    # Category: Lubricants
    {"sku": "SKU-501", "name": "Hydraulic Oil 20L", "category": "Lubricants", "price": 86.0, "cost": 49.0, "lead_time": 7, "stock": 14, "supplier": "ChemLube", "pattern": "seasonal_high", "base_demand": 7.4},
    {"sku": "SKU-502", "name": "Penetrating Spray", "category": "Lubricants", "price": 48.0, "cost": 24.5, "lead_time": 5, "stock": 88, "supplier": "ChemLube", "pattern": "steady", "base_demand": 10.2},
    {"sku": "SKU-503", "name": "Bearing Grease 5kg", "category": "Lubricants", "price": 62.0, "cost": 34.0, "lead_time": 8, "stock": 54, "supplier": "ChemLube", "pattern": "trending_up", "base_demand": 6.1},
    {"sku": "SKU-504", "name": "Citrus Degreaser 25L", "category": "Lubricants", "price": 74.0, "cost": 41.0, "lead_time": 9, "stock": 48, "supplier": "CleanShop", "pattern": "steady", "base_demand": 5.0},
    {"sku": "SKU-505", "name": "PTFE Dry Lubricant", "category": "Lubricants", "price": 59.0, "cost": 33.0, "lead_time": 11, "stock": 14, "supplier": "CleanShop", "pattern": "intermittent", "base_demand": 2.4},
    {"sku": "SKU-506", "name": "Solvent Cleaner", "category": "Lubricants", "price": 64.0, "cost": 39.0, "lead_time": 14, "stock": 230, "supplier": "CleanShop", "pattern": "dead_stock", "base_demand": 2.0},
]


def generate_synthetic_datasets(
    days: int = 540,
    end_date: date | None = None,
    seed: int = 42,
) -> Tuple[List[Dict[str, object]], List[Dict[str, object]]]:
    """
    Generate synthetic daily sales records (aggregated smoothly) and inventory snapshot.
    Returns (sales_rows, inventory_rows).
    """
    rng = random.Random(seed)
    if end_date is None:
        end_date = date(2026, 12, 1)
    start_date = end_date - timedelta(days=days - 1)

    sales_rows: List[Dict[str, object]] = []
    inventory_rows: List[Dict[str, object]] = []

    for idx, item in enumerate(SKU_CATALOG):
        sku = str(item["sku"])
        name = str(item["name"])
        category = str(item["category"])
        price = float(item["price"])
        cost = float(item["cost"])
        lead_time = int(item["lead_time"])
        stock = int(item["stock"])
        supplier = str(item["supplier"])
        pattern = str(item["pattern"])
        base = float(item["base_demand"])

        inventory_rows.append({
            "sku": sku,
            "current_stock": stock,
            "lead_time_days": lead_time,
            "unit_cost": round(cost, 2),
            "supplier": supplier,
        })

        for d_idx in range(days):
            curr_date = start_date + timedelta(days=d_idx)
            date_str = curr_date.isoformat()

            # Dead stock: zero sales in the last 75-110 days
            if pattern == "dead_stock" and d_idx >= days - (75 + (idx % 3) * 15):
                qty = 0
            elif pattern == "intermittent":
                # Sparse/intermittent demand: ~72% zeroes, bursts when triggered
                if rng.random() < 0.72:
                    qty = 0
                else:
                    burst = base * rng.uniform(1.8, 3.6)
                    qty = max(1, int(round(burst)))
            else:
                is_seasonal = (pattern == "seasonal_high")
                period = 30.0 if is_seasonal else 365.0
                amp = 0.52 if is_seasonal else 0.22
                annual_wave = 1.0 + amp * math.sin(2.0 * math.pi * (d_idx / period) + (idx * 0.4))
                weekday = curr_date.weekday()
                weekly_factor = (0.25 if is_seasonal else 0.72) if weekday >= 5 else (1.35 if is_seasonal else 1.08)

                # Trend component
                if pattern == "trending_up":
                    trend = 1.0 + 0.45 * (d_idx / float(days))
                elif pattern == "overstocked":
                    trend = 1.0 - 0.30 * (d_idx / float(days))
                else:
                    trend = 1.0 + 0.08 * (d_idx / float(days))

                # Promotional spike windows
                promo_mult = 1.0
                if d_idx in (180, 181, 182, 360, 361, 362, 480, 481, 510, 511) and (is_seasonal or idx % 4 == 0):
                    promo_mult = 2.6

                # Stock-out dip event for select SKUs
                stockout_mult = 1.0
                if d_idx in range(440, 447) and idx in (0, 6, 12):
                    stockout_mult = 0.0

                noise = rng.gauss(1.0, 0.32 if is_seasonal else 0.14)
                raw_qty = base * annual_wave * weekly_factor * trend * promo_mult * stockout_mult * max(0.1, noise)
                qty = max(0, int(round(raw_qty)))

            sales_rows.append({
                "date": date_str,
                "sku": sku,
                "product_name": name,
                "quantity_sold": qty,
                "unit_price": round(price, 2),
                "category": category,
            })

    # Inject 3 controlled data-quality anomalies so the Data Quality Engine can demonstrate cleaning
    if len(sales_rows) > 20:
        # 1. Duplicate record
        sales_rows.append(dict(sales_rows[10]))
        # 2. Negative quantity typo
        bad_neg = dict(sales_rows[25])
        bad_neg["date"] = (start_date + timedelta(days=30)).isoformat()
        bad_neg["quantity_sold"] = -12
        sales_rows.append(bad_neg)
        # 3. Missing category value
        sales_rows[50]["category"] = ""

    return sales_rows, inventory_rows


def save_sample_files(output_dir: str | Path = "data/samples") -> Tuple[Path, Path]:
    """Write sales_sample.csv and inventory_sample.csv to disk (<1 MB total)."""
    out_path = Path(output_dir)
    out_path.mkdir(parents=True, exist_ok=True)
    sales_rows, inventory_rows = generate_synthetic_datasets(days=540)

    sales_file = out_path / "sales_sample.csv"
    inv_file = out_path / "inventory_sample.csv"

    with open(sales_file, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(
            f,
            fieldnames=["date", "sku", "product_name", "quantity_sold", "unit_price", "category"],
        )
        writer.writeheader()
        writer.writerows(sales_rows)

    with open(inv_file, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(
            f,
            fieldnames=["sku", "current_stock", "lead_time_days", "unit_cost", "supplier"],
        )
        writer.writeheader()
        writer.writerows(inventory_rows)

    return sales_file, inv_file


if __name__ == "__main__":
    s_path, i_path = save_sample_files()
    s_kb = os.path.getsize(s_path) / 1024.0
    i_kb = os.path.getsize(i_path) / 1024.0
    print(f"Generated {s_path} ({s_kb:.1f} KB) and {i_path} ({i_kb:.1f} KB)")
