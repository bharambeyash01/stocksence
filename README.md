# StockSense: Smart Inventory & Demand Forecaster for Small Businesses

**Hackathon Theme:** Campus & Industries: Building Smarter Ecosystems  
**Chosen Vertical:** `INDUSTRIES / BUSINESS`

---

## 1. Identified Problem
Small retailers, campus suppliers, and light manufacturers routinely suffer from two twin cash-flow killers because they make replenishment decisions by gut feeling or static spreadsheets:
1. **Over-stocking (Dead Stock):** Working capital gets trapped in slow-moving or obsolete SKUs, inflating holding costs and warehouse congestion.
2. **Under-stocking (Stock-Outs):** Fast-moving SKUs run out before supplier lead times expire, causing lost sales, rush-shipping fees, and production delays.

Enterprise ERP systems are prohibitively expensive and require dedicated data science teams. Small businesses need a zero-key, self-contained decision engine that turns raw sales and stock CSVs into **calibrated demand forecasts** and **clear daily purchase orders**.

---

## 2. Proposed Solution
**StockSense** is an end-to-end inventory intelligence and demand forecasting application that works 100% out-of-the-box with **no API key required** (and includes a 30-SKU, 18-month realistic synthetic dataset for instant judge evaluation in under 2 minutes):
- **Automated Data Ingestion & Quality Sanitization:** Auto-detects column synonyms, enforces a strict 10 MB upload cap, deduplicates `(date, sku)` collisions, clamps negative typos, imputes missing fields, and caps extreme spikes via Tukey IQR fencing.
- **Per-SKU Multi-Model Demand Forecasting:** Evaluates **Moving Average**, **Additive Holt-Winters Exponential Smoothing**, **Seasonal Naive**, and **Croston's SBA Method** (for intermittent/sparse demand) on an out-of-sample holdout window, selects the winning model per SKU by `RMSE` / `MAE` / `MAPE`, and plots 30/60/90-day forecasts with **95% confidence intervals**.
- **Inventory Decision Engine:** Computes average daily demand ($\bar{d}$), demand standard deviation ($\sigma_d$), Z-score **Safety Stock** ($90\% / 95\% / 99\%$ service levels), **Reorder Point (ROP)**, **Economic Order Quantity (EOQ)**, days of stock remaining, and categorizes each SKU into `REORDER NOW`, `REORDER SOON`, `HEALTHY`, or `OVERSTOCKED`.
- **ABC-XYZ Classification Matrix:** Cross-classifies Pareto annual revenue contribution (`A/B/C`) against demand Coefficient of Variation (`X/Y/Z`).
- **Dead-Stock & Sales Anomaly Detection:** Quantifies working capital locked in items with no sales in $N$ days, predicts exact stock-out dates, and flags historical sales spikes/drops using Z-Score, IQR, and Isolation Forest / isolation scoring.
- **Live What-If Simulator & One-Click Export:** Interactive sliders for supplier lead-time shifts, service level targets, and demand surges ($+/-\%$), plus CSV/Excel reorder plan downloads and a 1-page Executive Markdown/PDF summary report.

---

## 3. Approach & Mathematical Logic

### 3.1 Safety Stock ($SS$)
Accounts for demand volatility during supplier replenishment lead time:
$$\text{Safety Stock (SS)} = Z_{\alpha} \times \sigma_d \times \sqrt{L}$$
- $Z_{\alpha}$: Standard normal score for target service level $\alpha$ ($90\% \rightarrow 1.2816$, $95\% \rightarrow 1.6449$, $99\% \rightarrow 2.3263$)
- $\sigma_d$: Sample standard deviation of daily demand
- $L$: Supplier lead time in days (`lead_time_days`)

### 3.2 Reorder Point ($\text{ROP}$)
The stock threshold that triggers a replenishment order:
$$\text{ROP} = (\bar{d} \times L) + \text{SS}$$
- $\bar{d}$: Average daily demand over trailing window

### 3.3 Economic Order Quantity ($\text{EOQ}$)
Minimizes the sum of fixed ordering costs and annual holding costs:
$$\text{EOQ} = \sqrt{\frac{2 \times D \times S}{H}}, \quad H = C_u \times h\%$$
- $D$: Annualized demand ($365 \times \bar{d}$)
- $S$: Fixed ordering cost per purchase order (default $\$45$)
- $C_u$: Unit purchase cost (`unit_cost`)
- $h\%$: Annual holding cost rate as a fraction of unit cost (default $22\%$)

### 3.4 Per-SKU Forecasting & Intermittent Demand (Croston's SBA)
For every SKU, history is split into a training window and a holdout test window ($H_{\text{test}} = \min(14, \lfloor N/5 \rfloor)$):
1. **Moving Average (MA):** $\hat{y}_{T+h} = \frac{1}{W}\sum_{t=T-W+1}^{T} y_t$
2. **Holt-Winters Additive Exponential Smoothing:** Smooths level $\ell_t$, dampened trend $b_t$, and seasonal cycle $s_{t-m}$.
3. **Seasonal Naive:** Repeats the last observed seasonal cycle $\hat{y}_{T+h} = y_{T + ((h-1)\bmod m) - m + 1}$.
4. **Croston's Syntetos-Boylan Approximation (SBA):** Triggered for sparse/intermittent demand ($\text{zero\_ratio} \ge 0.30$). Separately smooths non-zero demand size $z_t$ and inter-arrival interval $p_t$ with bias-correction factor $(1 - \alpha/2)$:
   $$\hat{y}_{T+h} = \left(1 - \frac{\alpha}{2}\right) \frac{\hat{z}_T}{\hat{p}_T}$$

### 3.5 Action Classifier Rules
- **`OVERSTOCKED`**: No sale in $\ge N_{\text{dead}}$ days (default $60$) with positive stock, OR $\text{Stock} > 2.2 \times \text{ROP}$ and days of stock $> \max(75, 4.5 \times L)$. Suggested order quantity = `0`.
- **`REORDER NOW`**: $\bar{d} > 0$ and $\text{Current Stock} \le \text{ROP}$. Suggested order quantity = $\lceil \max(\text{EOQ}, (\text{ROP} - \text{Stock}) + \text{SS}) \rceil$.
- **`REORDER SOON`**: $\text{ROP} < \text{Current Stock} \le 1.25 \times \text{ROP}$ or $\text{Days of Stock} \le L + 5$. Suggested order quantity = $\lceil \max(\text{EOQ}, 1.25 \times \text{ROP} - \text{Stock}) \rceil$.
- **`HEALTHY`**: Balanced inventory coverage above buffer threshold.

### 3.6 ABC-XYZ Classification
- **ABC (Annual Revenue Pareto):**
  - `A`: Top $80\%$ cumulative annual revenue
  - `B`: $80\% - 95\%$ cumulative annual revenue
  - `C`: Bottom $5\%$ annual revenue
- **XYZ (Coefficient of Variation $CV = \sigma_d / \bar{d}$):**
  - `X`: $CV \le 0.50$ (steady, predictable demand)
  - `Y`: $0.50 < CV \le 1.00$ (moderately variable/seasonal demand)
  - `Z`: $CV > 1.00$ (erratic or intermittent demand)

---

## 4. Architecture Diagram (Mermaid)

```mermaid
flowchart LR
    subgraph Input["1. Data Ingestion"]
        A1["Sales CSV / Excel"] --> B1["core/ingest.py\nSchema Auto-Mapper & 10MB Guard"]
        A2["Inventory CSV (Optional)"] --> B1
        A3["scripts/generate_sample_data.py\n30 SKUs, 18 Months (<1MB)"] --> B1
    end

    subgraph Clean["2. Quality Engine"]
        B1 --> C1["core/quality.py\nDeduplication, Negative Clamping & IQR Outlier Capping"]
    end

    subgraph Analytics["3. Forecasting & Decision Core"]
        C1 --> D1["core/forecasting.py\nMA, Holt-Winters, Seasonal Naive, Croston SBA + Holdout Backtest"]
        C1 --> D2["core/inventory.py\nZ-Score Safety Stock, ROP, EOQ & Action Classifier"]
        D2 --> D3["core/classification.py\nABC-XYZ 9-Cell Matrix"]
        C1 --> D4["core/anomaly.py\nDead-Stock Valuation & Z-Score/IQR/IForest Anomalies"]
        D2 --> D5["core/simulator.py\nLive What-If Sensitivity Engine"]
    end

    subgraph Output["4. Presentation & Exports"]
        D1 & D2 & D3 & D4 & D5 --> E1["app.py (Streamlit) / Web Dashboard\n6 Tabs: Overview, Forecast, Reorder Plan, Risks, What-If, Export"]
        D2 --> E2["core/explain.py\nOptional LLM AI Mode / Offline Template Briefing"]
        D2 --> E3["core/report.py\nReorder Plan CSV & 1-Page Executive Markdown/PDF Report"]
    end
```

---

## 5. Tech Stack & Repository Structure

- **Python / Streamlit Stack:** Python 3.11+, `streamlit`, `pandas`, `numpy`, `statsmodels` (Holt-Winters), `scikit-learn` (Isolation Forest), `plotly`, `openpyxl`, `pytest`.
- **Interactive Web Mirror (Port 3000):** React 19, TypeScript, Tailwind CSS, Express, `@google/genai` (optional server-side AI explanation route), Node built-in test runner (`node:test`).

```text
.
├── app.py                         # Main Streamlit application entry point (6 tabs)
├── core/
│   ├── __init__.py
│   ├── ingest.py                  # Auto column mapping, schema validation & 10 MB cap
│   ├── quality.py                 # Missing value imputation, deduplication, IQR outlier cap
│   ├── forecasting.py             # MA, Holt-Winters, Seasonal Naive, Croston SBA & backtesting
│   ├── inventory.py               # Safety stock, ROP, EOQ & action classifier
│   ├── classification.py          # ABC-XYZ revenue vs. CV matrix classifier
│   ├── anomaly.py                 # Dead-stock capital risk & sales anomaly detector
│   ├── simulator.py               # Live What-If lead-time/service-level/demand simulator
│   ├── report.py                  # CSV reorder plan & 1-page Markdown report builder
│   └── explain.py                 # AI Mode (env key) vs. Offline Mode template generator
├── data/
│   └── samples/
│       ├── sales_sample.csv       # 30 SKUs, 18 months daily synthetic sales (<900 KB)
│       └── inventory_sample.csv   # 30 SKUs stock, lead time, cost & supplier snapshot
├── scripts/
│   └── generate_sample_data.py    # Deterministic synthetic dataset generator
├── tests/
│   └── test_stocksense.py         # 18 unit tests (pytest & unittest compatible)
├── .streamlit/
│   └── config.toml                # Theme & 10 MB server upload limit config
├── requirements.txt               # Pinned lightweight Python dependencies
├── .env.example                   # Optional GEMINI_API_KEY / OPENAI_API_KEY template
└── README.md
```

---

## 6. Data Format Specification

### 6.1 Sales CSV (Required)
Auto-mapped columns (`date`, `sku`, `product_name`, `quantity_sold`, `unit_price`, optional `category`):

```csv
date,sku,product_name,quantity_sold,unit_price,category
2026-11-01,SKU-101,M8 Hex Bolt 100ct,16,18.50,Fasteners
2026-11-02,SKU-101,M8 Hex Bolt 100ct,14,18.50,Fasteners
2026-11-01,SKU-104,Flange Locknut M10,0,42.00,Fasteners
```

### 6.2 Inventory / Stock CSV (Optional)
Auto-mapped columns (`sku`, `current_stock`, `lead_time_days`, `unit_cost`, optional `supplier`):

```csv
sku,current_stock,lead_time_days,unit_cost,supplier
SKU-101,42,7,9.20,Bharat Metals
SKU-104,18,14,25.00,AeroFast Corp
```

---

## 7. Setup, Run & Testing Instructions

### Local Streamlit Setup
```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt

# Generate fresh sample CSVs (< 1 MB total)
python3 scripts/generate_sample_data.py

# Run unit tests (19 tests)
pytest -v
# Or using standard library unittest:
python3 -m unittest discover -s tests -v

# Launch Streamlit app
streamlit run app.py
```

### Interactive Web App & Node Unit Tests (Cloud Run / Node.js Production)
```bash
npm install
npx --yes tsx --test src/core/stocksense.test.ts
npm run build
npm start
```

---

## 8. Deployment Steps & Git Workflow

### Git Commands (Single Branch `main`)
```bash
git init -b main
git add .
git commit -m "feat: production-ready StockSense inventory forecaster and decision engine"
git branch -M main
git remote add origin https://github.com/<your-username>/stocksense-inventory-forecaster.git
git push -u origin main
```

### Option A: AI Studio / Google Cloud Run (One-Click Web Deployment)
1. Click **Deploy** directly in the top bar (or deploy container with `npm run build && npm start` on port `3000` / `$PORT`).
2. Health check endpoint is available at `/api/health`.
3. If `GEMINI_API_KEY` is configured in environment secrets, StockSense automatically enables **AI mode**; otherwise it runs 100% end-to-end in **Offline mode**.

### Option B: Streamlit Community Cloud
1. Push the repository to a **public GitHub repo** on the single `main` branch.
2. Visit [share.streamlit.io](https://share.streamlit.io) and click **Create app**.
3. Select your repository, branch `main`, and main file path `app.py`.
4. *(Optional)* Under **Advanced settings → Secrets**, add `GEMINI_API_KEY="your_key"` to enable AI Mode (otherwise Offline Mode works automatically).
5. Click **Deploy**.

### Option C: Render / Hugging Face Spaces (Backup)
- **Render Web Service (Streamlit):** Connect GitHub repo → Build Command: `pip install -r requirements.txt` → Start Command: `streamlit run app.py --server.port $PORT --server.address 0.0.0.0`.
- **Render Web Service (Node/React):** Build Command: `npm install && npm run build` → Start Command: `npm start`.
- **Hugging Face Spaces:** Create new Space → Choose **Streamlit** SDK → Push repo to Space git remote.

### Pre-Submission Checklist
- [x] Public GitHub repository with a single branch (`main`).
- [x] Total repository size `< 10 MB` (sample CSVs total `< 900 KB`; no committed binary models or `.env` secrets).
- [x] All 19 unit tests pass (`pytest` / `unittest` and `node:test`).
- [x] "Load Sample Data" populates 30 SKUs across 18 months in under 2 seconds with zero API keys required.
- [x] Executive Overview includes Forecast Trend Deviation Alerts (`30-Day Forecast vs. 90-Day Moving Average`).
- [x] Live deployed URL tested in an Incognito browser window.

---

## 9. Assumptions & Limitations
- **Lead Times:** Assumed deterministic per SKU within the baseline calculation, while lead-time variability can be stress-tested interactively in the **What-If Simulator**.
- **Short History Fallback:** SKUs with fewer than 6 observations automatically fall back to a Moving Average estimator with a $\pm 30\%$ confidence band rather than overfitting seasonal parameters.
- **Holding Cost:** Modeled as a linear annual percentage of unit cost (`unit_cost * holding_cost_pct`).
