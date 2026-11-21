// TALENT SCOUT: 100 paper-trading agents in a 4-floor tower, separate from the 25-agent arena.
// Same live Bybit prices and the same QF scan as the arena (it reuses the arena's latest scan: zero extra API load),
// same analysis code (agents.js), same fees. Agents are ranked honestly: only agents with n >= 30 closed trades are judged,
// by the LOWER bound of the 95% Wilson interval of their win rate (luck on a small sample cannot win).
// Weekly draft: up to 10 judged agents in the bottom half are cut and replaced by rookies
// (7 mutated from the top judged agents, 3 fully random). Lab only: nothing here touches QF signals or worker.js.
import fs from "node:fs";
import path from "node:path";
import { AGENTS, analyze, liqPrice } from "./agents.js";
import { prices } from "./market.js";
import { regime } from "./regime.js";
import { readGraduates, markUsed, readRecruits } from "./academy.js";

const N = 100, PER_FLOOR = 25, MIN_N = 30, CUT = 10, DRAFT_EVERY = 7 * 24 * 3600000, START = 1000;
const FEE_MAKER = 0.0002, FEE_TAKER = 0.00055, RISK_MAX = 1.0, CLOSED_KEEP = 40, HOF_STREAK = 3;
const SKILLS = [...new Set(AGENTS.map(a => a.skill))], ENTRY = ["ladder", "e1", "deep", "e3"], EXIT = ["ladder", "tp1", "tp2", "tp12", "runner", "tp3"];
const uid = () => Math.random().toString(36).slice(2, 9);
// Subset of the Academy filter catalog that is measurable live (no ranking feed in Scout): side, BTC trend,
// R:R and ATR%. A graduate whose filter needs offline-only data (liquidity rank, Bollinger position) is still
// spawned so it keeps trading its genome, but its filter can't be re-checked live — noted honestly in the UI.
const LIVE_UNCHECKABLE = new Set(["entryClose", "entryDeep", "liquidTop30", "liquidTop80", "bbSided"]);
function academyLiveFilter(filterKey, sig, an, side) {
  if (LIVE_UNCHECKABLE.has(filterKey) || filterKey === "none") return true;
  const isS = side < 0, btcUp = !!regime.emaUp, rn = regime.name === "crash" ? "CRASH" : regime.name === "bull" ? "UP" : regime.name === "bear" ? "DOWN" : "RANGE";
  const f = { isS, rn, btcUp, rr: an.rr, atrPct: sig.ctx ? sig.ctx.atrPct : null };
  switch (filterKey) {
    case "onlyLong": return !isS; case "onlyShort": return isS;
    case "skipLongBtcUp": return !(!isS && rn === "UP"); case "skipShortBtcUp": return !(isS && rn === "UP");
    case "skipCrash": return rn !== "CRASH"; case "onlyRange": return rn === "RANGE";
    case "rrAbove03": return f.rr != null && f.rr >= 0.3; case "rrAbove05": return f.rr != null && f.rr >= 0.5;
    case "atrMid": return f.atrPct != null && f.atrPct >= 0.006 && f.atrPct <= 0.03;
    case "sameAsEma": return isS ? !btcUp : btcUp;
    default: return true;
  }
}
const pick = xs => xs[Math.floor(Math.random() * xs.length)];
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const A1 = ["Neo", "Volt", "Iron", "Zen", "Pixel", "Lunar", "Hex", "Nova", "Frost", "Echo", "Rogue", "Cyber", "Quant", "Turbo", "Shadow", "Solar", "Glitch", "Prism", "Rapid", "Delta"];
const A2 = ["Fox", "Koi", "Owl", "Hawk", "Lynx", "Byte", "Wolf", "Panda", "Raven", "Tiger", "Mantis", "Viper", "Otter", "Falcon", "Gecko", "Bison", "Shark", "Moth", "Crane", "Yak"];
export function wilsonLo(w, n) { if (!n) return 0; const z = 1.96, p = w / n, d = 1 + z * z / n; return Math.max(0, (p + z * z / (2 * n) - z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / d); }

function randomGenome() {
  const exit = pick(EXIT), sl = Math.random() < 0.5 ? "atr" : "signal";
  return { skill: pick(SKILLS), lev: 1 + Math.floor(Math.random() * 8), risk: +(0.4 + Math.random() * 1.6).toFixed(2), maxPos: 2 + Math.floor(Math.random() * 4),
    entry: pick(ENTRY), exit, sl, atrK: +(1.2 + Math.random() * 1.6).toFixed(2), scanMin: pick([3, 5, 10, 15]), minScore: 40 + Math.floor(Math.random() * 40), ttlH: pick([4, 8, 12, 24]), maxHoldH: pick([24, 48, 72]), respectLiq: true };
}
function mutate(g) {
  const m = { ...g };
  m.lev = clamp(m.lev + pick([-1, 0, 1]), 1, 10); m.risk = +clamp(m.risk * (0.8 + Math.random() * 0.4), 0.3, 2).toFixed(2);
  m.minScore = clamp(m.minScore + pick([-8, -4, 0, 4, 8]), 0, 90); m.atrK = +clamp(m.atrK + pick([-0.3, 0, 0.3]), 1, 3.5).toFixed(2);
  if (Math.random() < 0.2) m.exit = pick(EXIT); if (Math.random() < 0.2) m.entry = pick(ENTRY); if (Math.random() < 0.1) m.sl = m.sl === "atr" ? "signal" : "atr";
  return m;
}

/** balance history [[time, balance]]; older agents get it rebuilt from their last closed trades (net = exact balance change) */
export function balHist(a) {
  if (!a.bal) { let b = a.balance; const pts = [[Date.now(), +b.toFixed(2)]];
    for (const c of a.closed) { pts.push([c.at, +b.toFixed(2)]); b -= c.net; }
    pts.push([a.born, +b.toFixed(2)]); a.bal = pts.reverse().slice(0, -1); }
  return a.bal;
}
const thin = (xs, n = 80) => xs.length <= n ? xs : Array.from({ length: n }, (_, i) => xs[Math.round(i * (xs.length - 1) / (n - 1))]);
export class Scout {
  constructor(dataDir, engine) {
    this.dataDir = dataDir; this.dir = path.join(dataDir, "scout"); fs.mkdirSync(this.dir, { recursive: true });
    this.file = path.join(this.dir, "state.json"); this.engine = engine; this.lastScanAt = 0;
    try { this.st = JSON.parse(fs.readFileSync(this.file, "utf8")); } catch (_) { this.st = null; }
    if (!this.st) { this.st = { startedAt: Date.now(), nextDraftAt: Date.now() + DRAFT_EVERY, week: 1, agents: [], hof: [], seq: 0 }; for (let i = 0; i < N; i++) this.st.agents.push(this.newAgent(randomGenome(), null)); }
    for (const a of this.st.agents) balHist(a);
  }
  newAgent(g, parent, grad) {
    const n = ++this.st.seq;
    return { id: uid(), name: pick(A1) + pick(A2) + "-" + n, hue: Math.round((n * 137.508) % 360), born: Date.now(), week: this.st.week || 1, parent: parent ? { id: parent.id, name: parent.name } : null,
      origin: grad ? "akademi" : parent ? "mutasi" : "acak", academyGrad: grad ? grad.filterKey : null, academyId: grad ? grad.id : null,
      g, balance: START, trades: [], closed: [], w: 0, l: 0, gw: 0, gl: 0, nextAt: Date.now() + Math.random() * 120000, streak: 0, act: "idle" };
  }
  /** turn an Academy graduate's genome (gap/sl/legs/exit/slMode/ttl/hold) into a Scout agent genome */
  genomeFromGrad(grad) {
    const V = grad.V, entry = V.legs >= 3 ? "ladder" : V.legs === 2 ? "deep" : "e1";
    return { skill: "balanced", lev: 3, risk: 1.0, maxPos: 3, entry, exit: V.exit, sl: V.slMode === "atr" ? "atr" : "signal", atrK: 2.0,
      scanMin: 10, minScore: 40, ttlH: V.ttl, maxHoldH: V.hold, respectLiq: true };
  }
  start() {
    this.loop = setInterval(() => { try { this.step(); } catch (e) { console.error("scout", e.message); } }, 2000);
    this.saver = setInterval(() => this.save(), 30000);
  }
  stop() { clearInterval(this.loop); clearInterval(this.saver); this.save(); }
  save() { try { const t = this.file + ".tmp"; fs.writeFileSync(t, JSON.stringify(this.st)); fs.renameSync(t, this.file); } catch (_) {} }

  step() {
    const now = Date.now(), scan = this.engine.lastScan;
    for (const a of this.st.agents) this.manage(a, now);
    if (scan && scan.res && scan.res.ok) for (const a of this.st.agents) if (now >= a.nextAt) { a.nextAt = now + a.g.scanMin * 60000 + Math.random() * 30000; this.decide(a, scan.res.data); }
    if (now >= this.st.nextDraftAt) this.draft(now);
  }
  equity(a) { return a.balance + a.trades.reduce((x, t) => { const p = prices.get(t.sym); return x + (p && t.qty > 0 ? (p - t.avg) * t.qty * t.side : 0); }, 0); }

  decide(a, sigs) {
    if (a.trades.length >= a.g.maxPos) { a.act = "full"; return; }
    const held = new Set(a.trades.map(t => t.sym)), crash = regime.name === "crash";
    const cand = sigs.filter(s => !held.has(s.sym)).map(sig => { const side = sig.side === "SHORT" ? -1 : 1, an = analyze(a.g, sig, prices.get(sig.sym), null, { regime: regime.name }, side); if (crash && side > 0) an.take = false;
        if (an.take && a.academyGrad) an.take = academyLiveFilter(a.academyGrad, sig, an, side); return { sig, an }; })
      .filter(x => x.an.take).sort((x, y) => y.an.score - x.an.score);
    let slots = a.g.maxPos - a.trades.length, opened = 0;
    for (const { sig, an } of cand) { if (slots <= 0) break; if (this.open(a, sig, an)) { slots--; opened++; } }
    a.act = opened ? "open" : "scan";
  }
  open(a, sig, an) {
    const { legsPx, avg, sl, tps, side } = an.plan, eq = this.equity(a), slDist = side * (avg - sl) / avg;
    if (!(slDist > 0)) return false;
    const used = a.trades.reduce((m, t) => m + t.margin + t.legs.filter(l => !l.filled).reduce((x, l) => x + l.qty * l.price / t.lev, 0), 0);
    let notional = Math.min((eq * Math.min(RISK_MAX, a.g.risk) / 100) / slDist, eq * a.g.lev / a.g.maxPos, (eq - used) * a.g.lev * 0.95);
    if (notional < 10) return false;
    const q = notional / legsPx.length;
    a.trades.push({ sym: sig.sym, base: sig.base, side, lev: a.g.lev, at: Date.now(), exp: Date.now() + a.g.ttlH * 3600000, openedAt: 0, legs: legsPx.map(price => ({ price, qty: q / price, filled: false })),
      tps: tps.map(t => ({ ...t })), sl, be: an.plan.breakeven, qty: 0, filledQty: 0, avg: 0, margin: 0, liq: 0, realized: 0, fees: 0, tpHit: 0, sigPx: sig.price });
    return true;
  }
  manage(a, now) {
    for (const t of [...a.trades]) {
      const p = prices.get(t.sym); if (!p) continue;
      const D = t.side, reached = (x, l) => D > 0 ? x >= l : x <= l, adv = (x, l) => D > 0 ? x <= l : x >= l;
      if (t.qty > 0) {
        if (adv(p, t.sl) && reached(t.sl, t.liq)) { this.close(a, t, D > 0 ? Math.max(p, t.liq) : Math.min(p, t.liq), t.qty, "SL", FEE_TAKER); continue; }
        if (adv(p, t.liq)) { this.close(a, t, t.liq, t.qty, "LIQ", 0); continue; }
        for (let i = 0; i < t.tps.length; i++) { const tp = t.tps[i]; if (tp.done || !reached(p, tp.price) || t.qty <= 0) continue; tp.done = true; t.tpHit = i + 1;
          this.close(a, t, tp.price, i === t.tps.length - 1 ? t.qty : Math.min(t.qty, t.filledQty * tp.frac), "TP" + (i + 1), FEE_MAKER);
          if (i === 0) { t.legs = t.legs.filter(l => l.filled); if (t.be && t.qty > 0) t.sl = t.avg * (1 + D * 0.0015); } }
        if (!a.trades.includes(t)) continue;
        if (t.qty > 0 && now - t.openedAt > a.g.maxHoldH * 3600000) { this.close(a, t, p, t.qty, "TIMEOUT", FEE_TAKER); continue; }
      }
      for (const l of t.legs) { if (l.filled || !adv(p, l.price)) continue; l.filled = true; const c = l.qty * l.price;
        t.avg = (t.avg * t.qty + c) / (t.qty + l.qty); t.qty += l.qty; t.filledQty += l.qty; t.margin += c / t.lev; t.liq = liqPrice(t.avg, t.lev, D); t.fees += c * FEE_MAKER; a.balance -= c * FEE_MAKER; if (!t.openedAt) t.openedAt = now; }
      if (t.filledQty === 0) { if (now > t.exp || (reached(p, t.tps[t.tps.length - 1].price) && reached(p, t.sigPx * (1 + D * 0.015)))) a.trades = a.trades.filter(x => x !== t); }
      else if (now > t.exp && t.legs.some(l => !l.filled)) t.legs = t.legs.filter(l => l.filled);
    }
  }
  close(a, t, price, q, why, fee) {
    if (q <= 0) return;
    const share = q / t.qty; let pnl = (price - t.avg) * q * t.side; if (why === "LIQ") pnl = -t.margin * share;
    const f = price * q * fee; t.qty -= q; t.margin -= t.margin * share; if (t.qty < 1e-12) { t.qty = 0; t.margin = 0; }
    t.realized += pnl; t.fees += f; a.balance += pnl - f;
    if (t.qty > 0) return;
    a.trades = a.trades.filter(x => x !== t);
    const net = t.realized - t.fees; if (net >= 0) { a.w++; a.gw += net; a.best = Math.max(a.best || 0, net); } else { a.l++; a.gl -= net; }
    // Academy strict-check tracking: realised peak / max drawdown, liquidations
    a.peak = Math.max(a.peak || START, a.balance); a.mdd = Math.max(a.mdd || 0, (a.peak - a.balance) / a.peak); if (why === "LIQ") a.liqs = (a.liqs || 0) + 1;
    a.closed.unshift({ base: t.base, side: t.side < 0 ? "S" : "L", net: +net.toFixed(2), why, at: Date.now() }); if (a.closed.length > CLOSED_KEEP) a.closed.length = CLOSED_KEEP;
    balHist(a).push([Date.now(), +a.balance.toFixed(2)]); if (a.bal.length > 400) a.bal.splice(0, a.bal.length - 400);   // balance after every closed trade (chart Tower → Academy)
    a.act = net >= 0 ? "win" : "loss";
  }

  /** ranking: judged agents (n >= 30) by Wilson lower bound, then profit factor; rookies after them by n */
  ranked() {
    const v = this.st.agents.map(a => { const n = a.w + a.l; return { a, n, wr: n ? a.w / n : null, lo: wilsonLo(a.w, n), pf: a.gl > 0 ? a.gw / a.gl : a.gw > 0 ? 99 : null, eq: this.equity(a), judged: n >= MIN_N }; });
    v.sort((x, y) => (y.judged - x.judged) || (x.judged ? (y.lo - x.lo) || ((y.pf || 0) - (x.pf || 0)) : (y.n - x.n) || (y.eq - x.eq)));
    v.forEach((x, i) => { x.rank = i + 1; x.floor = 4 - Math.floor(i / PER_FLOOR); });
    return v;
  }
  draft(now) {
    const R = this.ranked(), judged = R.filter(x => x.judged), top = judged.slice(0, 10);
    const cut = judged.filter(x => x.rank > N / 2).slice(-CUT);
    const rec = { at: now, week: this.st.week, judged: judged.length, cut: [], added: [], hof: [] };
    // Tower -> Academy recruitment is done by the hourly Academy job (lib/academy.js runTowerAcademy): >= 5 days in the Tower + n >= 30 + Elite.
    for (const x of R) if (x.floor === 4 && x.judged) { x.a.streak = (x.a.streak || 0) + 1; if (x.a.streak >= HOF_STREAK && !this.st.hof.some(h => h.id === x.a.id)) { const h = { id: x.a.id, name: x.a.name, at: now, n: x.n, wr: x.wr, lo: x.lo, pf: x.pf, g: x.a.g }; this.st.hof.push(h); rec.hof.push(h.name); } } else x.a.streak = 0;
    this.st.week++;
    // Academy graduates fill rotated-out slots FIRST (Talent Scout -> Academy -> Arena pipeline);
    // only falls back to mutation/random when the graduate pool runs short (early weeks, before Academy has run enough nights).
    const pool = readGraduates(this.dataDir).filter(g => !g.used && !g.fromTower && g.V);   // Tower-born Academy graduates are already in the Tower: never re-seeded
    let gi = 0;
    for (const x of cut) {
      this.st.agents = this.st.agents.filter(a => a !== x.a);
      rec.cut.push({ name: x.a.name, n: x.n, wr: x.wr, lo: x.lo });
      const grad = pool[gi];
      let na;
      if (grad) { gi++; markUsed(this.dataDir, grad.id); na = this.newAgent(this.genomeFromGrad(grad), null, grad); }
      else { const par = top.length && rec.added.length < Math.round(cut.length * 0.7) ? pick(top).a : null; na = this.newAgent(par ? mutate(par.g) : randomGenome(), par); }
      this.st.agents.push(na); rec.added.push({ name: na.name, origin: na.origin, parent: na.parent ? na.parent.name : null, academyGrad: na.academyGrad });
    }
    rec.fromAcademy = gi; rec.fromMutationOrRandom = cut.length - gi; rec.academyPoolLeft = Math.max(0, pool.length - gi);
    this.st.nextDraftAt = now + DRAFT_EVERY; this.st.lastDraft = rec;
    fs.appendFileSync(path.join(this.dir, "drafts.jsonl"), JSON.stringify(rec) + "\n"); this.save();
  }
  drafts(k = 6) { try { return fs.readFileSync(path.join(this.dir, "drafts.jsonl"), "utf8").trim().split("\n").filter(Boolean).slice(-k).map(l => JSON.parse(l)).reverse(); } catch (_) { return []; } }

  view() {
    const R = this.ranked(), rec = {};
    for (const r of readRecruits(this.dataDir)) rec[r.id] = { verdict: r.verdict || "ANTRE", ipk: r.ipk ? r.ipk.ipk : null, towerBalance: r.towerBalance ?? null, academyBalance: r.academyBalance ?? null, day: r.checkedDay || r.day, curve: r.test && r.test.curve || null };
    return { at: Date.now(), startedAt: this.st.startedAt, week: this.st.week, nextDraftAt: this.st.nextDraftAt, minN: MIN_N, cutPerDraft: CUT, scanAt: this.engine.lastScan ? this.engine.lastScan.at : 0,
      judged: R.filter(x => x.judged).length, totalTrades: R.reduce((s, x) => s + x.n, 0), open: R.reduce((s, x) => s + x.a.trades.length, 0),
      agents: R.map(x => ({ id: x.a.id, name: x.a.name, hue: x.a.hue, rank: x.rank, floor: x.floor, judged: x.judged, n: x.n, wr: x.wr, lo: x.lo, pf: x.pf, eq: +x.eq.toFixed(2),
        open: x.a.trades.filter(t => t.qty > 0).length, pending: x.a.trades.filter(t => t.qty === 0).length, act: x.a.act, origin: x.a.origin, academyGrad: x.a.academyGrad || null, parent: x.a.parent, week: x.a.week, streak: x.a.streak || 0,
        g: x.a.g, last: x.a.closed.slice(0, 5), balance: +x.a.balance.toFixed(2), bal: thin(balHist(x.a)), academy: rec[x.a.id] || null,
        pos: x.a.trades.map(t => { const px = prices.get(t.sym) || null, f = t.qty > 0; return { base: t.base, side: t.side > 0 ? "L" : "S", lev: t.lev, filled: f, entry: f ? t.avg : t.legs[0].price, px,
          upnl: f && px ? +((px - t.avg) * t.qty * t.side).toFixed(2) : 0, roe: f && px && t.margin ? +(((px - t.avg) * t.qty * t.side) / t.margin).toFixed(4) : 0, tp: t.tps[t.tps.length - 1].price, sl: t.sl }; }) })),
      byOrigin: ["mutasi", "acak"].map(o => { const xs = R.filter(x => x.a.origin === o && x.judged), w = xs.reduce((s, x) => s + x.a.w, 0), n = xs.reduce((s, x) => s + x.n, 0); return { origin: o, judged: xs.length, n, wr: n ? w / n : null, lo: wilsonLo(w, n) }; }),
      hof: this.st.hof.slice(-12).reverse(), drafts: this.drafts(),
      note: "Simulasi lab di harga live Bybit. Dinilai hanya bila n ≥ 30 trade selesai, pakai batas bawah Wilson 95% (hoki di n kecil tidak bisa menang). Bukan janji hasil." };
  }
}
