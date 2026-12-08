"""
ABC-XYZ Inventory Classification:
- ABC by annual revenue value (A: top 80% cumulative value, B: 80-95%, C: bottom 5%)
- XYZ by demand Coefficient of Variation CV = std_demand / avg_demand
  (X: CV <= 0.50 steady, Y: 0.50 < CV <= 1.00 variable, Z: CV > 1.00 erratic/intermittent)
"""
from __future__ import annotations

from typing import Dict, List


def classify_abc_xyz(sku_records: List[Dict[str, object]]) -> Tuple[List[Dict[str, object]], Dict[str, int]]:
    """
    Annotate each SKU record with `abc_class`, `xyz_class`, `abc_xyz_class`, and `cv`,
    and return a 9-cell matrix count dictionary (`AX`, `AY`, `AZ`, `BX`, `BY`, `BZ`, `CX`, `CY`, `CZ`).
    """
    if not sku_records:
        empty_matrix = {f"{a}{x}": 0 for a in ("A", "B", "C") for x in ("X", "Y", "Z")}
        return [], empty_matrix

    sorted_rows = [dict(r) for r in sku_records]
    sorted_rows.sort(key=lambda r: float(r.get("annual_revenue", 0.0)), reverse=True)

    total_rev = sum(max(0.0, float(r.get("annual_revenue", 0.0))) for r in sorted_rows)
    cum_rev = 0.0

    matrix_counts: Dict[str, int] = {f"{a}{x}": 0 for a in ("A", "B", "C") for x in ("X", "Y", "Z")}

    for idx, row in enumerate(sorted_rows):
        rev = max(0.0, float(row.get("annual_revenue", 0.0)))
        prev_share = (cum_rev / total_rev) if total_rev > 0 else 0.0
        cum_rev += rev

        if total_rev <= 0:
            abc = "C"
        elif idx == 0 or prev_share < 0.80:
            abc = "A"
        elif prev_share < 0.95:
            abc = "B"
        else:
            abc = "C"

        avg_d = float(row.get("avg_daily_demand", 0.0))
        std_d = float(row.get("std_daily_demand", 0.0))
        cv = (std_d / avg_d) if avg_d > 0.001 else 2.0

        if cv <= 0.50:
            xyz = "X"
        elif cv <= 1.00:
            xyz = "Y"
        else:
            xyz = "Z"

        combined = f"{abc}{xyz}"
        row["cv"] = round(cv, 2)
        row["abc_class"] = abc
        row["xyz_class"] = xyz
        row["abc_xyz_class"] = combined
        matrix_counts[combined] = matrix_counts.get(combined, 0) + 1

    return sorted_rows, matrix_counts
