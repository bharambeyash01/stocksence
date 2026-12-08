/**
 * StockSense Core Forecasting & Inventory Decision Engine (Pure TypeScript Functions)
 * Mirrors the Python `core/` package with zero UI dependencies so every calculation
 * is unit-testable via `node:test` and runs instantaneously in the browser & server.
 */

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB strict cap

export interface RawSalesRow {
  date: string;
  sku: string;
  product_name: string;
  quantity_sold: number | string;
  unit_price: number | string;
  category?: string;
}

export interface CleanSalesRow {
  date: string;
  sku: string;
  product_name: string;
  quantity_sold: number;
  unit_price: number;
  category: string;
}

export interface InventoryRow {
  sku: string;
  current_stock: number;
  lead_time_days: number;
  unit_cost: number;
  supplier: string;
}

export interface DataQualityReport {
  totalInputRows: number;
  validRows: number;
  uniqueSkus: number;
  dateMin: string | null;
  dateMax: string | null;
  missingValuesFixed: number;
  invalidDatesDropped: number;
  duplicatesRemoved: number;
  negativesCorrected: number;
  outliersCapped: number;
  qualityScorePct: number;
  columnMapping: Record<string, string>;
}

export interface ModelMetricRow {
  model: 'Moving Average' | 'Holt-Winters' | 'Seasonal Naive' | 'Croston SBA';
  mae: number;
  rmse: number;
  mape: number;
  selected: boolean;
}

export interface SkuForecastResult {
  sku: string;
  granularity: 'daily' | 'weekly';
  horizonDays: number;
  selectedModel: string;
  isIntermittent: boolean;
  zeroRatio: number;
  modelComparison: ModelMetricRow[];
  historicalDates: string[];
  historicalQuantities: number[];
  forecastDates: string[];
  forecast: number[];
  ciLower: number[];
  ciUpper: number[];
}

export type InventoryAction = 'REORDER NOW' | 'REORDER SOON' | 'HEALTHY' | 'OVERSTOCKED';
export type DeadStockStatus = 'DEAD STOCK' | 'SLOW MOVING' | 'ACTIVE';

export interface SkuDecisionRecord {
  sku: string;
  product_name: string;
  category: string;
  supplier: string;
  unit_price: number;
  unit_cost: number;
  current_stock: number;
  lead_time_days: number;
  avg_daily_demand: number;
  std_daily_demand: number;
  annual_demand: number;
  annual_revenue: number;
  safety_stock: number;
  reorder_point: number;
  eoq: number;
  action: InventoryAction;
  suggested_order_qty: number;
  estimated_order_cost: number;
  days_of_stock_remaining: number;
  priority_rank: number;
  days_since_last_sale: number;
  dead_stock_status: DeadStockStatus;
  locked_capital: number;
  projected_stockout_date: string | null;
  at_stockout_risk: boolean;
  cv: number;
  abc_class: 'A' | 'B' | 'C';
  xyz_class: 'X' | 'Y' | 'Z';
  abc_xyz_class: string;
  zero_ratio: number;
  is_intermittent: boolean;
  ma_90d_daily: number;
  forecast_30d_daily: number;
  trend_deviation_pct: number;
  selected_forecast_model: string;
}

export interface ForecastTrendAlert {
  sku: string;
  product_name: string;
  category: string;
  abc_xyz_class: string;
  ma_90d_daily: number;
  forecast_30d_daily: number;
  deviation_pct: number;
  direction: 'SURGE' | 'DROP';
  severity: 'CRITICAL' | 'WARNING';
  selected_model: string;
  action: InventoryAction;
  recommended_response: string;
}

export interface SalesAnomalyEvent {
  date: string;
  sku: string;
  product_name: string;
  category: string;
  quantity_sold: number;
  baseline_avg: number;
  z_score: number;
  iqr_outlier: boolean;
  isolation_score: number;
  type: 'SPIKE' | 'DROP';
}

export interface ExecutiveKpis {
  total_skus: number;
  stockout_risk_count: number;
  reorder_soon_count: number;
  dead_stock_value: number;
  forecast_revenue: number;
  inventory_turnover: number;
  estimated_savings: number;
  total_inventory_value: number;
}

export interface SimulatedSkuRecord extends SkuDecisionRecord {
  sim_avg_daily_demand: number;
  sim_lead_time_days: number;
  sim_safety_stock: number;
  sim_reorder_point: number;
  sim_eoq: number;
  sim_action: InventoryAction;
  sim_suggested_order_qty: number;
  sim_days_of_stock_remaining: number;
  sim_order_cost: number;
}

export interface WhatIfSimulationOutput {
  rows: SimulatedSkuRecord[];
  summary: {
    baseline_reorder_now_count: number;
    simulated_reorder_now_count: number;
    delta_reorder_now_count: number;
    baseline_order_spend: number;
    simulated_order_spend: number;
    delta_order_spend: number;
    baseline_safety_stock_units: number;
    simulated_safety_stock_units: number;
    delta_safety_stock_units: number;
  };
}

const SALES_SYNONYMS: Record<string, string[]> = {
  date: ['date', 'order_date', 'sale_date', 'transaction_date', 'day', 'timestamp', 'dt'],
  sku: ['sku', 'item_id', 'product_id', 'item_code', 'sku_id', 'part_number', 'code'],
  product_name: ['product_name', 'name', 'item_name', 'description', 'product', 'title'],
  quantity_sold: ['quantity_sold', 'qty', 'quantity', 'units_sold', 'sales_qty', 'demand', 'units'],
  unit_price: ['unit_price', 'price', 'selling_price', 'rate', 'mrp'],
  category: ['category', 'dept', 'department', 'group', 'product_category', 'segment'],
};

const INVENTORY_SYNONYMS: Record<string, string[]> = {
  sku: ['sku', 'item_id', 'product_id', 'item_code', 'sku_id', 'part_number', 'code'],
  current_stock: ['current_stock', 'stock', 'on_hand', 'qty_on_hand', 'inventory', 'available_stock'],
  lead_time_days: ['lead_time_days', 'lead_time', 'lt_days', 'replenishment_days', 'delivery_days'],
  unit_cost: ['unit_cost', 'cost', 'purchase_cost', 'cogs', 'buying_price'],
  supplier: ['supplier', 'vendor', 'manufacturer', 'source', 'distributor'],
};

const REQUIRED_SALES_COLS = ['date', 'sku', 'product_name', 'quantity_sold', 'unit_price'] as const;
const REQUIRED_INV_COLS = ['sku', 'current_stock', 'lead_time_days', 'unit_cost'] as const;

export function validateUploadSize(byteLength: number, maxBytes = MAX_UPLOAD_BYTES): void {
  if (byteLength < 0) {
    throw new Error('Invalid negative file size.');
  }
  if (byteLength > maxBytes) {
    const mb = (byteLength / (1024 * 1024)).toFixed(2);
    throw new Error(`File size (${mb} MB) exceeds the 10 MB security limit.`);
  }
}

export function autoMapColumns(
  rawHeaders: string[],
  synonymMap: Record<string, string[]>
): Record<string, string> {
  const normalizedToRaw: Record<string, string> = {};
  for (const h of rawHeaders) {
    const clean = h.trim().toLowerCase().replace(/[\s-]+/g, '_');
    normalizedToRaw[clean] = h.trim();
  }
  const mapping: Record<string, string> = {};
  for (const [canonical, candidates] of Object.entries(synonymMap)) {
    for (const c of candidates) {
      if (normalizedToRaw[c]) {
        mapping[canonical] = normalizedToRaw[c];
        break;
      }
    }
  }
  return mapping;
}

export function validateSalesSchema(rawHeaders: string[]): Record<string, string> {
  const mapping = autoMapColumns(rawHeaders, SALES_SYNONYMS);
  const missing = REQUIRED_SALES_COLS.filter((col) => !mapping[col]);
  if (missing.length > 0) {
    throw new Error(
      `Missing required sales columns: ${missing.join(', ')}. Expected columns matching: ${REQUIRED_SALES_COLS.join(', ')}.`
    );
  }
  return mapping;
}

export function validateInventorySchema(rawHeaders: string[]): Record<string, string> {
  const mapping = autoMapColumns(rawHeaders, INVENTORY_SYNONYMS);
  const missing = REQUIRED_INV_COLS.filter((col) => !mapping[col]);
  if (missing.length > 0) {
    throw new Error(
      `Missing required inventory columns: ${missing.join(', ')}. Expected columns matching: ${REQUIRED_INV_COLS.join(', ')}.`
    );
  }
  return mapping;
}

function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function parseSalesCsv(csvContent: string): {
  rows: RawSalesRow[];
  mapping: Record<string, string>;
} {
  validateUploadSize(new TextEncoder().encode(csvContent).length);
  const lines = csvContent
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) {
    throw new Error('Uploaded sales CSV has no header row.');
  }

  const headers = splitCsvLine(lines[0]);
  const mapping = validateSalesSchema(headers);
  const headerIndex: Record<string, number> = {};
  headers.forEach((h, idx) => {
    headerIndex[h] = idx;
  });

  if (lines.length < 2) {
    throw new Error('Uploaded sales CSV contains headers but zero data rows.');
  }

  const rows: RawSalesRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]);
    if (cols.length < 2) continue;
    rows.push({
      date: cols[headerIndex[mapping.date]] ?? '',
      sku: cols[headerIndex[mapping.sku]] ?? '',
      product_name: cols[headerIndex[mapping.product_name]] ?? '',
      quantity_sold: cols[headerIndex[mapping.quantity_sold]] ?? '',
      unit_price: cols[headerIndex[mapping.unit_price]] ?? '',
      category: mapping.category ? cols[headerIndex[mapping.category]] ?? '' : 'Uncategorized',
    });
  }
  return { rows, mapping };
}

export function parseInventoryCsv(csvContent: string): {
  rows: InventoryRow[];
  mapping: Record<string, string>;
} {
  validateUploadSize(new TextEncoder().encode(csvContent).length);
  const lines = csvContent
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) {
    throw new Error('Uploaded inventory CSV has no header row.');
  }

  const headers = splitCsvLine(lines[0]);
  const mapping = validateInventorySchema(headers);
  const headerIndex: Record<string, number> = {};
  headers.forEach((h, idx) => {
    headerIndex[h] = idx;
  });

  const rows: InventoryRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]);
    if (cols.length < 2) continue;
    const sku = (cols[headerIndex[mapping.sku]] ?? '').trim();
    if (!sku) continue;
    const stock = Math.max(0, Number(cols[headerIndex[mapping.current_stock]]) || 0);
    const lt = Math.max(1, Math.round(Number(cols[headerIndex[mapping.lead_time_days]]) || 7));
    const cost = Math.max(0.01, Number(cols[headerIndex[mapping.unit_cost]]) || 10);
    const supplier = mapping.supplier
      ? (cols[headerIndex[mapping.supplier]] || 'Primary Industrial Supplier').trim()
      : 'Primary Industrial Supplier';
    rows.push({
      sku,
      current_stock: stock,
      lead_time_days: lt,
      unit_cost: Number(cost.toFixed(2)),
      supplier,
    });
  }
  return { rows, mapping };
}

function percentile(sortedVals: number[], q: number): number {
  if (sortedVals.length === 0) return 0;
  if (sortedVals.length === 1) return sortedVals[0];
  const pos = (sortedVals.length - 1) * q;
  const low = Math.floor(pos);
  const high = Math.ceil(pos);
  if (low === high) return sortedVals[low];
  return sortedVals[low] + (sortedVals[high] - sortedVals[low]) * (pos - low);
}

function normalizeIsoDate(raw: string): string | null {
  const s = raw.trim().slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const d = new Date(`${s}T00:00:00Z`);
    if (!Number.isNaN(d.getTime())) return s;
  }
  const slashParts = s.split('/');
  if (slashParts.length === 3) {
    const [p1, p2, p3] = slashParts;
    if (p3.length === 4) {
      const m = p1.padStart(2, '0');
      const d = p2.padStart(2, '0');
      const candidate = `${p3}-${m}-${d}`;
      const dt = new Date(`${candidate}T00:00:00Z`);
      if (!Number.isNaN(dt.getTime())) return candidate;
    }
  }
  return null;
}

export function cleanAndAuditSales(
  rawRows: RawSalesRow[],
  columnMapping: Record<string, string> = {},
  outlierIqrMultiplier = 4.0
): { cleanedRows: CleanSalesRow[]; report: DataQualityReport } {
  const totalInputRows = rawRows.length;
  let missingValuesFixed = 0;
  let invalidDatesDropped = 0;
  let duplicatesRemoved = 0;
  let negativesCorrected = 0;
  let outliersCapped = 0;

  const seenKeys = new Set<string>();
  const intermediate: CleanSalesRow[] = [];

  for (const r of rawRows) {
    const parsedDate = normalizeIsoDate(String(r.date ?? ''));
    const sku = String(r.sku ?? '').trim();
    if (!parsedDate || !sku) {
      invalidDatesDropped++;
      continue;
    }

    const key = `${parsedDate}__${sku}`;
    if (seenKeys.has(key)) {
      duplicatesRemoved++;
      continue;
    }
    seenKeys.add(key);

    let productName = String(r.product_name ?? '').trim();
    if (!productName) {
      productName = `Product ${sku}`;
      missingValuesFixed++;
    }

    let category = String(r.category ?? '').trim();
    if (!category) {
      category = 'Uncategorized';
      missingValuesFixed++;
    }

    let qty = Number(r.quantity_sold);
    if (r.quantity_sold === '' || r.quantity_sold === null || r.quantity_sold === undefined || Number.isNaN(qty)) {
      qty = 0;
      missingValuesFixed++;
    }
    if (qty < 0) {
      qty = 0;
      negativesCorrected++;
    }

    let price = Number(r.unit_price);
    if (r.unit_price === '' || r.unit_price === null || r.unit_price === undefined || Number.isNaN(price)) {
      price = 0;
      missingValuesFixed++;
    }
    if (price < 0) {
      price = Math.abs(price);
      negativesCorrected++;
    }

    intermediate.push({
      date: parsedDate,
      sku,
      product_name: productName,
      quantity_sold: qty,
      unit_price: Number(price.toFixed(2)),
      category,
    });
  }

  // IQR outlier capping per SKU on positive demand
  const bySku: Record<string, number[]> = {};
  for (const row of intermediate) {
    if (row.quantity_sold > 0) {
      if (!bySku[row.sku]) bySku[row.sku] = [];
      bySku[row.sku].push(row.quantity_sold);
    }
  }

  const skuUpperFence: Record<string, number> = {};
  for (const [sku, vals] of Object.entries(bySku)) {
    if (vals.length >= 10) {
      const sorted = [...vals].sort((a, b) => a - b);
      const q1 = percentile(sorted, 0.25);
      const q3 = percentile(sorted, 0.75);
      const iqr = Math.max(1.0, q3 - q1);
      skuUpperFence[sku] = q3 + outlierIqrMultiplier * iqr;
    }
  }

  for (const row of intermediate) {
    const fence = skuUpperFence[row.sku];
    if (fence !== undefined && row.quantity_sold > fence) {
      row.quantity_sold = Number(fence.toFixed(2));
      outliersCapped++;
    }
  }

  intermediate.sort((a, b) => (a.date === b.date ? a.sku.localeCompare(b.sku) : a.date.localeCompare(b.date)));

  const uniqueSkus = new Set(intermediate.map((r) => r.sku)).size;
  const dateMin = intermediate.length > 0 ? intermediate[0].date : null;
  const dateMax = intermediate.length > 0 ? intermediate[intermediate.length - 1].date : null;

  const issueCount =
    invalidDatesDropped + duplicatesRemoved + negativesCorrected + outliersCapped + missingValuesFixed;
  const qualityScorePct =
    totalInputRows > 0
      ? Math.max(0, Number((100 * (1 - Math.min(0.5, issueCount / totalInputRows))).toFixed(1)))
      : 100;

  return {
    cleanedRows: intermediate,
    report: {
      totalInputRows,
      validRows: intermediate.length,
      uniqueSkus,
      dateMin,
      dateMax,
      missingValuesFixed,
      invalidDatesDropped,
      duplicatesRemoved,
      negativesCorrected,
      outliersCapped,
      qualityScorePct,
      columnMapping,
    },
  };
}

// ============================================================================
// DEMAND FORECASTING ENGINE
// ============================================================================

export function computeMetrics(actual: number[], predicted: number[]): {
  mae: number;
  rmse: number;
  mape: number;
} {
  const n = Math.min(actual.length, predicted.length);
  if (n === 0) return { mae: 0, rmse: 0, mape: 0 };

  let absSum = 0;
  let sqSum = 0;
  let apeSum = 0;

  for (let i = 0; i < n; i++) {
    const err = Math.abs(actual[i] - predicted[i]);
    absSum += err;
    sqSum += err * err;
    const denom = Math.max(1.0, Math.abs(actual[i]));
    apeSum += (err / denom) * 100;
  }

  return {
    mae: Number((absSum / n).toFixed(3)),
    rmse: Number(Math.sqrt(sqSum / n).toFixed(3)),
    mape: Number((apeSum / n).toFixed(2)),
  };
}

export function forecastMovingAverage(series: number[], horizon: number, window = 14): number[] {
  if (series.length === 0) return Array(horizon).fill(0);
  const w = Math.min(series.length, Math.max(1, window));
  const slice = series.slice(series.length - w);
  const avg = Math.max(0, slice.reduce((acc, v) => acc + v, 0) / w);
  const rounded = Number(avg.toFixed(3));
  return Array(horizon).fill(rounded);
}

export function forecastSeasonalNaive(series: number[], horizon: number, seasonLength = 7): number[] {
  if (series.length === 0) return Array(horizon).fill(0);
  const sLen = Math.min(series.length, Math.max(1, seasonLength));
  const cycle = series.slice(series.length - sLen).map((v) => Math.max(0, v));
  const out: number[] = [];
  for (let i = 0; i < horizon; i++) {
    out.push(Number(cycle[i % sLen].toFixed(3)));
  }
  return out;
}

export function forecastCroston(series: number[], horizon: number, alpha = 0.2): number[] {
  if (series.length === 0) return Array(horizon).fill(0);
  const nonZeroIndices: number[] = [];
  series.forEach((v, i) => {
    if (v > 0) nonZeroIndices.push(i);
  });

  if (nonZeroIndices.length === 0) return Array(horizon).fill(0);
  if (nonZeroIndices.length < 2) {
    return forecastMovingAverage(series, horizon, Math.min(14, series.length));
  }

  let zHat = series[nonZeroIndices[0]];
  let pHat = Math.max(1, nonZeroIndices[0] + 1);
  let lastIdx = nonZeroIndices[0];

  for (let k = 1; k < nonZeroIndices.length; k++) {
    const idx = nonZeroIndices[k];
    const interval = idx - lastIdx;
    const demand = series[idx];
    zHat = alpha * demand + (1 - alpha) * zHat;
    pHat = alpha * interval + (1 - alpha) * pHat;
    lastIdx = idx;
  }

  const sbaFactor = 1 - alpha / 2;
  const rate = Math.max(0, sbaFactor * (zHat / Math.max(1, pHat)));
  const rounded = Number(rate.toFixed(3));
  return Array(horizon).fill(rounded);
}

export function forecastHoltWinters(
  series: number[],
  horizon: number,
  seasonLength = 7,
  alpha = 0.25,
  beta = 0.05,
  gamma = 0.2
): number[] {
  if (series.length === 0) return Array(horizon).fill(0);
  const n = series.length;
  if (n < 4) return forecastMovingAverage(series, horizon, n);

  if (n < seasonLength * 2) {
    let level = series[0];
    let trend = (series[n - 1] - series[0]) / Math.max(1, n - 1);
    for (let i = 1; i < n; i++) {
      const prevLevel = level;
      level = alpha * series[i] + (1 - alpha) * (level + trend);
      trend = beta * (level - prevLevel) + (1 - beta) * trend;
    }
    const out: number[] = [];
    const phi = 0.96;
    let phiSum = 0;
    for (let h = 1; h <= horizon; h++) {
      phiSum += Math.pow(phi, h);
      out.push(Number(Math.max(0, level + phiSum * trend).toFixed(3)));
    }
    return out;
  }

  const firstSeasonAvg =
    series.slice(0, seasonLength).reduce((a, b) => a + b, 0) / seasonLength;
  const secondSeasonAvg =
    series.slice(seasonLength, 2 * seasonLength).reduce((a, b) => a + b, 0) / seasonLength;

  let level = firstSeasonAvg;
  let trend = (secondSeasonAvg - firstSeasonAvg) / seasonLength;
  const seasonals = series.slice(0, seasonLength).map((v) => v - firstSeasonAvg);

  for (let i = 0; i < n; i++) {
    const sIdx = i % seasonLength;
    const prevLevel = level;
    const sVal = seasonals[sIdx];
    level = alpha * (series[i] - sVal) + (1 - alpha) * (prevLevel + trend);
    trend = beta * (level - prevLevel) + (1 - beta) * trend;
    seasonals[sIdx] = gamma * (series[i] - level) + (1 - gamma) * sVal;
  }

  const out: number[] = [];
  const phi = 0.96;
  let phiSum = 0;
  for (let h = 1; h <= horizon; h++) {
    phiSum += Math.pow(phi, h);
    const sIdx = (n + h - 1) % seasonLength;
    const pred = Math.max(0, level + phiSum * trend + seasonals[sIdx]);
    out.push(Number(pred.toFixed(3)));
  }
  return out;
}

export function aggregateSeries(
  dates: string[],
  quantities: number[],
  granularity: 'daily' | 'weekly' = 'daily'
): { dates: string[]; quantities: number[] } {
  if (granularity !== 'weekly' || dates.length === 0) {
    return { dates: [...dates], quantities: [...quantities] };
  }
  const weeklyDates: string[] = [];
  const weeklyQtys: number[] = [];
  let bucketSum = 0;
  let bucketStart = dates[0];

  for (let i = 0; i < dates.length; i++) {
    if (i % 7 === 0) {
      if (i > 0) {
        weeklyDates.push(bucketStart);
        weeklyQtys.push(Number(bucketSum.toFixed(3)));
      }
      bucketStart = dates[i];
      bucketSum = quantities[i];
    } else {
      bucketSum += quantities[i];
    }
  }
  weeklyDates.push(bucketStart);
  weeklyQtys.push(Number(bucketSum.toFixed(3)));
  return { dates: weeklyDates, quantities: weeklyQtys };
}

function addDaysIso(isoDate: string, daysToAdd: number): string {
  const dt = new Date(`${isoDate}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + daysToAdd);
  return dt.toISOString().slice(0, 10);
}

export function forecastSku(
  sku: string,
  dates: string[],
  quantities: number[],
  horizonDays = 30,
  granularity: 'daily' | 'weekly' = 'daily',
  metricPreference: 'rmse' | 'mae' | 'mape' = 'rmse'
): SkuForecastResult {
  const agg = aggregateSeries(dates, quantities, granularity);
  const series = agg.quantities;
  const aggDates = agg.dates;
  const stepDays = granularity === 'weekly' ? 7 : 1;
  const horizonSteps = Math.max(1, Math.ceil(horizonDays / stepDays));
  const seasonLen = granularity === 'weekly' ? 4 : 7;
  const maWindow = granularity === 'weekly' ? 4 : 14;

  const n = series.length;
  if (n === 0) {
    return {
      sku,
      granularity,
      horizonDays,
      selectedModel: 'Moving Average',
      isIntermittent: false,
      zeroRatio: 1,
      modelComparison: [],
      historicalDates: [],
      historicalQuantities: [],
      forecastDates: [],
      forecast: [],
      ciLower: [],
      ciUpper: [],
    };
  }

  const zeroCount = series.filter((v) => v <= 0).length;
  const zeroRatio = Number((zeroCount / n).toFixed(3));
  const isIntermittent = zeroRatio >= 0.3;

  if (n < 6) {
    const preds = forecastMovingAverage(series, horizonSteps, n);
    const lastDate = aggDates[aggDates.length - 1];
    const fDates = Array.from({ length: horizonSteps }, (_, i) =>
      addDaysIso(lastDate, stepDays * (i + 1))
    );
    return {
      sku,
      granularity,
      horizonDays,
      selectedModel: 'Moving Average (Short-History Fallback)',
      isIntermittent,
      zeroRatio,
      modelComparison: [
        { model: 'Moving Average', mae: 0, rmse: 0, mape: 0, selected: true },
      ],
      historicalDates: aggDates,
      historicalQuantities: series,
      forecastDates: fDates,
      forecast: preds,
      ciLower: preds.map((p) => Number(Math.max(0, p * 0.7).toFixed(2))),
      ciUpper: preds.map((p) => Number((p * 1.3).toFixed(2))),
    };
  }

  const holdout = Math.min(stepDays === 1 ? 14 : 4, Math.max(2, Math.floor(n / 5)));
  const train = series.slice(0, n - holdout);
  const test = series.slice(n - holdout);

  const candidatePreds: Record<ModelMetricRow['model'], number[]> = {
    'Moving Average': forecastMovingAverage(train, holdout, maWindow),
    'Holt-Winters': forecastHoltWinters(train, holdout, seasonLen),
    'Seasonal Naive': forecastSeasonalNaive(train, holdout, seasonLen),
    'Croston SBA': forecastCroston(train, holdout),
  };

  const comparison: ModelMetricRow[] = (
    Object.keys(candidatePreds) as ModelMetricRow['model'][]
  ).map((model) => {
    const m = computeMetrics(test, candidatePreds[model]);
    return {
      model,
      mae: m.mae,
      rmse: m.rmse,
      mape: m.mape,
      selected: false,
    };
  });

  comparison.sort((a, b) => a[metricPreference] - b[metricPreference]);
  let bestModel: ModelMetricRow['model'] = comparison[0].model;

  if (isIntermittent && zeroRatio >= 0.55) {
    const crostonRow = comparison.find((c) => c.model === 'Croston SBA');
    if (crostonRow && crostonRow.rmse <= comparison[0].rmse * 1.12) {
      bestModel = 'Croston SBA';
    }
  }

  comparison.forEach((c) => {
    c.selected = c.model === bestModel;
  });

  let finalForecast: number[];
  if (bestModel === 'Holt-Winters') {
    finalForecast = forecastHoltWinters(series, horizonSteps, seasonLen);
  } else if (bestModel === 'Seasonal Naive') {
    finalForecast = forecastSeasonalNaive(series, horizonSteps, seasonLen);
  } else if (bestModel === 'Croston SBA') {
    finalForecast = forecastCroston(series, horizonSteps);
  } else {
    finalForecast = forecastMovingAverage(series, horizonSteps, maWindow);
  }

  const winnerRow = comparison.find((c) => c.selected) ?? comparison[0];
  const residualStd = Math.max(0.5, winnerRow.rmse);

  const ciLower: number[] = [];
  const ciUpper: number[] = [];
  finalForecast.forEach((val, idx) => {
    const spread = 1.96 * residualStd * Math.sqrt(1 + 0.04 * idx);
    ciLower.push(Number(Math.max(0, val - spread).toFixed(2)));
    ciUpper.push(Number((val + spread).toFixed(2)));
  });

  const lastDate = aggDates[aggDates.length - 1];
  const forecastDates = Array.from({ length: horizonSteps }, (_, i) =>
    addDaysIso(lastDate, stepDays * (i + 1))
  );

  const maxHistPoints = granularity === 'weekly' ? 52 : 120;
  return {
    sku,
    granularity,
    horizonDays,
    selectedModel: bestModel,
    isIntermittent,
    zeroRatio,
    modelComparison: comparison,
    historicalDates: aggDates.slice(-maxHistPoints),
    historicalQuantities: series.slice(-maxHistPoints),
    forecastDates,
    forecast: finalForecast,
    ciLower,
    ciUpper,
  };
}

export function computeForecastTrendAlert(params: {
  sku: string;
  productName: string;
  category: string;
  abcXyzClass: string;
  action: InventoryAction;
  ma90Daily: number;
  forecast30Daily: number;
  selectedModel: string;
  thresholdPct?: number;
}): ForecastTrendAlert | null {
  const {
    sku,
    productName,
    category,
    abcXyzClass,
    action,
    ma90Daily,
    forecast30Daily,
    selectedModel,
    thresholdPct = 15,
  } = params;

  let deviationPct = 0;
  if (ma90Daily > 0.01) {
    deviationPct = Number((((forecast30Daily - ma90Daily) / ma90Daily) * 100).toFixed(1));
  } else if (forecast30Daily > 0.01) {
    deviationPct = 100.0;
  }

  if (Math.abs(deviationPct) < thresholdPct) {
    return null;
  }

  const direction: 'SURGE' | 'DROP' = deviationPct >= 0 ? 'SURGE' : 'DROP';
  const severity: 'CRITICAL' | 'WARNING' =
    Math.abs(deviationPct) >= 30 ? 'CRITICAL' : 'WARNING';

  const recommendedResponse =
    direction === 'SURGE'
      ? `30d forecast exceeds 90d MA by +${deviationPct.toFixed(1)}% — review safety stock & expedite PO`
      : `30d forecast trails 90d MA by ${deviationPct.toFixed(1)}% — throttle replenishment to avoid overstock`;

  return {
    sku,
    product_name: productName,
    category,
    abc_xyz_class: abcXyzClass,
    ma_90d_daily: Number(ma90Daily.toFixed(2)),
    forecast_30d_daily: Number(forecast30Daily.toFixed(2)),
    deviation_pct: deviationPct,
    direction,
    severity,
    selected_model: selectedModel,
    action,
    recommended_response: recommendedResponse,
  };
}

// ============================================================================
// INVENTORY DECISION ENGINE
// ============================================================================

export function getZScore(serviceLevelPct: number): number {
  const rounded = Math.round(serviceLevelPct);
  if (rounded <= 90) return 1.2816;
  if (rounded >= 99) return 2.3263;
  return 1.6449;
}

export function computeDemandStats(dailyQuantities: number[]): {
  avgDailyDemand: number;
  stdDailyDemand: number;
} {
  const n = dailyQuantities.length;
  if (n === 0) return { avgDailyDemand: 0, stdDailyDemand: 0 };
  const mean = Math.max(0, dailyQuantities.reduce((a, b) => a + b, 0) / n);
  if (n < 2) return { avgDailyDemand: Number(mean.toFixed(3)), stdDailyDemand: 0 };
  const variance =
    dailyQuantities.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / (n - 1);
  return {
    avgDailyDemand: Number(mean.toFixed(3)),
    stdDailyDemand: Number(Math.sqrt(Math.max(0, variance)).toFixed(3)),
  };
}

export function calculateSafetyStock(
  stdDailyDemand: number,
  leadTimeDays: number,
  serviceLevelPct = 95
): number {
  if (stdDailyDemand <= 0 || leadTimeDays <= 0) return 0;
  const z = getZScore(serviceLevelPct);
  const ss = z * stdDailyDemand * Math.sqrt(leadTimeDays);
  return Number(Math.max(0, ss).toFixed(2));
}

export function calculateReorderPoint(
  avgDailyDemand: number,
  leadTimeDays: number,
  safetyStock: number
): number {
  const ddlt = Math.max(0, avgDailyDemand) * Math.max(0, leadTimeDays);
  return Number((ddlt + Math.max(0, safetyStock)).toFixed(2));
}

export function calculateEoq(
  annualDemand: number,
  orderingCost = 45,
  unitCost = 10,
  holdingCostPct = 0.22
): number {
  if (annualDemand <= 0 || orderingCost <= 0) return 0;
  const h = Math.max(0.01, unitCost * Math.max(0.01, holdingCostPct));
  const eoq = Math.sqrt((2 * annualDemand * orderingCost) / h);
  return Number(Math.max(1, eoq).toFixed(2));
}

export function classifyInventoryAction(params: {
  currentStock: number;
  reorderPoint: number;
  safetyStock: number;
  avgDailyDemand: number;
  eoq: number;
  leadTimeDays: number;
  daysSinceLastSale?: number;
  deadStockThresholdDays?: number;
}): {
  action: InventoryAction;
  suggestedOrderQty: number;
  daysOfStockRemaining: number;
  priorityRank: number;
} {
  const stock = Math.max(0, params.currentStock);
  const rop = Math.max(0, params.reorderPoint);
  const avgD = Math.max(0, params.avgDailyDemand);
  const daysSinceSale = params.daysSinceLastSale ?? 0;
  const deadThreshold = params.deadStockThresholdDays ?? 60;

  const daysOfStock =
    avgD > 0.001 ? Number((stock / avgD).toFixed(1)) : stock > 0 ? 999 : 0;

  const isDead = daysSinceSale >= deadThreshold && stock > 0;
  const overstockDaysLimit = Math.max(75, params.leadTimeDays * 4.5);

  if (isDead || (stock > Math.max(rop * 2.2, 25) && daysOfStock > overstockDaysLimit)) {
    return {
      action: 'OVERSTOCKED',
      suggestedOrderQty: 0,
      daysOfStockRemaining: daysOfStock,
      priorityRank: 3,
    };
  }

  if (avgD > 0.001 && stock <= rop) {
    const deficit = Math.max(0, rop - stock);
    const suggested = Math.ceil(Math.max(params.eoq, deficit + params.safetyStock));
    return {
      action: 'REORDER NOW',
      suggestedOrderQty: suggested,
      daysOfStockRemaining: daysOfStock,
      priorityRank: 1,
    };
  }

  if (avgD > 0.001 && (stock <= rop * 1.25 || daysOfStock <= params.leadTimeDays + 5)) {
    const suggested = Math.ceil(Math.max(params.eoq, rop * 1.25 - stock));
    return {
      action: 'REORDER SOON',
      suggestedOrderQty: suggested,
      daysOfStockRemaining: daysOfStock,
      priorityRank: 2,
    };
  }

  return {
    action: 'HEALTHY',
    suggestedOrderQty: 0,
    daysOfStockRemaining: daysOfStock,
    priorityRank: 4,
  };
}

// ============================================================================
// ABC-XYZ CLASSIFICATION
// ============================================================================

export function classifyAbcXyz<
  T extends {
    sku: string;
    annual_revenue: number;
    avg_daily_demand: number;
    std_daily_demand: number;
  }
>(records: T[]): {
  classified: (T & {
    cv: number;
    abc_class: 'A' | 'B' | 'C';
    xyz_class: 'X' | 'Y' | 'Z';
    abc_xyz_class: string;
  })[];
  matrixCounts: Record<string, number>;
} {
  const matrixCounts: Record<string, number> = {
    AX: 0, AY: 0, AZ: 0,
    BX: 0, BY: 0, BZ: 0,
    CX: 0, CY: 0, CZ: 0,
  };

  if (records.length === 0) {
    return { classified: [], matrixCounts };
  }

  const sorted = [...records].sort((a, b) => b.annual_revenue - a.annual_revenue);
  const totalRev = sorted.reduce((acc, r) => acc + Math.max(0, r.annual_revenue), 0);
  let cumRev = 0;

  const classified = sorted.map((row, idx) => {
    const rev = Math.max(0, row.annual_revenue);
    const prevShare = totalRev > 0 ? cumRev / totalRev : 0;
    cumRev += rev;

    let abc: 'A' | 'B' | 'C';
    if (totalRev <= 0) {
      abc = 'C';
    } else if (idx === 0 || prevShare < 0.8) {
      abc = 'A';
    } else if (prevShare < 0.95) {
      abc = 'B';
    } else {
      abc = 'C';
    }

    const cv =
      row.avg_daily_demand > 0.001
        ? row.std_daily_demand / row.avg_daily_demand
        : 2.0;

    let xyz: 'X' | 'Y' | 'Z';
    if (cv <= 0.5) {
      xyz = 'X';
    } else if (cv <= 1.0) {
      xyz = 'Y';
    } else {
      xyz = 'Z';
    }

    const combined = `${abc}${xyz}`;
    matrixCounts[combined] = (matrixCounts[combined] ?? 0) + 1;

    return {
      ...row,
      cv: Number(cv.toFixed(2)),
      abc_class: abc,
      xyz_class: xyz,
      abc_xyz_class: combined,
    };
  });

  return { classified, matrixCounts };
}

// ============================================================================
// DEAD-STOCK & ANOMALY DETECTION
// ============================================================================

export function evaluateDeadStockAndStockoutRisk(params: {
  dates: string[];
  quantities: number[];
  currentStock: number;
  unitCost: number;
  avgDailyDemand: number;
  leadTimeDays: number;
  deadStockThresholdDays?: number;
}): {
  daysSinceLastSale: number;
  deadStockStatus: DeadStockStatus;
  lockedCapital: number;
  projectedStockoutDate: string | null;
  atStockoutRisk: boolean;
} {
  const { dates, quantities, currentStock, unitCost, avgDailyDemand, leadTimeDays } = params;
  const deadThreshold = params.deadStockThresholdDays ?? 60;

  let daysSinceLastSale = 999;
  const refDateStr = dates.length > 0 ? dates[dates.length - 1] : '2026-12-01';
  const refTime = new Date(`${refDateStr}T00:00:00Z`).getTime();

  if (dates.length > 0) {
    let lastSaleDate: string | null = null;
    for (let i = quantities.length - 1; i >= 0; i--) {
      if (quantities[i] > 0) {
        lastSaleDate = dates[i];
        break;
      }
    }
    if (!lastSaleDate) {
      daysSinceLastSale = dates.length;
    } else {
      const lastTime = new Date(`${lastSaleDate}T00:00:00Z`).getTime();
      daysSinceLastSale = Math.max(0, Math.round((refTime - lastTime) / (1000 * 3600 * 24)));
    }
  }

  const lockedCapital = Number((Math.max(0, currentStock) * Math.max(0, unitCost)).toFixed(2));

  let deadStockStatus: DeadStockStatus = 'ACTIVE';
  if (daysSinceLastSale >= deadThreshold && currentStock > 0) {
    deadStockStatus = 'DEAD STOCK';
  } else if (daysSinceLastSale >= Math.max(21, Math.floor(deadThreshold / 2)) && currentStock > 0) {
    deadStockStatus = 'SLOW MOVING';
  }

  let projectedStockoutDate: string | null = null;
  let atStockoutRisk = false;
  if (avgDailyDemand > 0.001) {
    const daysLeft = currentStock / avgDailyDemand;
    projectedStockoutDate = addDaysIso(refDateStr, Math.floor(daysLeft));
    atStockoutRisk = daysLeft <= leadTimeDays;
  }

  return {
    daysSinceLastSale,
    deadStockStatus,
    lockedCapital,
    projectedStockoutDate,
    atStockoutRisk,
  };
}

export function detectSalesAnomalies(params: {
  sku: string;
  productName: string;
  category: string;
  dates: string[];
  quantities: number[];
  method?: 'zscore' | 'iqr' | 'isolation_forest';
  zThreshold?: number;
}): SalesAnomalyEvent[] {
  const { sku, productName, category, dates, quantities } = params;
  const method = params.method ?? 'zscore';
  const zThreshold = params.zThreshold ?? 2.8;

  const n = quantities.length;
  if (n < 10) return [];

  const mean = quantities.reduce((a, b) => a + b, 0) / n;
  const std = Math.sqrt(
    quantities.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / Math.max(1, n - 1)
  );
  if (std < 0.01) return [];

  const sorted = [...quantities].sort((a, b) => a - b);
  const q1 = percentile(sorted, 0.25);
  const q3 = percentile(sorted, 0.75);
  const iqr = Math.max(1, q3 - q1);
  const median = percentile(sorted, 0.5);
  const mad = Math.max(
    0.5,
    percentile(
      quantities.map((v) => Math.abs(v - median)).sort((a, b) => a - b),
      0.5
    )
  );

  const anomalies: SalesAnomalyEvent[] = [];
  for (let i = 0; i < n; i++) {
    const q = quantities[i];
    const z = (q - mean) / std;
    const isIqrOutlier = q > q3 + 2.5 * iqr || (mean >= 4 && q < Math.max(0, q1 - 1.5 * iqr));
    const isolationScore = Number(
      Math.min(1, Math.abs(q - median) / (3.5 * mad + iqr)).toFixed(2)
    );

    let isFlagged = false;
    if (method === 'iqr') {
      isFlagged = isIqrOutlier;
    } else if (method === 'isolation_forest') {
      isFlagged = isolationScore >= 0.68 && Math.abs(z) >= 2.2;
    } else {
      isFlagged = Math.abs(z) >= zThreshold;
    }

    if (isFlagged) {
      anomalies.push({
        date: dates[i],
        sku,
        product_name: productName,
        category,
        quantity_sold: Number(q.toFixed(1)),
        baseline_avg: Number(mean.toFixed(1)),
        z_score: Number(z.toFixed(2)),
        iqr_outlier: isIqrOutlier,
        isolation_score: isolationScore,
        type: q >= mean ? 'SPIKE' : 'DROP',
      });
    }
  }

  anomalies.sort((a, b) => Math.abs(b.z_score) - Math.abs(a.z_score));
  return anomalies.slice(0, 12);
}

// ============================================================================
// WHAT-IF SIMULATOR
// ============================================================================

export function runWhatIfSimulation(params: {
  baselineSkus: SkuDecisionRecord[];
  leadTimeDeltaDays: number;
  serviceLevelPct: number;
  demandChangePct: number;
  orderingCost?: number;
  holdingCostPct?: number;
  deadStockThresholdDays?: number;
}): WhatIfSimulationOutput {
  const {
    baselineSkus,
    leadTimeDeltaDays,
    serviceLevelPct,
    demandChangePct,
    orderingCost = 45,
    holdingCostPct = 0.22,
    deadStockThresholdDays = 60,
  } = params;

  const demandMult = Math.max(0, 1 + demandChangePct / 100);
  let baseReorderNow = 0;
  let simReorderNow = 0;
  let baseOrderSpend = 0;
  let simOrderSpend = 0;
  let baseTotalSs = 0;
  let simTotalSs = 0;

  const rows: SimulatedSkuRecord[] = baselineSkus.map((row) => {
    if (row.action === 'REORDER NOW') baseReorderNow++;
    baseOrderSpend += row.suggested_order_qty * row.unit_cost;
    baseTotalSs += row.safety_stock;

    const simAvgD = Number((row.avg_daily_demand * demandMult).toFixed(3));
    const simStdD = Number((row.std_daily_demand * demandMult).toFixed(3));
    const simLt = Math.max(1, row.lead_time_days + Math.round(leadTimeDeltaDays));

    const simSs = calculateSafetyStock(simStdD, simLt, serviceLevelPct);
    const simRop = calculateReorderPoint(simAvgD, simLt, simSs);
    const simEoq = calculateEoq(simAvgD * 365, orderingCost, row.unit_cost, holdingCostPct);

    const decision = classifyInventoryAction({
      currentStock: row.current_stock,
      reorderPoint: simRop,
      safetyStock: simSs,
      avgDailyDemand: simAvgD,
      eoq: simEoq,
      leadTimeDays: simLt,
      daysSinceLastSale: row.days_since_last_sale,
      deadStockThresholdDays,
    });

    if (decision.action === 'REORDER NOW') simReorderNow++;
    const simOrderCost = Number((decision.suggestedOrderQty * row.unit_cost).toFixed(2));
    simOrderSpend += simOrderCost;
    simTotalSs += simSs;

    return {
      ...row,
      sim_avg_daily_demand: simAvgD,
      sim_lead_time_days: simLt,
      sim_safety_stock: simSs,
      sim_reorder_point: simRop,
      sim_eoq: simEoq,
      sim_action: decision.action,
      sim_suggested_order_qty: decision.suggestedOrderQty,
      sim_days_of_stock_remaining: decision.daysOfStockRemaining,
      sim_order_cost: simOrderCost,
    };
  });

  return {
    rows,
    summary: {
      baseline_reorder_now_count: baseReorderNow,
      simulated_reorder_now_count: simReorderNow,
      delta_reorder_now_count: simReorderNow - baseReorderNow,
      baseline_order_spend: Number(baseOrderSpend.toFixed(2)),
      simulated_order_spend: Number(simOrderSpend.toFixed(2)),
      delta_order_spend: Number((simOrderSpend - baseOrderSpend).toFixed(2)),
      baseline_safety_stock_units: Number(baseTotalSs.toFixed(1)),
      simulated_safety_stock_units: Number(simTotalSs.toFixed(1)),
      delta_safety_stock_units: Number((simTotalSs - baseTotalSs).toFixed(1)),
    },
  };
}

// ============================================================================
// FULL PIPELINE RUNNER & SYNTHETIC SAMPLE GENERATOR
// ============================================================================

export function generateSyntheticSampleData(days = 540): {
  salesRows: RawSalesRow[];
  inventoryRows: InventoryRow[];
} {
  const catalog = [
    { sku: 'SKU-101', name: 'M8 Hex Bolt 100ct', category: 'Fasteners', price: 18.5, cost: 9.2, lead_time: 7, stock: 42, supplier: 'Bharat Metals', pattern: 'seasonal_high', base_demand: 14.0 },
    { sku: 'SKU-102', name: 'Anchor Sleeve 12mm', category: 'Fasteners', price: 24.0, cost: 12.8, lead_time: 10, stock: 85, supplier: 'Bharat Metals', pattern: 'trending_up', base_demand: 11.0 },
    { sku: 'SKU-103', name: 'Washer Box Set', category: 'Fasteners', price: 14.0, cost: 6.5, lead_time: 5, stock: 210, supplier: 'Apex Supplies', pattern: 'steady', base_demand: 16.0 },
    { sku: 'SKU-104', name: 'Flange Locknut M10', category: 'Fasteners', price: 42.0, cost: 25.0, lead_time: 14, stock: 18, supplier: 'AeroFast Corp', pattern: 'intermittent', base_demand: 3.5 },
    { sku: 'SKU-105', name: 'Brass Insert Kit', category: 'Fasteners', price: 31.0, cost: 16.0, lead_time: 12, stock: 340, supplier: 'Apex Supplies', pattern: 'dead_stock', base_demand: 4.0 },
    { sku: 'SKU-106', name: 'Stud Bolt Set', category: 'Fasteners', price: 29.5, cost: 15.2, lead_time: 9, stock: 65, supplier: 'Bharat Metals', pattern: 'seasonal_high', base_demand: 8.5 },

    { sku: 'SKU-201', name: 'Proximity Sensor NPN', category: 'Electrical', price: 68.0, cost: 38.0, lead_time: 14, stock: 24, supplier: 'VoltEdge Auto', pattern: 'trending_up', base_demand: 6.5 },
    { sku: 'SKU-202', name: '24V Power Supply 120W', category: 'Electrical', price: 95.0, cost: 54.0, lead_time: 15, stock: 19, supplier: 'VoltEdge Auto', pattern: 'steady', base_demand: 4.8 },
    { sku: 'SKU-203', name: 'Control Cable 50m', category: 'Electrical', price: 110.0, cost: 64.0, lead_time: 10, stock: 52, supplier: 'KabelTech', pattern: 'seasonal_high', base_demand: 5.2 },
    { sku: 'SKU-204', name: 'Overload Relay 18A', category: 'Electrical', price: 54.0, cost: 29.0, lead_time: 12, stock: 15, supplier: 'VoltEdge Auto', pattern: 'intermittent', base_demand: 2.8 },
    { sku: 'SKU-205', name: 'RS-232 Serial Module', category: 'Electrical', price: 45.0, cost: 26.0, lead_time: 14, stock: 190, supplier: 'KabelTech', pattern: 'dead_stock', base_demand: 2.5 },
    { sku: 'SKU-206', name: 'LED Pilot Light Pack', category: 'Electrical', price: 22.0, cost: 10.5, lead_time: 7, stock: 120, supplier: 'KabelTech', pattern: 'steady', base_demand: 11.5 },

    { sku: 'SKU-301', name: 'Master Carton 24x18', category: 'Packaging', price: 16.0, cost: 8.4, lead_time: 4, stock: 45, supplier: 'PackRight', pattern: 'seasonal_high', base_demand: 28.0 },
    { sku: 'SKU-302', name: 'Stretch Wrap 500m', category: 'Packaging', price: 27.0, cost: 14.5, lead_time: 5, stock: 38, supplier: 'PackRight', pattern: 'trending_up', base_demand: 19.0 },
    { sku: 'SKU-303', name: 'Poly Strapping Coil', category: 'Packaging', price: 38.0, cost: 20.0, lead_time: 6, stock: 95, supplier: 'PackRight', pattern: 'steady', base_demand: 10.5 },
    { sku: 'SKU-304', name: 'Bubble Pouch 200ct', category: 'Packaging', price: 34.0, cost: 17.5, lead_time: 7, stock: 410, supplier: 'SafeShip', pattern: 'overstocked', base_demand: 5.5 },
    { sku: 'SKU-305', name: 'Export Crate 48in', category: 'Packaging', price: 145.0, cost: 88.0, lead_time: 14, stock: 12, supplier: 'SafeShip', pattern: 'intermittent', base_demand: 1.8 },
    { sku: 'SKU-306', name: 'Security Tape 6pk', category: 'Packaging', price: 26.0, cost: 13.0, lead_time: 5, stock: 75, supplier: 'PackRight', pattern: 'steady', base_demand: 9.0 },

    { sku: 'SKU-401', name: 'Nitrile Gloves 12pr', category: 'Safety', price: 32.0, cost: 16.5, lead_time: 6, stock: 28, supplier: 'ShieldGuard', pattern: 'trending_up', base_demand: 15.0 },
    { sku: 'SKU-402', name: 'Anti-Fog Goggles', category: 'Safety', price: 15.0, cost: 7.2, lead_time: 5, stock: 140, supplier: 'ShieldGuard', pattern: 'steady', base_demand: 12.5 },
    { sku: 'SKU-403', name: 'FFP2 Respirator 50ct', category: 'Safety', price: 44.0, cost: 23.0, lead_time: 8, stock: 35, supplier: 'ShieldGuard', pattern: 'seasonal_high', base_demand: 9.8 },
    { sku: 'SKU-404', name: 'Hi-Vis Vest XL', category: 'Safety', price: 12.5, cost: 5.8, lead_time: 6, stock: 520, supplier: 'SafeWork', pattern: 'overstocked', base_demand: 4.2 },
    { sku: 'SKU-405', name: 'Arc-Flash Visor', category: 'Safety', price: 78.0, cost: 44.0, lead_time: 12, stock: 16, supplier: 'SafeWork', pattern: 'intermittent', base_demand: 2.1 },
    { sku: 'SKU-406', name: 'Shoe Covers 2000ct', category: 'Safety', price: 52.0, cost: 29.0, lead_time: 10, stock: 260, supplier: 'SafeWork', pattern: 'dead_stock', base_demand: 3.0 },

    { sku: 'SKU-501', name: 'Hydraulic Oil 20L', category: 'Lubricants', price: 86.0, cost: 49.0, lead_time: 7, stock: 14, supplier: 'ChemLube', pattern: 'seasonal_high', base_demand: 7.4 },
    { sku: 'SKU-502', name: 'Penetrating Spray', category: 'Lubricants', price: 48.0, cost: 24.5, lead_time: 5, stock: 88, supplier: 'ChemLube', pattern: 'steady', base_demand: 10.2 },
    { sku: 'SKU-503', name: 'Bearing Grease 5kg', category: 'Lubricants', price: 62.0, cost: 34.0, lead_time: 8, stock: 54, supplier: 'ChemLube', pattern: 'trending_up', base_demand: 6.1 },
    { sku: 'SKU-504', name: 'Citrus Degreaser 25L', category: 'Lubricants', price: 74.0, cost: 41.0, lead_time: 9, stock: 48, supplier: 'CleanShop', pattern: 'steady', base_demand: 5.0 },
    { sku: 'SKU-505', name: 'PTFE Dry Lubricant', category: 'Lubricants', price: 59.0, cost: 33.0, lead_time: 11, stock: 14, supplier: 'CleanShop', pattern: 'intermittent', base_demand: 2.4 },
    { sku: 'SKU-506', name: 'Solvent Cleaner', category: 'Lubricants', price: 64.0, cost: 39.0, lead_time: 14, stock: 230, supplier: 'CleanShop', pattern: 'dead_stock', base_demand: 2.0 },
  ];

  // Deterministic PRNG (LCG)
  let seed = 42;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  const startDate = '2025-06-10';
  const salesRows: RawSalesRow[] = [];
  const inventoryRows: InventoryRow[] = [];

  catalog.forEach((item, idx) => {
    inventoryRows.push({
      sku: item.sku,
      current_stock: item.stock,
      lead_time_days: item.lead_time,
      unit_cost: item.cost,
      supplier: item.supplier,
    });

    for (let dIdx = 0; dIdx < days; dIdx++) {
      const dateStr = addDaysIso(startDate, dIdx);
      let qty = 0;

      if (item.pattern === 'dead_stock' && dIdx >= days - (75 + (idx % 3) * 15)) {
        qty = 0;
      } else if (item.pattern === 'intermittent') {
        if (rand() < 0.72) {
          qty = 0;
        } else {
          const burst = item.base_demand * (1.8 + rand() * 1.8);
          qty = Math.max(1, Math.round(burst));
        }
      } else {
        const isSeasonalHigh = item.pattern === 'seasonal_high';
        const annualWave =
          1 +
          (isSeasonalHigh ? 0.52 : 0.22) *
            Math.sin((2 * Math.PI * dIdx) / (isSeasonalHigh ? 30 : 365) + idx * 0.4);
        const dayOfWeek = new Date(`${dateStr}T00:00:00Z`).getUTCDay();
        const weeklyFactor =
          dayOfWeek === 0 || dayOfWeek === 6 ? (isSeasonalHigh ? 0.25 : 0.72) : isSeasonalHigh ? 1.35 : 1.08;

        let trend = 1 + 0.08 * (dIdx / days);
        if (item.pattern === 'trending_up') {
          trend = 1 + 0.45 * (dIdx / days);
        } else if (item.pattern === 'overstocked') {
          trend = 1 - 0.3 * (dIdx / days);
        }

        let promoMult = 1.0;
        if ([180, 181, 182, 360, 361, 362, 480, 481, 510, 511].includes(dIdx) && (isSeasonalHigh || idx % 4 === 0)) {
          promoMult = 2.65;
        }

        let stockoutMult = 1.0;
        if (dIdx >= 440 && dIdx <= 446 && [0, 6, 12].includes(idx)) {
          stockoutMult = 0.0;
        }

        const noise = isSeasonalHigh ? 0.45 + rand() * 1.1 : 0.85 + rand() * 0.3;
        const rawQty =
          item.base_demand * annualWave * weeklyFactor * trend * promoMult * stockoutMult * noise;
        qty = Math.max(0, Math.round(rawQty));
      }

      salesRows.push({
        date: dateStr,
        sku: item.sku,
        product_name: item.name,
        quantity_sold: qty,
        unit_price: item.price,
        category: item.category,
      });
    }
  });

  // Inject 3 controlled data-quality anomalies so the Data Quality Engine showcases live cleaning
  if (salesRows.length > 60) {
    salesRows.push({ ...salesRows[10] }); // Duplicate row
    salesRows.push({
      ...salesRows[25],
      date: addDaysIso(startDate, 30),
      quantity_sold: -14, // Negative quantity
    });
    salesRows[50].category = ''; // Missing category
  }

  return { salesRows, inventoryRows };
}

export function runInventoryPipeline(params: {
  rawSales: RawSalesRow[];
  inventoryRows: InventoryRow[];
  columnMapping?: Record<string, string>;
  serviceLevelPct?: number;
  orderingCost?: number;
  holdingCostPct?: number;
  deadStockThresholdDays?: number;
  anomalyMethod?: 'zscore' | 'iqr' | 'isolation_forest';
  trendAlertThresholdPct?: number;
}): {
  qualityReport: DataQualityReport;
  skus: SkuDecisionRecord[];
  matrixCounts: Record<string, number>;
  skuSeries: Record<string, { dates: string[]; quantities: number[] }>;
  anomalies: SalesAnomalyEvent[];
  trendAlerts: ForecastTrendAlert[];
  kpis: ExecutiveKpis;
  templateExplanation: string;
} {
  const {
    rawSales,
    inventoryRows,
    columnMapping = {
      date: 'date',
      sku: 'sku',
      product_name: 'product_name',
      quantity_sold: 'quantity_sold',
      unit_price: 'unit_price',
      category: 'category',
    },
    serviceLevelPct = 95,
    orderingCost = 45,
    holdingCostPct = 0.22,
    deadStockThresholdDays = 60,
    anomalyMethod = 'zscore',
    trendAlertThresholdPct = 15,
  } = params;

  const { cleanedRows, report: qualityReport } = cleanAndAuditSales(rawSales, columnMapping);

  const invMap: Record<string, InventoryRow> = {};
  for (const r of inventoryRows) {
    invMap[r.sku] = r;
  }

  const bySku: Record<string, CleanSalesRow[]> = {};
  for (const r of cleanedRows) {
    if (!bySku[r.sku]) bySku[r.sku] = [];
    bySku[r.sku].push(r);
  }

  const baseSkus: Omit<
    SkuDecisionRecord,
    'cv' | 'abc_class' | 'xyz_class' | 'abc_xyz_class'
  >[] = [];
  const skuSeries: Record<string, { dates: string[]; quantities: number[] }> = {};
  const allAnomalies: SalesAnomalyEvent[] = [];

  for (const sku of Object.keys(bySku).sort()) {
    const rows = bySku[sku].sort((a, b) => a.date.localeCompare(b.date));
    const dates = rows.map((r) => r.date);
    const qtys = rows.map((r) => r.quantity_sold);
    const lastRow = rows[rows.length - 1];
    const inv = invMap[sku];

    const currentStock = inv ? inv.current_stock : 65;
    const leadTimeDays = inv ? inv.lead_time_days : 7;
    const unitCost = inv ? inv.unit_cost : Number((lastRow.unit_price * 0.55).toFixed(2));
    const supplier = inv ? inv.supplier : 'Primary Industrial Supplier';

    // Use trailing 90 days for responsive current demand velocity (90-day moving average)
    const recentQtys = qtys.length >= 90 ? qtys.slice(-90) : qtys;
    const { avgDailyDemand, stdDailyDemand } = computeDemandStats(recentQtys);
    const ma90Daily = avgDailyDemand;

    // Compute 30-day forecast trend and compare against 90-day moving average
    const fc30 = forecastSku(sku, dates, qtys, 30, 'daily', 'rmse');
    const forecast30Daily =
      fc30.forecast.length > 0
        ? Number(
            (fc30.forecast.reduce((acc, v) => acc + v, 0) / fc30.forecast.length).toFixed(3)
          )
        : ma90Daily;
    const trendDeviationPct =
      ma90Daily > 0.01
        ? Number((((forecast30Daily - ma90Daily) / ma90Daily) * 100).toFixed(1))
        : forecast30Daily > 0.01
        ? 100.0
        : 0.0;

    const annualDemand = Number((avgDailyDemand * 365).toFixed(1));
    const annualRevenue = Number((annualDemand * lastRow.unit_price).toFixed(2));

    const safetyStock = calculateSafetyStock(stdDailyDemand, leadTimeDays, serviceLevelPct);
    const reorderPoint = calculateReorderPoint(avgDailyDemand, leadTimeDays, safetyStock);
    const eoq = calculateEoq(annualDemand, orderingCost, unitCost, holdingCostPct);

    const riskInfo = evaluateDeadStockAndStockoutRisk({
      dates,
      quantities: qtys,
      currentStock,
      unitCost,
      avgDailyDemand,
      leadTimeDays,
      deadStockThresholdDays,
    });

    const decision = classifyInventoryAction({
      currentStock,
      reorderPoint,
      safetyStock,
      avgDailyDemand,
      eoq,
      leadTimeDays,
      daysSinceLastSale: riskInfo.daysSinceLastSale,
      deadStockThresholdDays,
    });

    const zeroCount = qtys.filter((v) => v <= 0).length;
    const zeroRatio = Number((zeroCount / Math.max(1, qtys.length)).toFixed(3));

    const skuAnoms = detectSalesAnomalies({
      sku,
      productName: lastRow.product_name,
      category: lastRow.category,
      dates,
      quantities: qtys,
      method: anomalyMethod,
    });
    allAnomalies.push(...skuAnoms.slice(0, 2));

    skuSeries[sku] = { dates, quantities: qtys };
    baseSkus.push({
      sku,
      product_name: lastRow.product_name,
      category: lastRow.category,
      supplier,
      unit_price: lastRow.unit_price,
      unit_cost: unitCost,
      current_stock: currentStock,
      lead_time_days: leadTimeDays,
      avg_daily_demand: avgDailyDemand,
      std_daily_demand: stdDailyDemand,
      annual_demand: annualDemand,
      annual_revenue: annualRevenue,
      safety_stock: safetyStock,
      reorder_point: reorderPoint,
      eoq,
      action: decision.action,
      suggested_order_qty: decision.suggestedOrderQty,
      estimated_order_cost: Number((decision.suggestedOrderQty * unitCost).toFixed(2)),
      days_of_stock_remaining: decision.daysOfStockRemaining,
      priority_rank: decision.priorityRank,
      days_since_last_sale: riskInfo.daysSinceLastSale,
      dead_stock_status: riskInfo.deadStockStatus,
      locked_capital: riskInfo.lockedCapital,
      projected_stockout_date: riskInfo.projectedStockoutDate,
      at_stockout_risk: riskInfo.atStockoutRisk,
      zero_ratio: zeroRatio,
      is_intermittent: zeroRatio >= 0.3,
      ma_90d_daily: Number(ma90Daily.toFixed(2)),
      forecast_30d_daily: Number(forecast30Daily.toFixed(2)),
      trend_deviation_pct: trendDeviationPct,
      selected_forecast_model: fc30.selectedModel,
    });
  }

  const { classified: skus, matrixCounts } = classifyAbcXyz(baseSkus);

  const trendAlerts: ForecastTrendAlert[] = [];
  for (const s of skus) {
    const alert = computeForecastTrendAlert({
      sku: s.sku,
      productName: s.product_name,
      category: s.category,
      abcXyzClass: s.abc_xyz_class,
      action: s.action,
      ma90Daily: s.ma_90d_daily,
      forecast30Daily: s.forecast_30d_daily,
      selectedModel: s.selected_forecast_model,
      thresholdPct: trendAlertThresholdPct,
    });
    if (alert) {
      trendAlerts.push(alert);
    }
  }
  trendAlerts.sort((a, b) => Math.abs(b.deviation_pct) - Math.abs(a.deviation_pct));

  const totalSkus = skus.length;
  const stockoutRiskCount = skus.filter((s) => s.action === 'REORDER NOW').length;
  const reorderSoonCount = skus.filter((s) => s.action === 'REORDER SOON').length;
  const deadStockValue = Number(
    skus
      .filter(
        (s) =>
          s.dead_stock_status === 'DEAD STOCK' ||
          s.dead_stock_status === 'SLOW MOVING' ||
          s.action === 'OVERSTOCKED'
      )
      .reduce((acc, s) => acc + s.locked_capital, 0)
      .toFixed(2)
  );
  const forecastRevenue = Number(
    skus.reduce((acc, s) => acc + s.avg_daily_demand * 30 * s.unit_price, 0).toFixed(2)
  );
  const totalInvValue = Number(
    skus.reduce((acc, s) => acc + s.current_stock * s.unit_cost, 0).toFixed(2)
  );
  const annualCogs = skus.reduce((acc, s) => acc + s.annual_demand * s.unit_cost, 0);
  const inventoryTurnover =
    totalInvValue > 0 ? Number((annualCogs / totalInvValue).toFixed(2)) : 0;
  const estimatedSavings = Number(
    (deadStockValue * holdingCostPct + stockoutRiskCount * 420).toFixed(2)
  );

  const kpis: ExecutiveKpis = {
    total_skus: totalSkus,
    stockout_risk_count: stockoutRiskCount,
    reorder_soon_count: reorderSoonCount,
    dead_stock_value: deadStockValue,
    forecast_revenue: forecastRevenue,
    inventory_turnover: inventoryTurnover,
    estimated_savings: estimatedSavings,
    total_inventory_value: totalInvValue,
  };

  allAnomalies.sort((a, b) => Math.abs(b.z_score) - Math.abs(a.z_score));

  return {
    qualityReport,
    skus,
    matrixCounts,
    skuSeries,
    anomalies: allAnomalies.slice(0, 25),
    trendAlerts,
    kpis,
    templateExplanation: generateTemplateExplanation(kpis, skus),
  };
}

export function generateTemplateExplanation(
  kpis: ExecutiveKpis,
  skus: SkuDecisionRecord[]
): string {
  const urgent = [...skus]
    .filter((r) => r.action === 'REORDER NOW')
    .sort((a, b) => a.days_of_stock_remaining - b.days_of_stock_remaining);
  const topUrgent =
    urgent
      .slice(0, 3)
      .map((r) => `${r.sku} (${r.product_name}, ${r.days_of_stock_remaining}d left)`)
      .join(', ') || 'None';

  const dead = [...skus]
    .filter((r) => r.dead_stock_status === 'DEAD STOCK' || r.action === 'OVERSTOCKED')
    .sort((a, b) => b.locked_capital - a.locked_capital);
  const topDead =
    dead
      .slice(0, 3)
      .map((r) => `${r.sku} ($${r.locked_capital.toLocaleString()} locked)`)
      .join(', ') || 'None';

  return `Across ${kpis.total_skus} monitored SKUs, StockSense projects $${kpis.forecast_revenue.toLocaleString()} in 30-day revenue and flags ${kpis.stockout_risk_count} SKUs requiring immediate purchase orders before supplier lead times expire. Highest-priority stock-out risks are ${topUrgent}; releasing EOQ-calibrated orders today prevents lost revenue during replenishment windows. Concurrently, $${kpis.dead_stock_value.toLocaleString()} in working capital is locked in dead or overstocked inventory (${topDead}). Freezing reorders on slow-moving C-class items and reallocating capital to Class AX/AY fast-movers yields an estimated $${kpis.estimated_savings.toLocaleString()} in annual carrying-cost and stock-out avoidance savings.`;
}

export function exportReorderPlanCsv(skus: SkuDecisionRecord[]): string {
  const headers = [
    'sku',
    'product_name',
    'category',
    'abc_xyz_class',
    'current_stock',
    'avg_daily_demand',
    'lead_time_days',
    'safety_stock',
    'reorder_point',
    'eoq',
    'days_of_stock_remaining',
    'action',
    'suggested_order_qty',
    'unit_cost',
    'estimated_order_cost',
    'supplier',
  ];
  const lines = [headers.join(',')];
  for (const r of skus) {
    lines.push(
      [
        r.sku,
        `"${r.product_name.replace(/"/g, '""')}"`,
        `"${r.category.replace(/"/g, '""')}"`,
        r.abc_xyz_class,
        r.current_stock,
        r.avg_daily_demand,
        r.lead_time_days,
        r.safety_stock,
        r.reorder_point,
        r.eoq,
        r.days_of_stock_remaining,
        r.action,
        r.suggested_order_qty,
        r.unit_cost.toFixed(2),
        r.estimated_order_cost.toFixed(2),
        `"${r.supplier.replace(/"/g, '""')}"`,
      ].join(',')
    );
  }
  return lines.join('\n');
}

export function generateMarkdownReport(
  kpis: ExecutiveKpis,
  skus: SkuDecisionRecord[],
  explanation: string
): string {
  const urgent = [...skus]
    .filter((r) => r.action === 'REORDER NOW' || r.action === 'REORDER SOON')
    .sort((a, b) =>
      a.priority_rank === b.priority_rank
        ? a.days_of_stock_remaining - b.days_of_stock_remaining
        : a.priority_rank - b.priority_rank
    )
    .slice(0, 10);

  const dead = [...skus]
    .filter(
      (r) =>
        r.dead_stock_status === 'DEAD STOCK' ||
        r.dead_stock_status === 'SLOW MOVING' ||
        r.action === 'OVERSTOCKED'
    )
    .sort((a, b) => b.locked_capital - a.locked_capital)
    .slice(0, 6);

  const lines: string[] = [
    '# StockSense: Executive Inventory & Demand Forecast Report',
    `**Vertical:** Campus & Industries: Building Smarter Ecosystems (INDUSTRIES / BUSINESS)`,
    '',
    '## 1. Executive KPIs',
    `- **Total Monitored SKUs:** ${kpis.total_skus}`,
    `- **Stock-Out Risk Count (Reorder Now):** ${kpis.stockout_risk_count} SKUs`,
    `- **Capital Locked in Dead / Overstocked Goods:** $${kpis.dead_stock_value.toLocaleString()}`,
    `- **30-Day Forecast Revenue:** $${kpis.forecast_revenue.toLocaleString()}`,
    `- **Annualized Inventory Turnover:** ${kpis.inventory_turnover.toFixed(2)}x`,
    `- **Estimated Annual Working-Capital Savings:** $${kpis.estimated_savings.toLocaleString()}`,
    '',
    '## 2. Executive Briefing',
    explanation,
    '',
    '## 3. Top 10 Priority Replenishment Actions',
    '| SKU | Product Name | Class | Stock | ROP | Days Left | Action | Order Qty | Est. Cost | Supplier |',
    '| :--- | :--- | :---: | ---: | ---: | ---: | :---: | ---: | ---: | :--- |',
  ];

  for (const r of urgent) {
    lines.push(
      `| ${r.sku} | ${r.product_name} | ${r.abc_xyz_class} | ${r.current_stock} | ${r.reorder_point} | ${r.days_of_stock_remaining}d | **${r.action}** | ${r.suggested_order_qty} | $${r.estimated_order_cost.toLocaleString()} | ${r.supplier} |`
    );
  }

  lines.push(
    '',
    '## 4. Dead-Stock & Working Capital Recovery Plan',
    '| SKU | Product Name | Days Without Sale | Current Stock | Locked Capital | Status |',
    '| :--- | :--- | ---: | ---: | ---: | :--- |'
  );

  for (const r of dead) {
    lines.push(
      `| ${r.sku} | ${r.product_name} | ${r.days_since_last_sale}d | ${r.current_stock} | $${r.locked_capital.toLocaleString()} | ${r.dead_stock_status} |`
    );
  }

  lines.push(
    '',
    '---',
    '*Generated by StockSense Smart Inventory & Demand Forecaster (Holt-Winters, Croston SBA, Z-Score Safety Stock, EOQ)*'
  );
  return lines.join('\n');
}
