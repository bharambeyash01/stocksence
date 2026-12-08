import React, { useState } from 'react';
import {
  DataQualityReport,
  InventoryRow,
  RawSalesRow,
  parseInventoryCsv,
  parseSalesCsv,
} from '../core/engine';
import { FileSpreadsheet, Upload, X, CheckCircle2, AlertTriangle } from 'lucide-react';

interface DataIngestionModalProps {
  isOpen: boolean;
  onClose: () => void;
  qualityReport: DataQualityReport;
  onUploadSuccess: (
    salesRows: RawSalesRow[],
    inventoryRows: InventoryRow[] | null,
    mapping: Record<string, string>
  ) => void;
  onResetSampleData: () => void;
}

export const DataIngestionModal: React.FC<DataIngestionModalProps> = ({
  isOpen,
  onClose,
  qualityReport,
  onUploadSuccess,
  onResetSampleData,
}) => {
  const [salesCsvText, setSalesCsvText] = useState<string>('');
  const [invCsvText, setInvCsvText] = useState<string>('');
  const [salesFileName, setSalesFileName] = useState<string>('');
  const [invFileName, setInvFileName] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleFileRead = (
    file: File | undefined,
    target: 'sales' | 'inventory'
  ) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setErrorMsg(`File "${file.name}" exceeds the strict 10 MB upload size cap.`);
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      const content = String(e.target?.result ?? '');
      if (target === 'sales') {
        setSalesCsvText(content);
        setSalesFileName(file.name);
      } else {
        setInvCsvText(content);
        setInvFileName(file.name);
      }
    };
    reader.readAsText(file);
  };

  const handleIngestSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!salesCsvText.trim()) {
      setErrorMsg('Please select a Sales CSV file or paste CSV records before validating.');
      return;
    }

    try {
      const parsedSales = parseSalesCsv(salesCsvText);
      let parsedInv: InventoryRow[] | null = null;
      if (invCsvText.trim()) {
        parsedInv = parseInventoryCsv(invCsvText).rows;
      }
      onUploadSuccess(parsedSales.rows, parsedInv, parsedSales.mapping);
      setSuccessMsg(
        `Validated and ingested ${parsedSales.rows.length.toLocaleString()} sales rows${
          parsedInv ? ` and ${parsedInv.length} inventory records` : ''
        }.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to parse CSV file.');
    }
  };

  const handleLoadQuickDemoSnippet = () => {
    const sampleSales = [
      'Order_Date,Item_ID,Product,Qty,Price,Dept',
      '2026-11-01,SKU-901,Precision Ball Bearing 6204,18,22.50,Bearings',
      '2026-11-01,SKU-901,Precision Ball Bearing 6204,18,22.50,Bearings',
      '2026-11-02,SKU-901,Precision Ball Bearing 6204,-5,22.50,',
      '2026-11-03,SKU-901,Precision Ball Bearing 6204,21,22.50,Bearings',
      '2026-11-04,SKU-901,Precision Ball Bearing 6204,19,22.50,Bearings',
      '2026-11-05,SKU-901,Precision Ball Bearing 6204,24,22.50,Bearings',
      '2026-11-06,SKU-901,Precision Ball Bearing 6204,20,22.50,Bearings',
      '2026-11-07,SKU-901,Precision Ball Bearing 6204,22,22.50,Bearings',
      '2026-11-01,SKU-902,Pneumatic Solenoid Valve 24V,3,64.00,Pneumatics',
      '2026-11-02,SKU-902,Pneumatic Solenoid Valve 24V,0,64.00,Pneumatics',
      '2026-11-03,SKU-902,Pneumatic Solenoid Valve 24V,4,64.00,Pneumatics',
      '2026-11-04,SKU-902,Pneumatic Solenoid Valve 24V,2,64.00,Pneumatics',
      '2026-11-05,SKU-902,Pneumatic Solenoid Valve 24V,5,64.00,Pneumatics',
      '2026-11-06,SKU-902,Pneumatic Solenoid Valve 24V,3,64.00,Pneumatics',
      '2026-11-07,SKU-902,Pneumatic Solenoid Valve 24V,4,64.00,Pneumatics',
    ].join('\n');
    setSalesCsvText(sampleSales);
    setSalesFileName('custom_synonyms_demo.csv');
    setErrorMsg(null);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="data-ingestion-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-lg max-w-4xl w-full p-6 shadow-lg max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between pb-4 border-b border-slate-200">
          <div>
            <h2 id="data-ingestion-modal-title" className="text-lg font-bold text-slate-900">
              Data Ingestion, Schema Mapping & Quality Audit
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Upload Sales CSV (required) and Inventory CSV (optional). Max 10 MB per file.
              Synonyms are auto-detected and mapped.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Data Ingestion Modal"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Active Dataset Quality Report */}
        <div className="mt-5 bg-slate-50 border border-slate-200 rounded-lg p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="text-xs font-semibold text-slate-800">
              Current Dataset Quality & Sanitization Report
            </h3>
            <span className="text-xs font-mono tabular-nums text-teal-800 font-semibold">
              Health Score: {qualityReport.qualityScorePct}% · Date Range:{' '}
              {qualityReport.dateMin ?? 'N/A'} to {qualityReport.dateMax ?? 'N/A'}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 text-xs">
            <div className="bg-white border border-slate-200 p-2.5 rounded">
              <div className="text-slate-500">Valid / Input Rows</div>
              <div className="mt-1 font-mono tabular-nums font-semibold text-slate-900">
                {qualityReport.validRows.toLocaleString()} /{' '}
                {qualityReport.totalInputRows.toLocaleString()}
              </div>
            </div>
            <div className="bg-white border border-slate-200 p-2.5 rounded">
              <div className="text-slate-500">Unique SKUs</div>
              <div className="mt-1 font-mono tabular-nums font-semibold text-slate-900">
                {qualityReport.uniqueSkus}
              </div>
            </div>
            <div className="bg-white border border-slate-200 p-2.5 rounded">
              <div className="text-slate-500">Duplicates Removed</div>
              <div className="mt-1 font-mono tabular-nums font-semibold text-amber-700">
                {qualityReport.duplicatesRemoved}
              </div>
            </div>
            <div className="bg-white border border-slate-200 p-2.5 rounded">
              <div className="text-slate-500">Negatives Clamped</div>
              <div className="mt-1 font-mono tabular-nums font-semibold text-amber-700">
                {qualityReport.negativesCorrected}
              </div>
            </div>
            <div className="bg-white border border-slate-200 p-2.5 rounded">
              <div className="text-slate-500">Missing Imputed</div>
              <div className="mt-1 font-mono tabular-nums font-semibold text-amber-700">
                {qualityReport.missingValuesFixed}
              </div>
            </div>
            <div className="bg-white border border-slate-200 p-2.5 rounded">
              <div className="text-slate-500">Outliers Capped (IQR)</div>
              <div className="mt-1 font-mono tabular-nums font-semibold text-teal-700">
                {qualityReport.outliersCapped}
              </div>
            </div>
          </div>

          {/* Column Mapping Preview */}
          <div className="mt-3 pt-3 border-t border-slate-200 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
            <span className="font-medium text-slate-800">Auto-Mapped Schema:</span>
            {Object.entries(qualityReport.columnMapping).map(([canonical, raw]) => (
              <span key={canonical} className="font-mono">
                {canonical} ← <strong className="text-slate-900">{raw}</strong>
              </span>
            ))}
          </div>
        </div>

        {/* Upload Form */}
        <form onSubmit={handleIngestSubmit} className="mt-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="border border-slate-200 rounded-lg p-4">
              <label
                htmlFor="sales-csv-input"
                className="block text-xs font-semibold text-slate-800 mb-1"
              >
                1. Sales History CSV (Required)
              </label>
              <p className="text-xs text-slate-500 mb-3">
                Columns: date, sku, product_name, quantity_sold, unit_price, optional category
              </p>
              <input
                id="sales-csv-input"
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => handleFileRead(e.target.files?.[0], 'sales')}
                className="block w-full text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded file:border file:border-slate-300 file:text-xs file:font-medium file:bg-slate-50 file:text-slate-800 hover:file:bg-slate-100"
              />
              {salesFileName && (
                <div className="mt-2 text-xs text-teal-700 font-mono">
                  Selected: {salesFileName}
                </div>
              )}
            </div>

            <div className="border border-slate-200 rounded-lg p-4">
              <label
                htmlFor="inv-csv-input"
                className="block text-xs font-semibold text-slate-800 mb-1"
              >
                2. Stock & Lead-Time CSV (Optional)
              </label>
              <p className="text-xs text-slate-500 mb-3">
                Columns: sku, current_stock, lead_time_days, unit_cost, supplier
              </p>
              <input
                id="inv-csv-input"
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => handleFileRead(e.target.files?.[0], 'inventory')}
                className="block w-full text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded file:border file:border-slate-300 file:text-xs file:font-medium file:bg-slate-50 file:text-slate-800 hover:file:bg-slate-100"
              />
              {invFileName && (
                <div className="mt-2 text-xs text-teal-700 font-mono">
                  Selected: {invFileName}
                </div>
              )}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label
                htmlFor="paste-csv-textarea"
                className="text-xs font-semibold text-slate-800"
              >
                Or Paste / Edit Raw Sales CSV Directly (Supports Synonym Headers)
              </label>
              <button
                type="button"
                onClick={handleLoadQuickDemoSnippet}
                className="text-xs font-medium text-teal-700 hover:text-teal-900 underline"
              >
                Fill Synonym & Dirty-Data Test Snippet
              </button>
            </div>
            <textarea
              id="paste-csv-textarea"
              rows={5}
              value={salesCsvText}
              onChange={(e) => setSalesCsvText(e.target.value)}
              placeholder="date,sku,product_name,quantity_sold,unit_price,category&#10;2026-11-01,SKU-101,M8 Hex Bolt 100ct,15,18.50,Fasteners"
              className="w-full font-mono text-xs p-3 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="flex items-center gap-2 text-xs text-red-700 bg-red-50 border border-red-200 px-3.5 py-2.5 rounded-lg"
            >
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div
              role="status"
              className="flex items-center gap-2 text-xs text-teal-800 bg-teal-50 border border-teal-200 px-3.5 py-2.5 rounded-lg"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={() => {
                onResetSampleData();
                setSuccessMsg('Restored full 30-SKU, 18-month synthetic dataset.');
                setErrorMsg(null);
              }}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Restore 30-SKU Sample Dataset
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 rounded-lg"
              >
                Close
              </button>
              <button
                type="submit"
                className="flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Upload className="w-3.5 h-3.5" />
                Validate & Ingest Data
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
