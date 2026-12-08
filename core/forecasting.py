"""
Per-SKU demand forecasting engine:
- Granularity: daily or weekly
- Horizons: 30, 60, or 90 days
- Models: Moving Average, Exponential Smoothing / Holt-Winters (statsmodels with pure-Python fallback),
  Seasonal Naive, and Croston's SBA method for sparse/intermittent demand.
- Holdout backtesting with MAPE, RMSE, and MAE + 95% confidence intervals.
"""
from __future__ import annotations

import math
from datetime import datetime, timedelta
from typing import Dict, List, Sequence, Tuple

try:
    from statsmodels.tsa.holtwinters import ExponentialSmoothing as _StatsmodelsHW  # type: ignore
    HAS_STATSMODELS = True
except Exception:
    HAS_STATSMODELS = False


def compute_metrics(actual: Sequence[float], predicted: Sequence[float]) -> Dict[str, float]:
    """Compute MAE, RMSE, and symmetric/safe MAPE (%) across holdout points."""
    n = min(len(actual), len(predicted))
    if n == 0:
        return {"mae": 0.0, "rmse": 0.0, "mape": 0.0}

    abs_errs: List[float] = []
    sq_errs: List[float] = []
    ape_vals: List[float] = []

    for a, p in zip(actual[:n], predicted[:n]):
        err = abs(a - p)
        abs_errs.append(err)
        sq_errs.append(err * err)
        denom = max(1.0, abs(a))
        ape_vals.append((err / denom) * 100.0)

    mae = sum(abs_errs) / n
    rmse = math.sqrt(sum(sq_errs) / n)
    mape = sum(ape_vals) / n
    return {
        "mae": round(mae, 3),
        "rmse": round(rmse, 3),
        "mape": round(mape, 2),
    }


def forecast_moving_average(series: Sequence[float], horizon: int, window: int = 14) -> List[float]:
    """Simple Moving Average forecast."""
    if not series:
        return [0.0] * horizon
    w = min(len(series), max(1, window))
    avg = max(0.0, sum(series[-w:]) / float(w))
    return [round(avg, 3)] * horizon


def forecast_seasonal_naive(series: Sequence[float], horizon: int, season_length: int = 7) -> List[float]:
    """Seasonal Naive baseline repeating the last observed seasonal cycle."""
    if not series:
        return [0.0] * horizon
    s_len = min(len(series), max(1, season_length))
    cycle = [max(0.0, float(v)) for v in series[-s_len:]]
    return [round(cycle[i % s_len], 3) for i in range(horizon)]


def forecast_croston(series: Sequence[float], horizon: int, alpha: float = 0.2) -> List[float]:
    """
    Croston's Syntetos-Boylan Approximation (SBA) for sparse / intermittent demand.
    Separately smooths non-zero demand size (z) and inter-demand interval (p).
    Falls back to moving average if fewer than 2 non-zero observations exist.
    """
    if not series:
        return [0.0] * horizon

    non_zero_indices = [i for i, val in enumerate(series) if val > 0]
    if len(non_zero_indices) == 0:
        return [0.0] * horizon
    if len(non_zero_indices) < 2:
        return forecast_moving_average(series, horizon, window=min(14, len(series)))

    z_hat = float(series[non_zero_indices[0]])
    p_hat = float(max(1, non_zero_indices[0] + 1))
    last_idx = non_zero_indices[0]

    for idx in non_zero_indices[1:]:
        interval = float(idx - last_idx)
        demand = float(series[idx])
        z_hat = alpha * demand + (1.0 - alpha) * z_hat
        p_hat = alpha * interval + (1.0 - alpha) * p_hat
        last_idx = idx

    # SBA bias correction factor (1 - alpha / 2)
    sba_factor = 1.0 - (alpha / 2.0)
    rate = max(0.0, sba_factor * (z_hat / max(1.0, p_hat)))
    return [round(rate, 3)] * horizon


def forecast_holt_winters(
    series: Sequence[float],
    horizon: int,
    season_length: int = 7,
    alpha: float = 0.25,
    beta: float = 0.05,
    gamma: float = 0.20,
) -> List[float]:
    """
    Additive Holt-Winters Exponential Smoothing.
    Uses statsmodels ExponentialSmoothing when available and series is sufficient,
    or falls back to pure-Python additive Holt-Winters smoothing.
    """
    if not series:
        return [0.0] * horizon
    n = len(series)
    if n < 4:
        return forecast_moving_average(series, horizon, window=n)

    if HAS_STATSMODELS and n >= season_length * 2 and sum(1 for x in series if x > 0) >= season_length:
        try:
            model = _StatsmodelsHW(
                list(series),
                trend="add",
                seasonal="add",
                seasonal_periods=season_length,
                initialization_method="estimated",
            )
            fit = model.fit(optimized=True)
            preds = fit.forecast(horizon)
            return [round(max(0.0, float(v)), 3) for v in preds]
        except Exception:
            pass

    # Pure-Python additive Holt-Winters fallback
    if n < season_length * 2:
        # Double exponential smoothing (Holt linear)
        level = float(series[0])
        trend = float(series[-1] - series[0]) / float(max(1, n - 1))
        for val in series[1:]:
            prev_level = level
            level = alpha * float(val) + (1.0 - alpha) * (level + trend)
            trend = beta * (level - prev_level) + (1.0 - beta) * trend
        # Dampen trend over long horizons
        out: List[float] = []
        phi = 0.96
        phi_sum = 0.0
        for h in range(1, horizon + 1):
            phi_sum += phi ** h
            out.append(round(max(0.0, level + phi_sum * trend), 3))
        return out

    # Full seasonal additive initialization
    first_season_avg = sum(series[:season_length]) / float(season_length)
    second_season_avg = sum(series[season_length : 2 * season_length]) / float(season_length)
    level = first_season_avg
    trend = (second_season_avg - first_season_avg) / float(season_length)
    seasonals = [float(series[i]) - first_season_avg for i in range(season_length)]

    for i, val in enumerate(series):
        s_idx = i % season_length
        prev_level = level
        s_val = seasonals[s_idx]
        level = alpha * (float(val) - s_val) + (1.0 - alpha) * (prev_level + trend)
        trend = beta * (level - prev_level) + (1.0 - beta) * trend
        seasonals[s_idx] = gamma * (float(val) - level) + (1.0 - gamma) * s_val

    out = []
    phi = 0.96
    phi_sum = 0.0
    for h in range(1, horizon + 1):
        phi_sum += phi ** h
        s_idx = (n + h - 1) % season_length
        pred = max(0.0, level + phi_sum * trend + seasonals[s_idx])
        out.append(round(pred, 3))
    return out


def aggregate_series(
    dates: Sequence[str],
    quantities: Sequence[float],
    granularity: str = "daily",
) -> Tuple[List[str], List[float]]:
    """Aggregate a daily series into daily or weekly buckets."""
    if granularity.lower() != "weekly" or not dates:
        return list(dates), [float(q) for q in quantities]

    weekly_dates: List[str] = []
    weekly_qtys: List[float] = []
    bucket_sum = 0.0
    bucket_start = dates[0]
    for idx, (d, q) in enumerate(zip(dates, quantities)):
        if idx % 7 == 0:
            if idx > 0:
                weekly_dates.append(bucket_start)
                weekly_qtys.append(round(bucket_sum, 3))
            bucket_start = d
            bucket_sum = float(q)
        else:
            bucket_sum += float(q)
    weekly_dates.append(bucket_start)
    weekly_qtys.append(round(bucket_sum, 3))
    return weekly_dates, weekly_qtys


def forecast_sku(
    dates: Sequence[str],
    quantities: Sequence[float],
    horizon_days: int = 30,
    granularity: str = "daily",
    metric_preference: str = "rmse",
) -> Dict[str, object]:
    """
    Backtest all candidate models on a holdout window, select the best model,
    and generate future forecast with 95% confidence intervals.
    Automatically detects intermittent demand (zero ratio >= 30%) and includes Croston's SBA.
    """
    agg_dates, series = aggregate_series(dates, quantities, granularity=granularity)
    step_days = 7 if granularity.lower() == "weekly" else 1
    horizon_steps = max(1, int(math.ceil(horizon_days / float(step_days))))
    season_len = 4 if granularity.lower() == "weekly" else 7
    ma_window = 4 if granularity.lower() == "weekly" else 14

    n = len(series)
    if n == 0:
        return {
            "selected_model": "Moving Average",
            "is_intermittent": False,
            "zero_ratio": 1.0,
            "model_comparison": [],
            "forecast_dates": [],
            "forecast": [],
            "ci_lower": [],
            "ci_upper": [],
        }

    zero_count = sum(1 for v in series if v <= 0.0)
    zero_ratio = zero_count / float(n)
    is_intermittent = zero_ratio >= 0.30

    # Holdout split (up to 14 steps or 20% of history)
    if n < 6:
        # Very short history graceful fallback
        preds = forecast_moving_average(series, horizon_steps, window=n)
        last_dt = datetime.strptime(agg_dates[-1], "%Y-%m-%d")
        f_dates = [
            (last_dt + timedelta(days=step_days * (i + 1))).strftime("%Y-%m-%d")
            for i in range(horizon_steps)
        ]
        return {
            "selected_model": "Moving Average (Short-History Fallback)",
            "is_intermittent": is_intermittent,
            "zero_ratio": round(zero_ratio, 3),
            "model_comparison": [
                {"model": "Moving Average", "mae": 0.0, "rmse": 0.0, "mape": 0.0, "selected": True}
            ],
            "forecast_dates": f_dates,
            "forecast": preds,
            "ci_lower": [max(0.0, round(p * 0.7, 2)) for p in preds],
            "ci_upper": [round(p * 1.3, 2) for p in preds],
        }

    holdout = min(14 if step_days == 1 else 4, max(2, n // 5))
    train = series[:-holdout]
    test = series[-holdout:]

    candidates: Dict[str, List[float]] = {
        "Moving Average": forecast_moving_average(train, holdout, window=ma_window),
        "Holt-Winters": forecast_holt_winters(train, holdout, season_length=season_len),
        "Seasonal Naive": forecast_seasonal_naive(train, holdout, season_length=season_len),
        "Croston SBA": forecast_croston(train, holdout),
    }

    comparison: List[Dict[str, object]] = []
    for name, pred in candidates.items():
        m = compute_metrics(test, pred)
        comparison.append({
            "model": name,
            "mae": m["mae"],
            "rmse": m["rmse"],
            "mape": m["mape"],
            "selected": False,
        })

    # Choose best model (for intermittent demand with high zeroes, prioritize Croston SBA or lowest RMSE/MAE)
    key_metric = metric_preference.lower() if metric_preference.lower() in ("mae", "rmse", "mape") else "rmse"
    comparison.sort(key=lambda x: float(x[key_metric]))
    best_model_name = str(comparison[0]["model"])
    if is_intermittent and zero_ratio >= 0.55:
        # Ensure Croston SBA or Moving Average handles sparse zero-heavy streams safely
        croston_row = next((c for c in comparison if c["model"] == "Croston SBA"), None)
        if croston_row and float(croston_row["rmse"]) <= float(comparison[0]["rmse"]) * 1.12:
            best_model_name = "Croston SBA"

    for c in comparison:
        c["selected"] = (c["model"] == best_model_name)

    # Fit winner on full series
    if best_model_name == "Holt-Winters":
        final_forecast = forecast_holt_winters(series, horizon_steps, season_length=season_len)
    elif best_model_name == "Seasonal Naive":
        final_forecast = forecast_seasonal_naive(series, horizon_steps, season_length=season_len)
    elif best_model_name == "Croston SBA":
        final_forecast = forecast_croston(series, horizon_steps)
    else:
        final_forecast = forecast_moving_average(series, horizon_steps, window=ma_window)

    # Compute 95% confidence interval using holdout RMSE
    winner_row = next(c for c in comparison if c["selected"])
    residual_std = max(0.5, float(winner_row["rmse"]))

    ci_lower: List[float] = []
    ci_upper: List[float] = []
    for i, val in enumerate(final_forecast):
        # Widening uncertainty cone slowly over horizon
        spread = 1.96 * residual_std * math.sqrt(1.0 + 0.04 * i)
        ci_lower.append(round(max(0.0, val - spread), 2))
        ci_upper.append(round(val + spread, 2))

    last_dt = datetime.strptime(agg_dates[-1], "%Y-%m-%d")
    forecast_dates = [
        (last_dt + timedelta(days=step_days * (i + 1))).strftime("%Y-%m-%d")
        for i in range(horizon_steps)
    ]

    return {
        "selected_model": best_model_name,
        "is_intermittent": is_intermittent,
        "zero_ratio": round(zero_ratio, 3),
        "model_comparison": comparison,
        "forecast_dates": forecast_dates,
        "forecast": final_forecast,
        "ci_lower": ci_lower,
        "ci_upper": ci_upper,
    }


def compute_forecast_trend_alert(
    sku: str,
    product_name: str,
    category: str,
    abc_xyz_class: str,
    action: str,
    ma_90d_daily: float,
    forecast_30d_daily: float,
    selected_model: str,
    threshold_pct: float = 15.0,
) -> Dict[str, object] | None:
    """
    Compare 30-day forecast daily demand against trailing 90-day moving average daily demand.
    Returns an alert dictionary when |deviation_pct| >= threshold_pct, or None otherwise.
    """
    deviation_pct = 0.0
    if ma_90d_daily > 0.01:
        deviation_pct = round(((forecast_30d_daily - ma_90d_daily) / ma_90d_daily) * 100.0, 1)
    elif forecast_30d_daily > 0.01:
        deviation_pct = 100.0

    if abs(deviation_pct) < threshold_pct:
        return None

    direction = "SURGE" if deviation_pct >= 0 else "DROP"
    severity = "CRITICAL" if abs(deviation_pct) >= 30.0 else "WARNING"
    recommended_response = (
        f"30d forecast exceeds 90d MA by +{deviation_pct:.1f}% — review safety stock & expedite PO"
        if direction == "SURGE"
        else f"30d forecast trails 90d MA by {deviation_pct:.1f}% — throttle replenishment to avoid overstock"
    )

    return {
        "sku": sku,
        "product_name": product_name,
        "category": category,
        "abc_xyz_class": abc_xyz_class,
        "ma_90d_daily": round(ma_90d_daily, 2),
        "forecast_30d_daily": round(forecast_30d_daily, 2),
        "deviation_pct": deviation_pct,
        "direction": direction,
        "severity": severity,
        "selected_model": selected_model,
        "action": action,
        "recommended_response": recommended_response,
    }

