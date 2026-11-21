// Skipped-signal ledger: every QF signal an agent looked at but did NOT take is followed on live prices
// (E1 fill → TP1 or SL first) so agents learn when they are too cautious, and rule candidates get
// extra out-of-sample evidence. Paper only.
import fs from "node:fs";
import path from "node:path";
import { prices } from "./market.js";

const TTL = 24 * 3600000, HOLD = 72 * 3600000, MAX = 6000;

export class Skips {
  constructor(dir) {
    this.file = path.join(dir, "skips.json");
    try { this.rows = JSON.parse(fs.readFileSync(this.file, "utf8")); } catch (_) { this.rows = []; }
    this.dirty = false;
  }
  save() { if (!this.dirty) return; const tmp = this.file + ".tmp"; fs.writeFileSync(tmp, JSON.stringify(this.rows)); fs.renameSync(tmp, this.file); this.dirty = false; }

  add(agent, sig, an, regimeName, why) {
    const S = an.side < 0, lv = S ? sig.short : sig;
    if (!lv || !lv.entries) return;
    this.rows.push({ t: Date.now(), agent, sym: sig.sym, base: sig.base, side: S ? "short" : "long", e1: lv.entries[0], sl: lv.sl, tp1: lv.targets[0],
      rules: an.all || {}, regime: regimeName, score: an.score, min: an.minScore, why, st: "wait" });
    if (this.rows.length > MAX) this.rows.splice(0, this.rows.length - MAX);
    this.dirty = true;
  }

  tick() {
    const now = Date.now();
    for (const r of this.rows) {
      if (r.st !== "wait" && r.st !== "in") continue;
      const p = prices.get(r.sym); if (!p) continue;
      const D = r.side === "short" ? -1 : 1, past = (a, b) => D > 0 ? a <= b : a >= b;
      if (r.st === "wait") {
        if (past(p, r.e1)) { r.st = "in"; r.fillAt = now; this.dirty = true; }
        else if (now - r.t > TTL) { r.st = "nofill"; this.dirty = true; }
        continue;
      }
      if (past(p, r.sl)) { r.st = "SL"; r.win = false; r.end = now; this.dirty = true; }
      else if (D > 0 ? p >= r.tp1 : p <= r.tp1) { r.st = "TP"; r.win = true; r.end = now; this.dirty = true; }
      else if (now - r.t > HOLD) { r.st = "TIME"; r.win = D > 0 ? p > r.e1 : p < r.e1; r.end = now; this.dirty = true; }
    }
  }

  resolved(agent, since = 0) { return this.rows.filter(r => r.win != null && r.t >= since && (!agent || r.agent === agent)); }

  /** per-agent view: of the signals it skipped that later filled, how many would have hit TP1 first */
  stats(agent) {
    const rs = this.rows.filter(r => r.agent === agent), done = rs.filter(r => r.win != null);
    return { skipped: rs.length, filled: done.length, wouldWin: done.filter(r => r.win).length, wr: done.length ? done.filter(r => r.win).length / done.length : null,
      pending: rs.filter(r => r.st === "wait" || r.st === "in").length, nofill: rs.filter(r => r.st === "nofill").length };
  }
}
