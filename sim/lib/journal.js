// Signal journal: one row per Quantum Forge setup an agent acted on, with every
// library rule evaluated at entry + market context + final outcome.
// This is the lab data used to judge (and improve) the QF signal itself.
import fs from "node:fs";
import path from "node:path";
import { label } from "./brain.js";

const MAX = 8000;

export class Journal {
  constructor(dir) {
    this.file = path.join(dir, "journal.json");
    try { this.rows = JSON.parse(fs.readFileSync(this.file, "utf8")); } catch (_) { this.rows = []; }
    this.dirty = false;
  }
  add(row) { this.rows.push(row); if (this.rows.length > MAX) this.rows.splice(0, this.rows.length - MAX); this.dirty = true; this._lab = null; }
  save() { if (!this.dirty) return; const tmp = this.file + ".tmp"; fs.writeFileSync(tmp, JSON.stringify(this.rows)); fs.renameSync(tmp, this.file); this.dirty = false; }
  filled() { return this.rows.filter(r => r.filled); }

  /** how a rule performed across ALL agents' filled trades */
  evidence(key, reg, since = 0) {
    const rows = this.filled().filter(r => (!reg || r.regime === reg) && r.t >= since); if (!rows.length) return null;
    const base = rows.filter(r => r.win).length / rows.length;
    const t = rows.filter(r => r.rules && r.rules[key] === true);
    if (!t.length) return { n: 0, wrTrue: 0, wrBase: base, edge: 0 };
    const wr = t.filter(r => r.win).length / t.length;
    return { n: t.length, wrTrue: wr, wrBase: base, edge: wr - base };
  }

  lab() {
    if (this._lab && Date.now() - this._lab.at < 15000) return this._lab;
    const all = this.rows, rows = this.filled();
    const n = rows.length, wins = rows.filter(r => r.win);
    const sum = (a, f) => a.reduce((s, r) => s + f(r), 0);
    const grossW = sum(wins, r => r.net), grossL = -sum(rows.filter(r => !r.win), r => r.net);
    const stat = a => ({ n: a.length, wr: a.length ? a.filter(r => r.win).length / a.length : null, avgRoe: a.length ? sum(a, r => r.roe) / a.length : null, pnl: sum(a, r => r.net) });
    const group = (f) => { const m = {}; for (const r of rows) { const k = f(r); if (k == null) continue; (m[k] = m[k] || []).push(r); } return Object.fromEntries(Object.entries(m).map(([k, v]) => [k, stat(v)])); };
    const outcomes = {}; for (const r of all) outcomes[r.reason] = (outcomes[r.reason] || 0) + 1;

    // rule edge table
    const keys = new Set(); for (const r of rows) for (const k in (r.rules || {})) keys.add(k);
    const base = n ? wins.length / n : 0;
    const ruleStats = [...keys].map(k => {
      const t = rows.filter(r => r.rules[k] === true), f = rows.filter(r => r.rules[k] === false);
      const st = stat(t), sf = stat(f);
      return { key: k, rule: label(k), nTrue: st.n, wrTrue: st.wr, wrFalse: sf.wr, avgRoeTrue: st.avgRoe, edge: st.wr == null ? null : st.wr - base };
    }).filter(x => x.nTrue >= 5).sort((a, b) => b.edge - a.edge);

    const insights = [];
    const pct = x => (x * 100).toFixed(0) + "%";
    if (n < 30) insights.push(`Only ${n} finished trades so far — conclusions get reliable after ~100+. Keep the lab running.`);
    const placed = all.length, filledN = rows.length;
    if (placed >= 20 && filledN / placed < 0.45) insights.push(`Only ${pct(filledN / placed)} of QF setups ever fill (missed/expired ${placed - filledN}). Entry zone may be too deep — consider a smaller pullback (CONFIG minPullback/maxPullback in rumus QF).`);
    const byLeg = group(r => r.legsFilled >= 2 ? "deep" : "e1only");
    if (byLeg.deep && byLeg.e1only && byLeg.deep.n >= 10 && byLeg.e1only.n >= 10 && byLeg.deep.wr < byLeg.e1only.wr - 0.1) insights.push(`When price reaches E2/E3 the win rate drops to ${pct(byLeg.deep.wr)} (E1-only ${pct(byLeg.e1only.wr)}) — deep fills usually mean the move failed; consider fewer layers or a tighter SL once E3 fills.`);
    const byReg = group(r => r.regime);
    if (byReg.bear && byReg.bear.n >= 10 && byReg.bear.wr < base - 0.1) insights.push(`Longs in BTC bear regime win ${pct(byReg.bear.wr)} vs ${pct(base)} overall — add a BTC regime filter to the QF scan.`);
    const liq = outcomes.LIQ || 0, sl = outcomes.SL || 0;
    if (filledN >= 20 && (sl + liq) / filledN > 0.45) insights.push(`${pct((sl + liq) / filledN)} of filled setups end at SL/liquidation — QF's 8–10% SL from avg is wide; test a tighter ATR-based SL.`);
    const byLev = group(r => r.lev <= 3 ? "1-3x" : r.lev <= 6 ? "4-6x" : "7-10x");
    if (byLev["7-10x"] && byLev["1-3x"] && byLev["7-10x"].n >= 10 && byLev["7-10x"].pnl < 0 && byLev["1-3x"].pnl > 0) insights.push(`High leverage (7–10x) is net negative while 1–3x is positive — QF levels suit low leverage; recommend ≤5x in the UI copy.`);
    const tp = (outcomes.TP1 || 0) + (outcomes.TP2 || 0) + (outcomes.TP3 || 0);
    if (tp >= 10 && (outcomes.TP3 || 0) / tp < 0.15) insights.push(`TP3 is rarely reached (${pct((outcomes.TP3 || 0) / tp)} of TP exits) — TP3 (48h high anchor) may be too ambitious; consider taking more at TP1/TP2.`);
    for (const r of ruleStats.filter(x => x.nTrue >= 20 && x.edge > 0.08).slice(0, 3)) insights.push(`Strong filter: "${r.rule}" → ${pct(r.wrTrue)} win (n=${r.nTrue}, +${pct(r.edge)} edge). Candidate to add to the QF scan.`);
    for (const r of ruleStats.filter(x => x.nTrue >= 20 && x.edge < -0.08).slice(-3)) insights.push(`Weak signal: "${r.rule}" → ${pct(r.wrTrue)} win (n=${r.nTrue}, ${pct(r.edge)} edge). Setups with this trait underperform.`);

    this._lab = {
      at: Date.now(), placed, filled: filledN, fillRate: placed ? filledN / placed : null,
      wr: n ? wins.length / n : null, pf: grossL > 0 ? grossW / grossL : null, pnl: sum(rows, r => r.net), avgRoe: n ? sum(rows, r => r.roe) / n : null,
      outcomes, byVersion: group(r => r.v || "1.4.3"), bySide: group(r => r.side || "long"), byRegime: byReg, byLev, byLeg, bySkill: group(r => r.skill), byMtf: group(r => r.mtf == null ? null : r.mtf ? "4H up" : "4H down"),
      rules: ruleStats.slice(0, 40), insights,
    };
    return this._lab;
  }
}
