"""
Data ingestion, column auto-detection, schema validation, and file size safety checks.
"""
from __future__ import annotations

import csv
import io
from typing import Dict, List, Optional, Tuple

MAX_UPLOAD_BYTES: int = 10 * 1024 * 1024  # 10 MB strict cap

SALES_SYNONYMS: Dict[str, List[str]] = {
    "date": ["date", "order_date", "sale_date", "transaction_date", "day", "timestamp", "dt"],
    "sku": ["sku", "item_id", "product_id", "item_code", "sku_id", "part_number", "code"],
    "product_name": ["product_name", "name", "item_name", "description", "product", "title"],
    "quantity_sold": ["quantity_sold", "qty", "quantity", "units_sold", "sales_qty", "demand", "units"],
    "unit_price": ["unit_price", "price", "selling_price", "rate", "mrp"],
    "category": ["category", "dept", "department", "group", "product_category", "segment"],
}

INVENTORY_SYNONYMS: Dict[str, List[str]] = {
    "sku": ["sku", "item_id", "product_id", "item_code", "sku_id", "part_number", "code"],
    "current_stock": ["current_stock", "stock", "on_hand", "qty_on_hand", "inventory", "available_stock"],
    "lead_time_days": ["lead_time_days", "lead_time", "lt_days", "replenishment_days", "delivery_days"],
    "unit_cost": ["unit_cost", "cost", "purchase_cost", "cogs", "buying_price"],
    "supplier": ["supplier", "vendor", "manufacturer", "source", "distributor"],
}

REQUIRED_SALES_COLS = ("date", "sku", "product_name", "quantity_sold", "unit_price")
REQUIRED_INVENTORY_COLS = ("sku", "current_stock", "lead_time_days", "unit_cost")


class IngestionError(ValueError):
    """Raised when uploaded files fail size, format, or schema validation."""


def validate_upload_size(byte_length: int, max_bytes: int = MAX_UPLOAD_BYTES) -> None:
    """Enforce strict 10 MB upload cap."""
    if byte_length < 0:
        raise IngestionError("Invalid negative file size.")
    if byte_length > max_bytes:
        mb = byte_length / (1024 * 1024)
        raise IngestionError(f"File size ({mb:.2f} MB) exceeds the 10 MB security limit.")


def auto_map_columns(raw_headers: List[str], synonym_map: Dict[str, List[str]]) -> Dict[str, str]:
    """
    Map incoming CSV/Excel headers to canonical column names.
    Returns dict mapping {canonical_name: actual_raw_header}.
    """
    normalized_to_raw: Dict[str, str] = {}
    for h in raw_headers:
        clean = h.strip().lower().replace(" ", "_").replace("-", "_")
        normalized_to_raw[clean] = h

    mapping: Dict[str, str] = {}
    for canonical, candidates in synonym_map.items():
        for candidate in candidates:
            if candidate in normalized_to_raw:
                mapping[canonical] = normalized_to_raw[candidate]
                break
    return mapping


def validate_sales_schema(raw_headers: List[str]) -> Dict[str, str]:
    """Validate sales headers and return canonical -> raw column mapping."""
    mapping = auto_map_columns(raw_headers, SALES_SYNONYMS)
    missing = [col for col in REQUIRED_SALES_COLS if col not in mapping]
    if missing:
        raise IngestionError(
            f"Missing required sales columns: {', '.join(missing)}. "
            f"Expected columns matching: {', '.join(REQUIRED_SALES_COLS)}."
        )
    return mapping


def validate_inventory_schema(raw_headers: List[str]) -> Dict[str, str]:
    """Validate inventory headers and return canonical -> raw column mapping."""
    mapping = auto_map_columns(raw_headers, INVENTORY_SYNONYMS)
    missing = [col for col in REQUIRED_INVENTORY_COLS if col not in mapping]
    if missing:
        raise IngestionError(
            f"Missing required inventory columns: {', '.join(missing)}. "
            f"Expected columns matching: {', '.join(REQUIRED_INVENTORY_COLS)}."
        )
    return mapping


def parse_sales_csv(content: str | bytes) -> Tuple[List[Dict[str, object]], Dict[str, str]]:
    """
    Parse and map a sales CSV string or bytes into canonical row dicts.
    Validates file size and schema before returning records.
    """
    raw_bytes = content.encode("utf-8") if isinstance(content, str) else content
    validate_upload_size(len(raw_bytes))
    text = raw_bytes.decode("utf-8-sig", errors="replace")

    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames:
        raise IngestionError("Uploaded sales CSV has no header row.")

    mapping = validate_sales_schema(list(reader.fieldnames))
    canonical_rows: List[Dict[str, object]] = []
    for row in reader:
        canonical_rows.append({
            "date": str(row.get(mapping["date"], "")).strip(),
            "sku": str(row.get(mapping["sku"], "")).strip(),
            "product_name": str(row.get(mapping["product_name"], "")).strip(),
            "quantity_sold": row.get(mapping["quantity_sold"], 0),
            "unit_price": row.get(mapping["unit_price"], 0.0),
            "category": str(row.get(mapping.get("category", ""), "Uncategorized") or "Uncategorized").strip(),
        })
    if not canonical_rows:
        raise IngestionError("Uploaded sales CSV contains headers but zero data rows.")
    return canonical_rows, mapping


def parse_inventory_csv(content: str | bytes) -> Tuple[List[Dict[str, object]], Dict[str, str]]:
    """
    Parse and map an optional inventory CSV string or bytes into canonical row dicts.
    """
    raw_bytes = content.encode("utf-8") if isinstance(content, str) else content
    validate_upload_size(len(raw_bytes))
    text = raw_bytes.decode("utf-8-sig", errors="replace")

    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames:
        raise IngestionError("Uploaded inventory CSV has no header row.")

    mapping = validate_inventory_schema(list(reader.fieldnames))
    canonical_rows: List[Dict[str, object]] = []
    for row in reader:
        canonical_rows.append({
            "sku": str(row.get(mapping["sku"], "")).strip(),
            "current_stock": row.get(mapping["current_stock"], 0),
            "lead_time_days": row.get(mapping["lead_time_days"], 7),
            "unit_cost": row.get(mapping["unit_cost"], 0.0),
            "supplier": str(row.get(mapping.get("supplier", ""), "General Supplier") or "General Supplier").strip(),
        })
    return canonical_rows, mapping
