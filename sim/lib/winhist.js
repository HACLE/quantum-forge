// Hourly win-rate history, from the very first trade. Rebuilt from the agents' journal (close time) and the QF shadow
// ledger (signal time), so it covers the past too. Each hour also keeps a live snapshot (equity, open positions) in
// data/winrate-hourly.jsonl from the moment this file was added. Served at /api/winrate-hourly (?format=csv).
import fs from "node:fs";
import path from "node:path";

const H = 3600000, wibIso = t => new Date(t + 7 * H).toISOString().slice(0, 13) + ":00 WIB";

export function hourly(journal, shadowRows, liveFile, totalHist = []) {
  const ag = journal.filter(r => r.filled), pubOf = r => r.side === "SHORT" ? r.short : r;
  const qf = shadowRows.map(r => ({ t: r.t, x: pubOf(r) && pubOf(r).ladder })).filter(o => o.x && o.x.done && o.x.legs > 0);
  const t0 = Math.min(...ag.map(r => r.t), ...qf.map(o => o.t), Date.now());
  const live = new Map(); try { for (const l of fs.readFileSync(liveFile, "utf8").trim().split("\n")) { const o = JSON.parse(l); live.set(o.h, o); } } catch (_) {}
  const out = []; let cA = 0, wA = 0, pA = 0, cQ = 0, wQ = 0, rQ = 0, th = 0;
  for (let h = Math.floor(t0 / H) * H; h <= Date.now(); h += H) {
    const a = ag.filter(r => r.t >= h && r.t < h + H), q = qf.filter(o => o.t >= h && o.t < h + H);
    const aw = a.filter(r => r.win).length, qw = q.filter(o => o.x.net >= 0).length;
    cA += a.length; wA += aw; pA += a.reduce((s, r) => s + r.net, 0); cQ += q.length; wQ += qw; rQ += q.reduce((s, o) => s + o.x.ret, 0);
    const L = live.get(h) || {};
    let eq = L.equity ?? null; for (let i = th; i < totalHist.length && totalHist[i][0] < h + H; i++) { eq = totalHist[i][1]; th = i; }   // arena total equity (incl. open positions), last value in the hour
    out.push({ hour: wibIso(h), ts: h,
      agentsClosed: a.length, agentsWins: aw, agentsWrHour: a.length ? +(aw / a.length).toFixed(4) : null,
      agentsCumTrades: cA, agentsCumWr: cA ? +(wA / cA).toFixed(4) : null, closedTradesPnl: +pA.toFixed(2),
      qfTrades: q.length, qfWins: qw, qfCumTrades: cQ, qfCumWr: cQ ? +(wQ / cQ).toFixed(4) : null, qfCumAvgRet: cQ ? +(rQ / cQ).toFixed(5) : null,
      equity: eq == null ? null : +eq.toFixed(2), totalPnl: eq == null ? null : +(eq - 25000).toFixed(2), openPositions: L.open ?? null, btcRegime: L.regime ?? null });
  }
  return out;
}

export function toCsv(rows) {
  if (!rows.length) return "";
  const k = Object.keys(rows[0]);
  return k.join(",") + "\n" + rows.map(r => k.map(x => r[x] == null ? "" : String(r[x]).replace(/,/g, " ")).join(",")).join("\n") + "\n";
}

/** append one live snapshot per hour (called every few minutes; writes only when the hour changes) */
export function snapshot(file, engine, regime) {
  const h = Math.floor(Date.now() / H) * H;
  if (engine._lastSnapH === h) return; engine._lastSnapH = h;
  try { const last = fs.readFileSync(file, "utf8").trim().split("\n").pop(); if (last && JSON.parse(last).h === h) return; } catch (_) {}
  const ids = Object.keys(engine.state.agents);
  const equity = ids.reduce((s, id) => s + engine.equity(id), 0), open = ids.reduce((s, id) => s + engine.state.agents[id].trades.length, 0);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify({ h, equity: +equity.toFixed(2), open, regime: regime && regime.name }) + "\n");
}
