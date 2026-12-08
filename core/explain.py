"""
Plain-English Explanation Generator:
- Detects if GEMINI_API_KEY or OPENAI_API_KEY is configured in environment.
- Returns mode badge ("AI mode" vs "Offline mode") and structured executive narrative.
- Never requires an API key to function end-to-end.
"""
from __future__ import annotations

import json
import os
import urllib.request
from typing import Dict, List, Tuple


def is_ai_mode_available() -> Tuple[bool, str]:
    """Check whether a valid LLM API key is present in environment variables."""
    gemini_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if gemini_key and gemini_key != "MY_GEMINI_API_KEY":
        return True, "AI mode (Gemini)"
    openai_key = os.environ.get("OPENAI_API_KEY", "").strip()
    if openai_key and not openai_key.startswith("sk-your"):
        return True, "AI mode (OpenAI)"
    return False, "Offline mode (Template Engine)"


def generate_template_explanation(
    kpis: Dict[str, object],
    sku_rows: List[Dict[str, object]],
) -> str:
    """
    Deterministic, high-clarity executive summary when running in Offline Mode
    (or as fallback if network/API is unreachable).
    """
    total_skus = int(kpis.get("total_skus", len(sku_rows)))
    risk_count = int(kpis.get("stockout_risk_count", 0))
    dead_val = float(kpis.get("dead_stock_value", 0.0))
    forecast_rev = float(kpis.get("forecast_revenue", 0.0))
    savings = float(kpis.get("estimated_savings", 0.0))

    urgent_skus = [r for r in sku_rows if r.get("action") == "REORDER NOW"]
    urgent_skus.sort(key=lambda r: float(r.get("days_of_stock_remaining", 999)))
    top_urgent_names = ", ".join(
        f"{r['sku']} ({r['product_name']}, {r['days_of_stock_remaining']}d left)"
        for r in urgent_skus[:3]
    ) or "None"

    dead_skus = [r for r in sku_rows if r.get("dead_stock_status") == "DEAD STOCK" or r.get("action") == "OVERSTOCKED"]
    dead_skus.sort(key=lambda r: float(r.get("locked_capital", 0.0)), reverse=True)
    top_dead_names = ", ".join(
        f"{r['sku']} (${float(r.get('locked_capital', 0.0)):,.0f} locked)"
        for r in dead_skus[:3]
    ) or "None"

    return (
        f"Across {total_skus} active SKUs, StockSense projects ${forecast_rev:,.2f} in 30-day revenue "
        f"and identifies {risk_count} SKUs requiring immediate replenishment before supplier lead times expire. "
        f"Highest-urgency stock-out risks are {top_urgent_names}; placing EOQ-calibrated purchase orders today "
        f"prevents imminent lost sales during replenishment windows. "
        f"Simultaneously, ${dead_val:,.2f} in working capital is currently trapped in dead or overstocked inventory "
        f"(led by {top_dead_names}). Halting reorders on these slow-moving items and reallocating working capital "
        f"toward Class AX/AY fast-movers yields an estimated ${savings:,.2f} in annual carrying-cost and stock-out savings."
    )


def generate_executive_explanation(
    kpis: Dict[str, object],
    sku_rows: List[Dict[str, object]],
) -> Dict[str, str]:
    """
    Generate plain-English executive insights. Uses Gemini REST API if GEMINI_API_KEY
    is configured; otherwise cleanly returns the Offline Template Engine output.
    """
    ai_available, badge = is_ai_mode_available()
    fallback_text = generate_template_explanation(kpis, sku_rows)

    if not ai_available:
        return {"mode_badge": "Offline mode", "provider": badge, "summary": fallback_text}

    gemini_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if gemini_key and gemini_key != "MY_GEMINI_API_KEY":
        try:
            prompt = (
                "You are an inventory operations advisor for a small business. "
                "Write a concise 4-sentence plain-English executive briefing based on these metrics: "
                f"KPIs={json.dumps(kpis)}. Highlight urgent reorders, dead stock capital to free up, "
                "and concrete next actions."
            )
            url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key={gemini_key}"
            payload = json.dumps({"contents": [{"parts": [{"text": prompt}]}]}).encode("utf-8")
            req = urllib.request.Request(url, data=payload, headers={"Content-Type": "application/json"}, method="POST")
            with urllib.request.urlopen(req, timeout=6) as resp:
                body = json.loads(resp.read().decode("utf-8"))
                candidates = body.get("candidates", [])
                if candidates:
                    text = candidates[0].get("content", {}).get("parts", [{}])[0].get("text", "").strip()
                    if text:
                        return {"mode_badge": "AI mode", "provider": "Gemini API", "summary": text}
        except Exception:
            pass

    return {"mode_badge": "Offline mode", "provider": "Template Fallback", "summary": fallback_text}
