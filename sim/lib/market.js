// Bybit public market data with small caches + a live price feed (REST poll of all linear tickers).
const BYBIT = "https://api.bybit.com";
const TICKERS_URL = `${BYBIT}/v5/market/tickers?category=linear`;

// 2026-11-21: Bybit's official mirror host as fallback when api.bybit.com fails (arena stalled ~19x on 20 Nov)
const BYBIT_ALT = "https://api.bytick.com";
export const hostStatus = { alt: 0, primaryFails: 0 };
async function getJson(url, ms = 9000) {
  const j = await getJson1(url, ms);
  if (j || !url.startsWith(BYBIT)) return j;
  hostStatus.primaryFails++;
  const k = await getJson1(BYBIT_ALT + url.slice(BYBIT.length), ms);
  if (k) hostStatus.alt++;
  return k;
}
async function getJson1(url, ms = 9000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers: { accept: "application/json" } });
    if (!r.ok) return null;
    return await r.json();
  } catch (_) {
    return null;
  } finally {
    clearTimeout(t);
  }
}

/* ---------- live prices ---------- */
export const prices = new Map();      // symbol -> lastPrice
export const feedStatus = { ok: false, lastOk: 0, fails: 0 };
let lastTickerList = null;
let lastTickerAt = 0;

// 3rd source (2026-11-21): Binance USDT-M futures, mapped to Bybit's ticker fields so scan/engine never stop
const BN = "https://fapi.binance.com/fapi/v1";
export async function binanceTickers(ms = 6000) {
  const [t, f] = await Promise.all([getJson1(`${BN}/ticker/24hr`, ms), getJson1(`${BN}/premiumIndex`, ms)]);
  if (!Array.isArray(t) || !t.length) return null;
  const fr = new Map((Array.isArray(f) ? f : []).map(x => [x.symbol, x.lastFundingRate]));
  hostStatus.binance = (hostStatus.binance || 0) + 1;
  return { result: { list: t.filter(x => x.symbol.endsWith("USDT")).map(x => ({ symbol: x.symbol, lastPrice: x.lastPrice, highPrice24h: x.highPrice, lowPrice24h: x.lowPrice,
    turnover24h: x.quoteVolume, volume24h: x.volume, price24hPcnt: String(+x.priceChangePercent / 100), prevPrice24h: x.openPrice, fundingRate: fr.get(x.symbol) ?? "0", src: "binance" })) } };
}
const BN_IV = { "1": "1m", "3": "3m", "5": "5m", "15": "15m", "30": "30m", "60": "1h", "120": "2h", "240": "4h", "360": "6h", "720": "12h", D: "1d", W: "1w" };
export async function binanceKlines(symbol, interval, limit, ms) {
  const iv = BN_IV[interval]; if (!iv) return null;
  const k = await getJson1(`${BN}/klines?symbol=${encodeURIComponent(symbol)}&interval=${iv}&limit=${Math.min(limit, 1500)}`, ms);
  if (!Array.isArray(k) || !k.length) return null;
  return { result: { list: k.map(r => [String(r[0]), r[1], r[2], r[3], r[4], r[5], r[7]]).reverse() } };   // Bybit order: newest first
}

async function pollTickers() {
  const j = (await getJson(TICKERS_URL, 6000)) || (await binanceTickers(6000));
  const list = j && j.result && Array.isArray(j.result.list) ? j.result.list : null;
  if (!list) { feedStatus.ok = false; feedStatus.fails++; return; }
  for (const m of list) {
    const p = parseFloat(m.lastPrice);
    if (isFinite(p) && p > 0) prices.set(m.symbol, p);
  }
  lastTickerList = list;
  lastTickerAt = Date.now();
  feedStatus.ok = true; feedStatus.lastOk = lastTickerAt; feedStatus.fails = 0;
}

export function startPriceFeed(intervalMs = 2000, onTick = () => {}) {
  let busy = false, feedDownAt = 0, tickErrs = 0;
  const run = async () => {
    if (busy) return;
    busy = true;
    const wasOk = feedStatus.ok, t0 = Date.now();
    try {
      await pollTickers();
      if (wasOk && !feedStatus.ok) console.error(`[feed] DOWN ${new Date().toISOString()} poll ${Date.now() - t0}ms`);
      if (!wasOk && feedStatus.ok && feedDownAt) console.error(`[feed] UP after ${Math.round((Date.now() - feedDownAt) / 1000)}s`);
      feedDownAt = feedStatus.ok ? 0 : (feedDownAt || Date.now());
      if (feedStatus.ok) { try { onTick(); } catch (e) { tickErrs++; if (tickErrs <= 5 || tickErrs % 100 === 0) console.error(`[tick] error #${tickErrs}:`, e && e.stack || e); } }
    } finally { busy = false; }
  };
  run();
  return setInterval(run, intervalMs);
}

/* ---------- data used by the scan engine ---------- */
export async function getTickerList() {
  if (lastTickerList && Date.now() - lastTickerAt < 15000) return lastTickerList;
  await pollTickers();
  return lastTickerList;
}

const klineCache = new Map(); // symbol -> { at, rows }
export async function getKlines(symbol, interval = "60", limit = 200) {
  const ck = symbol + ":" + interval + ":" + limit;
  const c = klineCache.get(ck);
  if (c && Date.now() - c.at < (interval === "60" ? 5 * 60 * 1000 : 60 * 1000)) return c.rows;
  const url = `${BYBIT}/v5/market/kline?category=linear&symbol=${encodeURIComponent(symbol)}&interval=${interval}&limit=${limit}`;
  const j = (await getJson(url, 9000)) || (await binanceKlines(symbol, interval, limit, 9000));
  const rows = j && j.result && Array.isArray(j.result.list) ? j.result.list : null;
  if (rows && rows.length > 30) klineCache.set(ck, { at: Date.now(), rows });
  return rows;
}
