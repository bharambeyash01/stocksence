import React, { useState } from 'react';
import { SkuForecastResult } from '../core/engine';

interface ForecastChartProps {
  forecastResult: SkuForecastResult;
  productName: string;
  unitPrice: number;
}

export const ForecastChart: React.FC<ForecastChartProps> = ({
  forecastResult,
  productName,
  unitPrice,
}) => {
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const histLen = forecastResult.historicalDates.length;
  const fcLen = forecastResult.forecastDates.length;
  const totalPoints = histLen + fcLen;

  const allValues = [
    ...forecastResult.historicalQuantities,
    ...forecastResult.ciUpper,
    ...forecastResult.forecast,
  ];
  const maxVal = Math.max(10, ...allValues) * 1.12;

  const width = 920;
  const height = 320;
  const padLeft = 52;
  const padRight = 24;
  const padTop = 24;
  const padBottom = 38;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const xForIdx = (idx: number) => {
    if (totalPoints <= 1) return padLeft;
    return padLeft + (idx / (totalPoints - 1)) * plotW;
  };

  const yForVal = (val: number) => {
    const clamped = Math.max(0, Math.min(maxVal, val));
    return padTop + plotH - (clamped / maxVal) * plotH;
  };

  const histPoints = forecastResult.historicalQuantities
    .map((v, i) => `${xForIdx(i).toFixed(1)},${yForVal(v).toFixed(1)}`)
    .join(' ');

  const fcStartIdx = Math.max(0, histLen - 1);
  const fcJoinX = histLen > 0 ? xForIdx(histLen - 1) : padLeft;
  const fcJoinY =
    histLen > 0
      ? yForVal(forecastResult.historicalQuantities[histLen - 1])
      : yForVal(forecastResult.forecast[0] ?? 0);

  const fcLinePoints = [
    `${fcJoinX.toFixed(1)},${fcJoinY.toFixed(1)}`,
    ...forecastResult.forecast.map(
      (v, i) => `${xForIdx(histLen + i).toFixed(1)},${yForVal(v).toFixed(1)}`
    ),
  ].join(' ');

  // 95% confidence interval polygon
  const upperCoords = forecastResult.ciUpper.map(
    (v, i) => `${xForIdx(histLen + i).toFixed(1)},${yForVal(v).toFixed(1)}`
  );
  const lowerCoordsReversed = [...forecastResult.ciLower]
    .reverse()
    .map((v, revIdx) => {
      const origIdx = fcLen - 1 - revIdx;
      return `${xForIdx(histLen + origIdx).toFixed(1)},${yForVal(v).toFixed(1)}`;
    });
  const ciPolygonPoints = [...upperCoords, ...lowerCoordsReversed].join(' ');

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(maxVal * t));

  const totalForecastUnits = forecastResult.forecast.reduce((a, b) => a + b, 0);
  const projectedPeriodRevenue = totalForecastUnits * unitPrice;

  const allDates = [...forecastResult.historicalDates, ...forecastResult.forecastDates];
  const xTickIndices = [
    0,
    Math.floor(histLen / 2),
    Math.max(0, histLen - 1),
    Math.min(totalPoints - 1, histLen + Math.floor(fcLen / 2)),
    Math.max(0, totalPoints - 1),
  ].filter((v, idx, arr) => arr.indexOf(v) === idx && allDates[v]);

  return (
    <div className="space-y-6">
      {/* Top Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 border border-slate-200 bg-white p-4 rounded-lg">
        <div>
          <div className="text-xs text-slate-500">Selected Winner Model</div>
          <div className="mt-1 text-base font-semibold text-slate-900">
            {forecastResult.selectedModel}
          </div>
          <div className="mt-0.5 text-xs text-slate-500">
            {forecastResult.isIntermittent
              ? `Intermittent stream (${(forecastResult.zeroRatio * 100).toFixed(0)}% zero days)`
              : `Continuous stream (${(forecastResult.zeroRatio * 100).toFixed(0)}% zero days)`}
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500">
            Projected {forecastResult.horizonDays}-Day Demand
          </div>
          <div className="mt-1 text-base font-semibold font-mono tabular-nums text-slate-900">
            {Math.round(totalForecastUnits).toLocaleString()} units
          </div>
          <div className="mt-0.5 text-xs text-slate-500">
            Granularity: {forecastResult.granularity}
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500">
            Projected {forecastResult.horizonDays}-Day Revenue
          </div>
          <div className="mt-1 text-base font-semibold font-mono tabular-nums text-teal-700">
            ${projectedPeriodRevenue.toLocaleString(undefined, { maximumFractionDigits: 0 })}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
            Unit Price: ${unitPrice.toFixed(2)}
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500">95% Confidence Band Range</div>
          <div className="mt-1 text-base font-semibold font-mono tabular-nums text-slate-900">
            {Math.round(forecastResult.ciLower.reduce((a, b) => a + b, 0)).toLocaleString()} –{' '}
            {Math.round(forecastResult.ciUpper.reduce((a, b) => a + b, 0)).toLocaleString()} units
          </div>
          <div className="mt-0.5 text-xs text-slate-500">Calibrated on holdout RMSE</div>
        </div>
      </div>

      {/* Interactive SVG Chart */}
      <div className="border border-slate-200 bg-white p-5 rounded-lg">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              {forecastResult.sku} · {productName} — Demand Forecast & 95% Confidence Interval
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Trailing historical sales vs. {forecastResult.horizonDays}-day out-of-sample forecast
              using {forecastResult.selectedModel}
            </p>
          </div>
          <div className="flex items-center gap-5 text-xs text-slate-600">
            <span className="flex items-center gap-1.5">
              <span className="inline-block w-3 h-0.5 bg-slate-800" />
              Historical Demand
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block w-3 h-0.5 bg-teal-600" />
              Point Forecast
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block w-3 h-2.5 bg-teal-500/20 border border-teal-500/40" />
              95% Confidence Interval
            </span>
          </div>
        </div>

        <div className="relative w-full overflow-x-auto">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full h-auto select-none"
            role="img"
            aria-label={`Demand forecast chart for ${forecastResult.sku}`}
            onMouseLeave={() => setHoverIndex(null)}
          >
            {/* Horizontal grid lines */}
            {yTicks.map((tick, idx) => {
              const y = yForVal(tick);
              return (
                <g key={idx}>
                  <line
                    x1={padLeft}
                    y1={y}
                    x2={width - padRight}
                    y2={y}
                    stroke="#E2E8F0"
                    strokeDasharray={idx === 0 ? undefined : '3 3'}
                  />
                  <text
                    x={padLeft - 8}
                    y={y + 4}
                    textAnchor="end"
                    className="fill-slate-500 text-[11px] font-mono"
                  >
                    {tick}
                  </text>
                </g>
              );
            })}

            {/* Forecast Cutoff Vertical Divider */}
            {histLen > 0 && (
              <g>
                <line
                  x1={xForIdx(fcStartIdx)}
                  y1={padTop}
                  x2={xForIdx(fcStartIdx)}
                  y2={padTop + plotH}
                  stroke="#94A3B8"
                  strokeDasharray="4 4"
                />
                <text
                  x={xForIdx(fcStartIdx) + 6}
                  y={padTop + 12}
                  className="fill-teal-700 text-[10px] font-medium"
                >
                  Forecast Horizon Start →
                </text>
              </g>
            )}

            {/* 95% Confidence Interval Polygon */}
            {fcLen > 0 && (
              <polygon points={ciPolygonPoints} fill="rgba(13, 148, 136, 0.18)" stroke="none" />
            )}

            {/* Historical Demand Line */}
            {histLen > 1 && (
              <polyline
                fill="none"
                stroke="#0F172A"
                strokeWidth="1.8"
                points={histPoints}
              />
            )}

            {/* Forecast Line */}
            {fcLen > 0 && (
              <polyline
                fill="none"
                stroke="#0D9488"
                strokeWidth="2.4"
                points={fcLinePoints}
              />
            )}

            {/* X-axis Date Labels */}
            {xTickIndices.map((ptIdx) => (
              <text
                key={ptIdx}
                x={xForIdx(ptIdx)}
                y={height - 10}
                textAnchor="middle"
                className="fill-slate-500 text-[11px] font-mono"
              >
                {allDates[ptIdx]}
              </text>
            ))}

            {/* Hover vertical guide */}
            {hoverIndex !== null && allDates[hoverIndex] && (
              <line
                x1={xForIdx(hoverIndex)}
                y1={padTop}
                x2={xForIdx(hoverIndex)}
                y2={padTop + plotH}
                stroke="#0D9488"
                strokeWidth="1"
              />
            )}

            {/* Invisible interactive slice bars for smooth hover inspection */}
            {allDates.map((_, idx) => {
              const sliceW = plotW / Math.max(1, totalPoints);
              return (
                <rect
                  key={idx}
                  x={xForIdx(idx) - sliceW / 2}
                  y={padTop}
                  width={Math.max(2, sliceW)}
                  height={plotH}
                  fill="transparent"
                  onMouseEnter={() => setHoverIndex(idx)}
                />
              );
            })}
          </svg>

          {hoverIndex !== null && allDates[hoverIndex] && (
            <div className="mt-2 flex items-center justify-between text-xs bg-slate-50 border border-slate-200 px-3 py-2 rounded font-mono tabular-nums">
              <span>
                Date: <strong>{allDates[hoverIndex]}</strong>
              </span>
              {hoverIndex < histLen ? (
                <span>
                  Historical Actual:{' '}
                  <strong>{forecastResult.historicalQuantities[hoverIndex]} units</strong>
                </span>
              ) : (
                <span>
                  Forecast:{' '}
                  <strong className="text-teal-700">
                    {forecastResult.forecast[hoverIndex - histLen]} units
                  </strong>{' '}
                  (95% CI: {forecastResult.ciLower[hoverIndex - histLen]} –{' '}
                  {forecastResult.ciUpper[hoverIndex - histLen]} units)
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Holdout Backtest Comparison Table */}
      <div className="border border-slate-200 bg-white rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Holdout Backtest Model Comparison
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Out-of-sample evaluation across Moving Average, Holt-Winters Exponential Smoothing,
              Seasonal Naive, and Croston SBA
            </p>
          </div>
          <span className="text-xs text-slate-500">
            Selection Rule: Lowest Holdout RMSE (Croston SBA prioritized when zero-demand ratio ≥ 55%)
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                <th className="py-2.5 px-4">Forecasting Model</th>
                <th className="py-2.5 px-4 text-right">RMSE (Units)</th>
                <th className="py-2.5 px-4 text-right">MAE (Units)</th>
                <th className="py-2.5 px-4 text-right">MAPE (%)</th>
                <th className="py-2.5 px-4">Backtest Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {forecastResult.modelComparison.map((row) => (
                <tr
                  key={row.model}
                  className={row.selected ? 'bg-teal-50/50 font-medium' : 'hover:bg-slate-50'}
                >
                  <td className="py-2.5 px-4 text-slate-900">{row.model}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800">
                    {row.rmse.toFixed(3)}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800">
                    {row.mae.toFixed(3)}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800">
                    {row.mape.toFixed(2)}%
                  </td>
                  <td className="py-2.5 px-4 text-xs">
                    {row.selected ? (
                      <span className="font-semibold text-teal-800">
                        Selected Winner (Best Fit)
                      </span>
                    ) : (
                      <span className="text-slate-500">Evaluated Candidate</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
