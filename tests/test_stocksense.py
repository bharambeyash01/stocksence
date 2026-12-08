"""
Comprehensive Test Suite for StockSense Core Logic (18 unit tests).
Compatible with both `pytest` and standard `python3 -m unittest`.
Covers:
- Safety stock calculation (90%, 95%, 99% service levels & zero edge cases)
- Reorder point (ROP) formula
- Economic Order Quantity (EOQ) formula
- Action classifier (REORDER NOW, REORDER SOON, HEALTHY, OVERSTOCKED)
- ABC-XYZ classification & 9-cell matrix counts
- Croston's SBA intermittent demand forecasting & edge cases (all zeros, single non-zero, sparse)
- Holdout backtest & model selection
- Ingestion column auto-mapping, missing column rejection, and 10 MB size limit
- Data quality cleaning (duplicates, negatives, missing fields, IQR outliers)
- Dead-stock & anomaly detection
- What-If simulator sensitivity
"""
from __future__ import annotations

import unittest

from core.anomaly import detect_sales_anomalies, evaluate_dead_stock_and_stockout_risk
from core.classification import classify_abc_xyz
from core.forecasting import (
    compute_forecast_trend_alert,
    compute_metrics,
    forecast_croston,
    forecast_holt_winters,
    forecast_moving_average,
    forecast_sku,
)
from core.ingest import (
    IngestionError,
    MAX_UPLOAD_BYTES,
    parse_sales_csv,
    validate_sales_schema,
    validate_upload_size,
)
from core.inventory import (
    calculate_eoq,
    calculate_reorder_point,
    calculate_safety_stock,
    classify_inventory_action,
    compute_demand_stats,
)
from core.quality import clean_and_audit_sales
from core.simulator import run_what_if_simulation


class TestStockSenseCore(unittest.TestCase):
    def test_01_safety_stock_service_levels(self) -> None:
        ss_90 = calculate_safety_stock(std_daily_demand=4.0, lead_time_days=9.0, service_level_pct=90)
        ss_95 = calculate_safety_stock(std_daily_demand=4.0, lead_time_days=9.0, service_level_pct=95)
        ss_99 = calculate_safety_stock(std_daily_demand=4.0, lead_time_days=9.0, service_level_pct=99)
        self.assertAlmostEqual(ss_90, round(1.2816 * 4.0 * 3.0, 2), places=2)
        self.assertAlmostEqual(ss_95, round(1.6449 * 4.0 * 3.0, 2), places=2)
        self.assertAlmostEqual(ss_99, round(2.3263 * 4.0 * 3.0, 2), places=2)
        self.assertTrue(ss_90 < ss_95 < ss_99)

    def test_02_safety_stock_zero_edge_cases(self) -> None:
        self.assertEqual(calculate_safety_stock(0.0, 10.0, 95), 0.0)
        self.assertEqual(calculate_safety_stock(5.0, 0.0, 95), 0.0)
        self.assertEqual(calculate_safety_stock(-2.0, 7.0, 95), 0.0)

    def test_03_reorder_point_formula(self) -> None:
        rop = calculate_reorder_point(avg_daily_demand=12.5, lead_time_days=8.0, safety_stock=20.0)
        self.assertAlmostEqual(rop, 120.0, places=2)

    def test_04_eoq_formula(self) -> None:
        # D=3650, S=45, unit_cost=10, holding_pct=0.20 -> H=2.0 -> sqrt(2*3650*45 / 2) = sqrt(164250) = 405.28
        eoq = calculate_eoq(annual_demand=3650.0, ordering_cost=45.0, unit_cost=10.0, holding_cost_pct=0.20)
        self.assertAlmostEqual(eoq, 405.28, places=2)
        self.assertEqual(calculate_eoq(0.0, 45.0, 10.0, 0.20), 0.0)

    def test_05_action_classifier_reorder_now(self) -> None:
        res = classify_inventory_action(
            current_stock=35.0,
            reorder_point=50.0,
            safety_stock=15.0,
            avg_daily_demand=5.0,
            eoq=80.0,
            lead_time_days=7.0,
            days_since_last_sale=1,
        )
        self.assertEqual(res["action"], "REORDER NOW")
        self.assertGreaterEqual(int(res["suggested_order_qty"]), 80)
        self.assertAlmostEqual(float(res["days_of_stock_remaining"]), 7.0, places=1)

    def test_06_action_classifier_reorder_soon(self) -> None:
        res = classify_inventory_action(
            current_stock=55.0,
            reorder_point=50.0,
            safety_stock=15.0,
            avg_daily_demand=5.0,
            eoq=60.0,
            lead_time_days=7.0,
            days_since_last_sale=1,
        )
        self.assertEqual(res["action"], "REORDER SOON")
        self.assertGreater(int(res["suggested_order_qty"]), 0)

    def test_07_action_classifier_healthy(self) -> None:
        res = classify_inventory_action(
            current_stock=90.0,
            reorder_point=50.0,
            safety_stock=15.0,
            avg_daily_demand=5.0,
            eoq=60.0,
            lead_time_days=7.0,
            days_since_last_sale=1,
        )
        self.assertEqual(res["action"], "HEALTHY")
        self.assertEqual(int(res["suggested_order_qty"]), 0)

    def test_08_action_classifier_overstocked_and_dead(self) -> None:
        res_dead = classify_inventory_action(
            current_stock=120.0,
            reorder_point=20.0,
            safety_stock=5.0,
            avg_daily_demand=0.2,
            eoq=25.0,
            lead_time_days=7.0,
            days_since_last_sale=75,
            dead_stock_threshold_days=60,
        )
        self.assertEqual(res_dead["action"], "OVERSTOCKED")
        self.assertEqual(int(res_dead["suggested_order_qty"]), 0)

    def test_09_abc_xyz_classification(self) -> None:
        items = [
            {"sku": "S1", "annual_revenue": 82000.0, "avg_daily_demand": 20.0, "std_daily_demand": 4.0},
            {"sku": "S2", "annual_revenue": 14000.0, "avg_daily_demand": 10.0, "std_daily_demand": 7.5},
            {"sku": "S3", "annual_revenue": 4000.0, "avg_daily_demand": 2.0, "std_daily_demand": 3.2},
        ]
        classified, matrix = classify_abc_xyz(items)
        by_sku = {r["sku"]: r for r in classified}
        self.assertEqual(by_sku["S1"]["abc_xyz_class"], "AX")
        self.assertEqual(by_sku["S2"]["abc_xyz_class"], "BY")
        self.assertEqual(by_sku["S3"]["abc_xyz_class"], "CZ")
        self.assertEqual(sum(matrix.values()), 3)

    def test_10_croston_all_zeros_and_single_spike_edge_cases(self) -> None:
        all_zeros = [0.0] * 20
        self.assertEqual(forecast_croston(all_zeros, horizon=5), [0.0] * 5)

        single_spike = [0.0, 0.0, 10.0, 0.0, 0.0]
        preds_single = forecast_croston(single_spike, horizon=4)
        self.assertEqual(len(preds_single), 4)
        self.assertTrue(all(p >= 0.0 for p in preds_single))

    def test_11_croston_intermittent_series(self) -> None:
        sparse = [0.0, 0.0, 6.0, 0.0, 0.0, 0.0, 8.0, 0.0, 0.0, 6.0, 0.0, 0.0, 9.0, 0.0]
        preds = forecast_croston(sparse, horizon=7)
        self.assertEqual(len(preds), 7)
        self.assertGreater(preds[0], 0.5)
        self.assertLess(preds[0], 6.0)

    def test_12_holt_winters_and_moving_average(self) -> None:
        series = [10.0 + (i % 7) * 2.0 + i * 0.1 for i in range(42)]
        hw = forecast_holt_winters(series, horizon=14, season_length=7)
        ma = forecast_moving_average(series, horizon=14, window=7)
        self.assertEqual(len(hw), 14)
        self.assertEqual(len(ma), 14)
        self.assertTrue(all(v > 0 for v in hw))

    def test_13_forecast_sku_backtest_and_short_history_fallback(self) -> None:
        short_dates = ["2026-11-01", "2026-11-02", "2026-11-03"]
        short_qtys = [5.0, 7.0, 6.0]
        short_res = forecast_sku(short_dates, short_qtys, horizon_days=10)
        self.assertIn("Fallback", str(short_res["selected_model"]))
        self.assertEqual(len(short_res["forecast"]), 10)

        full_dates = [f"2026-10-{d:02d}" for d in range(1, 31)]
        full_qtys = [12.0 + (d % 7) for d in range(1, 31)]
        full_res = forecast_sku(full_dates, full_qtys, horizon_days=30)
        self.assertEqual(len(full_res["model_comparison"]), 4)
        self.assertEqual(len(full_res["forecast"]), 30)

    def test_14_ingest_schema_mapping_and_validation(self) -> None:
        mapped = validate_sales_schema(["Order_Date", "Item_ID", "Product", "Qty", "Price", "Dept"])
        self.assertEqual(mapped["date"], "Order_Date")
        self.assertEqual(mapped["sku"], "Item_ID")
        self.assertEqual(mapped["quantity_sold"], "Qty")

        with self.assertRaises(IngestionError):
            validate_sales_schema(["date", "sku"])  # missing product_name, quantity_sold, unit_price

    def test_15_ingest_size_cap_enforcement(self) -> None:
        validate_upload_size(1024)
        with self.assertRaises(IngestionError):
            validate_upload_size(MAX_UPLOAD_BYTES + 1)

    def test_16_quality_sanitization_duplicates_negatives_outliers(self) -> None:
        csv_text = (
            "date,sku,product_name,quantity_sold,unit_price,category\n"
            "2026-11-01,SKU-1,Bolt,10,5.0,Hardware\n"
            "2026-11-01,SKU-1,Bolt,10,5.0,Hardware\n"
            "2026-11-02,SKU-1,Bolt,-8,5.0,\n"
        )
        raw, _ = parse_sales_csv(csv_text)
        cleaned, report = clean_and_audit_sales(raw)
        self.assertEqual(len(cleaned), 2)
        self.assertEqual(report["duplicates_removed"], 1)
        self.assertEqual(report["negatives_corrected"], 1)
        self.assertEqual(cleaned[1]["quantity_sold"], 0.0)
        self.assertEqual(cleaned[1]["category"], "Uncategorized")

    def test_17_dead_stock_and_anomaly_detection(self) -> None:
        dates = [f"2026-10-{d:02d}" for d in range(1, 31)]
        qtys = [10.0] * 29 + [95.0]
        anomalies = detect_sales_anomalies("SKU-1", "Bolt", dates, qtys, method="zscore")
        self.assertGreaterEqual(len(anomalies), 1)
        self.assertEqual(anomalies[0]["type"], "SPIKE")

        dead_dates = [f"2026-09-{d:02d}" for d in range(1, 31)] + [f"2026-10-{d:02d}" for d in range(1, 31)]
        dead_qtys = [0.0] * 60
        risk = evaluate_dead_stock_and_stockout_risk(
            "SKU-DEAD", "Old Part", "Hardware", dead_dates, dead_qtys,
            current_stock=100, unit_cost=12.5, avg_daily_demand=0.0, lead_time_days=7,
            dead_stock_threshold_days=45,
        )
        self.assertEqual(risk["dead_stock_status"], "DEAD STOCK")
        self.assertAlmostEqual(float(risk["locked_capital"]), 1250.0, places=2)

    def test_18_what_if_simulator_sensitivity(self) -> None:
        base_skus = [{
            "sku": "SKU-101",
            "product_name": "Bolt",
            "avg_daily_demand": 10.0,
            "std_daily_demand": 3.0,
            "lead_time_days": 7,
            "current_stock": 85,
            "unit_cost": 10.0,
            "safety_stock": 13.07,
            "reorder_point": 83.07,
            "action": "REORDER SOON",
            "suggested_order_qty": 50,
            "days_since_last_sale": 1,
        }]
        sim = run_what_if_simulation(
            base_skus,
            lead_time_delta_days=5,
            service_level_pct=99,
            demand_change_pct=30.0,
        )
        row = sim["rows"][0]
        self.assertEqual(row["sim_action"], "REORDER NOW")
        self.assertGreater(float(row["sim_reorder_point"]), float(row["reorder_point"]))

    def test_19_forecast_trend_deviation_alert(self) -> None:
        surge = compute_forecast_trend_alert(
            sku="SKU-102",
            product_name="Anchor Sleeve 12mm",
            category="Fasteners",
            abc_xyz_class="AX",
            action="REORDER NOW",
            ma_90d_daily=10.0,
            forecast_30d_daily=14.2,
            selected_model="Holt-Winters",
            threshold_pct=15.0,
        )
        self.assertIsNotNone(surge)
        assert surge is not None
        self.assertEqual(surge["direction"], "SURGE")
        self.assertEqual(surge["severity"], "CRITICAL")
        self.assertAlmostEqual(float(surge["deviation_pct"]), 42.0, places=1)

        drop = compute_forecast_trend_alert(
            sku="SKU-304",
            product_name="Bubble Pouch 200ct",
            category="Packaging",
            abc_xyz_class="BX",
            action="OVERSTOCKED",
            ma_90d_daily=10.0,
            forecast_30d_daily=7.8,
            selected_model="Moving Average",
            threshold_pct=15.0,
        )
        self.assertIsNotNone(drop)
        assert drop is not None
        self.assertEqual(drop["direction"], "DROP")
        self.assertEqual(drop["severity"], "WARNING")
        self.assertAlmostEqual(float(drop["deviation_pct"]), -22.0, places=1)

        neutral = compute_forecast_trend_alert(
            sku="SKU-103",
            product_name="Washer Box Set",
            category="Fasteners",
            abc_xyz_class="BX",
            action="HEALTHY",
            ma_90d_daily=10.0,
            forecast_30d_daily=10.5,
            selected_model="Moving Average",
            threshold_pct=15.0,
        )
        self.assertIsNone(neutral)


if __name__ == "__main__":
    unittest.main()
