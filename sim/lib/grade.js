// Same scoring as worker.js gradeSignal (A/B/C), applied to the sim's scan output for the agent screens.
const RN = { bull: "UP", bear: "DOWN", crash: "CRASH", range: "RANGE" };
export function gradeOf(sig, side, regimeName) {
  const isS = side < 0, lv = isS ? sig.short : sig, c = sig.ctx || {};
  if (!lv || !lv.entries) return { grade: "C", score: 0 };
  const e1 = lv.entries[0], avg = lv.avg, sl = lv.sl, tp1 = lv.targets[0], price = sig.price, rn = RN[regimeName] || "RANGE";
  let score = 0;
  const regOk = isS ? rn !== "UP" : (rn === "UP" || rn === "RANGE");
  if (regOk) score += rn === "RANGE" ? 15 : 25;
  const rr = Math.abs(tp1 - avg) / Math.max(1e-12, Math.abs(avg - sl));
  score += Math.round(Math.min(1, rr / 0.6) * 20);
  const dist = Math.abs(e1 - price) / price;
  score += dist <= 0.015 ? 20 : dist <= 0.03 ? 13 : dist <= 0.05 ? 6 : 0;
  if (c.upBB && c.lowBB && c.upBB > c.lowBB) { const pos = (price - c.lowBB) / (c.upBB - c.lowBB); score += (isS ? pos >= 0.6 : pos <= 0.4) ? 15 : (isS ? pos >= 0.45 : pos <= 0.55) ? 7 : 0; }
  if (c.atrPct >= 0.006 && c.atrPct <= 0.03) score += 10;
  score += (c.volRank || 999) <= 30 ? 10 : (c.volRank || 999) <= 80 ? 5 : 0;
  return { grade: score >= 70 ? "A" : score >= 50 ? "B" : "C", score };
}
