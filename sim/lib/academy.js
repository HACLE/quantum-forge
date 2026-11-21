// SCOUT TOWER -> ACADEMY pipeline (PAPER / backtest only — nothing here touches worker.js).
// Candidates come ONLY from agents that lived >= 5 days in the Scout Tower and passed there (see runTowerAcademy
// at the bottom). generateCandidates/runAcademy are the old config-generator path and are no longer used by any job.
// Academy: walk-forward backtest (train window -> unseen test window) over several months of Bybit
// history that spans bull/bear/sideways. A candidate graduates only if ALL FOUR gates pass on the
// UNSEEN test window:
//   1) TP1 win rate (TP1 / (TP1+SL), waits & misses excluded) beats the baseline by its Wilson lower bound
//   2) n >= 100 filled trades
//   3) profit factor > 1.2
//   4) max drawdown (10%-of-equity curve) <= MAX_DD
import fs from "node:fs";
import path from "node:path";
import { buildSamples } from "./replay.js";
import { levels, simulate, summarize, DEFAULT, rng } from "./qfsim.js";
import { ema } from "./indicators.js";

export const MIN_N = 100, MIN_PF = 1.3, MAX_DD = 0.25, TRAIN_FRAC = 0.7, WINDOW_DAYS = 180;
const EXIT = ["ladder", "tp1", "tp2", "tp12"], SL = ["qf", "atr"];

/** 95% Wilson lower bound of a win rate (so a lucky small sample cannot look like an edge) */
export function wilsonLo(w, n) { if (!n) return 0; const z = 1.96, p = w / n, d = 1 + z * z / n; return Math.max(0, (p + z * z / (2 * n) - z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / d); }

function rankAt(rc, idxBySym, K, T) {
  if (!rc.has(T)) { const v = []; for (const s in K) { const i = idxBySym[s].get(T); if (i == null || i < 24) continue; v.push([s, K[s].slice(i - 23, i + 1).reduce((a, x) => a + x[6], 0)]); } rc.set(T, new Map(v.sort((a, b) => b[1] - a[1]).map((x, k) => [x[0], k + 1]))); }
  return rc.get(T).get(T) || 999;
}

/** the filter catalog every candidate's genome references by key (declarative, so configs are plain JSON) */
export const FILTER_CATALOG = {
  none: () => true,
  onlyLong: f => !f.isS, onlyShort: f => f.isS,
  skipLongBtcUp: f => !(!f.isS && f.rn === "UP"), skipShortBtcUp: f => !(f.isS && f.rn === "UP"),
  skipCrash: f => f.rn !== "CRASH", onlyRange: f => f.rn === "RANGE",
  rrAbove03: f => f.rr >= 0.3, rrAbove05: f => f.rr >= 0.5,
  entryClose: f => f.dist <= 0.015, entryDeep: f => f.dist > 0.05,
  liquidTop30: f => f.rank <= 30, liquidTop80: f => f.rank <= 80,
  atrMid: f => f.atrPct >= 0.006 && f.atrPct <= 0.03,
  bbSided: f => f.isS ? f.pos >= 0.6 : f.pos <= 0.4,
  sameAsEma: f => f.isS ? !f.btcUp : f.btcUp,
};
export const FILTER_LABEL = {
  none: "Tanpa filter (baseline)", onlyLong: "Hanya LONG", onlyShort: "Hanya SHORT",
  skipLongBtcUp: "Skip LONG saat BTC naik", skipShortBtcUp: "Skip SHORT saat BTC naik",
  skipCrash: "Skip saat BTC crash", onlyRange: "Hanya saat BTC RANGE",
  rrAbove03: "R:R TP1 ≥ 0,3", rrAbove05: "R:R TP1 ≥ 0,5",
  entryClose: "Entry ≤ 1,5% dari harga", entryDeep: "Entry > 5% (pullback dalam)",
  liquidTop30: "Likuid: top-30 volume", liquidTop80: "Likuid: top-80 volume",
  atrMid: "ATR 0,6–3%", bbSided: "Posisi Bollinger berpihak", sameAsEma: "Searah tren EMA BTC",
};
const FKEYS = Object.keys(FILTER_CATALOG);
const pick = (xs, r) => xs[Math.floor(r() * xs.length)];
const A1 = ["Apex", "Nova", "Zenith", "Vertex", "Prime", "Quartz", "Lumen", "Onyx", "Cobalt", "Ridge"], A2 = ["Scout", "Hawk", "Falcon", "Sentinel", "Warden", "Ranger", "Pilot", "Marshal"];

/** Talent Scout: generate `n` candidate genomes (configs only — no training, no API calls) */
export function generateCandidates(n = 40, seed = Date.now()) {
  const r = rng(seed), out = [];
  for (let i = 0; i < n; i++) {
    const legs = 1 + Math.floor(r() * 3), gap = +(0.012 + r() * 0.025).toFixed(4), sl = +(0.04 + r() * 0.08).toFixed(3);
    out.push({ id: `${pick(A1, r)}${pick(A2, r)}-${Math.floor(r() * 9000 + 1000)}`,
      filterKey: pick(FKEYS, r), V: { gap, sl, legs, pb: +(0.7 + r() * 0.8).toFixed(2), exit: pick(EXIT, r), slMode: pick(SL, r), ttl: pick([12, 18, 24, 36], r), hold: pick([48, 72, 96], r), be: r() < 0.4 } });
  }
  return out;
}

/** compute the feature row Academy's filters read, for one backtest sample (mirrors tools/qf-wr-filters.mjs) */
function featureOf(x, L, rc, idxBySym, K) {
  const isS = L.side === "SHORT", lv = L.pub;
  return { isS, rn: x.I.trendDown === undefined ? (x.btcUp ? "UP" : "RANGE") : (x.I.atrPct > 0.03 ? "CRASH" : x.btcUp ? "UP" : "RANGE"),
    btcUp: x.btcUp, rr: Math.abs(lv.tps[0] - lv.avg) / Math.abs(lv.avg - lv.sl), dist: Math.abs(lv.entries[0] - x.I.p) / x.I.p,
    pos: x.I.upBB > x.I.lowBB ? (x.I.p - x.I.lowBB) / (x.I.upBB - x.I.lowBB) : 0.5, atrPct: x.I.atrPct, rank: rankAt(rc, idxBySym, K, x.T) };
}

/** Academy: walk-forward backtest one candidate genome against `samples` (train/test already split by caller) */
function backtest(cand, rows) {
  const V = { exit: cand.V.exit, sl: cand.V.slMode, ttl: cand.V.ttl, hold: cand.V.hold, be: cand.V.be };
  const filtered = rows.filter(r => FILTER_CATALOG[cand.filterKey](r.f));
  const sim = filtered.map(r => r.sim(V));
  return summarize(sim);
}

/** build walk-forward rows once (indicators + filter features), then every candidate backtests cheaply off them */
export function buildAcademyRows(days = WINDOW_DAYS, seed = 20261113) {
  const { K, samples, btc } = buildSamples(days, seed);
  const idxBySym = {}; for (const s in K) idxBySym[s] = new Map(K[s].map((r, i) => [r[0], i]));
  const rc = new Map();
  const rows = samples.map(x => {
    const L = levels(x.I, DEFAULT), f = featureOf(x, L, rc, idxBySym, K);
    return { T: x.T, f, sim: (v) => simulate(K[x.s], x.i, L.pub, x.I.atr, v) };
  });
  const cut = rows[Math.floor(rows.length * TRAIN_FRAC)].T;
  return { rows, cut, from: rows[0] ? rows[0].T : null, to: rows.length ? rows[rows.length - 1].T : null };
}

/** Wajib: kandidat harus lulus tes Scout (di window TRAIN) dulu sebelum boleh dinilai Academy (window TEST,
 * data yang belum pernah dilihat). Tanpa ini, langsung menilai window test = menilai kandidat yang belum
 * pernah diuji sama sekali — itu yang dilarang. Pakai gate yang sama (n, PF, DD, edge TP1) tapi di train. */
function scoutTest(cand, train, baseTrain) {
  const tr = backtest(cand, train);
  const tp1N = tr.tp1N || 0, tp1W = Math.round((tr.tp1 || 0) * tp1N), lo = wilsonLo(tp1W, tp1N);
  const gates = { tp1Edge: lo > (baseTrain.tp1 || 0), n: (tr.trades || 0) >= MIN_N, pf: (tr.pf || 0) > MIN_PF, dd: (tr.mdd10 ?? 1) <= MAX_DD };
  return { train: tr, tp1Lo: lo, gates, passed: gates.tp1Edge && gates.n && gates.pf && gates.dd };
}

/** Deprecated single-night gate (kept only so anything still importing it doesn't break); the nightly job now
 * uses runNightly() below, which requires MIN_SCOUT_DAYS consecutive passing nights before Academy. */
export function runAcademy(candidates, days = WINDOW_DAYS) {
  const { rows, cut, from, to } = buildAcademyRows(days);
  const train = rows.filter(r => r.T < cut), test = rows.filter(r => r.T >= cut);
  const base = { train: backtest({ filterKey: "none", V: { exit: "ladder", slMode: "qf", ttl: 24, hold: 72, be: false } }, train),
    test: backtest({ filterKey: "none", V: { exit: "ladder", slMode: "qf", ttl: 24, hold: 72, be: false } }, test) };
  const results = candidates.map(cand => { const scout = scoutTest(cand, train, base.train);
    return { id: cand.id, filterKey: cand.filterKey, filterLabel: FILTER_LABEL[cand.filterKey], V: cand.V,
      scoutPassed: scout.passed, scoutGates: scout.gates, scoutTp1Lo: scout.tp1Lo, test: null, tp1Lo: null, gates: { tp1Edge: false, n: false, pf: false, dd: false }, graduated: false }; });
  return { at: Date.now(), days, from, to, cutoff: cut, trainN: train.length, testN: test.length, baseline: base, gateInfo: { MIN_N, MIN_PF, MAX_DD }, candidates: results };
}

/* ---------- persistence ---------- */
export function paths(dataDir) { const d = path.join(dataDir, "academy"); fs.mkdirSync(d, { recursive: true }); return d; }
export function saveNight(dataDir, scout, academy) {
  const d = paths(dataDir), day = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
  const rec = { at: Date.now(), day, scout, academy };
  fs.writeFileSync(path.join(d, `night-${day}.json`), JSON.stringify(rec));
  fs.writeFileSync(path.join(d, "latest.json"), JSON.stringify(rec));
  // graduates pool: append new graduates (by id), cap history
  let pool = []; try { pool = JSON.parse(fs.readFileSync(path.join(d, "graduates.json"), "utf8")); } catch (_) {}
  const seen = new Set(pool.map(g => g.id));
  for (const c of academy.candidates) if (c.graduated && !seen.has(c.id)) pool.push({ id: c.id, filterKey: c.filterKey, filterLabel: c.filterLabel, V: c.V, bornAt: Date.now(), day, test: c.test, tp1Lo: c.tp1Lo, ipk: c.ipk ? c.ipk.ipk : null, balance: c.academyBalance ?? null, used: false, fromTower: !!c.towerId, towerId: c.towerId || null });
  if (pool.length > 300) pool = pool.slice(-300);
  fs.writeFileSync(path.join(d, "graduates.json"), JSON.stringify(pool));
  return rec;
}
export function readLatest(dataDir) { try { return JSON.parse(fs.readFileSync(path.join(paths(dataDir), "latest.json"), "utf8")); } catch (_) { return null; } }
export function readGraduates(dataDir) { try { return JSON.parse(fs.readFileSync(path.join(paths(dataDir), "graduates.json"), "utf8")); } catch (_) { return []; } }
export function markUsed(dataDir, id) { const d = paths(dataDir); const pool = readGraduates(dataDir); const g = pool.find(x => x.id === id); if (g) { g.used = true; g.usedAt = Date.now(); fs.writeFileSync(path.join(d, "graduates.json"), JSON.stringify(pool)); } }
export function readPromotions(dataDir) { try { return JSON.parse(fs.readFileSync(path.join(paths(dataDir), "promotions.json"), "utf8")); } catch (_) { return []; } }
export function savePromotions(dataDir, list) { fs.writeFileSync(path.join(paths(dataDir), "promotions.json"), JSON.stringify(list)); }

/* ---------- Scout Tower -> Academy (the ONLY way in) ----------
 * Kandidat Academy hanya berasal dari agent yang sudah hidup di Scout Tower. Seleksi KETAT, semua wajib:
 *  Tahap 1 — Scout Tower (data live, uang simulasi):
 *   1) >= 5 hari di Tower                        (cukup lama melewati beberapa kondisi pasar)
 *   2) >= 50 trade selesai                        (sampel cukup; 30 hanya syarat "dinilai")
 *   3) lantai Elite (peringkat 1-25)              (unggul dibanding 99 agent lain)
 *   4) win rate teruji (Wilson 95%) >= 50%        (lebih baik dari lempar koin, dengan keyakinan 95%)
 *   5) profit factor >= 1.3                       (total untung >= 1.3x total rugi, sesudah fee)
 *   6) saldo > 1000 (modal awal)                  (benar-benar profit bersih)
 *   7) max drawdown terealisasi <= 20%            (tidak pernah jatuh dalam)
 *   8) 0 likuidasi                                (manajemen risiko tidak pernah jebol)
 *   9) trade untung terbesar <= 35% total untung  (bukan hasil satu trade hoki)
 *  Tahap 2 — Ujian Academy (walk-forward, data historis yang belum pernah dilihat), 4 gate:
 *   TP1 edge > baseline (Wilson), >= 100 trade uji, PF > 1.3, drawdown <= 25%, DAN IPK >= 3.85 (lihat transcript()).
 *  Saldo paper Tower ikut dibawa ke Academy (towerBalance -> academyBalance).
 * Tidak ada kandidat buatan. Hasilnya hanya catatan + usulan /lab; tidak pernah mengubah agent live atau worker.js. */
export const MIN_TOWER_DAYS = 5, TOWER_MIN_N = 50, TOWER_ELITE = 25, TOWER_MIN_LO = 0.5, TOWER_MIN_PF = 1.3, TOWER_MAX_DD = 0.2, TOWER_MAX_BEST = 0.35;
/** the 9 Tower requirements for one agent (x = ranked row, i = rank index) */
export function towerChecks(x, i) {
  const a = x.a;
  const c = { days: x.days >= MIN_TOWER_DAYS, n: x.n >= TOWER_MIN_N, elite: false, lo: (x.lo || 0) >= TOWER_MIN_LO, pf: (x.pf || 0) >= TOWER_MIN_PF,
    profit: a.balance > 1000, dd: (a.mdd || 0) <= TOWER_MAX_DD, liq: !(a.liqs || 0) && !a.closed.some(c => c.why === "LIQ"), lucky: a.gw > 0 && (a.best || 0) <= TOWER_MAX_BEST * a.gw };
  // 2026-11-18: Elite is the only relative check — rank 26–50 (Pro) also counts when all 8 absolute checks pass
  c.elite = i < TOWER_ELITE || (i < 2 * TOWER_ELITE && Object.values(c).filter(Boolean).length === 8);
  return c;
}
/* ---------- IPK (0.00–4.00, like a university transcript) ----------
 * Lulus Academy = 4 gate ujian LULUS **dan** IPK >= MIN_IPK. IPK = rata-rata nilai mata kuliah berbobot SKS.
 * Huruf: A 4.0 · A- 3.7 · B+ 3.3 · B 3.0 · B- 2.7 · C 2.0 · E 0. Batas tiap huruf sengaja tinggi: IPK 3.85 praktis butuh hampir semua A. */
export const MIN_IPK = 3.85;
const LETTER = [["A", 4], ["A-", 3.7], ["B+", 3.3], ["B", 3], ["B-", 2.7], ["C", 2], ["E", 0]];
const grade = (v, cuts, higher = true) => { for (let i = 0; i < cuts.length; i++) if (v != null && (higher ? v >= cuts[i] : v <= cuts[i])) return LETTER[i]; return LETTER[LETTER.length - 1]; };
export const COURSES = [
  // [key, nama, SKS, fungsi nilai → batas A, A-, B+, B, B-, C]
  ["edge", "Akurasi TP1 (Wilson bawah − baseline, poin %)", 3, (r, b) => grade(r.tp1Lo != null && b ? (r.tp1Lo - (b.tp1 || 0)) * 100 : null, [5, 3.5, 2, 0.5, 0, -2])],
  ["pf", "Profit factor ujian", 3, r => grade(r.test?.pf, [2.0, 1.8, 1.6, 1.45, 1.3, 1.1])],
  ["dd", "Drawdown maksimum ujian", 3, r => grade(r.test?.mdd10 != null ? r.test.mdd10 * 100 : null, [10, 13, 16, 20, 25, 35], false)],
  ["n", "Jumlah trade ujian (konsistensi)", 2, r => grade(r.test?.trades, [300, 220, 160, 100, 70, 40])],
  ["growth", "Pertumbuhan saldo di Academy (%)", 2, r => grade(r.test?.eqEnd != null ? (r.test.eqEnd - 1) * 100 : null, [30, 20, 12, 5, 0, -10])],
  ["tower", "Rekam jejak Tower (win rate Wilson bawah, %)", 2, r => grade(r.lo != null ? r.lo * 100 : null, [65, 60, 57, 54, 50, 45])],
];
export function transcript(r, baseTest) {
  const rows = COURSES.map(([key, name, sks, f]) => { const [huruf, nilai] = f(r, baseTest); return { key, name, sks, huruf, nilai }; });
  const sks = rows.reduce((a, x) => a + x.sks, 0), ipk = Math.round(rows.reduce((a, x) => a + x.sks * x.nilai, 0) / sks * 100) / 100;
  return { rows, sks, ipk };
}
const PASS = "LULUS", NO_GATES = { tp1Edge: false, n: false, pf: false, dd: false };
export function readRecruits(dataDir) { try { return JSON.parse(fs.readFileSync(path.join(paths(dataDir), "recruits.json"), "utf8")); } catch (_) { return []; } }
/** map a Tower agent's live genome into Academy's backtest genome-space */
export function genomeToAcademyV(g) {
  const legs = g.entry === "ladder" ? 3 : g.entry === "deep" ? 2 : 1;
  return { exit: ["ladder", "tp1", "tp2", "tp12"].includes(g.exit) ? g.exit : "ladder", slMode: g.sl === "atr" ? "atr" : "qf", ttl: g.ttlH || 24, hold: g.maxHoldH || 72, be: false, legs };
}
export function runTowerAcademy(dataDir, days = WINDOW_DAYS, now = Date.now()) {
  const today = new Date(now + 7 * 3600000).toISOString().slice(0, 10);
  let st = null; try { st = JSON.parse(fs.readFileSync(path.join(dataDir, "scout", "state.json"), "utf8")); } catch (_) {}
  const R = (st ? st.agents : []).map(a => { const n = a.w + a.l; return { a, n, lo: wilsonLo(a.w, n), pf: a.gl > 0 ? a.gw / a.gl : a.gw > 0 ? 99 : null, judged: n >= 30, days: (now - a.born) / 86400000 }; });
  R.sort((x, y) => (y.judged - x.judged) || (x.judged ? (y.lo - x.lo) || ((y.pf || 0) - (x.pf || 0)) : (y.n - x.n)));   // same order as the Tower's own ranking
  R.forEach((x, i) => { x.chk = towerChecks(x, i); x.ok = Object.values(x.chk).every(Boolean); });
  const eligible = R.filter(x => x.ok);
  let recruits = readRecruits(dataDir);
  for (const x of eligible) if (!recruits.some(r => r.id === x.a.id)) recruits.push({ id: x.a.id, name: x.a.name, g: x.a.g, n: x.n, lo: x.lo, pf: x.pf, chk: x.chk, mdd: x.a.mdd || 0, towerDays: +x.days.toFixed(1), towerBalance: +x.a.balance.toFixed(2), towerCurve: (x.a.bal || []).filter((_, i, A) => A.length <= 60 || i % Math.ceil(A.length / 60) === 0 || i === A.length - 1), queuedAt: now, day: today, checked: false });
  const { rows, cut, from, to } = buildAcademyRows(days);
  const train = rows.filter(r => r.T < cut), test = rows.filter(r => r.T >= cut);
  const none = { filterKey: "none", V: { exit: "ladder", slMode: "qf", ttl: 24, hold: 72, be: false } };
  const base = { train: backtest(none, train), test: backtest(none, test) };
  for (const r of recruits) if (!r.checked) {
    const te = backtest({ filterKey: "none", V: genomeToAcademyV(r.g) }, test);
    const tp1N = te.tp1N || 0, lo = wilsonLo(Math.round((te.tp1 || 0) * tp1N), tp1N);
    const gates = { tp1Edge: lo > (base.test.tp1 || 0), n: (te.trades || 0) >= MIN_N, pf: (te.pf || 0) > MIN_PF, dd: (te.mdd10 ?? 1) <= MAX_DD };
    Object.assign(r, { checked: true, checkedAt: now, checkedDay: today, test: te, tp1Lo: lo, gates });
    // saldo paper dari Tower ikut dibawa; ujian Academy memakainya sebagai modal (10% saldo per trade, kurva yang sama dengan gate drawdown)
    r.academyBalance = r.towerBalance != null && te.eqEnd != null ? +(r.towerBalance * te.eqEnd).toFixed(2) : null;
    r.ipk = transcript(r, base.test);
    r.verdict = gates.tp1Edge && gates.n && gates.pf && gates.dd && r.ipk.ipk >= MIN_IPK ? PASS : "BELUM LULUS";
  }
  if (recruits.length > 200) recruits = recruits.slice(-200);
  fs.writeFileSync(path.join(paths(dataDir), "recruits.json"), JSON.stringify(recruits));
  const skills = {}; for (const x of R) skills[x.a.g.skill] = (skills[x.a.g.skill] || 0) + 1;
  const tower = { agents: R.length, judged: R.filter(x => x.judged).length, oldestDays: R.length ? +Math.max(...R.map(x => x.days)).toFixed(2) : 0, startedAt: st ? st.startedAt : null,
    eligibleNow: eligible.length, minDays: MIN_TOWER_DAYS, minN: TOWER_MIN_N, elite: TOWER_ELITE, skills,
    rules: { days: MIN_TOWER_DAYS, n: TOWER_MIN_N, elite: TOWER_ELITE, lo: TOWER_MIN_LO, pf: TOWER_MIN_PF, dd: TOWER_MAX_DD, best: TOWER_MAX_BEST, examN: MIN_N, examPF: MIN_PF, examDD: MAX_DD },
    // nearest agents to qualifying: how many of the 9 checks each top agent already meets (real data)
    closest: R.slice(0, 40).map(x => ({ name: x.a.name, skill: x.a.g.skill, met: Object.values(x.chk).filter(Boolean).length, chk: x.chk, days: +x.days.toFixed(1), n: x.n, lo: x.lo, pf: x.pf })).sort((p, q) => q.met - p.met).slice(0, 5) };
  const candidates = recruits.slice(-40).reverse().map(r => ({ id: r.name, towerId: r.id, filterKey: r.g.skill, filterLabel: "Skill " + r.g.skill, scoutDays: r.towerDays, scoutPassed: true,
    towerN: r.n, towerLo: r.lo, towerBalance: r.towerBalance ?? null, academyBalance: r.academyBalance ?? null, towerCurve: r.towerCurve || null, ipk: r.ipk || null, test: r.test || null, tp1Lo: r.tp1Lo ?? null, gates: r.gates || NO_GATES, graduated: r.verdict === PASS, checkedDay: r.checkedDay || null }));
  return { at: now, days, from, to, cutoff: cut, trainN: train.length, testN: test.length, baseline: base, gateInfo: { MIN_IPK, courses: COURSES.map(([k, n, s]) => ({ key: k, name: n, sks: s })), MIN_N, MIN_PF, MAX_DD, MIN_TOWER_DAYS, TOWER_MIN_N, TOWER_ELITE, TOWER_MIN_LO, TOWER_MIN_PF, TOWER_MAX_DD, TOWER_MAX_BEST }, tower, candidates };
}
