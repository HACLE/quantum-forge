// Paper-trading engine: 25 agents, live Bybit prices, isolated-margin longs AND shorts (short = lab-only mirror of the QF formula).
import fs from "node:fs";
import path from "node:path";
import { scanMarket } from "./scan.js";
import { prices, startPriceFeed, feedStatus } from "./market.js";
import { AGENTS, analyze, liqPrice, rulesFor } from "./agents.js";
import { studyBook, libraryView } from "./library.js";
import { Skips } from "./skips.js";
import { hourlyBackup, lastBackup } from "./backup.js";
import { KronosScorer } from "./kronosscore.js";
import { propose, MIN_N as RULE_MIN_N } from "./brain.js";
import { AutoLearn } from "./autolearn.js";
import { HourLearn } from "./hourlearn.js";
import { buildDraft, listDrafts } from "./workerpatch.js";
import { suggestions } from "./suggest.js";
import { gradeOf } from "./grade.js";
import { buildProposals, writeDaily, readLatest } from "./proposals.js";
import { MIN_N, daySnapshot, label } from "./brain.js";
import { freshBrain, migrateBrain, onScan, learnFromTrade, readNews, teach, gainXp, brainView, xpForLevel } from "./brain.js";
import { regime, startRegime } from "./regime.js";
import { Journal } from "./journal.js";
import { Shadow } from "./shadow.js";

// RISK DESK (house rules, paper): never risk more than 1% of equity on one trade; an agent that falls 10% below its
// equity peak stops opening trades for 72h (then restarts with the peak reset); a global kill switch stops all new
// trades, cancels pending orders and closes every open position at market.
const RISK_MAX_PCT = 1.0, MAX_DD = 0.10, HALT_COOL = 72 * 3600000;
const DAILY_LOSS_LIMIT = 0.06;     // stop opening new trades after -6% on the day (WIB)
const EVOLVE_EVERY = 7 * 24 * 3600 * 1000;   // agent rotation (bottom replaced by mutated top)
const DAILY_EVO_H = 0, DAILY_EVO_M = 5;          // daily evolution at 00:05 WIB
const wibDate = t => new Date(t + 7 * 3600000).toISOString().slice(0, 10);
import { news, startNews, coinNews, riskGate, startRisk } from "./news.js";

export const LOUNGE_SEATS = 12, LIBRARY_SEATS = 10;
const baseKeys = new Map(AGENTS.map(a => [a.id, new Set(rulesFor(a, null).map(x => x.r.key))]));

const START_EQUITY = 1000;
const FEE_MAKER = 0.0002;   // limit entries / TPs
const FEE_TAKER = 0.00055;  // stop-loss / timeout market exits
const HIST_EVERY_MS = 5 * 60 * 1000;
const HIST_MAX = 2016;      // 7 days at 5 min
const CLOSED_MAX = 150;
const EVENTS_MAX = 300;

const byId = new Map(AGENTS.map(a => [a.id, a]));
const uid = () => Math.random().toString(36).slice(2, 10);

// 95% Wilson interval for a win rate (tells luck from skill on small samples)
function wilson(w, n) {
  if (!n) return null; const z = 1.96, p = w / n, d = 1 + z * z / n, c = p + z * z / (2 * n), m = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n));
  return [Math.max(0, (c - m) / d), Math.min(1, (c + m) / d)];
}
function maxDD(hist, eq) { let pk = 0, dd = 0; for (const [, v] of hist) { pk = Math.max(pk, v); if (pk) dd = Math.max(dd, 1 - v / pk); } if (pk && eq) dd = Math.max(dd, 1 - eq / Math.max(pk, eq)); return dd; }
// compact "brain" for the right-hand monitor: top/bottom rule weights with today's change
function mind(b) {
  const day = (b.wDay && b.wDay.w) || {}, all = Object.entries(b.weights || {}).filter(([k]) => k !== "anything").map(([k, w]) => ({ k, w, d: +(w - (day[k] == null ? w : day[k])).toFixed(3) }));
  all.sort((x, y) => y.w - x.w);
  return { top: all.slice(0, 3), bot: all.length > 3 ? all.slice(-3).reverse() : [], cand: Object.keys(b.cand || {}).length, minAdj: b.minAdj };
}

export class Engine {
  constructor(dataDir) {
    this.file = path.join(dataDir, "state.json");
    fs.mkdirSync(dataDir, { recursive: true });
    this.state = this.load() || this.fresh();
    // add any agent added to the roster after the state file was created
    for (const a of AGENTS) if (!this.state.agents[a.id]) this.state.agents[a.id] = this.freshAgent(a, 0);
    for (const s of Object.values(this.state.agents)) {           // migrate older state files
      if (!s.brain) s.brain = freshBrain();
      migrateBrain(s.brain);
      // keep where each agent was (lounge / news / desk) across a restart; only reset if the break already ended or state is missing
      if (!s.presence || !s.presence.where || (s.presence.where !== "desk" && !(s.presence.until > Date.now()))) s.presence = { where: "desk", seat: -1, since: 0, until: 0 };
    }
    this.lastChatAt = 0;
    this.journal = new Journal(dataDir);
    this.shadow = new Shadow(dataDir);
    this.shadowWide = new Shadow(dataDir, { wide: 50 });
    if (!process.env.DATA_DIR) setTimeout(() => this.shadow.backfillCard().catch(e => console.log("[shadow] card backfill failed:", e.message)), 30000);   // one-off: card exit for older rows   // lab-only: top-50 liquid coins every scan (more data for accuracy work)
    this.kronos = new KronosScorer(this.shadow);
    this.skips = new Skips(dataDir);
    this.dataDir = dataDir; this.lastGateAt = 0; this.proposals = readLatest(dataDir);
    this.auto = new AutoLearn(dataDir, this);
    this.hourLearn = new HourLearn(dataDir, this);
    try { this.applyBrainShift1(); } catch (e) { console.error("brainShift1", e.message); }
    if (!this.state.lastEvolveAt) this.state.lastEvolveAt = Date.now();
    this.events = [];
    this.evSeq = 0;
    this.queue = [];
    this.scanning = false;
    this.activity = {}; // id -> { kind, text, until, notes }
  }

  fresh() {
    const now = Date.now();
    const agents = {};
    AGENTS.forEach((a, i) => { agents[a.id] = this.freshAgent(a, i); });
    return { startedAt: now, startEquity: START_EQUITY, agents, lastHistAt: 0, totalHist: [] };
  }
  freshAgent(a, i) {
    return {
      balance: START_EQUITY, trades: [], closed: [], hist: [],
      nextScanAt: Date.now() + 5000 + i * 7000,   // stagger first scans
      stats: { scans: 0, analysed: 0, opened: 0, skipped: 0, wins: 0, losses: 0, liqs: 0, fees: 0, realized: 0 },
      brain: freshBrain(), presence: { where: "desk", seat: -1, since: 0, until: 0 },
      lastThought: null,
    };
  }

  load() {
    try { return JSON.parse(fs.readFileSync(this.file, "utf8")); } catch (_) { return null; }
  }
  save() {
    const tmp = this.file + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(this.state));
    fs.renameSync(tmp, this.file);
  }

  emit(type, agentId, data = {}) {
    const ev = { id: ++this.evSeq, t: Date.now(), type, agent: agentId, ...data };
    this.events.push(ev);
    try { if (!this._arcDir) { this._arcDir = path.join(this.dataDir, "archive"); fs.mkdirSync(this._arcDir, { recursive: true }); } fs.appendFileSync(path.join(this._arcDir, "activity-" + wibDate(ev.t) + ".jsonl"), JSON.stringify(ev) + "\n"); } catch (_) {}
    if (this.events.length > EVENTS_MAX) this.events.shift();
    return ev;
  }
  eventsSince(id) { return this.events.filter(e => e.id > id); }

  /* ---------- accounting ---------- */
  upnl(tr) {
    const p = prices.get(tr.sym);
    if (!p || tr.qty <= 0) return 0;
    return (p - tr.avg) * tr.qty * (tr.side || 1);
  }
  equity(id) {
    const s = this.state.agents[id];
    return s.balance + s.trades.reduce((x, tr) => x + this.upnl(tr), 0);
  }
  usedMargin(id) {
    const s = this.state.agents[id];
    let m = 0;
    for (const tr of s.trades) {
      m += tr.margin;                                     // filled
      for (const l of tr.legs) if (!l.filled) m += (l.qty * l.price) / tr.lev; // reserved for pending legs
    }
    return m;
  }

  /* ---------- scanning ---------- */
  start() {
    startPriceFeed(2000, () => { this.tick(); try { this.shadow.tick(); } catch (_) {} try { this.shadowWide.tick(); } catch (_) {} this.kronos.tick().catch(() => {}); try { this.skips.tick(); } catch (_) {} });
    startNews(); startRisk();
    startRegime();
    this.loop = setInterval(() => this.schedule(), 1000);
    this.saver = setInterval(() => { try { this.save(); this.journal.save(); this.shadow.save(); this.shadowWide.save(); this.skips.save(); } catch (_) {} }, 20000);
  }
  stop() { clearInterval(this.loop); clearInterval(this.saver); try { this.save(); this.journal.save(); this.shadow.save(); this.shadowWide.save(); this.skips.save(); } catch (_) {} }

  schedule() {
    const now = Date.now();
    for (const a of AGENTS) {
      const s = this.state.agents[a.id];
      if (now >= s.nextScanAt && !this.queue.includes(a.id)) {
        s.nextScanAt = now + a.scanMin * 60000 + Math.round(Math.random() * 20000);
        this.queue.push(a.id);
      }
    }
    if (!this.scanning && this.queue.length) this.runScan(this.queue.shift());
    this.social(now);
    this.dailyAndEvolution(now);
    for (const [id, act] of Object.entries(this.activity)) if (act.until && now > act.until) delete this.activity[id];
  }

  /* ---------- breaks: lounge chats + news corner ---------- */
  maybeBreak(a, s) {
    const b = s.brain, now = Date.now();
    b.fatigue++;
    if (s.presence.where !== "desk") return;
    const free = s.nextScanAt - now - 25000;           // always back before the next scan
    if (b.fatigue < 2 + Math.random() * 2 || free < 70000) return;
    const where = Math.random() < 0.65 ? "lounge" : "library";
    const n = where === "lounge" ? LOUNGE_SEATS : LIBRARY_SEATS;
    const used = new Set(Object.values(this.state.agents).filter(x => x.presence.where === where).map(x => x.presence.seat));
    const freeSeats = [...Array(n).keys()].filter(k => !used.has(k));
    if (!freeSeats.length) return;
    const seat = freeSeats[Math.floor(Math.random() * freeSeats.length)];
    s.presence = { where, seat, since: now, until: now + Math.min(free, (3 + Math.random() * 5) * 60000), read: 0 };
    b.fatigue = 0;
    this.emit("break", a.id, { where });
  }

  social(now) {
    const arrived = [];
    for (const a of AGENTS) {
      const s = this.state.agents[a.id], p = s.presence;
      if (p.where === "desk") continue;
      if (now > p.until) { s.presence = { where: "desk", seat: -1, since: now, until: 0 }; this.emit("back", a.id); continue; }
      if (now - p.since < 15000) continue;              // still walking there
      if (p.where === "library" && now - (p.read || 0) > 50000) {
        p.read = now;
        if (Math.random() < 0.6) {                        // study the trading library (evidence-checked)
          const r = studyBook(s.brain, k => this.journal.evidence(k));
          const txt = `📚 ${r.book.title}` + (r.adopted.length ? ` — ${r.adopted.length} rule(s) to shadow test` : r.rejected.length ? " — journal disagrees, skipped" : "");
          s.brain.memory.unshift({ t: now, text: `Studied "${r.book.title}"` + (r.rejected.length ? " (rejected: journal shows negative edge)" : "") });
          if (s.brain.memory.length > 25) s.brain.memory.length = 25;
          this.activity[a.id] = { kind: "read", text: txt, until: now + 12000 };
          this.emit("study", a.id, { book: r.book.title, adopted: r.adopted.length });
          const lv = gainXp(s.brain, 12); if (lv) this.emit("levelup", a.id, { level: lv });
        } else if (news.items.length) {
          const r = readNews(s.brain, news);
          this.activity[a.id] = { kind: "read", text: r.headline ? "📰 " + r.headline : "Reading the news", until: now + 12000 };
          this.emit("read", a.id, { headline: r.headline });
          if (r.level) this.emit("levelup", a.id, { level: r.level });
        }
      }
      if (p.where === "lounge") arrived.push(a);
    }
    if (arrived.length >= 2 && now - this.lastChatAt > 18000) {
      this.lastChatAt = now;
      const i = Math.floor(Math.random() * arrived.length);
      let j = Math.floor(Math.random() * (arrived.length - 1)); if (j >= i) j++;
      let [A, B] = [arrived[i], arrived[j]];
      const sA = this.state.agents[A.id], sB = this.state.agents[B.id];
      const stronger = (sA.brain.level * 1000 + this.equity(A.id)) >= (sB.brain.level * 1000 + this.equity(B.id));
      const [T, L] = stronger ? [A, B] : [B, A];
      const sT = this.state.agents[T.id], sL = this.state.agents[L.id];
      const res = teach({ brain: sT.brain }, { brain: sL.brain, baseKeys: baseKeys.get(L.id) }, T.name, L.name, k => this.journal.evidence(k));
      this.activity[T.id] = { kind: "chat", text: res.msg, until: now + 9000, with: L.id };
      this.activity[L.id] = { kind: "chat", text: ["Noted, thanks!", "Makes sense 👍", "I'll try that", "Good one!"][Math.floor(Math.random() * 4)], until: now + 9000, with: T.id };
      this.emit("chat", T.id, { to: L.id, msg: res.msg });
      if (res.lvT) this.emit("levelup", T.id, { level: res.lvT });
      if (res.lvL) this.emit("levelup", L.id, { level: res.lvL });
    }
  }

  /* ---------- daily loss limit + weekly evolution ---------- */
  dailyAndEvolution(now) {
    if (now - (this._dayCheck || 0) > 30000) {
      this._dayCheck = now;
      const today = wibDate(now);
      for (const a of AGENTS) {
        const s = this.state.agents[a.id];
        const eqNow = this.equity(a.id);
        const rk = s.risk = s.risk || { peak: eqNow, halted: false, haltedAt: 0, halts: 0 };
        if (!rk.halted) {
          rk.peak = Math.max(rk.peak, eqNow);
          if (eqNow < rk.peak * (1 - MAX_DD)) { rk.halted = true; rk.haltedAt = now; rk.halts++; this.emit("riskhalt", a.id, { dd: eqNow / rk.peak - 1 }); }
        } else if (now - rk.haltedAt > HALT_COOL) { rk.halted = false; rk.peak = eqNow; this.emit("riskresume", a.id, {}); }
        if (!s.day || s.day.date !== today) s.day = { date: today, start: this.equity(a.id), stopped: false };
        else if (!s.day.stopped && this.equity(a.id) < s.day.start * (1 - DAILY_LOSS_LIMIT)) {
          s.day.stopped = true;
          this.emit("dailystop", a.id, { pct: (this.equity(a.id) / s.day.start - 1) });
        }
      }
    }
    if (now - this.state.lastEvolveAt > EVOLVE_EVERY) { this.state.lastEvolveAt = now; this.evolve(); }
    { const d = wibDate(now), w = new Date(now + 7 * 3600000); if (this.state.dailyEvoDay !== d && (w.getUTCHours() * 60 + w.getUTCMinutes()) >= DAILY_EVO_H * 60 + DAILY_EVO_M) { this.state.dailyEvoDay = d; try { this.dailyEvolve(now); } catch (e) { console.error("dailyEvolve", e); } } }
    try { this.auto.tick(now, now - this.auto.lastSave > 30 * 60000 ? suggestions(this.journal.lab()) : null, this.proposals); } catch (e) { console.error("autolearn", e); }
    if (now - (this._bkAt || 0) > 5 * 60000) { this._bkAt = now; try { this.save(); this.journal.save(); this.shadow.save(); this.shadowWide.save(); this.skips.save(); const b = hourlyBackup(this.dataDir, now); if (b) console.log("[backup]", b); } catch (e) { console.error("backup", e.message); } }
    if (this.hourLearn) { const r = this.hourLearn.tick(now); if (r) console.log("[hourlearn]", r.hour, "agents", r.agents.verdict, "qf", r.qf.verdict); }
    if (now - this.lastGateAt > 10 * 60000) { this.lastGateAt = now; try { this.gateCheck(); } catch (e) { console.error("gate", e); } }
    const day = new Date(now + 7 * 3600000).toISOString().slice(0, 10);
    if (!this.proposals || this.proposals.day !== day) { try { this.proposals = buildProposals(this.journal, this.shadow, this.skips); writeDaily(this.dataDir, this.proposals);
        try { buildDraft(suggestions(this.journal.lab()), this.proposals, now); } catch (e) { console.error("worker draft", e.message); } } catch (e) { console.error("proposals", e); this.proposals = { day, error: String(e), proposals: [] }; } }
  }

  /** one-time evidence-based WEIGHT shift (review 2026-11-12, journal n>=30, n<100 so no hard rule):
   *  ATR 0.3-1.6% WR 82% n=38 (+31 pt) -> x1.30 · ATR 0.5-2.5% WR 70% n=57 -> x1.20 · RSI 30-50 WR 42% n=36 (-9 pt) -> x0.85.
   *  Agents that do not use ATR 0.5-2.5% get it as a CANDIDATE (shadow gate, 30 trades OOS) instead of a weight.
   *  Logged to data/brain-shifts.jsonl with the arena WR baseline so the effect can be measured afterwards. */
  applyBrainShift1() {
    if (this.state.brainShift1) return;
    const SHIFT = { "atr0.3_1.6": 1.3, "atr0.5_2.5": 1.2, "rsi30_50": 0.85 }, J = this.journal.filled(), changed = [];
    for (const a of AGENTS) { const b = this.state.agents[a.id].brain; if (!b) continue; const ch = {};
      for (const [k, f] of Object.entries(SHIFT)) if (b.weights && b.weights[k] != null) { const old = b.weights[k]; b.weights[k] = +Math.max(0.2, Math.min(4, old * f)).toFixed(3); ch[k] = [old, b.weights[k]]; }
      if (!(b.weights && b.weights["atr0.5_2.5"] != null) && propose(b, "atr0.5_2.5", "review 12/11 (WR 70%, n=57)")) ch["atr0.5_2.5"] = "kandidat";
      if (Object.keys(ch).length) { b.memory.unshift({ t: Date.now(), text: "Review 12/11: bobot ATR dinaikkan, RSI 30-50 diturunkan (bukti jurnal n≥30, belum aturan wajib)" }); changed.push({ id: a.id, name: a.name, ch }); } }
    const base = { n: J.length, wr: J.length ? J.filter(r => r.win).length / J.length : null };
    this.state.brainShift1 = { t: Date.now(), base, agents: changed.length };
    fs.appendFileSync(path.join(this.dataDir, "brain-shifts.jsonl"), JSON.stringify({ t: Date.now(), id: "shift1", shift: SHIFT, baseline: base, changed }) + "\n");
    console.log("[brainShift1]", changed.length, "agents", JSON.stringify(base));
  }
  /** effect of shift1: arena WR on trades closed after vs before (filled only) */
  shiftView() { const S = this.state.brainShift1; if (!S) return null; const J = this.journal.filled(), after = J.filter(r => r.t >= S.t), before = J.filter(r => r.t < S.t);
    const wr = x => x.length ? x.filter(r => r.win).length / x.length : null; return { t: S.t, agents: S.agents, before: { n: before.length, wr: wr(before) }, after: { n: after.length, wr: wr(after) } }; }

  /** DAILY evolution: each agent grows its own playbook from real evidence (no rotation).
   *  a) per-regime memory (last 30 days of its own filled trades)
   *  b) rule candidates found in its SKIPPED signals (skips that would have won) -> shadow gate, needs 30 trades OOS
   *  c) weight nudges only for rules with >= 30 own trades behind them (+/-10% max per day) */
  dailyEvolve(now = Date.now()) {
    const wr = xs => xs.length ? xs.filter(x => x.win).length / xs.length : null, since = now - 30 * 864e5, log = [];
    for (const a of AGENTS) {
      const s = this.state.agents[a.id], b = s.brain; if (!b) continue;
      const J = this.journal.filled().filter(r => r.agent === a.id && r.t >= since), ch = [];
      b.regimeMem = {}; for (const r of J) { const m = b.regimeMem[r.regime || "range"] = b.regimeMem[r.regime || "range"] || { n: 0, w: 0 }; m.n++; if (r.win) m.w++; }
      const SK = this.skips.resolved(a.id, since), skWr = wr(SK);
      if (SK.length >= RULE_MIN_N) {
        const keys = new Set(SK.flatMap(r => Object.keys(r.rules || {})));
        const best = [...keys].map(k => { const t = SK.filter(r => r.rules && r.rules[k] === true); return { k, n: t.length, edge: t.length ? wr(t) - skWr : 0 }; })
          .filter(x => x.n >= RULE_MIN_N && x.edge >= 0.1 && !b.learned.includes(x.k)).sort((x, y) => y.edge - x.edge)[0];
        if (best && propose(b, best.k, "skip ledger")) ch.push(`kandidat rule dari skip: ${best.k} (+${Math.round(best.edge * 100)} poin, n=${best.n})`);
      }
      const base = wr(J);
      if (J.length >= RULE_MIN_N) for (const k of Object.keys(b.weights || {})) {
        const t = J.filter(r => r.rules && r.rules[k] === true); if (t.length < RULE_MIN_N) continue;
        const edge = wr(t) - base, f = Math.max(0.9, Math.min(1.1, 1 + edge)); if (Math.abs(f - 1) < 0.02) continue;
        b.weights[k] = +Math.max(0.2, Math.min(4, b.weights[k] * f)).toFixed(3); ch.push(`${k} ${f > 1 ? "+" : ""}${Math.round((f - 1) * 100)}% (n=${t.length})`);
      }
      const rm = Object.entries(b.regimeMem).map(([k, v]) => `${k} ${v.w}/${v.n}`).join(", ");
      b.memory.unshift({ t: now, text: `Evolusi harian: ${ch.length ? ch.join("; ") : "belum ada perubahan (butuh ≥ " + RULE_MIN_N + " trade per rule)"}${rm ? " · memori rezim: " + rm : ""}` }); if (b.memory.length > 25) b.memory.length = 25;
      log.push({ id: a.id, name: a.name, trades30d: J.length, skips30d: SK.length, changes: ch, regimes: b.regimeMem });
    }
    this.state.lastDailyEvo = { t: now, changed: log.filter(l => l.changes.length).length };
    try { fs.mkdirSync(path.join(this.dataDir, "evolution"), { recursive: true }); fs.writeFileSync(path.join(this.dataDir, "evolution", wibDate(now) + ".json"), JSON.stringify({ t: now, type: "daily", agents: log }, null, 1)); } catch (e) { console.error("dailyevo log", e.message); }
    this.emit("dailyevo", null, { changed: this.state.lastDailyEvo.changed });
  }

  evolve() {
    // rank by last-7-day performance; bottom 3 inherit a mutated copy of the top 3 brains
    // rank by risk-adjusted weekly result: return / max drawdown (not raw P&L)
    const perf = AGENTS.map(a => {
      const s = this.state.agents[a.id], h = s.hist.filter(x => x[0] >= Date.now() - EVOLVE_EVERY);
      const pts = [...h.map(x => x[1]), this.equity(a.id)], r = pts[pts.length - 1] / (pts[0] || 1000) - 1;
      let pk = pts[0] || 1000, dd = 0; for (const v of pts) { pk = Math.max(pk, v); dd = Math.max(dd, 1 - v / pk); }
      return { a, s, r, dd, score: r / Math.max(0.01, dd) };
    }).sort((x, y) => y.score - x.score);
    const mutate = w => +Math.max(0.2, Math.min(4, w * (0.9 + Math.random() * 0.2))).toFixed(3);
    const N = Math.max(3, Math.min(5, perf.filter(p => p.score < 0).length));   // 3–5 worst get replaced
    for (let i = 0; i < N; i++) {
      const top = perf[i], low = perf[perf.length - 1 - i];
      const b = low.s.brain, src = top.s.brain;
      b.weights = Object.fromEntries(Object.entries(src.weights).map(([k, w]) => [k, mutate(w)]));
      b.rw = JSON.parse(JSON.stringify(src.rw));
      b.learned = [...new Set([...b.learned, ...src.learned])];
      b.minAdj = src.minAdj; b.riskMul = Math.min(1, src.riskMul); b.cand = {};
      b.memory.unshift({ t: Date.now(), text: `Evolution: inherited ${top.a.name}'s playbook (weekly bottom ${N}, return/drawdown ${low.score.toFixed(2)} vs ${top.score.toFixed(2)})` });
      this.emit("evolve", low.a.id, { from: top.a.id, r: low.r, fromR: top.r });
    }
    this.state.lastEvolution = { t: Date.now(), n: N, ranking: perf.map(p => ({ id: p.a.id, r: p.r, dd: p.dd, score: p.score })) };
    try { fs.appendFileSync(path.join(this.dataDir, "evolution-log.jsonl"), JSON.stringify({ t: Date.now(), n: N,
      pairs: Array.from({ length: N }, (_, i) => ({ to: perf[perf.length - 1 - i].a.name, from: perf[i].a.name, toScore: +perf[perf.length - 1 - i].score.toFixed(2), fromScore: +perf[i].score.toFixed(2) })),
      ranking: perf.map(p => ({ id: p.a.id, r: +p.r.toFixed(4), dd: +p.dd.toFixed(4), score: +p.score.toFixed(2) })) }) + "\n"); } catch (e) { console.error("evolog", e.message); }
  }

  /** champion vs challenger gate: a candidate rule is adopted only if, on data that arrived AFTER it was proposed
   *  (out-of-sample), signals where the rule was true beat all signals by >= 2 points with >= MIN_N trades. */
  gateCheck() {
    const now = Date.now();
    for (const a of AGENTS) {
      const s = this.state.agents[a.id], b = s.brain; migrateBrain(b); daySnapshot(b);
      for (const [k, c] of Object.entries(b.cand)) {
        const rows = [...this.journal.filled().filter(r => r.t >= c.t0).map(r => ({ win: r.win, rules: r.rules || {} })), ...this.skips.resolved(null, c.t0)];
        const ch = rows.filter(r => r.rules[k] === true), wrAll = rows.length ? rows.filter(r => r.win).length / rows.length : 0, wrCh = ch.length ? ch.filter(r => r.win).length / ch.length : 0;
        c.n = ch.length; c.wrCh = wrCh; c.wrAll = wrAll;
        let res = null;
        if (ch.length >= MIN_N) res = wrCh - wrAll >= 0.02 ? "ADOPTED" : "REJECTED";
        else if (now - c.t0 > 21 * 86400000) res = "EXPIRED";
        if (!res) continue;
        delete b.cand[k];
        if (res === "ADOPTED") { b.learned.push(k); b.weights[k] = +Math.min(2.5, 1 + (wrCh - wrAll) * 4).toFixed(3); }
        b.gate.unshift({ t: now, rule: k, res, n: ch.length, wrCh, wrAll, src: c.src }); if (b.gate.length > 20) b.gate.length = 20;
        b.memory.unshift({ t: now, text: `Shadow gate: "${k}" ${res} (challenger ${(wrCh * 100).toFixed(0)}% vs champion ${(wrAll * 100).toFixed(0)}%, n=${ch.length})` });
      }
      // too cautious? compare skipped-but-would-have-won with what the agent actually took
      // 2026-11-21 fix: compare like-for-like. Skips are judged "TP1 before SL" (no fees), so the agent's own
      // trades must be too — the old net-PnL win rate made almost every agent look "too cautious".
      const ownT = this.journal.filled().filter(r => r.agent === a.id), tpN = ownT.filter(r => /TP/.test(r.reason || "")).length,
        slN = ownT.filter(r => !/TP/.test(r.reason || "") && /SL|LIQ|stop/i.test(r.reason || "")).length;
      if (!s.minAdjFix1121) { s.minAdjFix1121 = now; if (b.minAdj < 0) { b.memory.unshift({ t: now, text: `Reset selectivity ${b.minAdj} → 0 (old too-cautious check was biased)` }); b.minAdj = 0; } }
      const sk = this.skips.stats(a.id), closedN = tpN + slN, own = closedN ? tpN / closedN : null;
      if (sk.filled >= MIN_N && own != null && closedN >= 10) {
        if (sk.wr > own + 0.08 && (!s.cautionAt || now - s.cautionAt > 86400000)) { b.minAdj = Math.max(-30, b.minAdj - 2); s.cautionAt = now; b.memory.unshift({ t: now, text: `Too cautious: skipped signals won ${(sk.wr * 100).toFixed(0)}% vs my ${(own * 100).toFixed(0)}% → less selective (${b.minAdj})` }); }
        else if (sk.wr < own - 0.08 && (!s.cautionAt || now - s.cautionAt > 86400000)) { b.minAdj = Math.min(40, b.minAdj + 1); s.cautionAt = now; b.memory.unshift({ t: now, text: `Good skips: skipped signals only won ${(sk.wr * 100).toFixed(0)}% → keep filtering (${b.minAdj})` }); }
      }
      if (b.memory.length > 25) b.memory.length = 25;
    }
  }

  async runScan(id) {
    this.scanning = true;
    const a = byId.get(id);
    const s = this.state.agents[id];
    try {
      const active = s.trades.length;
      if (active >= a.maxPos) {
        this.activity[id] = { kind: "full", text: `Max ${a.maxPos} positions — holding`, until: Date.now() + 4000 };
        return;
      }
      if (this.state.kill && this.state.kill.on) {
        this.activity[id] = { kind: "skip", text: "KILL SWITCH on — no new trades", until: Date.now() + 8000 };
        return;
      }
      if (s.risk && s.risk.halted) {
        this.activity[id] = { kind: "skip", text: "Risk desk: halted at -10% drawdown (72h cool-off)", until: Date.now() + 8000 };
        return;
      }
      if (s.day && s.day.stopped) {
        this.activity[id] = { kind: "skip", text: "Daily loss limit hit — done for today", until: Date.now() + 8000 };
        return;
      }
      const shortOnly = regime.name === "crash" && a.skill !== "degen";   // BTC crashing: no new longs, shorts allowed
      this.activity[id] = { kind: "scanning", text: "Scanning market…", until: Date.now() + 30000 };
      this.emit("scan", id);
      const res = await scanMarket();
      if (res && res.ok) this.lastScan = { at: Date.now(), res };   // shared with the Talent Scout tower (no extra API load)
      s.stats.scans++;
      { const d = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10); this.scanDay = this.scanDay && this.scanDay.d === d ? this.scanDay : { d, n: 0 }; this.scanDay.n++; }
      { const lv = onScan(s.brain); if (lv) this.emit("levelup", id, { level: lv }); }
      if (!res.ok) {
        this.activity[id] = { kind: "idle", text: "Market data unavailable", until: Date.now() + 4000 };
        return;
      }
      const held = new Set(s.trades.map(t => t.sym));
      const reviewed = res.data
        .filter(sig => !held.has(sig.sym))
        .map(sig => {
          const cx = { news: coinNews(sig.base), mood: news.mood, regime: regime.name };
          // agents trade the side QF v1.5.0 publishes for this coin, like a real user (no longs while BTC crashes)
          const side = sig.side === "SHORT" ? -1 : 1;
          const an = analyze(a, sig, prices.get(sig.sym), s.brain, cx, side);
          if (shortOnly && side > 0) an.take = false;
          const P = this.state.policy || {};
          if (an.take && P.noLongBtcUp && side > 0 && regime.emaUp) { an.take = false; an.policy = "policy: no LONG, BTC up"; }
          if (an.take && P.minRR && an.rr != null && an.rr < P.minRR) { an.take = false; an.policy = `policy: R:R<${P.minRR}`; }
          if (an.take && (P.skip || []).includes((side > 0 ? "long" : "short") + ":" + regime.name)) { an.take = false; an.policy = "policy: skip in this regime"; }
          // 2026-11-21: no LONG while BTC regime is bear (QF shadow: LONG·bear n49 WR 26% PF 0.54; arena LONG·bear net negative)
          if (an.take && side > 0 && regime.name === "bear") { an.take = false; an.policy = "policy: no LONG in bear"; }
          // 2026-11-18: grade A only (shadow 9–17 Nov: B/C lost on both sides). LONG and SHORT both stay.
          if (an.take && gradeOf(sig, side, regime.name).grade !== "A") { an.take = false; an.policy = "policy: grade A only"; }
          if (an.take) { const g = riskGate(sig.base); if (g.block) { an.take = false; an.policy = g.macro ? `news gate: macro ${g.macro} ±30m` : "news gate: " + g.coin; } }
          return { sig, an };
        })
        .sort((x, y) => y.an.score - x.an.score);
      s.stats.analysed += reviewed.length;

      let slots = a.maxPos - active, opened = [];
      for (const { sig, an } of reviewed) {
        if (!an.take || slots <= 0) continue;
        const tr = this.openTrade(id, sig, an);
        if (tr) { opened.push(tr); slots--; }
      }
      s.stats.skipped += reviewed.length - opened.length;
      const why = an => an.policy ? an.policy : !an.take ? (shortOnly && an.side > 0 ? "BTC crash: no long" : an.score < an.minScore ? `score ${an.score}<${an.minScore}` : "hard rule failed") : "no free slot";
      for (const { sig, an } of reviewed) if (!opened.some(t => t.sym === sig.sym)) { try { this.skips.add(id, sig, an, regime.name, why(an)); } catch (_) {} }

      const best = reviewed[0];
      const thought = {
        t: Date.now(),
        verdict: opened.length ? `Opened ${opened.map(t => `${t.base} ${t.side < 0 ? "SHORT" : "LONG"}`).join(", ")}` : shortOnly ? "BTC crashing — only shorts allowed, none met my rules" : "No setup met my rules — skip",
        coins: reviewed.map(({ sig, an }) => { const taken = opened.some(t => t.sym === sig.sym); return { base: sig.base, score: an.score, side: an.side < 0 ? "short" : "long", take: an.take && taken, grade: gradeOf(sig, an.side, regime.name).grade, why: taken ? "taken" : why(an) }; }),
        focus: best ? { base: best.sig.base, score: best.an.score, side: best.an.side < 0 ? "short" : "long", notes: best.an.notes } : null,
      };
      s.lastThought = thought;
      this.activity[id] = { kind: opened.length ? "opened" : "skip", text: thought.verdict, until: Date.now() + 9000, thought };
      this.emit("analysis", id, { verdict: thought.verdict, opened: opened.map(t => t.base), skipped: reviewed.length - opened.length });
      this.maybeBreak(a, s);
    } catch (e) {
      this.activity[id] = { kind: "idle", text: "Scan error", until: Date.now() + 4000 };
    } finally {
      this.scanning = false;
    }
  }

  openTrade(id, sig, an) {
    const a = byId.get(id);
    const s = this.state.agents[id];
    const { legsPx, avg, sl, breakeven } = an.plan;
    let tps = an.plan.tps;
    if (this.state.policy && this.state.policy.exitTp1 && tps.length > 1) tps = [{ price: tps[0].price, frac: 1, done: false }];   // auto-learned: all-out at TP1
    const side = an.plan.side || 1;
    const eq = this.equity(id);
    const free = eq - this.usedMargin(id);
    const slDist = side * (avg - sl) / avg;
    if (!(slDist > 0)) return null;
    let notional = (eq * Math.min(RISK_MAX_PCT, a.risk * (s.brain.riskMul || 1)) / 100) / slDist;   // adaptive sizing, capped at 1% risk
    notional = Math.min(notional, (eq * a.lev) / a.maxPos);        // per-slot cap
    notional = Math.min(notional, free * a.lev * 0.95);            // margin available
    if (notional < 10) return null;
    const legNotional = notional / legsPx.length;
    const tr = {
      id: uid(), sym: sig.sym, base: sig.base, lev: a.lev, side, createdAt: Date.now(),
      expiresAt: Date.now() + a.ttlH * 3600000, openedAt: 0,
      legs: legsPx.map(price => ({ price, qty: legNotional / price, filled: false })),
      tps, sl, slInit: sl, breakeven: true, beLive: !breakeven, score: an.score, notes: an.notes.map(n => ({ key: n.key, ok: n.ok })),
      allRules: an.all, regime: regime.name, qfRisk: sig.risk, atr: sig.ctx.atr || sig.ctx.atrPct * sig.price, hi: 0, lo: 0, trailed: false,
      mtf: sig.ctx.trend4h, funding: sig.ctx.funding, skill: a.skill, qfVersion: sig.qfVersion || "1.4.3",
      qty: 0, filledQty: 0, avg: 0, margin: 0, liq: 0, realized: 0, fees: 0, tpHit: 0,
      signal: side > 0 ? { price: sig.price, entries: sig.entries, targets: sig.targets, sl: sig.sl } : { price: sig.price, entries: sig.short.entries, targets: sig.short.targets, sl: sig.short.sl },
    };
    s.trades.push(tr);
    s.stats.opened++;
    this.emit("order", id, { sym: tr.base, lev: a.lev, side: side < 0 ? "short" : "long", legs: tr.legs.length, notional: Math.round(notional) });
    return tr;
  }

  /* ---------- price tick: fills / exits ---------- */
  tick() {
    const now = Date.now();
    for (const a of AGENTS) {
      const s = this.state.agents[a.id];
      for (const tr of [...s.trades]) {
        const p = prices.get(tr.sym);
        if (!p) continue;

        const D = tr.side || 1;
        const reached = (x, lvl) => D > 0 ? x >= lvl : x <= lvl;   // x is at/beyond lvl in the trade's favour
        const hitAdv = (x, lvl) => D > 0 ? x <= lvl : x >= lvl;    // x is at/beyond lvl against the trade

        // 1) exits on an open position
        if (tr.qty > 0) {
          // ATR trailing stop: arms after TP1 or once price runs 1.5 ATR in our favour
          if (D > 0) tr.hi = Math.max(tr.hi || 0, p); else tr.lo = Math.min(tr.lo || Infinity, p);
          const ext = D > 0 ? tr.hi : tr.lo;
          if (tr.atr > 0 && (tr.tpHit >= 1 || reached(ext, tr.avg + D * 1.5 * tr.atr))) {
            const trail = ext - D * 1.8 * tr.atr;
            if (reached(trail, tr.sl) && trail !== tr.sl && hitAdv(trail, p) && trail !== p) { tr.sl = trail; tr.trailed = true; }
          }
          // a stop placed before the liquidation price triggers first
          if (hitAdv(p, tr.sl) && reached(tr.sl, tr.liq) && tr.sl !== tr.liq) { this.close(a, s, tr, D > 0 ? Math.max(p, tr.liq) : Math.min(p, tr.liq), tr.qty, tr.trailed && reached(tr.sl, tr.avg) && tr.sl !== tr.avg ? "trail" : reached(tr.sl, tr.avg) ? "breakeven" : "stop", FEE_TAKER); continue; }
          if (hitAdv(p, tr.liq)) { this.close(a, s, tr, tr.liq, tr.qty, "liquidated", 0); continue; }
          for (let i = 0; i < tr.tps.length; i++) {
            const tp = tr.tps[i];
            if (tp.done || !reached(p, tp.price) || tr.qty <= 0) continue;
            tp.done = true;
            const last = i === tr.tps.length - 1;
            const q = last ? tr.qty : Math.min(tr.qty, tr.filledQty * tp.frac);
            tr.tpHit = i + 1;
            this.close(a, s, tr, tp.price, q, `tp${i + 1}`, FEE_MAKER, `TP${i + 1}`);
            if (i === 0) {
              for (const l of tr.legs) if (!l.filled) l.cancelled = true;
              tr.legs = tr.legs.filter(l => l.filled);
              if (tr.breakeven && tr.qty > 0) tr.sl = tr.avg * (1 + D * 0.0015);
            }
          }
          if (tr.qty > 0 && now - tr.openedAt > a.maxHoldH * 3600000) { this.close(a, s, tr, p, tr.qty, "timeout", FEE_TAKER); continue; }
        }
        if (!s.trades.includes(tr)) continue;

        // 2) pending entry fills
        for (const l of tr.legs) {
          if (l.filled || !hitAdv(p, l.price)) continue;
          l.filled = true;
          const cost = l.qty * l.price;
          tr.avg = (tr.avg * tr.qty + cost) / (tr.qty + l.qty);
          tr.qty += l.qty; tr.filledQty += l.qty;
          tr.margin += cost / tr.lev;
          tr.liq = liqPrice(tr.avg, tr.lev, D);
          const fee = cost * FEE_MAKER; tr.fees += fee; s.balance -= fee; s.stats.fees += fee;
          if (!tr.openedAt) tr.openedAt = now;
          this.emit("fill", a.id, { sym: tr.base, price: l.price, lev: tr.lev, leg: tr.legs.indexOf(l) + 1 });
        }

        // 3) never filled: missed (ran to TP1) or expired
        if (tr.filledQty === 0) {
          // the whole move played out without us (price beyond the final target) -> missed
          if (reached(p, tr.tps[tr.tps.length - 1].price) && reached(p, tr.signal.price * (1 + D * 0.015))) this.drop(a, s, tr, "missed");
          else if (now > tr.expiresAt) this.drop(a, s, tr, "expired");
        } else if (tr.qty > 0 && now > tr.expiresAt) {
          // after TTL stop adding: cancel the unfilled legs, keep managing the position
          if (tr.legs.some(l => !l.filled)) tr.legs = tr.legs.filter(l => l.filled);
        }
      }
    }
    this.sampleHistory(now);
  }

  close(a, s, tr, price, q, reason, feeRate, label) {
    if (q <= 0) return;
    const share = q / tr.qty;
    let pnl = (price - tr.avg) * q * (tr.side || 1);
    if (reason === "liquidated") pnl = -tr.margin * share;
    const fee = price * q * feeRate;
    const marginOut = tr.margin * share;
    tr.qty -= q; tr.margin -= marginOut;
    if (tr.qty < 1e-12) { tr.qty = 0; tr.margin = 0; }
    tr.realized += pnl; tr.fees += fee;
    s.balance += pnl - fee; s.stats.fees += fee; s.stats.realized += pnl - fee;
    this.emit(reason === "liquidated" ? "liq" : reason.startsWith("tp") ? "tp" : reason === "stop" ? "sl" : "exit", a.id, {
      sym: tr.base, reason: label || reason, price, pnl: pnl - fee, roe: marginOut > 0 ? (pnl - fee) / marginOut : 0,
    });
    if (tr.qty === 0) this.finish(a, s, tr, reason);
  }

  finish(a, s, tr, reason) {
    s.trades = s.trades.filter(t => t !== tr);
    const net = tr.realized - tr.fees;
    if (reason === "liquidated") s.stats.liqs++;
    if (net >= 0) s.stats.wins++; else s.stats.losses++;
    const marginUsed = tr.legs.filter(l => l.filled).reduce((m, l) => m + l.qty * l.price / tr.lev, 0);
    s.closed.unshift({
      id: tr.id, sym: tr.sym, base: tr.base, lev: tr.lev, side: tr.side < 0 ? "short" : "long", avg: tr.avg, net,
      roe: marginUsed > 0 ? net / marginUsed : 0, reason: reason === "stop" ? "SL" : reason === "liquidated" ? "LIQ" : reason.toUpperCase(),
      tpHit: tr.tpHit, openedAt: tr.openedAt, closedAt: Date.now(), be: !!tr.beLive,
    });
    if (s.closed.length > CLOSED_MAX) s.closed.length = CLOSED_MAX;
    const lv = learnFromTrade(s.brain, tr.notes, s.closed[0].roe, s.closed[0].reason, tr.regime, (k, rg) => this.journal.evidence(k, rg));
    this.journalRow(a, tr, s.closed[0].reason, net, s.closed[0].roe, true);
    this.emit("learn", a.id, { sym: tr.base, win: net >= 0, text: s.brain.memory[0] ? s.brain.memory[0].text : "" });
    if (lv) this.emit("levelup", a.id, { level: lv });
  }

  /** kill switch: on = stop new trades, cancel pending orders, close every open position at market (paper) */
  setKill(on, by = "admin") {
    this.state.kill = { on: !!on, at: Date.now(), by };
    if (on) for (const a of AGENTS) {
      const s = this.state.agents[a.id];
      for (const tr of [...s.trades]) {
        const p = prices.get(tr.sym);
        if (tr.qty > 0 && p) this.close(a, s, tr, p, tr.qty, "exit", FEE_TAKER, "KILL SWITCH");
        else if (tr.qty <= 0) this.drop(a, s, tr, "kill switch");
      }
    }
    this.emit(on ? "killon" : "killoff", null, { by });
    try { this.save(); } catch (_) {}
    return this.riskView();
  }
  riskView() {
    const agents = AGENTS.map(a => { const s = this.state.agents[a.id], eq = this.equity(a.id), rk = s.risk || { peak: eq };
      return { id: a.id, name: a.name, riskPct: Math.min(RISK_MAX_PCT, a.risk * (s.brain.riskMul || 1)), equity: eq, peak: rk.peak, dd: rk.peak ? eq / rk.peak - 1 : 0,
        halted: !!rk.halted, haltedUntil: rk.halted ? rk.haltedAt + HALT_COOL : 0, halts: rk.halts || 0 }; });
    return { rules: { maxRiskPct: RISK_MAX_PCT, maxDD: MAX_DD, coolHours: HALT_COOL / 3600000, paperDays: 30 }, kill: this.state.kill || { on: false },
      paperSince: this.state.startedAt, halted: agents.filter(x => x.halted).length, agents };
  }

  drop(a, s, tr, why) {
    s.trades = s.trades.filter(t => t !== tr);
    this.emit("cancel", a.id, { sym: tr.base, reason: why });
    this.journalRow(a, tr, why.toUpperCase(), 0, 0, false);
  }

  journalRow(a, tr, reason, net, roe, filled) {
    this.journal.add({
      t: Date.now(), agent: a.id, skill: a.skill, lev: tr.lev, sym: tr.base, regime: tr.regime || "range", side: tr.side < 0 ? "short" : "long",
      reason: tr.tpHit && !reason.startsWith("TP") ? `TP${tr.tpHit}+${reason}` : reason,
      filled, win: filled && net >= 0, net: +net.toFixed(4), roe: +roe.toFixed(4),
      legsFilled: tr.legs.filter(l => l.filled).length, legs: tr.legs.length, qfRisk: tr.qfRisk, mtf: tr.mtf, funding: tr.funding,
      holdMin: tr.openedAt ? Math.round((Date.now() - tr.openedAt) / 60000) : 0, rules: tr.allRules || {}, v: tr.qfVersion || "1.4.3",
    });
  }

  sampleHistory(now) {
    if (now - this.state.lastHistAt < HIST_EVERY_MS) return;
    this.state.lastHistAt = now;
    let tot = 0;
    for (const a of AGENTS) {
      const eq = this.equity(a.id); tot += eq;
      const h = this.state.agents[a.id].hist;
      h.push([now, +eq.toFixed(2)]);
      if (h.length > HIST_MAX) h.shift();
    }
    this.state.totalHist.push([now, +tot.toFixed(2)]);
    if (this.state.totalHist.length > HIST_MAX) this.state.totalHist.shift();
  }

  /* ---------- views ---------- */
  tradeView(tr) {
    const mark = prices.get(tr.sym) || null;
    const up = this.upnl(tr);
    return {
      id: tr.id, sym: tr.sym, base: tr.base, lev: tr.lev, side: tr.side < 0 ? "short" : "long", mark, avg: tr.avg, qty: tr.qty, margin: tr.margin,
      upnl: up, roe: tr.margin > 0 ? up / tr.margin : 0, sl: tr.sl, liq: tr.liq, tpHit: tr.tpHit, score: tr.score,
      initMargin: tr.legs.filter(l => l.filled).reduce((m, l) => m + l.qty * l.price / tr.lev, 0) || 0,
      reserved: tr.legs.filter(l => !l.filled).reduce((m, l) => m + l.qty * l.price / tr.lev, 0),
      notional: tr.qty * (mark || tr.avg), plannedAvg: tr.legs.reduce((s, l) => s + l.price, 0) / Math.max(1, tr.legs.length),
      status: tr.qty > 0 ? "open" : "pending",
      legs: tr.legs.map(l => ({ price: l.price, filled: l.filled })),
      tps: tr.tps.map(t => ({ price: t.price, done: t.done })),
      realized: tr.realized - tr.fees, createdAt: tr.createdAt, openedAt: tr.openedAt,
    };
  }

  live() {
    const agents = AGENTS.map(a => {
      const s = this.state.agents[a.id];
      const eq = this.equity(a.id);
      const closedN = s.stats.wins + s.stats.losses;
      return {
        id: a.id, eq, pnl: eq - START_EQUITY, pnlPct: (eq - START_EQUITY) / START_EQUITY,
        open: s.trades.filter(t => t.qty > 0).length, pending: s.trades.filter(t => t.qty === 0).length,
        winRate: closedN ? s.stats.wins / closedN : null, trades: closedN,
        nextScanAt: s.nextScanAt, activity: this.activity[a.id] || null,
        level: s.brain.level, xpPct: (s.brain.xp - xpForLevel(s.brain.level)) / Math.max(1, xpForLevel(s.brain.level + 1) - xpForLevel(s.brain.level)),
        presence: { where: s.presence.where, seat: s.presence.seat }, dayStop: !!(s.day && s.day.stopped), riskMul: s.brain.riskMul,
        ci: wilson(s.stats.wins, closedN), mdd: maxDD(s.hist, eq),
        scan: s.lastThought ? { t: s.lastThought.t, coins: (s.lastThought.coins || []).slice(0, 6).map(c => ({ b: c.base, s: c.side, g: c.grade || "—", ok: !!c.take, why: c.why || (c.take ? "taken" : "skip") })) } : null,
        mind: mind(s.brain),
        positions: s.trades.map(t => { const tp = t.tps.find(x => !x.done) || t.tps[t.tps.length - 1];
          return { base: t.base, roe: t.margin > 0 ? this.upnl(t) / t.margin : 0, upnl: this.upnl(t), status: t.qty > 0 ? "open" : "pending", lev: t.lev, side: t.side < 0 ? "short" : "long",
            mark: prices.get(t.sym) || null, entry: t.qty > 0 ? t.avg : t.legs[0].price, legs: t.legs.map(l => [l.price, l.filled ? 1 : 0]), tp: tp ? tp.price : null, tpHit: t.tpHit, sl: t.sl }; }),
      };
    });
    { // ranking 24h ago (from each agent's equity history) vs now
      const T = Date.now() - 24 * 3600000, old = agents.map(x => { const h = this.state.agents[x.id].hist; let v = null; for (const p of h) { if (p[0] <= T) v = p[1]; else break; } return { id: x.id, v: v == null ? (h[0] ? h[0][1] : START_EQUITY) : v }; });
      const r0 = new Map([...old].sort((a, b) => b.v - a.v).map((x, i) => [x.id, i + 1])), r1 = new Map([...agents].sort((a, b) => b.pnlPct - a.pnlPct).map((x, i) => [x.id, i + 1]));
      for (const x of agents) { x.rank24 = r0.get(x.id); x.rankNow = r1.get(x.id); }
    }
    return { t: Date.now(), feed: { ...feedStatus }, startedAt: this.state.startedAt, agents, regime: { name: regime.name, chg4h: regime.chg4h, chg24h: regime.chg24h }, evo: { daily: this.state.lastDailyEvo || null, nextDaily: (() => { const w = new Date(Date.now() + 7 * 3600000); const t = Date.UTC(w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate(), DAILY_EVO_H, DAILY_EVO_M) - 7 * 3600000; return t > Date.now() ? t : t + 864e5; })(), next: this.state.lastEvolveAt + EVOLVE_EVERY, last: this.state.lastEvolution ? { t: this.state.lastEvolution.t, n: this.state.lastEvolution.n } : null } };
  }

  detail(id) {
    const s = this.state.agents[id];
    if (!s) return null;
    return {
      id, stats: s.stats, balance: s.balance, equity: this.equity(id),
      trades: s.trades.map(t => this.tradeView(t)), closed: s.closed.slice(0, 40), hist: s.hist.slice(-600),
      byRegime: (() => { const m = {}; for (const r of this.journal.filled()) if (r.agent === id) { const k = { bull: "UP", bear: "DOWN", crash: "CRASH", range: "RANGE" }[r.regime] || "RANGE"; const x = m[k] || (m[k] = { n: 0, w: 0, pnl: 0 }); x.n++; if (r.win) x.w++; x.pnl += r.net; } return m; })(),
      skips: this.skips.stats(id), ci: wilson(s.stats.wins, s.stats.wins + s.stats.losses), mdd: maxDD(s.hist, this.equity(id)),
      lastThought: s.lastThought, brain: brainView(s.brain),
    };
  }

  newsView() { return { mood: news.mood, ok: news.ok, updatedAt: news.updatedAt, items: news.items.slice(0, 40).map(i => ({ title: i.title, s: i.s, src: i.src, t: i.t, cat: i.cat })) }; }

  /** live test (from 2026-11-10 12:45 WIB): every agent moves SL to entry after TP1. Compare with closes before that. */
  beView() {
    const START = Date.UTC(2026, 10, 10, 5, 45), all = AGENTS.flatMap(a => this.state.agents[a.id].closed || []);
    const st = xs => { const w = xs.filter(c => c.net >= 0), gw = w.reduce((a, c) => a + c.net, 0), gl = -xs.filter(c => c.net < 0).reduce((a, c) => a + c.net, 0);
      return { n: xs.length, wr: xs.length ? w.length / xs.length : null, pnl: xs.reduce((a, c) => a + c.net, 0), avgRoe: xs.length ? xs.reduce((a, c) => a + c.roe, 0) / xs.length : null, pf: gl > 0 ? gw / gl : null, tp1: xs.length ? xs.filter(c => c.tpHit >= 1).length / xs.length : null, be: xs.filter(c => c.reason === "BREAKEVEN").length }; };
    return { start: START, after: st(all.filter(c => c.closedAt >= START)), before: st(all.filter(c => c.closedAt < START)), target: 30 };
  }
  lab() { return { ...this.journal.lab(), hourly: this.hourLearn ? this.hourLearn.view() : [], beTest: this.beView(), autolearn: this.auto.view(), drafts: listDrafts(), proposals: this.proposals, gate: this.gateView(), evolution: this.state.lastEvolution || null, skipsAll: { n: this.skips.rows.length, resolved: this.skips.resolved().length, wr: (() => { const r = this.skips.resolved(); return r.length ? r.filter(x => x.win).length / r.length : null; })() }, library: libraryView(AGENTS.map(a => this.state.agents[a.id].brain), k => this.journal.evidence(k)), shadow: this.shadow.stats(), risk: this.riskView(), regime: { ...regime }, nextEvolveAt: this.state.lastEvolveAt + EVOLVE_EVERY, evoLog: this.evoLog(), brainShift: this.shiftView(), backup: lastBackup(this.dataDir) }; }
  evoLog() { try { return fs.readFileSync(path.join(this.dataDir, "evolution-log.jsonl"), "utf8").trim().split("\n").filter(Boolean).slice(-14).reverse().map(l => JSON.parse(l)); } catch (_) { return []; } }

  gateView() {
    const out = [];
    for (const a of AGENTS) { const b = this.state.agents[a.id].brain;
      for (const [k, c] of Object.entries(b.cand || {})) out.push({ agent: a.name, rule: label(k), st: "TESTING", n: c.n || 0, wrCh: c.wrCh, wrAll: c.wrAll, t: c.t0 });
      for (const g of (b.gate || []).slice(0, 3)) out.push({ agent: a.name, rule: label(g.rule), st: g.res, n: g.n, wrCh: g.wrCh, wrAll: g.wrAll, t: g.t }); }
    return out.sort((x, y) => y.t - x.t).slice(0, 40);
  }

  totals() {
    return { hist: this.state.totalHist.slice(-600), startEquity: START_EQUITY * AGENTS.length };
  }
}
