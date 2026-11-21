// Kronos score for EVERY published QF signal (shadow ledger), taken shortly after the signal appears (no look-ahead).
// Asks the local Forge Vision server (Kronos-small, 127.0.0.1:8792) for P(TP1 before SL | entry filled) on the card's levels,
// plus the 30-day replay baseline. Stored on the shadow row as `kronos`, so /recap and the LAB can compare
// win rate of high vs low Kronos scores on REAL signals. Lab only: nothing here changes signals or worker.js.
const PORT = process.env.VISION_PORT || 8792, MAX_AGE = 3 * 3600000, EVERY = 20000;

export class KronosScorer {
  constructor(shadow) { this.sh = shadow; this.busy = false; this.lastAt = 0; this.tries = new Map(); this.stats = { scored: 0, failed: 0, offline: 0 }; }

  async tick(now = Date.now()) {
    if (this.busy || now - this.lastAt < EVERY) return; this.lastAt = now;
    const row = (this.sh.rows || []).filter(r => !r.kronos && now - r.t < MAX_AGE && (this.tries.get(r) || 0) < 40).sort((a, b) => b.t - a.t)[0];
    if (!row) return;
    const lv = row.side === "SHORT" && row.short ? row.short : row, tp1 = (lv.tps || lv.targets || [])[0];
    if (!lv.entries || !tp1 || !lv.sl) { row.kronos = { skip: "no levels" }; return; }
    this.busy = true; this.tries.set(row, (this.tries.get(row) || 0) + 1);
    try {
      const q = new URLSearchParams({ sym: row.base || String(row.sym).replace(/USDT$/, ""), side: row.side === "SHORT" ? "SHORT" : "LONG", e1: lv.entries[0], sl: lv.sl, tp1 });
      const r = await fetch(`http://127.0.0.1:${PORT}/vision?${q}`, { signal: AbortSignal.timeout(15000) });
      if (r.status === 202 || r.status === 503) return;                 // computing / busy -> retry next tick
      const d = await r.json();
      if (!r.ok || !d.ai || !d.ai.odds) { row.kronos = { skip: d.msg || "error " + r.status }; this.stats.failed++; }
      else {
        const A = d.ai.odds, R = d.replay && d.replay.odds;
        row.kronos = { at: Date.now(), lagMin: Math.round((Date.now() - row.t) / 60000), tp1GivenFill: A.tp1GivenFill, fill: A.fill, sl: A.sl,
          replayTp1GivenFill: R ? R.tp1GivenFill : null, edge: d.edge ?? null, model: d.model, nAi: d.nAi };
        this.stats.scored++;
      }
      this.sh.dirty = true; this.sh._st = null;
    } catch (_) { this.stats.offline++; }
    finally { this.busy = false; }
  }
}
