import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_UPLOAD_BYTES,
  calculateEoq,
  calculateReorderPoint,
  calculateSafetyStock,
  classifyAbcXyz,
  classifyInventoryAction,
  cleanAndAuditSales,
  computeForecastTrendAlert,
  detectSalesAnomalies,
  evaluateDeadStockAndStockoutRisk,
  forecastCroston,
  forecastHoltWinters,
  forecastMovingAverage,
  forecastSku,
  generateSyntheticSampleData,
  parseSalesCsv,
  runInventoryPipeline,
  runWhatIfSimulation,
  validateSalesSchema,
  validateUploadSize,
} from './engine';

test('1. safety stock increases monotonically with service level (90% < 95% < 99%)', () => {
  const ss90 = calculateSafetyStock(4.0, 9.0, 90);
  const ss95 = calculateSafetyStock(4.0, 9.0, 95);
  const ss99 = calculateSafetyStock(4.0, 9.0, 99);
  assert.equal(ss90, Number((1.2816 * 4.0 * 3.0).toFixed(2)));
  assert.equal(ss95, Number((1.6449 * 4.0 * 3.0).toFixed(2)));
  assert.equal(ss99, Number((2.3263 * 4.0 * 3.0).toFixed(2)));
  assert.ok(ss90 < ss95 && ss95 < ss99);
});

test('2. safety stock handles zero or negative demand std-dev and lead time safely', () => {
  assert.equal(calculateSafetyStock(0, 10, 95), 0);
  assert.equal(calculateSafetyStock(5, 0, 95), 0);
  assert.equal(calculateSafetyStock(-3, 7, 95), 0);
});

test('3. reorder point equals demand during lead time plus safety stock', () => {
  const rop = calculateReorderPoint(12.5, 8.0, 20.0);
  assert.equal(rop, 120.0);
});

test('4. economic order quantity (EOQ) matches standard square-root formula', () => {
  const eoq = calculateEoq(3650, 45, 10, 0.2);
  assert.equal(eoq, 405.28);
  assert.equal(calculateEoq(0, 45, 10, 0.2), 0);
});

test('5. action classifier recommends REORDER NOW when stock <= reorder point', () => {
  const res = classifyInventoryAction({
    currentStock: 35,
    reorderPoint: 50,
    safetyStock: 15,
    avgDailyDemand: 5,
    eoq: 80,
    leadTimeDays: 7,
  });
  assert.equal(res.action, 'REORDER NOW');
  assert.ok(res.suggestedOrderQty >= 80);
  assert.equal(res.daysOfStockRemaining, 7.0);
});

test('6. action classifier recommends REORDER SOON when stock is within 25% buffer above ROP', () => {
  const res = classifyInventoryAction({
    currentStock: 55,
    reorderPoint: 50,
    safetyStock: 15,
    avgDailyDemand: 5,
    eoq: 60,
    leadTimeDays: 7,
  });
  assert.equal(res.action, 'REORDER SOON');
  assert.ok(res.suggestedOrderQty > 0);
});

test('7. action classifier recommends HEALTHY when stock is balanced', () => {
  const res = classifyInventoryAction({
    currentStock: 90,
    reorderPoint: 50,
    safetyStock: 15,
    avgDailyDemand: 5,
    eoq: 60,
    leadTimeDays: 7,
  });
  assert.equal(res.action, 'HEALTHY');
  assert.equal(res.suggestedOrderQty, 0);
});

test('8. action classifier flags OVERSTOCKED when no sales exceed dead-stock threshold', () => {
  const res = classifyInventoryAction({
    currentStock: 120,
    reorderPoint: 20,
    safetyStock: 5,
    avgDailyDemand: 0.2,
    eoq: 25,
    leadTimeDays: 7,
    daysSinceLastSale: 75,
    deadStockThresholdDays: 60,
  });
  assert.equal(res.action, 'OVERSTOCKED');
  assert.equal(res.suggestedOrderQty, 0);
});

test('9. ABC-XYZ classification assigns AX, BY, CZ and populates 9-cell matrix', () => {
  const items = [
    { sku: 'S1', annual_revenue: 82000, avg_daily_demand: 20, std_daily_demand: 4 },
    { sku: 'S2', annual_revenue: 14000, avg_daily_demand: 10, std_daily_demand: 7.5 },
    { sku: 'S3', annual_revenue: 4000, avg_daily_demand: 2, std_daily_demand: 3.2 },
  ];
  const { classified, matrixCounts } = classifyAbcXyz(items);
  const bySku = Object.fromEntries(classified.map((r) => [r.sku, r]));
  assert.equal(bySku.S1.abc_xyz_class, 'AX');
  assert.equal(bySku.S2.abc_xyz_class, 'BY');
  assert.equal(bySku.S3.abc_xyz_class, 'CZ');
  const totalCount = Object.values(matrixCounts).reduce((a, b) => a + b, 0);
  assert.equal(totalCount, 3);
});

test('10. Croston SBA handles all-zero and single-spike intermittent edge cases', () => {
  const zeros = Array(20).fill(0);
  assert.deepEqual(forecastCroston(zeros, 5), [0, 0, 0, 0, 0]);

  const singleSpike = [0, 0, 10, 0, 0];
  const preds = forecastCroston(singleSpike, 4);
  assert.equal(preds.length, 4);
  assert.ok(preds.every((p) => p >= 0));
});

test('11. Croston SBA produces positive smoothed rate on intermittent demand series', () => {
  const sparse = [0, 0, 6, 0, 0, 0, 8, 0, 0, 6, 0, 0, 9, 0];
  const preds = forecastCroston(sparse, 7);
  assert.equal(preds.length, 7);
  assert.ok(preds[0] > 0.5 && preds[0] < 6.0);
});

test('12. Holt-Winters and Moving Average produce valid positive forecasts', () => {
  const series = Array.from({ length: 42 }, (_, i) => 10 + (i % 7) * 2 + i * 0.1);
  const hw = forecastHoltWinters(series, 14, 7);
  const ma = forecastMovingAverage(series, 14, 7);
  assert.equal(hw.length, 14);
  assert.equal(ma.length, 14);
  assert.ok(hw.every((v) => v > 0));
});

test('13. forecastSku handles short-history fallback and full backtest comparison', () => {
  const shortRes = forecastSku('SKU-SHORT', ['2026-11-01', '2026-11-02', '2026-11-03'], [5, 7, 6], 10);
  assert.ok(shortRes.selectedModel.includes('Fallback'));
  assert.equal(shortRes.forecast.length, 10);

  const fullDates = Array.from({ length: 30 }, (_, i) => `2026-10-${String(i + 1).padStart(2, '0')}`);
  const fullQtys = Array.from({ length: 30 }, (_, i) => 12 + (i % 7));
  const fullRes = forecastSku('SKU-FULL', fullDates, fullQtys, 30);
  assert.equal(fullRes.modelComparison.length, 4);
  assert.equal(fullRes.forecast.length, 30);
});

test('14. ingestion auto-maps synonyms and rejects missing required columns', () => {
  const mapped = validateSalesSchema(['Order_Date', 'Item_ID', 'Product', 'Qty', 'Price', 'Dept']);
  assert.equal(mapped.date, 'Order_Date');
  assert.equal(mapped.sku, 'Item_ID');
  assert.equal(mapped.quantity_sold, 'Qty');

  assert.throws(() => validateSalesSchema(['date', 'sku']), /Missing required sales columns/);
});

test('15. ingestion enforces 10 MB upload size cap', () => {
  assert.doesNotThrow(() => validateUploadSize(1024));
  assert.throws(() => validateUploadSize(MAX_UPLOAD_BYTES + 1), /exceeds the 10 MB security limit/);
});

test('16. data quality cleans duplicates, negative quantities, and missing categories', () => {
  const csvText = [
    'date,sku,product_name,quantity_sold,unit_price,category',
    '2026-11-01,SKU-1,Bolt,10,5.0,Hardware',
    '2026-11-01,SKU-1,Bolt,10,5.0,Hardware',
    '2026-11-02,SKU-1,Bolt,-8,5.0,',
  ].join('\n');
  const { rows } = parseSalesCsv(csvText);
  const { cleanedRows, report } = cleanAndAuditSales(rows);
  assert.equal(cleanedRows.length, 2);
  assert.equal(report.duplicatesRemoved, 1);
  assert.equal(report.negativesCorrected, 1);
  assert.equal(cleanedRows[1].quantity_sold, 0);
  assert.equal(cleanedRows[1].category, 'Uncategorized');
});

test('17. dead stock valuation and anomaly detection flag spikes and dead inventory', () => {
  const dates = Array.from({ length: 30 }, (_, i) => `2026-10-${String(i + 1).padStart(2, '0')}`);
  const qtys = [...Array(29).fill(10), 95];
  const anomalies = detectSalesAnomalies({
    sku: 'SKU-1',
    productName: 'Bolt',
    category: 'Hardware',
    dates,
    quantities: qtys,
  });
  assert.ok(anomalies.length >= 1);
  assert.equal(anomalies[0].type, 'SPIKE');

  const deadRisk = evaluateDeadStockAndStockoutRisk({
    dates,
    quantities: Array(30).fill(0),
    currentStock: 100,
    unitCost: 12.5,
    avgDailyDemand: 0,
    leadTimeDays: 7,
    deadStockThresholdDays: 25,
  });
  assert.equal(deadRisk.deadStockStatus, 'DEAD STOCK');
  assert.equal(deadRisk.lockedCapital, 1250);
});

test('18. synthetic dataset pipeline and What-If simulator execute end-to-end', () => {
  const { salesRows, inventoryRows } = generateSyntheticSampleData(180);
  const pipeline = runInventoryPipeline({ rawSales: salesRows, inventoryRows });
  assert.equal(pipeline.skus.length, 30);
  assert.ok(pipeline.kpis.total_skus === 30);

  const sim = runWhatIfSimulation({
    baselineSkus: pipeline.skus,
    leadTimeDeltaDays: 5,
    serviceLevelPct: 99,
    demandChangePct: 25,
  });
  assert.equal(sim.rows.length, 30);
  assert.ok(sim.summary.simulated_safety_stock_units > sim.summary.baseline_safety_stock_units);
  assert.ok(Array.isArray(pipeline.trendAlerts));
  assert.ok(pipeline.trendAlerts.length > 0);
});

test('19. forecast trend alert detects significant 30-day forecast deviation from 90-day MA', () => {
  const surgeAlert = computeForecastTrendAlert({
    sku: 'SKU-102',
    productName: 'Anchor Sleeve 12mm',
    category: 'Fasteners',
    abcXyzClass: 'AX',
    action: 'REORDER NOW',
    ma90Daily: 10.0,
    forecast30Daily: 14.2,
    selectedModel: 'Holt-Winters',
    thresholdPct: 15,
  });
  assert.ok(surgeAlert !== null);
  assert.equal(surgeAlert.direction, 'SURGE');
  assert.equal(surgeAlert.severity, 'CRITICAL');
  assert.equal(surgeAlert.deviation_pct, 42.0);

  const dropAlert = computeForecastTrendAlert({
    sku: 'SKU-304',
    productName: 'Bubble Pouch 200ct',
    category: 'Packaging',
    abcXyzClass: 'BX',
    action: 'OVERSTOCKED',
    ma90Daily: 10.0,
    forecast30Daily: 7.8,
    selectedModel: 'Moving Average',
    thresholdPct: 15,
  });
  assert.ok(dropAlert !== null);
  assert.equal(dropAlert.direction, 'DROP');
  assert.equal(dropAlert.severity, 'WARNING');
  assert.equal(dropAlert.deviation_pct, -22.0);

  const noAlert = computeForecastTrendAlert({
    sku: 'SKU-103',
    productName: 'Washer Box Set',
    category: 'Fasteners',
    abcXyzClass: 'BX',
    action: 'HEALTHY',
    ma90Daily: 10.0,
    forecast30Daily: 10.6,
    selectedModel: 'Moving Average',
    thresholdPct: 15,
  });
  assert.equal(noAlert, null);
});
