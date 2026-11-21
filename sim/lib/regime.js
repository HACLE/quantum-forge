// BTC market regime: bull / range / bear / crash (drives the regime gate and regime-specific learning)
import { ema } from "./indicators.js";
import { getKlines, prices } from "./market.js";

export const regime = { name: "range", chg4h: 0, chg24h: 0, emaUp: null, at: 0 };

export async function refreshRegime() {
  const rows = await getKlines("BTCUSDT", "60", 200);
  if (!rows || rows.length < 120) return;
  const closes = [...rows].reverse().map(r => parseFloat(r[4]));
  const last = prices.get("BTCUSDT") || closes[closes.length - 1];
  const chg4h = last / closes[closes.length - 5] - 1;
  const chg24h = last / closes[closes.length - 25] - 1;
  const emaUp = ema(25, closes) > ema(99, closes);
  let name = "range";
  if (chg4h < -0.025 || chg24h < -0.06) name = "crash";
  else if (!emaUp && chg24h < -0.015) name = "bear";
  else if (emaUp && chg24h > 0.01) name = "bull";
  Object.assign(regime, { name, chg4h, chg24h, emaUp, at: Date.now() });
}
export function startRegime(ms = 120000) { refreshRegime(); return setInterval(refreshRegime, ms); }
