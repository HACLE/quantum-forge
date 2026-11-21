// QF shadow ledger: live A/B test of the BTC regime filter.
// Every 10 min it runs the plain QF scan (like a BETA user), and paper-trades EVERY signal
// exactly as published (1/3 per entry, QF SL, TP1/TP2/TP3) at 1x — no agent rules on top.
// Each signal is tagged with BTC's 1H EMA25-vs-EMA99 trend at signal time (same definition as
// tools/qf-backtest.mjs), so the lab can compare "all signals" vs "BTC up only" vs "BTC down only".
import fs from "node:fs";
import path from "node:path";
import { scanMarket } from "./scan.js";
import { prices } from "./market.js";
import { regime } from "./regime.js";
import { news, riskGate } from "./news.js";
import { committeeQueue } from "./committee.js";
import { openDb, loadAll, sync } from "./candles.js";
import { levels, DEFAULT } from "./qfsim.js";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";

// Meta-label forward test: a FROZEN model (tools/qf-metalabel.py --fit) scores P(win|filled) for every new signal.
// Tag only — every signal is still traded; stats() splits take vs skip. Features = tools/qf-metalabel-export.mjs.
const SIM = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const REGN = { bull: 0, range: 1, bear: 2, crash: 3 };
function ctxI(s) {
  const c = s.ctx; if (!c || !c.midBB || !c.lowBB || !c.upBB || !c.ema99) return null;
  const I = { p: s.price, h24: c.high24, l24: c.low24 ?? c.low24h, ema25: c.ema25, ema99: c.ema99, midBB: c.midBB, lowBB: c.lowBB, upBB: c.upBB, high48: c.high48 ?? c.high24, low48: c.low48 ?? c.low24h, atrPct: c.atrPct, trendDown: s.side === "SHORT" };
  return [I.h24, I.l24, I.high48, I.low48, I.atrPct].every(isFinite) ? I : null;
}
function metaFeat(s) {
  const I = ctxI(s); if (!I || !isFinite(I.ema25)) return null;
  const lv = levels(I, DEFAULT).pub, isS = s.side === "SHORT", rank = s.ctx.volRank || 999;
  const rr = Math.abs(lv.tps[0] - lv.avg) / Math.abs(lv.avg - lv.sl), dist = Math.abs(lv.entries[0] - I.p) / I.p, pos = (I.p - I.lowBB) / (I.upBB - I.lowBB);
  let g = rr < 0.3 ? 35 : rr < 0.45 ? 25 : rr < 0.6 ? 12 : 0; g += (isS ? pos >= .6 : pos <= .4) ? 0 : (isS ? pos >= .45 : pos <= .55) ? 12 : 30; g += dist > .05 ? 20 : dist <= .015 ? 14 : 6; g += rank <= 30 ? 15 : rank <= 80 ? 8 : 0;
  return { isS: +isS, reg: REGN[regime.name] ?? 1, btc4: regime.chg4h, btc24: regime.chg24h, rr, dist, pos, atrPct: I.atrPct, rank, emaGap: I.ema25 / I.ema99 - 1,
    pos24: (I.p - I.l24) / ((I.h24 - I.l24) || 1), hour: new Date().getUTCHours(), g183: g };
}

// A/B: settings PROPOSED by the nightly lab (optuna.json / short-search.json, only rows marked as proposals) are paper-traded
// on the same live signals next to the live settings, so a proposal gets forward (unseen) evidence before anyone touches worker.js.
let PROPS = { at: 0, list: [] };
function proposals(dir) {
  if (Date.now() - PROPS.at < 3600000) return PROPS.list;
  const list = [], rd = f => { try { return JSON.parse(fs.readFileSync(path.join(dir, "lab", f), "utf8")); } catch (_) { return null; } };
  const o = rd("optuna.json"); if (o) for (const r of o.results || []) if (r.better) { const [side, reg] = r.side.toLowerCase().split(" · "); list.push({ id: "opt:" + r.side + ":" + r.name, label: "Optuna " + r.side + " · " + r.name, side, reg, ...r.cfg, gate: "pub" }); }
  const s = rd("short-search.json"); if (s) for (const [reg, R] of Object.entries(s.regimes || {})) if (R.proposal) list.push({ id: "short:" + reg + ":" + R.proposal.name, label: "SHORT " + reg + " · " + R.proposal.name, reg, ...R.proposal.cfg });
  PROPS = { at: Date.now(), list }; return list;
}
const regOf = () => (regime.chg24h <= -0.03 ? "crash" : regime.emaUp ? "bull" : "bear");

const EVERY = 10 * 60 * 1000;      // BETA plan scan delay
const TTL = 24 * 3600 * 1000;      // unfilled setup expires (backtest ttl 24h)
const HOLD = 72 * 3600 * 1000;     // max life from signal (backtest hold 72h)
const MAX = 6000;
const FEE_M = 0.0002, FEE_T = 0.00055;

const pubLeg = r => r.side === "SHORT" ? r.short : r;   // the leg the QF card actually published
const freshLeg = () => ({ qty: 0, cost: 0, closedQty: 0, pnl: 0, fees: 0, tpHit: 0, filled: [false, false, false], done: false, reason: null });

export class Shadow {
  // opts.wide = N -> separate lab ledger (shadow-wide.json) of the top-N coins by liquidity each scan; never mixed into the public record
  constructor(dir, opts = {}) {
    this.wide = opts.wide || 0;
    this.file = path.join(dir, this.wide ? "shadow-wide.json" : "shadow.json");
    try { this.rows = JSON.parse(fs.readFileSync(this.file, "utf8")); } catch (_) { this.rows = []; }
    this.dirty = false; this.lastScanAt = 0; this.busy = false;
    this.cq = this.wide ? { push() {} } : committeeQueue((row, res) => { row.committee = res; this.dirty = true; this._st = null; }, console.log);
  }
  save() { if (!this.dirty) return; const tmp = this.file + ".tmp"; fs.writeFileSync(tmp, JSON.stringify(this.rows)); fs.renameSync(tmp, this.file); this.dirty = false; }

  async maybeScan() {
    if (this.busy || Date.now() - this.lastScanAt < EVERY || regime.emaUp == null) return;
    this.busy = true;
    try {
      const res = await scanMarket(this.wide ? { wide: this.wide } : {});
      if (!res.ok) return;
      if (this.wide) res.data = res.wide || [];
      this.lastScanAt = Date.now();
      const fresh = [];
      const live = new Set(this.rows.filter(r => !r.done).map(r => r.sym));   // (long + short legs share one row per coin)
      for (const s of res.data) {
        if (live.has(s.sym)) continue;     // one live setup per coin, like a user holding it
        const row = {
          t: Date.now(), sym: s.sym, base: s.base, v: s.qfVersion, price: s.price, side: s.side || "LONG", grade: s.grade || null,
          entries: s.entries, sl: s.sl, tps: s.targets,
          btcUp: !!regime.emaUp, btc24: regime.chg24h, regime: regime.name,
          ladder: freshLeg(), tp1: freshLeg(), done: false,
          // v1.5.1 candidate: all-out at TP1, and no LONG while BTC 1H trends up (row kept, leg skipped)
          v151: s.v151 && !(s.v151.side === "LONG" && regime.emaUp) ? { t: Date.now(), side: s.v151.side, entries: s.v151.entries, sl: s.v151.sl, tps: s.v151.targets, tp1: freshLeg() } : null,
          v151Skip: !!(s.v151 && s.v151.side === "LONG" && regime.emaUp),
          short: s.short ? { t: Date.now(), entries: s.short.entries, sl: s.short.sl, tps: s.short.targets, ladder: freshLeg(), tp1: freshLeg() } : null,
          ctx: s.ctx ? { rsi: s.ctx.rsi, funding: s.ctx.funding, atrPct: s.ctx.atrPct, volRank: s.ctx.volRank, chg24: s.ctx.chg24 } : null,
          ab: this.abFor(s),
          gate: riskGate(s.base),   // news risk gate verdict at signal time (trade still taken, for the A/B)
        };
        { const pl = pubLeg(row); if (pl) pl.card = freshLeg(); }   // card advice: after TP1 move SL to entry
        this.rows.push(row);
        const mf = metaFeat(s); if (mf) fresh.push([row, mf]);
        const heads = (news.items || []).filter(i => (i.coins || []).includes(s.base) || (i.coins || []).includes("BTC")).slice(0, 3).map(i => i.title);
        this.cq.push(row, s, { regime: regime.name, btc24: regime.chg24h, mood: news.mood == null ? null : +news.mood.toFixed(2), headlines: heads });
      }
      this.metaScore(fresh);
      if (this.rows.length > MAX) this.rows.splice(0, this.rows.length - MAX);
      this.dirty = true; this._st = null;
    } catch (_) {} finally { this.busy = false; }
  }

  metaScore(list) {
    if (!list.length) return;
    const ch = execFile(path.join(SIM, ".venv/bin/python"), ["tools/qf-metalabel.py", "--score"], { cwd: SIM, timeout: 60000 }, (e, out) => {
      if (e) return console.log("[shadow] meta score failed:", e.message.split("\n")[0]);
      try { JSON.parse(out).forEach((m, k) => { list[k][0].meta = m; }); this.dirty = true; this._st = null; } catch (_) {}
    });
    ch.stdin.end(JSON.stringify(list.map(x => x[1])));
  }

  /** proposal legs for this signal (same coin, same moment, proposal's levels) */
  abFor(s) {
    const c = s.ctx, I = ctxI(s); if (!I) return null;
    const reg = regOf(), out = [];
    for (const P of proposals(path.dirname(this.file))) {
      if (P.reg && P.reg !== "all" && P.reg !== reg) continue;
      const short = P.side === "short";
      if (P.gate === "pub" && (s.side === "SHORT") !== short) continue;
      if (P.gate === "pub+btc" && ((s.side === "SHORT") !== short || (short ? regime.emaUp : !regime.emaUp))) continue;
      if (P.rsiMin != null && !(c.rsi >= P.rsiMin)) continue;
      if (P.rsiMax != null && !(c.rsi <= P.rsiMax)) continue;
      let lv = levels(I, { gap: P.gap, sl: P.sl, legs: 3, pb: P.pb })[short ? "short" : "long"];
      let tps = lv.tps; if (P.tpk != null && P.tpk !== 1) { const t1 = lv.avg + (tps[0] - lv.avg) * P.tpk; tps = [t1, ...tps.slice(1).map(t => short ? Math.min(t, t1) : Math.max(t, t1))]; }
      out.push({ id: P.id, label: P.label, side: short ? "SHORT" : "LONG", t: Date.now(), entries: lv.entries, sl: lv.sl, tps, tp1: freshLeg() });
    }
    return out.length ? out : null;
  }

  // one exit style: "ladder" = 1/3 at TP1, 1/3 at TP2, rest at TP3 · "tp1" = all-out at TP1
  //                "card"   = ladder, but after TP1 the SL moves to the average entry (what the card tells followers)
  step(r, x, mode, p, now, D = 1) {
    if (x.done) return;
    const at = (a, b) => D > 0 ? a <= b : a >= b;     // a has reached b in the adverse direction for this side
    const nFilled = () => x.filled.filter(f => f === true).length;
    if (x.qty === 0 && x.closedQty === 0) {
      if (now - r.t > TTL) return this.finish(x, "EXPIRED");
      if (at(r.tps[2], p) && !at(p, r.entries[0])) return this.finish(x, "MISSED");
    }
    if (x.tpHit === 0) r.entries.forEach((px, k) => { if (!x.filled[k] && at(p, px)) { x.filled[k] = true; const q = (1 / 3) / px; x.qty += q; x.cost += q * px; x.fees += (1 / 3) * FEE_M; } });
    if (x.qty <= 0) return;
    const filledQty = r.entries.reduce((s, px, k) => s + (x.filled[k] === true ? (1 / 3) / px : 0), 0);
    const avg = x.cost / filledQty;
    const close = (px, q, fee) => { x.pnl += (px - avg) * q * D; x.fees += px * q * fee; x.qty -= q; x.closedQty += q; };
    const stop = mode === "card" && x.tpHit >= 1 ? avg : r.sl;
    if (at(p, stop)) { close(stop, x.qty, FEE_T); return this.finish(x, x.tpHit ? `TP${x.tpHit}+${mode === "card" ? "BE" : "SL"}` : "SL", nFilled()); }
    const tps = mode === "tp1" ? [[r.tps[0], 1]] : [[r.tps[0], 1 / 3], [r.tps[1], 1 / 3], [r.tps[2], 1]];
    for (let k = x.tpHit; k < tps.length; k++) {
      if (!at(tps[k][0], p) || x.qty <= 0) break;
      const q = k === tps.length - 1 ? x.qty : Math.min(x.qty, filledQty * tps[k][1]);
      close(tps[k][0], q, FEE_M); x.tpHit = k + 1;
      if (k === 0) x.filled = x.filled.map(f => f === true);   // cancel unfilled legs after TP1
    }
    if (x.qty <= 1e-12) return this.finish(x, `TP${x.tpHit}`, nFilled());
    if (now - r.t > HOLD) { close(p, x.qty, FEE_T); this.finish(x, x.tpHit ? `TP${x.tpHit}+TIME` : "TIME", nFilled()); }
  }
  finish(x, reason, legs = 0) {
    x.done = true; x.reason = reason; x.legs = legs;
    if (legs) { x.net = x.pnl - x.fees; x.ret = x.net / (legs / 3); }
    this.dirty = true; this._st = null;
  }

  tick() {
    const now = Date.now();
    for (const r of this.rows) {
      if (r.done) continue;
      const p = prices.get(r.sym); if (!p) continue;
      this.step(r, r.ladder, "ladder", p, now);
      this.step(r, r.tp1, "tp1", p, now);
      if (r.short) { this.step(r.short, r.short.ladder, "ladder", p, now, -1); this.step(r.short, r.short.tp1, "tp1", p, now, -1); }
      if (r.v151) this.step(r.v151, r.v151.tp1, "tp1", p, now, r.v151.side === "SHORT" ? -1 : 1);
      if (r.ab) for (const b of r.ab) this.step(b, b.tp1, "tp1", p, now, b.side === "SHORT" ? -1 : 1);
      const pl = pubLeg(r); if (pl && pl.card) this.step(pl, pl.card, "card", p, now, r.side === "SHORT" ? -1 : 1);
      if ((!pl || !pl.card || pl.card.done) && r.ladder.done && r.tp1.done && (!r.short || (r.short.ladder.done && r.short.tp1.done)) && (!r.v151 || r.v151.tp1.done) && (!r.ab || r.ab.every(b => b.tp1.done))) { r.done = true; this.dirty = true; }
    }
    this.maybeScan();
  }

  /** one-off: replay the "card" exit on 1H archive candles for rows recorded before it existed (same step() logic;
      bar path open→low→high→close on green bars, open→high→low→close on red; the signal's own bar uses only its close).
      Also replays the ladder on the same bars and reports how often it matches the live ladder result (sanity check). */
  async backfillCard() {
    const need = this.rows.filter(r => r.side && pubLeg(r) && !pubLeg(r).card && pubLeg(r).ladder);
    if (!need.length) return null;
    const db = openDb(); try { await sync(db, { days: 30, topN: 80 }); } catch (_) {}
    const K = loadAll(db, Math.min(...need.map(r => r.t)) - 2 * 3600000), H = 3600000, rep = { need: need.length, replayed: 0, done: 0, noBars: 0, ladderSame: 0, ladderCmp: 0 };
    for (const r of need) {
      const L = pubLeg(r), bars = K[r.sym], D = r.side === "SHORT" ? -1 : 1;
      if (!bars) { rep.noBars++; continue; }
      const i0 = bars.findIndex(b => b[0] === Math.floor(r.t / H) * H); if (i0 < 0) { rep.noBars++; continue; }
      const card = { ...freshLeg(), replayed: true }, lad = freshLeg();
      for (let i = i0; i < bars.length && !(card.done && lad.done); i++) {
        const [t, o, h, l, c] = bars[i], path = i === i0 ? [c] : c >= o ? [o, l, h, c] : [o, h, l, c];
        path.forEach((p, k) => { const now = Math.max(r.t, t + (k + 1) * H / (path.length + 1)); this.step(L, card, "card", p, now, D); this.step(L, lad, "ladder", p, now, D); });
      }
      if (!card.done && r.done) continue;                    // archive ends before the outcome: leave it untracked
      card.base = lad.done ? { reason: lad.reason, ret: lad.ret, net: lad.net, tpHit: lad.tpHit, legs: lad.legs } : null;   // ladder on the SAME bars (fair comparison)
      L.card = card; rep.replayed++; if (card.done) rep.done++;
      if (lad.done && L.ladder.done) { rep.ladderCmp++; if (lad.reason === L.ladder.reason) rep.ladderSame++; }
    }
    this.dirty = true; this._st = null; this.cardBackfill = { at: Date.now(), ...rep };
    console.log("[shadow] card-exit backfill", JSON.stringify(rep));
    return rep;
  }

  /** honest public record of what the QF card published: every signal, 1x paper, fees in, ladder exits as shown on the card */
  publicTrack() {
    const pubOf = r => r.side === "SHORT" ? r.short : r;
    const rows = this.rows.filter(r => pubOf(r)).map(r => ({ r, x: pubOf(r).ladder })).filter(o => o.x);
    const done = rows.filter(o => o.x.done), filled = done.filter(o => o.x.legs > 0), w = filled.filter(o => o.x.net >= 0);
    const gw = w.reduce((a, o) => a + o.x.ret, 0), gl = -filled.filter(o => o.x.net < 0).reduce((a, o) => a + o.x.ret, 0);
    return {
      at: Date.now(), since: rows.length ? rows[0].r.t : null, signals: rows.length, finished: done.length, filled: filled.length,
      wins: w.length, wr: filled.length ? w.length / filled.length : null, avgRet: filled.length ? filled.reduce((a, o) => a + o.x.ret, 0) / filled.length : null,
      pf: gl > 0 ? gw / gl : null,
      // TP1 win rate = TP1 ÷ (TP1 + SL before TP1); time-outs (neither) and never-filled are not counted
      ...(() => { const h = filled.filter(o => o.x.tpHit >= 1).length, sl = filled.filter(o => !(o.x.tpHit >= 1) && /^SL/.test(o.x.reason || "")).length; return { tp1: h + sl ? h / (h + sl) : null, tp1N: h + sl, waitN: filled.length - h - sl }; })(),
      recent: filled.slice(-40).reverse().map(o => ({ t: o.r.t, s: o.r.base, side: o.r.side, res: o.x.reason, ret: +o.x.ret.toFixed(4) })),
    };
  }

  stats() {
    if (this._st && Date.now() - this._st.at < 15000) return this._st;
    const calc = (rows, mode) => {
      const xs = rows.map(r => r[mode]).filter(x => x.done);
      const f = xs.filter(x => x.legs > 0), w = f.filter(x => x.net >= 0);
      const gw = w.reduce((a, x) => a + x.ret, 0), gl = -f.filter(x => x.net < 0).reduce((a, x) => a + x.ret, 0);
      return {
        signals: rows.length, finished: xs.length, open: rows.length - xs.length, trades: f.length,
        fillRate: xs.length ? f.length / xs.length : null, wr: f.length ? w.length / f.length : null,
        avgRet: f.length ? f.reduce((a, x) => a + x.ret, 0) / f.length : null,
        pf: gl > 0 ? gw / gl : (gw > 0 ? Infinity : null),
        slRate: f.length ? f.filter(x => x.tpHit === 0 && x.net < 0).length / f.length : null,
        tp1: (() => { const h = f.filter(x => x.tpHit >= 1).length, sl = f.filter(x => !(x.tpHit >= 1) && /^SL/.test(x.reason || "")).length; return h + sl ? h / (h + sl) : null; })(),
      };
    };
    const groups = { all: this.rows, btcUp: this.rows.filter(r => r.btcUp), btcDown: this.rows.filter(r => !r.btcUp) };
    const out = {};
    for (const [g, rows] of Object.entries(groups)) {
      const sh = rows.filter(r => r.short).map(r => r.short);
      const pub = rows.filter(r => r.side).map(r => r.side === "SHORT" ? r.short : r).filter(Boolean);   // what the v1.5.0 card shows
      const v = rows.filter(r => r.v151 || r.v151Skip);   // signals seen since v1.5.1 tracking started
      const v151Tp1 = calc(v.filter(r => r.v151).map(r => r.v151), "tp1");
      v151Tp1.skipped = v.filter(r => r.v151Skip).length;
      v151Tp1.perSignal = v.length ? v.filter(r => r.v151 && r.v151.tp1.done && r.v151.tp1.legs).reduce((a, r) => a + r.v151.tp1.ret, 0) / v.length : null;
      const pv = v.map(r => r.side === "SHORT" ? r.short : r).filter(Boolean);   // v1.5.0 on the SAME signals, for a fair A/B
      const pubSame = calc(pv, "ladder");
      const cv = rows.filter(r => r.committee), pubOf = r => r.side === "SHORT" ? r.short : r;
      const committee = { voted: cv.length, take: calc(cv.filter(r => r.committee.take).map(pubOf).filter(Boolean), "ladder"), skip: calc(cv.filter(r => !r.committee.take).map(pubOf).filter(Boolean), "ladder") };
      const mv = rows.filter(r => r.meta);   // meta-label forward A/B, TP1 exit like the training labels
      const meta = { scored: mv.length, take: calc(mv.filter(r => r.meta.keep).map(pubOf).filter(Boolean), "tp1"), skip: calc(mv.filter(r => !r.meta.keep).map(pubOf).filter(Boolean), "tp1") };
      out[g] = { meta, committee, v151Tp1, pubSame, pubLadder: calc(pub, "ladder"), pubTp1: calc(pub, "tp1"), ladder: calc(rows, "ladder"), tp1: calc(rows, "tp1"), shortLadder: calc(sh, "ladder"), shortTp1: calc(sh, "tp1") };
    }
    this._st = { at: Date.now(), since: this.rows.length ? this.rows[0].t : null, lastScanAt: this.lastScanAt, btcUpNow: regime.emaUp, groups: out };
    return this._st;
  }
}
