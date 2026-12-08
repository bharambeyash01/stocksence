import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';

const PORT = Number(process.env.PORT) || 3000;

function isRealGeminiKey(key: string | undefined): boolean {
  if (!key) return false;
  const trimmed = key.trim();
  return trimmed.length > 10 && trimmed !== 'MY_GEMINI_API_KEY';
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '12mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'stocksense-inventory-forecaster',
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/status', (_req, res) => {
    const hasKey = isRealGeminiKey(process.env.GEMINI_API_KEY);
    res.json({
      aiModeAvailable: hasKey,
      modeBadge: hasKey ? 'AI mode' : 'Offline mode',
      provider: hasKey ? 'Gemini (Server-Side API)' : 'Deterministic Template Engine',
    });
  });

  app.post('/api/explain', async (req, res) => {
    const { kpis, topUrgentSkus, topDeadSkus, fallbackText } = req.body ?? {};
    const apiKey = process.env.GEMINI_API_KEY;

    if (!isRealGeminiKey(apiKey)) {
      res.json({
        modeBadge: 'Offline mode',
        provider: 'Deterministic Template Engine',
        summary: fallbackText || 'Template insight generated in Offline mode.',
      });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const prompt = [
        'You are an inventory operations advisor for a small retailer and manufacturer.',
        'Write a crisp, high-value 4-sentence plain-English executive summary based on these live StockSense metrics:',
        `KPIs: ${JSON.stringify(kpis)}`,
        `Top Urgent Reorder SKUs: ${JSON.stringify(topUrgentSkus)}`,
        `Top Dead/Overstocked SKUs: ${JSON.stringify(topDeadSkus)}`,
        'Focus on: (1) immediate stock-out risks to reorder today, (2) working capital locked in dead stock, and (3) concrete financial impact.',
      ].join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
      });

      const text = (response.text ?? '').trim();
      if (text) {
        res.json({
          modeBadge: 'AI mode',
          provider: 'Gemini API',
          summary: text,
        });
        return;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'AI request fallback';
      res.json({
        modeBadge: 'Offline mode',
        provider: `Template Fallback (${message.slice(0, 60)})`,
        summary: fallbackText || 'Template insight generated in Offline mode.',
      });
      return;
    }

    res.json({
      modeBadge: 'Offline mode',
      provider: 'Deterministic Template Engine',
      summary: fallbackText || 'Template insight generated in Offline mode.',
    });
  });

  app.get('/api/repo-files', (_req, res) => {
    const fileList = [
      'app.py',
      'requirements.txt',
      'README.md',
      '.env.example',
      '.streamlit/config.toml',
      'core/ingest.py',
      'core/quality.py',
      'core/forecasting.py',
      'core/inventory.py',
      'core/classification.py',
      'core/anomaly.py',
      'core/simulator.py',
      'core/report.py',
      'core/explain.py',
      'scripts/generate_sample_data.py',
      'tests/test_stocksense.py',
    ];

    const files: Record<string, string> = {};
    for (const relPath of fileList) {
      const absPath = path.resolve(process.cwd(), relPath);
      if (fs.existsSync(absPath)) {
        files[relPath] = fs.readFileSync(absPath, 'utf-8');
      }
    }
    res.json({ files });
  });

  const isProduction =
    process.env.NODE_ENV === 'production' ||
    process.env.npm_lifecycle_event === 'start';

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`StockSense server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
