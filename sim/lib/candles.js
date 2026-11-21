// Local 1H candle archive (SQLite, built into Node 22+): sim/data/candles.db
// Keeps months of Bybit linear-perp history so backtests are not limited to Bybit's 1000-bar window.
import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const DB_FILE = path.join(ROOT, "data", "candles.db");
const BY = "https://api.bybit.com/v5/market";
const H = 3600000;
const sleep = ms => new Promise(r => setTimeout(r, ms));

export const MAJORS = ["BTCUSDT","ETHUSDT","SOLUSDT","XRPUSDT","DOGEUSDT","ADAUSDT","LINKUSDT","AVAXUSDT","DOTUSDT","LTCUSDT","BCHUSDT","TRXUSDT","NEARUSDT","APTUSDT","ARBUSDT","OPUSDT","SUIUSDT","UNIUSDT","AAVEUSDT","ATOMUSDT","FILUSDT","INJUSDT","TIAUSDT","SEIUSDT","ETCUSDT","XLMUSDT","HBARUSDT","ICPUSDT","LDOUSDT","WLDUSDT"];

export function openDb() {
  const db = new DatabaseSync(DB_FILE);
  db.exec(`PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS k1h (sym TEXT NOT NULL, t INTEGER NOT NULL, o REAL, h REAL, l REAL, c REAL, v REAL, q REAL, PRIMARY KEY (sym, t)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS syms (sym TEXT PRIMARY KEY, added INTEGER, src TEXT);`);
  return db;
}

async function getJson(url, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const ctrl = new AbortController(); const to = setTimeout(() => ctrl.abort(), 12000);
      const r = await fetch(url, { signal: ctrl.signal }); clearTimeout(to);
      if (r.ok) return await r.json();
    } catch (_) {}
    await sleep(800 * (i + 1));
  }
  return null;
}

/** universe = 30 majors + current top-N by 24h turnover (the coins QF actually scans) */
export async function universe(topN = 80) {
  const j = await getJson(`${BY}/tickers?category=linear`);
  const hot = j ? j.result.list.filter(m => m.symbol.endsWith("USDT") && +m.turnover24h > 20e6)
    .sort((a, b) => b.turnover24h - a.turnover24h).slice(0, topN).map(m => m.symbol) : [];
  return [...new Set([...MAJORS, ...hot])];
}

/** fetch [start, end] 1H bars for one symbol, newest page first, insert into db */
async function fetchRange(db, sym, start, end) {
  const ins = db.prepare("INSERT OR REPLACE INTO k1h (sym,t,o,h,l,c,v,q) VALUES (?,?,?,?,?,?,?,?)");
  let cursor = end, n = 0;
  while (cursor > start) {
    const j = await getJson(`${BY}/kline?category=linear&symbol=${sym}&interval=60&start=${start}&end=${cursor}&limit=1000`);
    const rows = j && j.result && j.result.list || [];
    if (!rows.length) break;
    db.exec("BEGIN");
    for (const r of rows) ins.run(sym, +r[0], +r[1], +r[2], +r[3], +r[4], +r[5], +r[6]);
    db.exec("COMMIT");
    n += rows.length;
    const oldest = +rows[rows.length - 1][0];
    if (rows.length < 1000 || oldest <= start) break;
    cursor = oldest - H;
    await sleep(120);
  }
  return n;
}

/** backfill to `days` of history and append everything new since the last stored bar */
export async function sync(db, { days = 365, topN = 80, log = () => {} } = {}) {
  const syms = await universe(topN);
  const now = Math.floor(Date.now() / H) * H - H;          // last fully closed hour
  const want = now - days * 24 * H;
  const addSym = db.prepare("INSERT OR IGNORE INTO syms (sym, added, src) VALUES (?,?,?)");
  const span = db.prepare("SELECT MIN(t) a, MAX(t) b FROM k1h WHERE sym=?");
  let added = 0;
  for (const s of syms) {
    addSym.run(s, Date.now(), MAJORS.includes(s) ? "major" : "hot");
    const { a, b } = span.get(s);
    if (b == null) added += await fetchRange(db, s, want, now);
    else {
      if (b < now) added += await fetchRange(db, s, b + H, now);           // new bars
      if (a > want + 48 * H) added += await fetchRange(db, s, want, a - H); // deeper history (stops at listing date)
    }
    log(`${s} ok`);
  }
  return { syms: syms.length, added };
}

/** all bars per symbol as arrays [t,o,h,l,c,v,q], oldest first */
export function loadAll(db, sinceMs = 0) {
  const out = {};
  for (const r of db.prepare("SELECT sym,t,o,h,l,c,v,q FROM k1h WHERE t>=? ORDER BY sym, t").iterate(sinceMs)) {
    (out[r.sym] = out[r.sym] || []).push([r.t, r.o, r.h, r.l, r.c, r.v, r.q]);
  }
  return out;
}

export function stats(db) {
  return db.prepare("SELECT COUNT(DISTINCT sym) syms, COUNT(*) bars, MIN(t) first, MAX(t) last FROM k1h").get();
}
