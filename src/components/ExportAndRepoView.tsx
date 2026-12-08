import React, { useEffect, useState } from 'react';
import {
  ExecutiveKpis,
  SkuDecisionRecord,
  exportReorderPlanCsv,
  generateMarkdownReport,
} from '../core/engine';
import { Download, FileText, Printer, Copy, Check, FolderGit2 } from 'lucide-react';

interface ExportAndRepoViewProps {
  kpis: ExecutiveKpis;
  skus: SkuDecisionRecord[];
  explanationText: string;
  modeBadge: string;
}

export const ExportAndRepoView: React.FC<ExportAndRepoViewProps> = ({
  kpis,
  skus,
  explanationText,
  modeBadge,
}) => {
  const [repoFiles, setRepoFiles] = useState<Record<string, string>>({});
  const [selectedFile, setSelectedFile] = useState<string>('app.py');
  const [copiedFile, setCopiedFile] = useState<boolean>(false);
  const [downloadBanner, setDownloadBanner] = useState<string | null>(null);

  const csvContent = exportReorderPlanCsv(skus);
  const markdownReport = generateMarkdownReport(kpis, skus, explanationText);

  useEffect(() => {
    fetch('/api/repo-files')
      .then((r) => r.json())
      .then((data) => {
        if (data?.files) {
          setRepoFiles(data.files);
        }
      })
      .catch(() => {
        // Fallback if offline
      });
  }, []);

  const triggerBrowserDownload = (content: string, filename: string, mimeType: string) => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setDownloadBanner(`Downloaded ${filename} (${(blob.size / 1024).toFixed(1)} KB)`);
  };

  const handleCopyCode = () => {
    const text = repoFiles[selectedFile] ?? '';
    navigator.clipboard?.writeText(text);
    setCopiedFile(true);
    setTimeout(() => setCopiedFile(false), 1800);
  };

  const urgentOrders = skus.filter(
    (s) => s.action === 'REORDER NOW' || s.action === 'REORDER SOON'
  );
  const totalOrderValue = urgentOrders.reduce((acc, s) => acc + s.estimated_order_cost, 0);

  return (
    <div className="space-y-6">
      {/* Export Action Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="border border-slate-200 bg-white p-5 rounded-lg flex flex-col justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              1. Reorder Plan Spreadsheet (CSV / Excel)
            </h3>
            <p className="text-xs text-slate-600 mt-1">
              Includes all {skus.length} SKUs with ABC-XYZ class, current stock, safety stock,
              reorder point, EOQ, recommended action, order quantity, and supplier cost.
            </p>
            <div className="mt-3 text-xs text-slate-500 font-mono tabular-nums">
              Active PO Lines: {urgentOrders.length} SKUs · Total PO Spend: $
              {totalOrderValue.toLocaleString(undefined, { maximumFractionDigits: 0 })}
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() =>
                triggerBrowserDownload(
                  csvContent,
                  'stocksense_reorder_plan.csv',
                  'text/csv;charset=utf-8;'
                )
              }
              className="w-full flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Download Reorder Plan CSV
            </button>
          </div>
        </div>

        <div className="border border-slate-200 bg-white p-5 rounded-lg flex flex-col justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              2. One-Page Executive Report (Markdown)
            </h3>
            <p className="text-xs text-slate-600 mt-1">
              Formatted one-page executive briefing with KPIs, {modeBadge} narrative insights, top
              10 urgent replenishment actions, and dead-stock capital recovery plan.
            </p>
            <div className="mt-3 text-xs text-slate-500 font-mono tabular-nums">
              Format: GitHub / Notion / Markdown (.md)
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() =>
                triggerBrowserDownload(
                  markdownReport,
                  'stocksense_executive_summary.md',
                  'text/markdown;charset=utf-8;'
                )
              }
              className="w-full flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <FileText className="w-3.5 h-3.5" />
              Download Executive Summary (.md)
            </button>
          </div>
        </div>

        <div className="border border-slate-200 bg-white p-5 rounded-lg flex flex-col justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              3. Printable One-Page PDF Summary
            </h3>
            <p className="text-xs text-slate-600 mt-1">
              Print or save the formatted one-page Executive Summary Report below directly to PDF
              using your browser print dialog.
            </p>
            <div className="mt-3 text-xs text-slate-500 font-mono tabular-nums">
              Layout: A4 / Letter Executive Sheet
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => window.print()}
              className="w-full flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              Print / Save One-Page PDF
            </button>
          </div>
        </div>
      </div>

      {downloadBanner && (
        <div
          role="status"
          className="text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 px-4 py-2.5 rounded-lg"
        >
          {downloadBanner}
        </div>
      )}

      {/* One-Page Executive Summary Preview */}
      <div className="border border-slate-200 bg-white p-6 rounded-lg">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-200">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              One-Page Executive Inventory & Demand Forecast Report
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Campus & Industries: Building Smarter Ecosystems · Vertical: INDUSTRIES / BUSINESS
            </p>
          </div>
          <span className="text-xs font-mono text-slate-500">
            Explanation Engine: {modeBadge}
          </span>
        </div>

        <div className="mt-4 space-y-4 text-sm text-slate-700">
          <p className="leading-relaxed bg-slate-50 border border-slate-200 p-4 rounded-lg text-slate-800">
            {explanationText}
          </p>

          <div>
            <h4 className="text-xs font-semibold text-slate-800 mb-2">
              Raw Markdown Report Preview
            </h4>
            <pre className="p-4 bg-slate-900 text-slate-100 rounded-lg text-xs font-mono overflow-x-auto max-h-72 leading-relaxed">
              {markdownReport}
            </pre>
          </div>
        </div>
      </div>

      {/* Python / Streamlit Repository & Deployment Guide */}
      <div className="border border-slate-200 bg-white rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <FolderGit2 className="w-4 h-4 text-teal-700" />
              Streamlit Python Repository & Cloud Deployment Package
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Inspect or download any module from the Python/Streamlit codebase (app.py, core/*.py,
              scripts/generate_sample_data.py, tests/test_stocksense.py, requirements.txt, README.md)
            </p>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="repo-file-select" className="text-xs font-medium text-slate-600">
              Module:
            </label>
            <select
              id="repo-file-select"
              value={selectedFile}
              onChange={(e) => setSelectedFile(e.target.value)}
              className="text-xs font-mono border border-slate-300 rounded-md px-2.5 py-1.5 bg-white text-slate-900"
            >
              {Object.keys(repoFiles).map((filePath) => (
                <option key={filePath} value={filePath}>
                  {filePath}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleCopyCode}
              className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              {copiedFile ? <Check className="w-3.5 h-3.5 text-teal-700" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedFile ? 'Copied' : 'Copy File'}
            </button>
            <button
              type="button"
              onClick={() =>
                triggerBrowserDownload(
                  repoFiles[selectedFile] ?? '',
                  selectedFile.replace(/\//g, '_'),
                  'text/plain;charset=utf-8;'
                )
              }
              className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Download File
            </button>
          </div>
        </div>

        <div className="p-4 bg-slate-950 text-slate-100">
          <pre className="text-xs font-mono overflow-x-auto max-h-96 leading-relaxed">
            {repoFiles[selectedFile] || 'Loading repository file...'}
          </pre>
        </div>
      </div>
    </div>
  );
};
