// Same math as worker.js (sma/stdev/ema/atr) + RSI for agent analysis.
export function clamp(min, max, v) { return Math.max(min, Math.min(max, v)); }
export function rand(min, max) { return min + Math.random() * (max - min); }
export function mean3(a, b, c) { return (a + b + c) / 3; }

export function sma(period, arr) {
  if (!arr || arr.length < period) return null;
  let s = 0;
  for (let i = arr.length - period; i < arr.length; i++) s += arr[i];
  return s / period;
}
export function stdev(period, arr) {
  const m = sma(period, arr);
  if (m == null) return null;
  let v = 0;
  for (let i = arr.length - period; i < arr.length; i++) { const d = arr[i] - m; v += d * d; }
  return Math.sqrt(v / period);
}
export function ema(period, arr) {
  if (!arr || arr.length < period) return null;
  const k = 2 / (period + 1);
  let e = arr[0];
  for (let i = 1; i < arr.length; i++) e = arr[i] * k + e * (1 - k);
  return e;
}
export function atr(period, highs, lows, closes) {
  if (!highs || !lows || !closes || closes.length < period + 1) return null;
  const trs = [];
  for (let i = 1; i < closes.length; i++) {
    const h = highs[i], l = lows[i], pc = closes[i - 1];
    trs.push(Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc)));
  }
  return ema(period, trs);
}
// Wilder RSI
export function rsi(period, closes) {
  if (!closes || closes.length < period + 1) return null;
  let g = 0, l = 0;
  for (let i = 1; i <= period; i++) {
    const d = closes[i] - closes[i - 1];
    if (d >= 0) g += d; else l -= d;
  }
  g /= period; l /= period;
  for (let i = period + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    g = (g * (period - 1) + Math.max(0, d)) / period;
    l = (l * (period - 1) + Math.max(0, -d)) / period;
  }
  if (l === 0) return 100;
  return 100 - 100 / (1 + g / l);
}
