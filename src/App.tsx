/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  InventoryRow,
  RawSalesRow,
  SkuDecisionRecord,
  forecastSku,
  generateSyntheticSampleData,
  runInventoryPipeline,
  runWhatIfSimulation,
} from './core/engine';
import { ForecastChart } from './components/ForecastChart';
import { DataIngestionModal } from './components/DataIngestionModal';
import { ExportAndRepoView } from './components/ExportAndRepoView';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Database,
  Download,
  RefreshCw,
  Search,
  Sliders,
  Sparkles,
} from 'lucide-react';

type TabId = 'overview' | 'forecast' | 'reorder' | 'risks' | 'whatif' | 'export';

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('overview');
  const [isUploadModalOpen, setIsUploadModalOpen] = useState<boolean>(false);

  // Raw Dataset State (initialized with 30-SKU, 18-month synthetic dataset)
  const initialSample = useMemo(() => generateSyntheticSampleData(540), []);
  const [rawSales, setRawSales] = useState<RawSalesRow[]>(initialSample.salesRows);
  const [inventoryRows, setInventoryRows] = useState<InventoryRow[]>(initialSample.inventoryRows);
  const [columnMapping, setColumnMapping] = useState<Record<string, string>>({
    date: 'date',
    sku: 'sku',
    product_name: 'product_name',
    quantity_sold: 'quantity_sold',
    unit_price: 'unit_price',
    category: 'category',
  });

  // Inventory Policy Parameters
  const [serviceLevelPct, setServiceLevelPct] = useState<number>(95);
  const [orderingCost, setOrderingCost] = useState<number>(45);
  const [holdingCostPct, setHoldingCostPct] = useState<number>(0.22);
  const [deadStockThresholdDays, setDeadStockThresholdDays] = useState<number>(60);
  const [anomalyMethod, setAnomalyMethod] = useState<'zscore' | 'iqr' | 'isolation_forest'>('zscore');

  // Filter State
  const [selectedCategory, setSelectedCategory] = useState<string>('All Categories');
  const [skuSearch, setSkuSearch] = useState<string>('');
  const [selectedAbcXyzCell, setSelectedAbcXyzCell] = useState<string | null>(null);

  // Forecast Tab State
  const [forecastSelectedSku, setForecastSelectedSku] = useState<string>('SKU-101');
  const [forecastGranularity, setForecastGranularity] = useState<'daily' | 'weekly'>('daily');
  const [forecastHorizonDays, setForecastHorizonDays] = useState<number>(30);
  const [forecastMetricPref, setForecastMetricPref] = useState<'rmse' | 'mae' | 'mape'>('rmse');

  // What-If Simulator State
  const [simLeadTimeDelta, setSimLeadTimeDelta] = useState<number>(3);
  const [simServiceLevel, setSimServiceLevel] = useState<number>(95);
  const [simDemandChangePct, setSimDemandChangePct] = useState<number>(20);

  // AI / Offline Mode Explanation State
  const [modeBadge, setModeBadge] = useState<string>('Offline mode');
  const [modeProvider, setModeProvider] = useState<string>('Deterministic Template Engine');
  const [aiExplanation, setAiExplanation] = useState<string | null>(null);
  const [isRefreshingInsight, setIsRefreshingInsight] = useState<boolean>(false);
  const [sampleLoadedNotice, setSampleLoadedNotice] = useState<string | null>(null);

  // Forecast Trend Deviation Alert Controls
  const [trendAlertThresholdPct, setTrendAlertThresholdPct] = useState<number>(15);
  const [trendAlertFilter, setTrendAlertFilter] = useState<'ALL' | 'SURGE' | 'DROP'>('ALL');

  // Execute core pipeline
  const pipeline = useMemo(
    () =>
      runInventoryPipeline({
        rawSales,
        inventoryRows,
        columnMapping,
        serviceLevelPct,
        orderingCost,
        holdingCostPct,
        deadStockThresholdDays,
        anomalyMethod,
        trendAlertThresholdPct,
      }),
    [
      rawSales,
      inventoryRows,
      columnMapping,
      serviceLevelPct,
      orderingCost,
      holdingCostPct,
      deadStockThresholdDays,
      anomalyMethod,
      trendAlertThresholdPct,
    ]
  );

  useEffect(() => {
    if (pipeline.skus.length > 0 && !pipeline.skuSeries[forecastSelectedSku]) {
      setForecastSelectedSku(pipeline.skus[0].sku);
    }
  }, [pipeline, forecastSelectedSku]);

  // Check server AI status on mount
  useEffect(() => {
    fetch('/api/status')
      .then((r) => r.json())
      .then((data) => {
        if (data?.modeBadge) {
          setModeBadge(data.modeBadge);
          setModeProvider(data.provider || 'Deterministic Template Engine');
        }
      })
      .catch(() => {
        setModeBadge('Offline mode');
      });
  }, []);

  const handleRefreshAiExplanation = async () => {
    setIsRefreshingInsight(true);
    try {
      const topUrgent = pipeline.skus
        .filter((s) => s.action === 'REORDER NOW')
        .slice(0, 4)
        .map((s) => ({
          sku: s.sku,
          name: s.product_name,
          daysLeft: s.days_of_stock_remaining,
          orderQty: s.suggested_order_qty,
        }));
      const topDead = pipeline.skus
        .filter((s) => s.dead_stock_status === 'DEAD STOCK' || s.action === 'OVERSTOCKED')
        .slice(0, 4)
        .map((s) => ({
          sku: s.sku,
          name: s.product_name,
          lockedCapital: s.locked_capital,
          daysSinceSale: s.days_since_last_sale,
        }));

      const resp = await fetch('/api/explain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kpis: pipeline.kpis,
          topUrgentSkus: topUrgent,
          topDeadSkus: topDead,
          fallbackText: pipeline.templateExplanation,
        }),
      });
      const data = await resp.json();
      if (data?.summary) {
        setAiExplanation(data.summary);
        setModeBadge(data.modeBadge || 'Offline mode');
        setModeProvider(data.provider || 'Deterministic Template Engine');
      }
    } catch {
      setAiExplanation(pipeline.templateExplanation);
      setModeBadge('Offline mode');
    } finally {
      setIsRefreshingInsight(false);
    }
  };

  const handleLoadSampleData = () => {
    const fresh = generateSyntheticSampleData(540);
    setRawSales(fresh.salesRows);
    setInventoryRows(fresh.inventoryRows);
    setColumnMapping({
      date: 'date',
      sku: 'sku',
      product_name: 'product_name',
      quantity_sold: 'quantity_sold',
      unit_price: 'unit_price',
      category: 'category',
    });
    setSelectedCategory('All Categories');
    setSkuSearch('');
    setSelectedAbcXyzCell(null);
    setAiExplanation(null);
    setSampleLoadedNotice(
      'Loaded 30-SKU, 18-month synthetic dataset (16,200+ daily records across 5 industrial categories).'
    );
    setTimeout(() => setSampleLoadedNotice(null), 4000);
  };

  const categories = useMemo(() => {
    const set = new Set(pipeline.skus.map((s) => s.category));
    return ['All Categories', ...Array.from(set).sort()];
  }, [pipeline.skus]);

  const filteredSkus = useMemo(() => {
    return pipeline.skus.filter((r) => {
      const catMatch =
        selectedCategory === 'All Categories' || r.category === selectedCategory;
      const searchMatch =
        !skuSearch.trim() ||
        r.sku.toLowerCase().includes(skuSearch.toLowerCase()) ||
        r.product_name.toLowerCase().includes(skuSearch.toLowerCase()) ||
        r.supplier.toLowerCase().includes(skuSearch.toLowerCase());
      const cellMatch =
        !selectedAbcXyzCell || r.abc_xyz_class === selectedAbcXyzCell;
      return catMatch && searchMatch && cellMatch;
    });
  }, [pipeline.skus, selectedCategory, skuSearch, selectedAbcXyzCell]);

  // Top 10 Actions Today ranked by priority_rank then days_of_stock_remaining
  const top10Actions = useMemo(() => {
    return [...filteredSkus]
      .sort((a, b) =>
        a.priority_rank === b.priority_rank
          ? a.days_of_stock_remaining - b.days_of_stock_remaining
          : a.priority_rank - b.priority_rank
      )
      .slice(0, 10);
  }, [filteredSkus]);

  // Filtered Forecast Trend Deviation Alerts (30-Day Forecast vs 90-Day MA)
  const filteredTrendAlerts = useMemo(() => {
    const visibleSkuSet = new Set(filteredSkus.map((s) => s.sku));
    return pipeline.trendAlerts.filter((alert) => {
      if (!visibleSkuSet.has(alert.sku)) return false;
      if (trendAlertFilter !== 'ALL' && alert.direction !== trendAlertFilter) {
        return false;
      }
      return true;
    });
  }, [pipeline.trendAlerts, filteredSkus, trendAlertFilter]);

  const surgeAlertCount = useMemo(
    () =>
      pipeline.trendAlerts.filter(
        (a) =>
          a.direction === 'SURGE' &&
          (selectedCategory === 'All Categories' || a.category === selectedCategory)
      ).length,
    [pipeline.trendAlerts, selectedCategory]
  );

  const dropAlertCount = useMemo(
    () =>
      pipeline.trendAlerts.filter(
        (a) =>
          a.direction === 'DROP' &&
          (selectedCategory === 'All Categories' || a.category === selectedCategory)
      ).length,
    [pipeline.trendAlerts, selectedCategory]
  );

  // Active SKU forecast result
  const activeForecastResult = useMemo(() => {
    const targetSku = pipeline.skuSeries[forecastSelectedSku]
      ? forecastSelectedSku
      : pipeline.skus[0]?.sku ?? 'SKU-101';
    const series = pipeline.skuSeries[targetSku] ?? { dates: [], quantities: [] };
    return forecastSku(
      targetSku,
      series.dates,
      series.quantities,
      forecastHorizonDays,
      forecastGranularity,
      forecastMetricPref
    );
  }, [
    pipeline,
    forecastSelectedSku,
    forecastHorizonDays,
    forecastGranularity,
    forecastMetricPref,
  ]);

  const activeForecastSkuRecord = useMemo(
    () =>
      pipeline.skus.find((s) => s.sku === activeForecastResult.sku) ??
      pipeline.skus[0],
    [pipeline.skus, activeForecastResult.sku]
  );

  // What-If Simulation Output
  const whatIfOutput = useMemo(
    () =>
      runWhatIfSimulation({
        baselineSkus: filteredSkus,
        leadTimeDeltaDays: simLeadTimeDelta,
        serviceLevelPct: simServiceLevel,
        demandChangePct: simDemandChangePct,
        orderingCost,
        holdingCostPct,
        deadStockThresholdDays,
      }),
    [
      filteredSkus,
      simLeadTimeDelta,
      simServiceLevel,
      simDemandChangePct,
      orderingCost,
      holdingCostPct,
      deadStockThresholdDays,
    ]
  );

  const activeExplanation = aiExplanation ?? pipeline.templateExplanation;

  const renderActionLabel = (action: SkuDecisionRecord['action']) => {
    if (action === 'REORDER NOW') {
      return (
        <span className="font-semibold text-red-700 whitespace-nowrap">
          ▲ REORDER NOW
        </span>
      );
    }
    if (action === 'REORDER SOON') {
      return (
        <span className="font-semibold text-amber-700 whitespace-nowrap">
          ◆ REORDER SOON
        </span>
      );
    }
    if (action === 'OVERSTOCKED') {
      return (
        <span className="font-semibold text-slate-700 whitespace-nowrap">
          ■ OVERSTOCKED
        </span>
      );
    }
    return (
      <span className="font-medium text-teal-700 whitespace-nowrap">
        ● HEALTHY
      </span>
    );
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* STRICT 3-ZONE TOP BAR CONTRACT */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="flex items-center justify-between gap-4 md:gap-8 px-4 md:px-6 py-3.5">
          {/* Zone 1: Single text element wordmark */}
          <a
            href="#overview"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('overview');
            }}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            StockSense
          </a>

          {/* Zone 2: Clean single-line navigation links */}
          <nav
            aria-label="Primary Workspace Views"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600"
          >
            {(
              [
                { id: 'overview', label: 'Overview' },
                { id: 'forecast', label: 'Forecast' },
                { id: 'reorder', label: 'Reorder Plan' },
                { id: 'risks', label: 'Risks' },
                { id: 'whatif', label: 'What-If' },
                { id: 'export', label: 'Export' },
              ] as { id: TabId; label: string }[]
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === tab.id
                    ? 'border-teal-700 text-slate-900 font-semibold'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handleLoadSampleData}
              className="px-4 py-2 text-xs font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
            >
              Load Sample Data
            </button>
          </div>
        </div>

        {/* Mobile horizontal tab strip (< md) */}
        <div className="flex md:hidden items-center gap-4 px-4 py-2 border-t border-slate-100 overflow-x-auto text-xs font-medium text-slate-600">
          {(
            [
              { id: 'overview', label: 'Overview' },
              { id: 'forecast', label: 'Forecast' },
              { id: 'reorder', label: 'Reorder Plan' },
              { id: 'risks', label: 'Risks' },
              { id: 'whatif', label: 'What-If' },
              { id: 'export', label: 'Export' },
            ] as { id: TabId; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === tab.id
                  ? 'border-teal-700 text-slate-900 font-semibold'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </header>

      {/* WORKSPACE SUB-TOOLBAR (Filters, Ingestion Modal Trigger, Policy Controls) */}
      <div className="bg-white border-b border-slate-200 px-6 py-3">
        <div className="max-w-[1380px] mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
            <span className="font-medium text-slate-900">
              Smart Inventory & Demand Forecaster
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Dataset: {pipeline.qualityReport.validRows.toLocaleString()} rows across{' '}
              {pipeline.kpis.total_skus} SKUs
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Quality Score: {pipeline.qualityReport.qualityScorePct}%
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Insight Engine: <strong className="text-slate-900">{modeBadge}</strong>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Category Filter */}
            <div className="flex items-center gap-1.5">
              <label htmlFor="category-filter" className="text-xs text-slate-600">
                Category:
              </label>
              <select
                id="category-filter"
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="text-xs border border-slate-300 rounded-md px-2.5 py-1.5 bg-white text-slate-900"
              >
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            {/* SKU Search */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                aria-label="Filter by SKU or Product Name"
                value={skuSearch}
                onChange={(e) => setSkuSearch(e.target.value)}
                placeholder="Search SKU or product..."
                className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white text-slate-900 w-48 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            {/* Service Level Selector */}
            <div className="flex items-center gap-1.5">
              <label htmlFor="global-service-level" className="text-xs text-slate-600">
                Service Level:
              </label>
              <select
                id="global-service-level"
                value={serviceLevelPct}
                onChange={(e) => setServiceLevelPct(Number(e.target.value))}
                className="text-xs font-mono border border-slate-300 rounded-md px-2 py-1.5 bg-white text-slate-900"
              >
                <option value={90}>90% (Z=1.28)</option>
                <option value={95}>95% (Z=1.64)</option>
                <option value={99}>99% (Z=2.33)</option>
              </select>
            </div>

            {/* Upload CSV & Data Quality Report Button */}
            <button
              type="button"
              onClick={() => setIsUploadModalOpen(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Database className="w-3.5 h-3.5 text-teal-700" />
              Upload CSV / Quality Report
            </button>
          </div>
        </div>
      </div>

      {sampleLoadedNotice && (
        <div
          role="status"
          className="bg-teal-50 border-b border-teal-200 px-6 py-2 text-xs font-medium text-teal-900 text-center"
        >
          {sampleLoadedNotice}
        </div>
      )}

      {/* MAIN WORKSPACE CONTENT */}
      <main className="flex-1 max-w-[1380px] w-full mx-auto px-6 py-6">
        {/* =================================================================
            TAB 1: EXECUTIVE OVERVIEW
           ================================================================= */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            {/* 6 Executive KPI Cards */}
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
              <div className="bg-white border border-slate-200 p-4 rounded-lg">
                <div className="text-xs text-slate-500">Total Monitored SKUs</div>
                <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
                  {pipeline.kpis.total_skus}
                </div>
                <div className="mt-1 text-xs text-slate-500">
                  Showing {filteredSkus.length} filtered
                </div>
              </div>

              <div className="bg-white border border-slate-200 p-4 rounded-lg">
                <div className="text-xs text-slate-500">Stock-Out Risk Count</div>
                <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-red-700">
                  {pipeline.kpis.stockout_risk_count} SKUs
                </div>
                <div className="mt-1 text-xs text-slate-500">
                  +{pipeline.kpis.reorder_soon_count} reorder soon
                </div>
              </div>

              <div className="bg-white border border-slate-200 p-4 rounded-lg">
                <div className="text-xs text-slate-500">Dead & Overstock Capital</div>
                <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-amber-700">
                  ${pipeline.kpis.dead_stock_value.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                </div>
                <div className="mt-1 text-xs text-slate-500">
                  Threshold: {deadStockThresholdDays}d no sales
                </div>
              </div>

              <div className="bg-white border border-slate-200 p-4 rounded-lg">
                <div className="text-xs text-slate-500">30-Day Forecast Revenue</div>
                <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
                  ${pipeline.kpis.forecast_revenue.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                </div>
                <div className="mt-1 text-xs text-slate-500">
                  Across active SKUs
                </div>
              </div>

              <div className="bg-white border border-slate-200 p-4 rounded-lg">
                <div className="text-xs text-slate-500">Inventory Turnover</div>
                <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
                  {pipeline.kpis.inventory_turnover.toFixed(2)}x
                </div>
                <div className="mt-1 text-xs text-slate-500">
                  Annualized COGS / Stock
                </div>
              </div>

              <div className="bg-white border border-slate-200 p-4 rounded-lg">
                <div className="text-xs text-slate-500">Estimated Annual Savings</div>
                <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-teal-700">
                  ${pipeline.kpis.estimated_savings.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                </div>
                <div className="mt-1 text-xs text-slate-500">
                  Holding + stockout reduction
                </div>
              </div>
            </div>

            {/* Plain-English Executive Narrative Box (Offline Template or Optional AI Mode) */}
            <div className="bg-white border border-slate-200 p-5 rounded-lg">
              <div className="flex flex-wrap items-center justify-between gap-4 mb-2">
                <div className="flex items-center gap-2 text-xs text-slate-600">
                  <Sparkles className="w-4 h-4 text-teal-700" />
                  <span className="font-semibold text-slate-900">
                    Plain-English Executive Summary
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>Mode: {modeBadge}</span>
                  <span aria-hidden="true">·</span>
                  <span>Engine: {modeProvider}</span>
                </div>
                <button
                  type="button"
                  onClick={handleRefreshAiExplanation}
                  disabled={isRefreshingInsight}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingInsight ? 'animate-spin' : ''}`} />
                  {isRefreshingInsight ? 'Synthesizing...' : 'Regenerate Briefing'}
                </button>
              </div>
              <p className="text-sm text-slate-700 leading-relaxed">
                {activeExplanation}
              </p>
            </div>

            {/* ALERTS PANEL: 30-Day Forecast Trend vs. 90-Day Moving Average */}
            <section
              aria-labelledby="forecast-trend-alerts-heading"
              className="bg-white border border-slate-200 rounded-lg overflow-hidden"
            >
              <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                    <h2
                      id="forecast-trend-alerts-heading"
                      className="text-base font-bold text-slate-900"
                    >
                      Alerts: 30-Day Forecast Trend vs. 90-Day Moving Average
                    </h2>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    Highlights SKUs where the 30-day forward demand forecast deviates by at least{' '}
                    <span className="font-mono font-semibold text-slate-700">
                      ±{trendAlertThresholdPct}%
                    </span>{' '}
                    from the trailing 90-day moving average
                    <span className="mx-1.5" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono font-semibold text-slate-800">
                      {filteredTrendAlerts.length} Flagged SKUs
                    </span>
                    <span className="mx-1.5" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono text-teal-800">
                      ▲ {surgeAlertCount} Demand Surges
                    </span>
                    <span className="mx-1.5" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono text-amber-800">
                      ▼ {dropAlertCount} Demand Drops
                    </span>
                  </p>
                </div>

                {/* Alert Controls: Deviation Threshold & Direction Filter */}
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-1.5">
                    <label
                      htmlFor="trend-alert-threshold"
                      className="text-xs text-slate-600 whitespace-nowrap"
                    >
                      Deviation Threshold:
                    </label>
                    <select
                      id="trend-alert-threshold"
                      value={trendAlertThresholdPct}
                      onChange={(e) => setTrendAlertThresholdPct(Number(e.target.value))}
                      className="text-xs font-mono border border-slate-300 rounded-md px-2 py-1 bg-white text-slate-900"
                    >
                      <option value={10}>±10% (Sensitive)</option>
                      <option value={15}>±15% (Standard)</option>
                      <option value={25}>±25% (High Shift)</option>
                    </select>
                  </div>

                  <div
                    role="group"
                    aria-label="Filter alerts by trend direction"
                    className="inline-flex rounded-md border border-slate-300 bg-slate-50 p-0.5 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => setTrendAlertFilter('ALL')}
                      className={`px-2.5 py-1 rounded font-medium transition-colors ${
                        trendAlertFilter === 'ALL'
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-700 hover:text-slate-900'
                      }`}
                    >
                      All ({surgeAlertCount + dropAlertCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setTrendAlertFilter('SURGE')}
                      className={`px-2.5 py-1 rounded font-medium transition-colors ${
                        trendAlertFilter === 'SURGE'
                          ? 'bg-teal-700 text-white'
                          : 'text-slate-700 hover:text-slate-900'
                      }`}
                    >
                      ▲ Surges ({surgeAlertCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setTrendAlertFilter('DROP')}
                      className={`px-2.5 py-1 rounded font-medium transition-colors ${
                        trendAlertFilter === 'DROP'
                          ? 'bg-amber-700 text-white'
                          : 'text-slate-700 hover:text-slate-900'
                      }`}
                    >
                      ▼ Drops ({dropAlertCount})
                    </button>
                  </div>
                </div>
              </div>

              {filteredTrendAlerts.length === 0 ? (
                <div className="p-6 text-center text-sm text-slate-600">
                  No SKUs exceed the ±{trendAlertThresholdPct}% deviation threshold between the
                  30-day forecast and 90-day moving average for the active filter.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                        <th className="py-2.5 px-4">SKU</th>
                        <th className="py-2.5 px-4">Product Name</th>
                        <th className="py-2.5 px-4">Category</th>
                        <th className="py-2.5 px-4">Class</th>
                        <th className="py-2.5 px-4 text-right">90-Day MA (/day)</th>
                        <th className="py-2.5 px-4 text-right">30-Day Forecast (/day)</th>
                        <th className="py-2.5 px-4 text-right">Trend Deviation (Δ%)</th>
                        <th className="py-2.5 px-4">Alert Signal & Severity</th>
                        <th className="py-2.5 px-4">Winning Model</th>
                        <th className="py-2.5 px-4">Recommended Response</th>
                        <th className="py-2.5 px-4">Inspect</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-sm">
                      {filteredTrendAlerts.slice(0, 12).map((alert) => {
                        const isSurge = alert.direction === 'SURGE';
                        const sign = alert.deviation_pct > 0 ? '+' : '';
                        return (
                          <tr key={alert.sku} className="hover:bg-slate-50">
                            <td className="py-2.5 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                              {alert.sku}
                            </td>
                            <td className="py-2.5 px-4 text-slate-800">{alert.product_name}</td>
                            <td className="py-2.5 px-4 text-xs text-slate-600">{alert.category}</td>
                            <td className="py-2.5 px-4 font-mono text-xs font-semibold text-slate-700">
                              {alert.abc_xyz_class}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                              {alert.ma_90d_daily.toFixed(2)}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                              {alert.forecast_30d_daily.toFixed(2)}
                            </td>
                            <td
                              className={`py-2.5 px-4 text-right font-mono tabular-nums font-bold ${
                                isSurge ? 'text-teal-700' : 'text-amber-700'
                              }`}
                            >
                              {sign}
                              {alert.deviation_pct.toFixed(1)}%
                            </td>
                            <td className="py-2.5 px-4 whitespace-nowrap">
                              <span
                                className={`font-mono text-xs font-semibold ${
                                  isSurge
                                    ? alert.severity === 'CRITICAL'
                                      ? 'text-red-700'
                                      : 'text-teal-800'
                                    : 'text-amber-800'
                                }`}
                              >
                                {isSurge ? '▲ SURGE' : '▼ DROP'} · {alert.severity}
                              </span>
                            </td>
                            <td className="py-2.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                              {alert.selected_model}
                            </td>
                            <td className="py-2.5 px-4 text-xs text-slate-700">
                              <span className="font-mono font-semibold text-slate-900">
                                [{alert.action}]
                              </span>{' '}
                              {alert.recommended_response}
                            </td>
                            <td className="py-2.5 px-4 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => {
                                  setForecastSelectedSku(alert.sku);
                                  setActiveTab('forecast');
                                }}
                                className="text-xs font-medium text-teal-700 hover:text-teal-900 flex items-center gap-1"
                              >
                                Inspect Forecast
                                <ArrowUpRight className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Ranked Top 10 Actions to Take Today Table */}
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Top 10 Actions to Take Today
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Ranked by stock-out urgency (days of stock remaining vs. supplier lead time)
                    and capital impact
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setActiveTab('reorder')}
                    className="text-xs font-medium text-teal-700 hover:text-teal-900 flex items-center gap-1 whitespace-nowrap"
                  >
                    View All {filteredSkus.length} SKUs in Reorder Plan
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                      <th className="py-2.5 px-4">Rank</th>
                      <th className="py-2.5 px-4">SKU</th>
                      <th className="py-2.5 px-4">Product Name</th>
                      <th className="py-2.5 px-4">Category</th>
                      <th className="py-2.5 px-4">Class</th>
                      <th className="py-2.5 px-4 text-right">On Hand</th>
                      <th className="py-2.5 px-4 text-right">ROP</th>
                      <th className="py-2.5 px-4 text-right">Lead Time</th>
                      <th className="py-2.5 px-4 text-right">Days Left</th>
                      <th className="py-2.5 px-4">Recommended Action</th>
                      <th className="py-2.5 px-4 text-right">Order Qty (EOQ)</th>
                      <th className="py-2.5 px-4 text-right">Est. PO Cost</th>
                      <th className="py-2.5 px-4">Forecast</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-sm">
                    {top10Actions.map((row, idx) => (
                      <tr key={row.sku} className="hover:bg-slate-50">
                        <td className="py-2.5 px-4 font-mono tabular-nums text-xs text-slate-500">
                          #{idx + 1}
                        </td>
                        <td className="py-2.5 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                          {row.sku}
                        </td>
                        <td className="py-2.5 px-4 text-slate-800">{row.product_name}</td>
                        <td className="py-2.5 px-4 text-xs text-slate-600">{row.category}</td>
                        <td className="py-2.5 px-4 font-mono text-xs font-semibold text-slate-800">
                          {row.abc_xyz_class}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                          {row.current_stock}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">
                          {row.reorder_point.toFixed(1)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">
                          {row.lead_time_days}d
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium">
                          {row.days_of_stock_remaining >= 900
                            ? '900+d'
                            : `${row.days_of_stock_remaining}d`}
                        </td>
                        <td className="py-2.5 px-4 text-xs">{renderActionLabel(row.action)}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {row.suggested_order_qty > 0
                            ? `${row.suggested_order_qty} units`
                            : '0 (Freeze)'}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800">
                          ${row.estimated_order_cost.toLocaleString()}
                        </td>
                        <td className="py-2.5 px-4">
                          <button
                            type="button"
                            onClick={() => {
                              setForecastSelectedSku(row.sku);
                              setActiveTab('forecast');
                            }}
                            className="text-xs font-medium text-teal-700 hover:text-teal-900 underline whitespace-nowrap"
                          >
                            Inspect Curve
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* =================================================================
            TAB 2: DEMAND FORECASTING & BACKTESTING
           ================================================================= */}
        {activeTab === 'forecast' && (
          <div className="space-y-6">
            {/* Forecast Controls Bar */}
            <div className="bg-white border border-slate-200 p-4 rounded-lg flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-4">
                <div>
                  <label
                    htmlFor="forecast-sku-select"
                    className="block text-xs font-medium text-slate-600 mb-1"
                  >
                    Select SKU to Forecast
                  </label>
                  <select
                    id="forecast-sku-select"
                    value={activeForecastResult.sku}
                    onChange={(e) => setForecastSelectedSku(e.target.value)}
                    className="text-xs font-mono border border-slate-300 rounded-md px-3 py-1.5 bg-white text-slate-900 w-full sm:w-auto max-w-full"
                  >
                    {pipeline.skus.map((s) => (
                      <option key={s.sku} value={s.sku}>
                        {s.sku} — {s.product_name} ({s.abc_xyz_class}
                        {s.is_intermittent ? ', Intermittent' : ''})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <span className="block text-xs font-medium text-slate-600 mb-1">
                    Granularity
                  </span>
                  <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-md border border-slate-200">
                    {(['daily', 'weekly'] as const).map((g) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => setForecastGranularity(g)}
                        className={`px-3 py-1 text-xs font-medium rounded transition-colors capitalize whitespace-nowrap shrink-0 ${
                          forecastGranularity === g
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {g}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-medium text-slate-600 mb-1">
                    Forecast Horizon
                  </span>
                  <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-md border border-slate-200">
                    {[30, 60, 90].map((h) => (
                      <button
                        key={h}
                        type="button"
                        onClick={() => setForecastHorizonDays(h)}
                        className={`px-3 py-1 text-xs font-mono font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                          forecastHorizonDays === h
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {h} Days
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="metric-pref-select"
                    className="block text-xs font-medium text-slate-600 mb-1"
                  >
                    Backtest Selection Metric
                  </label>
                  <select
                    id="metric-pref-select"
                    value={forecastMetricPref}
                    onChange={(e) =>
                      setForecastMetricPref(e.target.value as 'rmse' | 'mae' | 'mape')
                    }
                    className="text-xs font-mono border border-slate-300 rounded-md px-2.5 py-1.5 bg-white text-slate-900 uppercase"
                  >
                    <option value="rmse">RMSE (Root Mean Sq Error)</option>
                    <option value="mae">MAE (Mean Absolute Error)</option>
                    <option value="mape">MAPE (% Error)</option>
                  </select>
                </div>
              </div>

              {/* Quick Jump to Intermittent SKU for Croston Demo */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setForecastSelectedSku('SKU-104')}
                  className="px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  Test Intermittent SKU (Croston SBA)
                </button>
              </div>
            </div>

            <ForecastChart
              forecastResult={activeForecastResult}
              productName={activeForecastSkuRecord?.product_name ?? ''}
              unitPrice={activeForecastSkuRecord?.unit_price ?? 20}
            />
          </div>
        )}

        {/* =================================================================
            TAB 3: REORDER PLAN & ABC-XYZ DECISION ENGINE
           ================================================================= */}
        {activeTab === 'reorder' && (
          <div className="space-y-6">
            {/* Economic Cost Parameters & ABC-XYZ Matrix Split */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              {/* Left 5 cols: EOQ Policy Parameters */}
              <div className="lg:col-span-5 bg-white border border-slate-200 p-5 rounded-lg flex flex-col justify-between">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Inventory Decision Engine Parameters
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Safety Stock = Z × σ_d × √L · Reorder Point = (d̄ × L) + SS · EOQ = √(2DS / H)
                  </p>

                  <div className="mt-4 space-y-4">
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <label htmlFor="ordering-cost-input" className="font-medium text-slate-700">
                          Fixed Ordering Cost (S per PO)
                        </label>
                        <span className="font-mono tabular-nums font-semibold text-slate-900">
                          ${orderingCost} / order
                        </span>
                      </div>
                      <input
                        id="ordering-cost-input"
                        type="range"
                        min={10}
                        max={200}
                        step={5}
                        value={orderingCost}
                        onChange={(e) => setOrderingCost(Number(e.target.value))}
                        className="w-full accent-teal-700"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <label htmlFor="holding-cost-input" className="font-medium text-slate-700">
                          Annual Holding Cost Rate (H % of Unit Cost)
                        </label>
                        <span className="font-mono tabular-nums font-semibold text-slate-900">
                          {Math.round(holdingCostPct * 100)}% / yr
                        </span>
                      </div>
                      <input
                        id="holding-cost-input"
                        type="range"
                        min={10}
                        max={40}
                        step={1}
                        value={Math.round(holdingCostPct * 100)}
                        onChange={(e) => setHoldingCostPct(Number(e.target.value) / 100)}
                        className="w-full accent-teal-700"
                      />
                    </div>
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-200 text-xs text-slate-600 space-y-1">
                  <div>
                    <strong>Action Classification Thresholds:</strong>
                  </div>
                  <div>
                    • <strong>REORDER NOW:</strong> Current Stock ≤ Reorder Point (ROP)
                  </div>
                  <div>
                    • <strong>REORDER SOON:</strong> ROP &lt; Current Stock ≤ 1.25 × ROP
                  </div>
                  <div>
                    • <strong>OVERSTOCKED:</strong> No sale in ≥ {deadStockThresholdDays}d or
                    Stock &gt; 2.2 × ROP
                  </div>
                </div>
              </div>

              {/* Right 7 cols: Interactive 3x3 ABC-XYZ Classification Matrix */}
              <div className="lg:col-span-7 bg-white border border-slate-200 p-5 rounded-lg">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      ABC-XYZ Classification Matrix (Value vs. Demand Variability)
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Click any cell to filter the Reorder Plan table below by segment
                    </p>
                  </div>
                  {selectedAbcXyzCell && (
                    <button
                      type="button"
                      onClick={() => setSelectedAbcXyzCell(null)}
                      className="text-xs font-medium text-teal-700 hover:text-teal-900 underline"
                    >
                      Clear Cell Filter ({selectedAbcXyzCell})
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-4 gap-2 text-xs">
                  <div className="p-2 font-medium text-slate-500 flex items-center">
                    Revenue \ CV
                  </div>
                  <div className="p-2 font-semibold text-center text-slate-700 bg-slate-50 rounded">
                    X (Steady CV ≤ 0.5)
                  </div>
                  <div className="p-2 font-semibold text-center text-slate-700 bg-slate-50 rounded">
                    Y (Variable CV ≤ 1.0)
                  </div>
                  <div className="p-2 font-semibold text-center text-slate-700 bg-slate-50 rounded">
                    Z (Erratic CV &gt; 1.0)
                  </div>

                  {(['A', 'B', 'C'] as const).map((abc) => (
                    <React.Fragment key={abc}>
                      <div className="p-2 font-semibold text-slate-700 bg-slate-50 rounded flex items-center">
                        {abc === 'A'
                          ? 'A (Top 80% Rev)'
                          : abc === 'B'
                          ? 'B (Next 15% Rev)'
                          : 'C (Bottom 5% Rev)'}
                      </div>
                      {(['X', 'Y', 'Z'] as const).map((xyz) => {
                        const cell = `${abc}${xyz}`;
                        const count = pipeline.matrixCounts[cell] ?? 0;
                        const isSelected = selectedAbcXyzCell === cell;
                        return (
                          <button
                            key={cell}
                            type="button"
                            onClick={() =>
                              setSelectedAbcXyzCell(isSelected ? null : cell)
                            }
                            className={`p-3 rounded border text-left transition-colors ${
                              isSelected
                                ? 'border-teal-700 bg-teal-50 text-teal-950 ring-2 ring-teal-600'
                                : 'border-slate-200 hover:border-teal-600 bg-white'
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-mono font-bold text-sm text-slate-900">
                                {cell}
                              </span>
                              <span className="font-mono tabular-nums font-semibold text-teal-700">
                                {count} SKUs
                              </span>
                            </div>
                            <div className="mt-1 text-[11px] text-slate-500">
                              {cell === 'AX'
                                ? 'Auto-replenish JIT'
                                : cell === 'AZ'
                                ? 'High buffer monitor'
                                : cell === 'CZ'
                                ? 'Order on demand'
                                : 'Standard EOQ policy'}
                            </div>
                          </button>
                        );
                      })}
                    </React.Fragment>
                  ))}
                </div>
              </div>
            </div>

            {/* Complete Reorder Plan Table */}
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Complete Per-SKU Replenishment Schedule ({filteredSkus.length} SKUs)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Service Level: {serviceLevelPct}% · Ordering Cost: ${orderingCost} · Holding
                    Rate: {Math.round(holdingCostPct * 100)}%
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('export')}
                  className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export Reorder Plan
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                      <th className="py-2.5 px-3">SKU</th>
                      <th className="py-2.5 px-3">Product Name</th>
                      <th className="py-2.5 px-3">Class</th>
                      <th className="py-2.5 px-3 text-right">Avg Demand/d</th>
                      <th className="py-2.5 px-3 text-right">Std Dev (σ)</th>
                      <th className="py-2.5 px-3 text-right">Lead Time</th>
                      <th className="py-2.5 px-3 text-right">Safety Stock</th>
                      <th className="py-2.5 px-3 text-right">ROP</th>
                      <th className="py-2.5 px-3 text-right">EOQ</th>
                      <th className="py-2.5 px-3 text-right">Current Stock</th>
                      <th className="py-2.5 px-3 text-right">Days Left</th>
                      <th className="py-2.5 px-3">Action</th>
                      <th className="py-2.5 px-3 text-right">Suggested Order</th>
                      <th className="py-2.5 px-3">Supplier</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-xs">
                    {filteredSkus.map((r) => (
                      <tr key={r.sku} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-mono font-semibold text-slate-900 whitespace-nowrap">
                          {r.sku}
                        </td>
                        <td className="py-2.5 px-3 text-slate-800">{r.product_name}</td>
                        <td className="py-2.5 px-3 font-mono font-semibold text-slate-800">
                          {r.abc_xyz_class}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {r.avg_daily_demand.toFixed(2)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                          {r.std_daily_demand.toFixed(2)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {r.lead_time_days}d
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                          {r.safety_stock.toFixed(1)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-slate-900">
                          {r.reorder_point.toFixed(1)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                          {r.eoq.toFixed(0)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                          {r.current_stock}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {r.days_of_stock_remaining >= 900
                            ? '900+d'
                            : `${r.days_of_stock_remaining}d`}
                        </td>
                        <td className="py-2.5 px-3">{renderActionLabel(r.action)}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {r.suggested_order_qty}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                          {r.supplier}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* =================================================================
            TAB 4: DEAD-STOCK, RISK & ANOMALY DETECTION
           ================================================================= */}
        {activeTab === 'risks' && (
          <div className="space-y-6">
            {/* Risk Controls Strip */}
            <div className="bg-white border border-slate-200 p-4 rounded-lg flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-6">
                <div>
                  <div className="flex items-center justify-between gap-4 text-xs mb-1">
                    <label
                      htmlFor="dead-stock-slider"
                      className="font-medium text-slate-700"
                    >
                      Dead-Stock Inactivity Threshold (N Days with Zero Sales):
                    </label>
                    <span className="font-mono tabular-nums font-bold text-slate-900">
                      {deadStockThresholdDays} Days
                    </span>
                  </div>
                  <input
                    id="dead-stock-slider"
                    type="range"
                    min={20}
                    max={120}
                    step={5}
                    value={deadStockThresholdDays}
                    onChange={(e) => setDeadStockThresholdDays(Number(e.target.value))}
                    className="w-64 accent-teal-700"
                  />
                </div>

                <div>
                  <label
                    htmlFor="anomaly-method-select"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Sales Anomaly Detection Algorithm
                  </label>
                  <select
                    id="anomaly-method-select"
                    value={anomalyMethod}
                    onChange={(e) =>
                      setAnomalyMethod(
                        e.target.value as 'zscore' | 'iqr' | 'isolation_forest'
                      )
                    }
                    className="text-xs font-mono border border-slate-300 rounded-md px-3 py-1.5 bg-white text-slate-900"
                  >
                    <option value="zscore">Z-Score Threshold (|Z| ≥ 2.8)</option>
                    <option value="iqr">Tukey IQR Fence (Q3 + 2.5×IQR)</option>
                    <option value="isolation_forest">Isolation Score Outlier Detector</option>
                  </select>
                </div>
              </div>

              <div className="text-xs text-slate-600 font-mono tabular-nums">
                Total Capital Locked in Dead/Overstock:{' '}
                <strong className="text-amber-700">
                  ${pipeline.kpis.dead_stock_value.toLocaleString()}
                </strong>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Dead Stock & Slow Moving Table */}
              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200">
                  <h3 className="text-sm font-bold text-slate-900">
                    Dead & Overstocked Inventory (Capital Locked Up)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Items with zero sales in ≥ {deadStockThresholdDays} days or excess stock &gt;
                    2.2× ROP
                  </p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                        <th className="py-2.5 px-3">SKU</th>
                        <th className="py-2.5 px-3">Product</th>
                        <th className="py-2.5 px-3 text-right">Zero-Sale Days</th>
                        <th className="py-2.5 px-3 text-right">Stock</th>
                        <th className="py-2.5 px-3 text-right">Locked Capital</th>
                        <th className="py-2.5 px-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-xs">
                      {filteredSkus
                        .filter(
                          (s) =>
                            s.dead_stock_status !== 'ACTIVE' || s.action === 'OVERSTOCKED'
                        )
                        .sort((a, b) => b.locked_capital - a.locked_capital)
                        .map((r) => (
                          <tr key={r.sku} className="hover:bg-slate-50">
                            <td className="py-2.5 px-3 font-mono font-semibold text-slate-900">
                              {r.sku}
                            </td>
                            <td className="py-2.5 px-3 text-slate-800">{r.product_name}</td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-amber-700">
                              {r.days_since_last_sale}d
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                              {r.current_stock}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                              ${r.locked_capital.toLocaleString()}
                            </td>
                            <td className="py-2.5 px-3 font-semibold text-amber-800">
                              {r.dead_stock_status === 'ACTIVE'
                                ? 'OVERSTOCKED'
                                : r.dead_stock_status}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Projected Stock-Out Risk Dates */}
              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200">
                  <h3 className="text-sm font-bold text-slate-900">
                    Projected Stock-Out Risk Dates
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    SKUs where remaining coverage approaches or falls below supplier lead time
                  </p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                        <th className="py-2.5 px-3">SKU</th>
                        <th className="py-2.5 px-3">Product</th>
                        <th className="py-2.5 px-3 text-right">Stock</th>
                        <th className="py-2.5 px-3 text-right">Lead Time</th>
                        <th className="py-2.5 px-3 text-right">Days Left</th>
                        <th className="py-2.5 px-3">Stock-Out Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-xs">
                      {filteredSkus
                        .filter(
                          (s) =>
                            s.action === 'REORDER NOW' || s.action === 'REORDER SOON'
                        )
                        .sort((a, b) => a.days_of_stock_remaining - b.days_of_stock_remaining)
                        .map((r) => (
                          <tr key={r.sku} className="hover:bg-slate-50">
                            <td className="py-2.5 px-3 font-mono font-semibold text-slate-900">
                              {r.sku}
                            </td>
                            <td className="py-2.5 px-3 text-slate-800">{r.product_name}</td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                              {r.current_stock}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                              {r.lead_time_days}d
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-red-700">
                              {r.days_of_stock_remaining}d
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums font-medium text-slate-900">
                              {r.projected_stockout_date ?? 'N/A'}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Flagged Sales Anomalies (Spikes & Drops) */}
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Flagged Historical Sales Anomalies (Demand Spikes & Stock-Out Drops)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Detected via {anomalyMethod.toUpperCase()} across SKU demand streams
                  </p>
                </div>
                <span className="text-xs font-mono text-slate-500">
                  Showing top {pipeline.anomalies.length} anomalous events
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                      <th className="py-2.5 px-4">Date</th>
                      <th className="py-2.5 px-4">SKU</th>
                      <th className="py-2.5 px-4">Product Name</th>
                      <th className="py-2.5 px-4">Category</th>
                      <th className="py-2.5 px-4 text-right">Observed Qty</th>
                      <th className="py-2.5 px-4 text-right">Baseline Mean</th>
                      <th className="py-2.5 px-4 text-right">Z-Score</th>
                      <th className="py-2.5 px-4 text-right">Isolation Score</th>
                      <th className="py-2.5 px-4">Anomaly Type</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-xs">
                    {pipeline.anomalies.map((a, idx) => (
                      <tr key={`${a.sku}-${a.date}-${idx}`} className="hover:bg-slate-50">
                        <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700">
                          {a.date}
                        </td>
                        <td className="py-2.5 px-4 font-mono font-semibold text-slate-900">
                          {a.sku}
                        </td>
                        <td className="py-2.5 px-4 text-slate-800">{a.product_name}</td>
                        <td className="py-2.5 px-4 text-slate-600">{a.category}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                          {a.quantity_sold}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">
                          {a.baseline_avg}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium">
                          {a.z_score > 0 ? `+${a.z_score}` : a.z_score}σ
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                          {a.isolation_score.toFixed(2)}
                        </td>
                        <td className="py-2.5 px-4 font-semibold">
                          {a.type === 'SPIKE' ? (
                            <span className="text-teal-700">▲ PROMO / DEMAND SPIKE</span>
                          ) : (
                            <span className="text-red-700">▼ STOCK-OUT / DEMAND DROP</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* =================================================================
            TAB 5: WHAT-IF SCENARIO SIMULATOR
           ================================================================= */}
        {activeTab === 'whatif' && (
          <div className="space-y-6">
            {/* Simulator Controls */}
            <div className="bg-white border border-slate-200 p-5 rounded-lg">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <div>
                  <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <Sliders className="w-4 h-4 text-teal-700" />
                    Interactive Supply-Chain What-If Simulator
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Stress-test supplier delays, service level targets, and demand surges — live
                    recalculation across all {filteredSkus.length} SKUs
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSimLeadTimeDelta(0);
                    setSimServiceLevel(serviceLevelPct);
                    setSimDemandChangePct(0);
                  }}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  Reset to Baseline (0Δ)
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="bg-slate-50 border border-slate-200 p-4 rounded-lg">
                  <div className="flex justify-between text-xs mb-2">
                    <label htmlFor="sim-lt-slider" className="font-semibold text-slate-800">
                      Supplier Lead Time Shift (Days)
                    </label>
                    <span className="font-mono tabular-nums font-bold text-teal-800">
                      {simLeadTimeDelta >= 0 ? `+${simLeadTimeDelta}` : simLeadTimeDelta} days
                    </span>
                  </div>
                  <input
                    id="sim-lt-slider"
                    type="range"
                    min={-5}
                    max={15}
                    step={1}
                    value={simLeadTimeDelta}
                    onChange={(e) => setSimLeadTimeDelta(Number(e.target.value))}
                    className="w-full accent-teal-700"
                  />
                  <div className="mt-1 flex justify-between text-[11px] text-slate-500 font-mono">
                    <span>-5d (Faster)</span>
                    <span>0d</span>
                    <span>+15d (Port Delay)</span>
                  </div>
                </div>

                <div className="bg-slate-50 border border-slate-200 p-4 rounded-lg">
                  <div className="flex justify-between text-xs mb-2">
                    <span className="font-semibold text-slate-800">
                      Simulated Target Service Level
                    </span>
                    <span className="font-mono tabular-nums font-bold text-teal-800">
                      {simServiceLevel}%
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 mt-1">
                    {[90, 95, 99].map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => setSimServiceLevel(lvl)}
                        className={`py-1.5 text-xs font-mono font-semibold rounded border transition-colors ${
                          simServiceLevel === lvl
                            ? 'bg-teal-700 text-white border-teal-700'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                        }`}
                      >
                        {lvl}%
                      </button>
                    ))}
                  </div>
                </div>

                <div className="bg-slate-50 border border-slate-200 p-4 rounded-lg">
                  <div className="flex justify-between text-xs mb-2">
                    <label htmlFor="sim-demand-slider" className="font-semibold text-slate-800">
                      Demand Surge / Contraction (+/- %)
                    </label>
                    <span className="font-mono tabular-nums font-bold text-teal-800">
                      {simDemandChangePct >= 0
                        ? `+${simDemandChangePct}%`
                        : `${simDemandChangePct}%`}
                    </span>
                  </div>
                  <input
                    id="sim-demand-slider"
                    type="range"
                    min={-50}
                    max={100}
                    step={5}
                    value={simDemandChangePct}
                    onChange={(e) => setSimDemandChangePct(Number(e.target.value))}
                    className="w-full accent-teal-700"
                  />
                  <div className="mt-1 flex justify-between text-[11px] text-slate-500 font-mono">
                    <span>-50% (Slump)</span>
                    <span>0%</span>
                    <span>+100% (Peak Surge)</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Simulated Delta KPIs */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="bg-white border border-slate-200 p-4 rounded-lg">
                <div className="text-xs text-slate-500">
                  Simulated &ldquo;REORDER NOW&rdquo; SKU Count
                </div>
                <div className="mt-1 flex items-baseline justify-between">
                  <span className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                    {whatIfOutput.summary.simulated_reorder_now_count} SKUs
                  </span>
                  <span
                    className={`text-xs font-mono tabular-nums font-semibold ${
                      whatIfOutput.summary.delta_reorder_now_count > 0
                        ? 'text-red-700'
                        : 'text-teal-700'
                    }`}
                  >
                    {whatIfOutput.summary.delta_reorder_now_count >= 0
                      ? `+${whatIfOutput.summary.delta_reorder_now_count}`
                      : whatIfOutput.summary.delta_reorder_now_count}{' '}
                    vs baseline ({whatIfOutput.summary.baseline_reorder_now_count})
                  </span>
                </div>
              </div>

              <div className="bg-white border border-slate-200 p-4 rounded-lg">
                <div className="text-xs text-slate-500">
                  Simulated Immediate PO Working Capital
                </div>
                <div className="mt-1 flex items-baseline justify-between">
                  <span className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                    ${whatIfOutput.summary.simulated_order_spend.toLocaleString()}
                  </span>
                  <span className="text-xs font-mono tabular-nums font-semibold text-slate-700">
                    {whatIfOutput.summary.delta_order_spend >= 0 ? '+' : ''}$
                    {whatIfOutput.summary.delta_order_spend.toLocaleString()} vs baseline
                  </span>
                </div>
              </div>

              <div className="bg-white border border-slate-200 p-4 rounded-lg">
                <div className="text-xs text-slate-500">
                  Aggregate Safety Stock Buffer Units
                </div>
                <div className="mt-1 flex items-baseline justify-between">
                  <span className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                    {whatIfOutput.summary.simulated_safety_stock_units.toLocaleString()} units
                  </span>
                  <span className="text-xs font-mono tabular-nums font-semibold text-slate-700">
                    {whatIfOutput.summary.delta_safety_stock_units >= 0 ? '+' : ''}
                    {whatIfOutput.summary.delta_safety_stock_units.toLocaleString()} units
                  </span>
                </div>
              </div>
            </div>

            {/* Simulated Comparison Table */}
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200">
                <h3 className="text-sm font-bold text-slate-900">
                  Baseline vs. Simulated Replenishment Decisions
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                      <th className="py-2.5 px-3">SKU</th>
                      <th className="py-2.5 px-3">Product Name</th>
                      <th className="py-2.5 px-3 text-right">Stock</th>
                      <th className="py-2.5 px-3 text-right">Base ROP</th>
                      <th className="py-2.5 px-3 text-right">Sim ROP</th>
                      <th className="py-2.5 px-3">Baseline Action</th>
                      <th className="py-2.5 px-3">Simulated Action</th>
                      <th className="py-2.5 px-3 text-right">Base Order Qty</th>
                      <th className="py-2.5 px-3 text-right">Sim Order Qty</th>
                      <th className="py-2.5 px-3 text-right">Sim PO Cost</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-xs">
                    {whatIfOutput.rows.map((r) => {
                      const actionChanged = r.action !== r.sim_action;
                      return (
                        <tr
                          key={r.sku}
                          className={actionChanged ? 'bg-amber-50/40' : 'hover:bg-slate-50'}
                        >
                          <td className="py-2.5 px-3 font-mono font-semibold text-slate-900">
                            {r.sku}
                          </td>
                          <td className="py-2.5 px-3 text-slate-800">{r.product_name}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {r.current_stock}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-500">
                            {r.reorder_point.toFixed(1)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {r.sim_reorder_point.toFixed(1)}
                          </td>
                          <td className="py-2.5 px-3">{renderActionLabel(r.action)}</td>
                          <td className="py-2.5 px-3">{renderActionLabel(r.sim_action)}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-500">
                            {r.suggested_order_qty}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900">
                            {r.sim_suggested_order_qty}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800">
                            ${r.sim_order_cost.toLocaleString()}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* =================================================================
            TAB 6: EXPORT & STREAMLIT REPOSITORY PACKAGE
           ================================================================= */}
        {activeTab === 'export' && (
          <ExportAndRepoView
            kpis={pipeline.kpis}
            skus={filteredSkus}
            explanationText={activeExplanation}
            modeBadge={modeBadge}
          />
        )}
      </main>

      {/* QUIET FOOTER */}
      <footer className="bg-white border-t border-slate-200 px-6 py-4 mt-8">
        <div className="max-w-[1380px] mx-auto flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
          <span>
            StockSense: Smart Inventory & Demand Forecaster for Small Businesses · Campus &
            Industries Hackathon
          </span>
          <span>
            Models: Moving Average · Holt-Winters · Seasonal Naive · Croston SBA · Z-Score Safety
            Stock & EOQ
          </span>
        </div>
      </footer>

      {/* DATA INGESTION & QUALITY REPORT MODAL */}
      <DataIngestionModal
        isOpen={isUploadModalOpen}
        onClose={() => setIsUploadModalOpen(false)}
        qualityReport={pipeline.qualityReport}
        onUploadSuccess={(newSales, newInv, newMap) => {
          setRawSales(newSales);
          if (newInv && newInv.length > 0) {
            setInventoryRows(newInv);
          }
          setColumnMapping(newMap);
          setSelectedCategory('All Categories');
          setSkuSearch('');
          setSelectedAbcXyzCell(null);
          setAiExplanation(null);
        }}
        onResetSampleData={handleLoadSampleData}
      />
    </div>
  );
}
