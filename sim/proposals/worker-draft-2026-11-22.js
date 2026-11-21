/* ===================== PART 1/4 =====================
 * PROJECT: QUANTUM FORGE\u2122 (BETA)
 * VERSION: 1.9.7-BETA (v1.5.1 levels + recalibrated grade A/B/C + exit after TP1)
 * 1.9.7 (2026-11-16): grade line says "TP1 historis 95% (backtest, bukan janji)" instead of "peluang TP1 ~95%".
 * 1.9.6 (2026-11-13): v1.5.1 levels from the LAB sweep: layer gap 2.5%, SL 5% from avg, pullback x0.7 (entry closer to price).
 *   1 year, last 3 months unseen, all-out TP1: n 860 -> 1012 filled, fill 40% -> 47%, WR 72.2% -> 73.3%, PF 1.40 -> 1.75, max DD 16.4% -> 10.2%.
 *   Grade recalibrated for these levels (sim/tools/qf-grade-recal.mjs, weights fitted on 9 months, judged on the last 3):
 *   TP1 win rate = TP1 ÷ (TP1 + SL), open/time-out and never-filled not counted (user rule 2026-11-13):
 *   A 95.5% (n 156) / B 83.1% (n 331) / C 67.7% (n 403). Factors: R:R to TP1, room before the band, low ATR, SHORT.
 *   UX: plain-language errors (ID/EN), cooldown m:ss, Enter to unlock, ID/EN switch remembered, session end keeps settings,
 *   full terms at sign-in then max once per 24 h on scan, auto-scroll to results, 3-step card guide (PANDUAN / GUIDE),
 *   tap a price to copy, larger small print, risk note says SL ~5%.
 *   Full ID/EN: every user-page text (static HTML via data-en, dynamic via qfL), active language shown on the switch,
 *   /track-record bilingual too; /api/me TP rate = TP vs SL (open, missed, time-out not counted).
 * 1.9.5 (2026-11-13): exit rule after TP1 (sim/tools/qf-exit-compare.mjs, 1 year, last 3 months unseen, n=860 filled):
 *   protecting the trade after TP1 lifts win rate 59.8% -> 72.2%; all-out TP1 PF 1.36 -> 1.40, max DD 19.9% -> 16.4%.
 *   Cards, COPY PLAN and Telegram now say: after TP1 close all, or at least 50% + move SL to entry.
 *   Scan grades 12 candidates (parallel klines) and shows the best 6, so grade C only fills empty slots
 *   (A/B only: TP1 74.4% vs 66.2% all, n=535 unseen). Grade badges use measured B ~75% / C ~63%.
 * 1.9.4 (2026-11-12): grade 1.8.3 re-validated with sim/tools/qf-grade-compare.mjs (8,550 signals, last 3 months unseen):
 *   TP1 reached once filled: A 84% / B 74.5% / C 62.5%; A fills ~35% of the time. Card tooltip now states these measured numbers.
 *   Telegram alerts for grade-A signals (secrets TG_BOT_TOKEN + TG_CHAT_ID; /api/admin/tgtest to verify).
 * STATUS: ABSOLUTE LOCKED PRESET
 * FIX: 100% icon visible via /logo multi-source + CoinGecko + SVG fallback
 * FEATURE: Scan Delay Enforcement (Key+Device), Device Bind on Verify.
 * UPDATE: Admin Meta (Name/Phone) + Refresh Animation + Market Data Fallback Cache
 * PATCH (MINIMAL): Pricing popup + FAQ popup, Daily keys, Activation-based expiry,
 *                  Expired log (no extra writes), Card scan timestamp STATIC,
 *                  Header clock LIVE ticking (only top-right).
 *
 * PATCH 1.4.4 (from 42-day backtest, see sim/tools/qf-backtest.mjs):
 *   - Deterministic levels: same coin + same candle data => same entries/SL/TP for every user
 *     (removed random pullback / jitter / layer gap / SL%; coin pick stays rotating)
 *   - Cooldown is only charged after a successful scan (failed scans no longer lock the user)
 *   - Card + risk note: "Dip Buy" label, secure most profit at TP1, leverage <= 5x
 *
 * SECURITY 1.5.1: security headers (HSTS, nosniff, no framing, no-referrer), admin CORS locked to the
 *   admin host, constant-time admin password check, per-IP limits on wrong keys / logins that do not
 *   burn KV writes, stricter email format, no internal error details in responses.
 *
 * UPDATE 1.5.0: SHORT signals. Each coin gets ONE direction from its own 1H trend:
 *   EMA25 < EMA99 => SHORT (sell the rally into resistance), otherwise LONG (buy the dip, 1.4.4 logic).
 *   SHORT levels = mirror of the long formula (backtested in sim/tools/qf-backtest.mjs):
 *   entries at a resistance blend ABOVE price (upper BB / EMA99 / 24h high), layers going up,
 *   SL 9% above avg, TP1 = mid BB, TP2 = lower BB, TP3 = 48h low / ATR extension.
 *
 * ROUTING UPDATE:
 * - Hard redirect any *.workers.dev to your custom domains (effective "delete")
 * - Legacy app.quantumforge.app -> quantumforge.app
 * - Admin forced to api.quantumforge.app/admin-portal (clean)
 */

/* ===================== DOMAIN ROUTING ===================== */
const PRIMARY_HOST = "quantumforge.app";
const ADMIN_HOST   = "api.quantumforge.app";
const LEGACY_APP_HOST = "app.quantumforge.app"; // optional (if you keep DNS, it will redirect)

/* ===================== CONFIG ===================== */
const CONFIG = {
  R_MIN: 0.015, R_MAX: 0.020,        // entry layer gap range (1.4.4: fixed at midpoint)
  S_MIN:  0.08, S_MAX:  0.10,        // SL risk % range from Avg (1.4.4: fixed at midpoint)
  LAYER_GAP: 0.025,                  // 1.9.6 (v1.5.1): entry layer gap 2.5% (was 1.75%)
  SL_PCT: 0.05,                      // 1.9.6 (v1.5.1): SL 5% from Avg (was 9%)
  PULLBACK_MUL: 0.7,                 // 1.9.6 (v1.5.1): entry zone 30% closer to price (more fills)
  EXTEND_URL: "https://wa.me/6281287078777",

  // Default (BETA/DAILY) scan interval
  SCAN_DELAY_MS: 10 * 60 * 1000,

  // Per-plan scan interval
  PLAN_DELAY_MS: {
    VIP:   3 * 60 * 1000,
    DAILY: 10 * 60 * 1000,
    BETA:  10 * 60 * 1000
  },

  // Public links
};

const BYBIT_TICKERS = "https://api.bybit.com/v5/market/tickers?category=linear";
const KLINE_INTERVAL = "60"; // 1H
const KLINE_LIMIT = 200;

/* ===================== SECURITY (1.5.1) ===================== */
const SEC_HEADERS = {
  "Strict-Transport-Security": "max-age=31536000",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",   // keys travel in query strings: never leak them via Referer
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  "Content-Security-Policy": "frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'",
  "Cross-Origin-Opener-Policy": "same-origin"
};
const KEY_PATHS = new Set(["/api/verify", "/api/scan", "/api/me", "/api/history", "/api/ref", "/api/vision"]);
function qfHarden(path, res) {
  const r = new Response(res.body, res);
  for (const k in SEC_HEADERS) if (!r.headers.has(k)) r.headers.set(k, SEC_HEADERS[k]);
  if (path === "/admin-portal" || path.startsWith("/api/admin")) {
    r.headers.set("Access-Control-Allow-Origin", "https://" + ADMIN_HOST);   // admin API is never cross-origin
    r.headers.set("Vary", "Origin");
    r.headers.set("Cache-Control", "no-store");
  }
  return r;
}
// constant-time string compare (no early exit that leaks how many characters matched)
function safeEq(a, b) {
  a = String(a || ""); b = String(b || "");
  let d = a.length ^ b.length;
  for (let i = 0, n = Math.max(a.length, b.length); i < n; i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return d === 0;
}
// per-isolate rate limiter in memory: stops brute force BEFORE any KV write (free plan = 1,000 writes/day)
const QF_RL = new Map();
function rlHit(bucket, ip, winMs) {
  const k = bucket + ":" + ip, n = Date.now();
  let e = QF_RL.get(k);
  if (!e || n - e.t > winMs) { e = { t: n, c: 0 }; QF_RL.set(k, e); }
  e.c++;
  if (QF_RL.size > 5000) QF_RL.clear();
  return e.c;
}
function rlCount(bucket, ip, winMs) {
  const e = QF_RL.get(bucket + ":" + ip);
  return e && Date.now() - e.t <= winMs ? e.c : 0;
}

/* ===================== HELPERS ===================== */
function withCors(h = {}) {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    ...h
  };
}
function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json;charset=UTF-8", ...withCors(), ...headers }
  });
}
function clamp(min, max, v) { return Math.max(min, Math.min(max, v)); }
function rand(min, max) { return min + Math.random() * (max - min); }
function mean3(a, b, c) { return (a + b + c) / 3; }
function fmtByPrice(n, priceRef) {
  // 1.5.0: more decimals for very low-priced coins so levels stay distinct
  const dec = (priceRef < 0.001) ? 8 : (priceRef < 0.01) ? 6 : (priceRef < 1) ? 5 : 2;
  return Number(n).toFixed(dec);
}
async function fetchTextTimeout(url, ms = 9000, headers = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers });
    const text = await r.text();
    return { ok: r.ok, status: r.status, text, headers: r.headers };
  } catch (_) {
    return { ok: false, status: 0, text: "", headers: new Headers() };
  } finally {
    clearTimeout(t);
  }
}
async function fetchJsonTimeout(url, ms = 9000) {
  const fx = await fetchTextTimeout(url, ms, { "accept": "application/json" });
  if (!fx.ok) return { ok:false, status:fx.status, json:null, raw:fx.text };
  try { return { ok:true, status:fx.status, json:JSON.parse(fx.text), raw:fx.text }; }
  catch(_) { return { ok:false, status:fx.status, json:null, raw:fx.text }; }
}
/* 1.9.6: market data with fallbacks (Bybit -> bytick -> OKX -> Binance -> Bitget).
   Both return Bybit-shaped { ok, json:{ result:{ list } }, src } so callers stay unchanged. */
const _bybitOk = fx => fx && fx.ok && fx.json && fx.json.result && Array.isArray(fx.json.result.list) && fx.json.result.list.length > 0;
const _wrap = (list, src) => ({ ok:true, status:200, json:{ result:{ list } }, src });
async function getTickers(ms = 8000) {
  for (const host of ["https://api.bybit.com", "https://api.bytick.com"]) {
    const fx = await fetchJsonTimeout(host + "/v5/market/tickers?category=linear", ms);
    if (_bybitOk(fx)) { fx.src = "bybit"; return fx; }
  }
  const ox = await fetchJsonTimeout("https://www.okx.com/api/v5/market/tickers?instType=SWAP", ms);
  if (ox.ok && ox.json && Array.isArray(ox.json.data) && ox.json.data.length) {
    const list = ox.json.data.filter(t => /-USDT-SWAP$/.test(t.instId)).map(t => {
      const last = +t.last, open = +t.open24h;
      return { symbol: t.instId.replace("-USDT-SWAP", "") + "USDT", lastPrice: t.last, highPrice24h: t.high24h, lowPrice24h: t.low24h,
        turnover24h: String((+t.volCcy24h || 0) * last), price24hPcnt: String(open > 0 ? last / open - 1 : 0) };
    });
    if (list.length) return _wrap(list, "okx");
  }
  const bx = await fetchJsonTimeout("https://fapi.binance.com/fapi/v1/ticker/24hr", ms);
  if (bx.ok && Array.isArray(bx.json) && bx.json.length) {
    const list = bx.json.filter(t => /USDT$/.test(t.symbol)).map(t => ({ symbol: t.symbol, lastPrice: t.lastPrice, highPrice24h: t.highPrice,
      lowPrice24h: t.lowPrice, turnover24h: t.quoteVolume, price24hPcnt: String((+t.priceChangePercent || 0) / 100) }));
    if (list.length) return _wrap(list, "binance");
  }
  return { ok:false, status:503, json:null, src:"none" };
}
// sym = "BTCUSDT", tf = Bybit minutes ("15"/"60"/"240"), start = ms or 0 (latest)
async function getKlines(sym, tf, limit, start = 0, ms = 8000) {
  const q = "/v5/market/kline?category=linear&symbol=" + encodeURIComponent(sym) + "&interval=" + tf + (start ? "&start=" + start : "") + "&limit=" + limit;
  for (const host of ["https://api.bybit.com", "https://api.bytick.com"]) {
    const fx = await fetchJsonTimeout(host + q, ms);
    if (_bybitOk(fx)) { fx.src = "bybit"; return fx; }
  }
  const tfMin = +tf || 60, bin = tfMin >= 60 ? (tfMin / 60) + "h" : tfMin + "m", okxBar = tfMin >= 60 ? (tfMin / 60) + "H" : tfMin + "m";
  const base = sym.replace(/USDT$/, ""), row = r => [String(+r[0]), String(r[1]), String(r[2]), String(r[3]), String(r[4]), String(r[5]), "0"];
  if (!start) {
    const ox = await fetchJsonTimeout("https://www.okx.com/api/v5/market/candles?instId=" + base + "-USDT-SWAP&bar=" + okxBar + "&limit=" + Math.min(limit, 300), ms);
    if (ox.ok && ox.json && Array.isArray(ox.json.data) && ox.json.data.length) return _wrap(ox.json.data.map(row), "okx");   // OKX is newest-first like Bybit
  }
  const bx = await fetchJsonTimeout("https://fapi.binance.com/fapi/v1/klines?symbol=" + sym + "&interval=" + bin + "&limit=" + Math.min(limit, 1000) + (start ? "&startTime=" + start : ""), ms);
  if (bx.ok && Array.isArray(bx.json) && bx.json.length) return _wrap(bx.json.map(row).reverse(), "binance");
  const end = start ? start + limit * tfMin * 60000 : 0;
  const gx = await fetchJsonTimeout("https://api.bitget.com/api/v2/mix/market/candles?symbol=" + sym + "&productType=USDT-FUTURES&granularity=" + okxBar + "&limit=" + Math.min(limit, 1000) + (start ? "&startTime=" + start + "&endTime=" + end : ""), ms);
  if (gx.ok && gx.json && Array.isArray(gx.json.data) && gx.json.data.length) return _wrap(gx.json.data.map(row).reverse(), "bitget");
  return { ok:false, status:503, json:null, src:"none" };
}
async function fetchBinTimeout(url, ms = 8000, headers = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers });
    const buf = await r.arrayBuffer();
    return { ok: r.ok, status: r.status, headers: r.headers, buf };
  } catch (_) {
    return { ok: false, status: 0, headers: new Headers(), buf: null };
  } finally {
    clearTimeout(t);
  }
}
function nowMs() { return Date.now(); }
function redirect301(to) {
  return new Response(null, { status: 301, headers: { Location: to } });
}
function hexRand(bytes = 6){
  const r = crypto.getRandomValues(new Uint8Array(bytes));
  return [...r].map(x=>x.toString(16).padStart(2,"0")).join("").toUpperCase();
}
function inferPlanFromKey(keyStr){
  const k = (keyStr || "").toUpperCase();
  if (k.startsWith("BETA")) return "BETA";
  if (k.startsWith("DAILY")) return "DAILY";
  return "VIP";
}
function planDelayMs(plan){
  const p = (plan || "VIP").toUpperCase();
  return (CONFIG.PLAN_DELAY_MS && CONFIG.PLAN_DELAY_MS[p]) ? CONFIG.PLAN_DELAY_MS[p] : CONFIG.SCAN_DELAY_MS;
}

/* ===================== INDICATORS ===================== */
function sma(period, arr) {
  if (!arr || arr.length < period) return null;
  let s = 0;
  for (let i = arr.length - period; i < arr.length; i++) s += arr[i];
  return s / period;
}
function stdev(period, arr) {
  const m = sma(period, arr);
  if (m == null) return null;
  let v = 0;
  for (let i = arr.length - period; i < arr.length; i++) {
    const d = arr[i] - m;
    v += d * d;
  }
  return Math.sqrt(v / period);
}
function ema(period, arr) {
  if (!arr || arr.length < period) return null;
  const k = 2 / (period + 1);
  let e = arr[0];
  for (let i = 1; i < arr.length; i++) e = arr[i] * k + e * (1 - k);
  return e;
}
function atr(period, highs, lows, closes) {
  if (!highs || !lows || !closes || closes.length < period + 1) return null;
  const trs = [];
  for (let i = 1; i < closes.length; i++) {
    const h = highs[i], l = lows[i], pc = closes[i - 1];
    const tr = Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc));
    trs.push(tr);
  }
  return ema(period, trs);
}

/* ===================== LOGO PROXY (100% VISIBLE) ===================== */
const SYMBOL_MAP = {
  XBT: "BTC",
  BCHABC: "BCH",
  BCHSV: "BSV",
  IOTA: "MIOTA",
  TONCOIN: "TON",
  WETH: "ETH",
  WBTC: "BTC",
  BETH: "ETH",
  SATS: "SATS",
};
function normalizeSym(raw) {
  let s = (raw || "").toUpperCase().trim();
  s = s.replace(/[^A-Z0-9]/g, "");
  const m = s.match(/^(1000|10000|100000|1000000)([A-Z].+)$/);
  if (m) s = m[2];
  if (SYMBOL_MAP[s]) s = SYMBOL_MAP[s];
  if (s.length > 16) s = s.slice(0, 16);
  if (!s) s = "COIN";
  return s;
}
function svgFallback(sym) {
  const t = sym.slice(0, 4);
  const svg =
`<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
  <defs>
    <radialGradient id="g" cx="35%" cy="25%" r="75%">
      <stop offset="0%" stop-color="#22C55E" stop-opacity="0.85"/>
      <stop offset="60%" stop-color="#0ea5e9" stop-opacity="0.55"/>
      <stop offset="100%" stop-color="#111827" stop-opacity="1"/>
    </radialGradient>
  </defs>
  <circle cx="64" cy="64" r="60" fill="url(#g)"/>
  <circle cx="64" cy="64" r="60" fill="none" stroke="rgba(255,255,255,0.18)" stroke-width="2"/>
  <text x="64" y="72" text-anchor="middle" font-family="Inter,system-ui,Arial" font-size="28" font-weight="800" fill="rgba(255,255,255,0.92)">${t}</text>
</svg>`;
  return new Response(svg, {
    status: 200,
    headers: {
      "content-type": "image/svg+xml; charset=UTF-8",
      "cache-control": "public, max-age=3600",
      ...withCors()
    }
  });
}
async function tryDirectImage(url) {
  const fx = await fetchBinTimeout(url, 9000, {
    "user-agent": "Mozilla/5.0",
    "accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8"
  });
  const ctype = (fx.headers.get("content-type") || "").toLowerCase();
  if (fx.ok && fx.buf && fx.buf.byteLength > 300 && (!ctype || ctype.startsWith("image/"))) {
    const ct = ctype || "image/png";
    return new Response(fx.buf, {
      status: 200,
      headers: {
        "content-type": ct,
        "cache-control": "public, max-age=86400",
        ...withCors()
      }
    });
  }
  return null;
}
async function resolveViaCoinGecko(symLower) {
  const q = encodeURIComponent(symLower);
  const sx = await fetchJsonTimeout(`https://api.coingecko.com/api/v3/search?query=${q}`, 9000);
  if (!sx.ok || !sx.json || !Array.isArray(sx.json.coins)) return null;
  const coins = sx.json.coins;
  if (!coins.length) return null;
  let best = coins.find(c => (c.symbol || "").toLowerCase() === symLower);
  if (!best) best = coins[0];
  const imgUrl = best.large || best.thumb;
  if (!imgUrl) return null;
  return await tryDirectImage(imgUrl);
}
async function handleLogo(request) {
  const cache = caches.default;
  const cacheKey = new Request(request.url + (request.url.includes("?") ? "&" : "?") + "lv=3");   // logo cache v3
  const cached = await cache.match(cacheKey);
  if (cached) return cached;

  const url = new URL(request.url);
  const raw = url.searchParams.get("s") || url.searchParams.get("sym") || url.searchParams.get("symbol") || "";
  const sym = normalizeSym(raw);
  const lower = sym.toLowerCase();
  const upper = sym.toUpperCase();

  const candidates = [
    `https://bin.bnbstatic.com/static/assets/logos/${upper}.png`,
    `https://icon.gateimg.com/images/coin_icon/64/${lower}.png`,
    `https://static.okx.com/cdn/oksupport/asset/currency/icon/${lower}.png`,
    `https://cdn.jsdelivr.net/npm/cryptocurrency-icons@0.18.1/128/color/${lower}.png`,
    `https://cryptoicons.org/api/icon/${lower}/200`,
    `https://raw.githubusercontent.com/spothq/cryptocurrency-icons/master/128/color/${lower}.png`,
    `https://raw.githubusercontent.com/ErikThiart/cryptocurrency-icons/master/128/${lower}.png`,
    `https://raw.githubusercontent.com/atomiclabs/cryptocurrency-icons/master/128/color/${lower}.png`,
    `https://assets.coincap.io/assets/icons/${lower}@2x.png`,
  ];

  for (const u of candidates) {
    const resp = await tryDirectImage(u);
    if (resp) {
      try { await cache.put(cacheKey, resp.clone()); } catch (_) {}
      return resp;
    }
  }

  const cg = await resolveViaCoinGecko(lower);
  if (cg) {
    try { await cache.put(cacheKey, cg.clone()); } catch (_) {}
    return cg;
  }

  const fallback = svgFallback(sym);
  try { await cache.put(cacheKey, fallback.clone()); } catch (_) {}
  return fallback;
}

/* ===================== SCAN CACHE (Anti MARKET_DATA_UNAVAILABLE) ===================== */
/* 1.9.3 brand assets (QF logo from sim/public/img, embedded so they never depend on the Mac mini) */
const QF_BRAND_PNG = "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";
const QF_FAVICON_PNG = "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";
const QF_FAVICON_ICO = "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";
const QF_TOUCH_PNG = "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";
function brandResponse(b64, type = "image/png") {
  const bin = atob(b64), u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return new Response(u8, { headers: { "content-type": type, "cache-control": "public, max-age=86400", ...withCors() } });
}

function scanCacheKey(k, di) { return "SCAN_LASTGOOD:" + k + ":" + di; }
// 1.8.1: "soft store" on the Cloudflare Cache API \u2014 no daily write limit (KV free plan = 1,000 writes/day).
// Used only for best-effort data (activity feed, counters, agent heartbeat, last-good scan). Per data-center.
const SOFT = "https://qf-soft.internal/";
async function softGet(key) { try { const r = await caches.default.match(new Request(SOFT + encodeURIComponent(key))); return r ? await r.text() : null; } catch (_) { return null; } }
async function softPut(key, val, ttlSec = 40 * 86400) { try { await caches.default.put(new Request(SOFT + encodeURIComponent(key)), new Response(String(val), { headers: { "cache-control": "public, max-age=" + ttlSec } })); } catch (_) {} }
async function readLastGoodScan(env, k, di) {
  try {
    const raw = await softGet(scanCacheKey(k, di));
    if (!raw) return null;
    const j = JSON.parse(raw);
    if (!Array.isArray(j)) return null;
    return j;
  } catch (_) { return null; }
}
async function writeLastGoodScan(env, k, di, data) {
  try {
    await softPut(scanCacheKey(k, di), JSON.stringify(data), 24 * 60 * 60); // 24h (cache, no KV write)
  } catch (_) {}
}

/* ===================== PART 2/4 ===================== */

/* ===================== WORKER ===================== */
export default {
  async fetch(request, env) {
    if (new URL(request.url).hostname === ARENA_HOST) return arenaFallback(request, env);   // only if the arena route is added in the dashboard
    const path = (new URL(request.url).pathname.replace(/\/$/, "") || "/");
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    // 1.5.1: 20 wrong keys per IP per 10 min, then 429 (counted in memory, no KV writes)
    if (KEY_PATHS.has(path) && rlCount("key", ip, 600000) >= 20) return qfHarden(path, json({ ok:false, msg:"TOO_MANY_ATTEMPTS_15M" }, 429));
    const res = await QF_APP.fetch(request, env);
    if (KEY_PATHS.has(path) && res.status === 403) {
      try { if ((await res.clone().text()).includes("INVALID_KEY")) rlHit("key", ip, 600000); } catch (_) {}
    }
    return qfHarden(path, res);
  },
};

const QF_APP = {
  async fetch(request, env) {
    const url = new URL(request.url);
    const host = url.hostname;
    const path = (url.pathname.replace(/\/$/, "") || "/");
    const corsHeaders = withCors();

    // Preflight
    if (request.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

    // \u2705 Effectively "delete" workers.dev: force to your real domain
    if (host.endsWith(".workers.dev")) {
      const isAdmin = (path === "/admin-portal" || path.startsWith("/api/admin"));
      const destHost = isAdmin ? ADMIN_HOST : PRIMARY_HOST;
      return redirect301(`https://${destHost}${url.pathname}${url.search}`);
    }

    // \u2705 Kill legacy app. (if still exists)
    if (host === LEGACY_APP_HOST) {
      return redirect301(`https://${PRIMARY_HOST}${url.pathname}${url.search}`);
    }

    // \u2705 Force admin to api subdomain (clean)
    const wantsAdmin = (path === "/admin-portal" || path.startsWith("/api/admin"));
    if (wantsAdmin && host !== ADMIN_HOST) {
      return redirect301(`https://${ADMIN_HOST}${url.pathname}${url.search}`);
    }

    // \u2705 Logo endpoint (works on any host)
    if (path === "/logo") return handleLogo(request);
    if (path === "/brand.png") return brandResponse(QF_BRAND_PNG);
    if (path === "/favicon.png") return brandResponse(QF_FAVICON_PNG);
    if (path === "/favicon.ico") return brandResponse(QF_FAVICON_ICO, "image/x-icon");
    if (path === "/apple-touch-icon.png" || path === "/apple-touch-icon-precomposed.png") return brandResponse(QF_TOUCH_PNG);

    // \u2705 Admin host root -> admin portal (avoid confusion + cross-origin issues)
    if (host === ADMIN_HOST && path === "/") {
      return redirect301(`https://${ADMIN_HOST}/admin-portal`);
    }

    const authHeader = request.headers.get("Authorization");
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    const isAdmin = (!!(env.ADMIN_PWD || "").trim() && safeEq((authHeader || "").trim(), (env.ADMIN_PWD || "").trim())) || await adminSessionOk(env, authHeader);

    const isAdminPath = path.startsWith("/api/admin");
    const dynamicHeaders = isAdminPath
      ? { "Content-Type": "application/json", ...withCors() }
      : corsHeaders;

    const failKey  = "ADMIN_FAIL:" + ip;
    const blockKey = "ADMIN_BLOCK:" + ip;

    if (isAdminPath) {
      if (await env.VAULT.get(blockKey)) {
        return new Response("TERMINAL_LOCKED_15M", { status: 403, headers: dynamicHeaders });
      }
    }

    try {
      // Admin portal UI (ONLY on api host due to routing above)
      if (path === "/admin-portal") return handleAdminUI(request, env);

      /* -------- ADMIN ROUTES -------- */
      if (isAdminPath) {
        if (!isAdmin) {
          // 1.5.1: memory gate first, so a flood of wrong passwords cannot burn the KV write quota
          if (rlHit("adm", ip, 900000) > 5) return new Response("TERMINAL_LOCKED_15M", { status: 403, headers: dynamicHeaders });
          try {   // 1.5.1: KV quota may be used up for the day; still answer 401, never 500
            let fails = parseInt(await env.VAULT.get(failKey) || "0") + 1;
            await env.VAULT.put(failKey, fails.toString(), { expirationTtl: 900 });
            if (fails >= 5) await env.VAULT.put(blockKey, "1", { expirationTtl: 900 });
          } catch (_) {}
          return new Response("UNAUTHORIZED", { status: 401, headers: dynamicHeaders });
        }
        // only delete when something is there (deletes count as KV writes; free plan = 1,000/day)
        try { if (await env.VAULT.get(failKey)) await env.VAULT.delete(failKey); } catch (_) {}

        if (path === "/api/admin/session") return json({ ok:true, ...(await adminSessionNew(env)) });
        if (path === "/api/admin/list") return handleAdminList(request, env, dynamicHeaders);
        if (path === "/api/admin/stats") return handleAdminStats(request, env, dynamicHeaders);
        if (path === "/api/admin/setpw" && request.method === "POST") return handleAdminSetPw(request, env, dynamicHeaders);
        if (path === "/api/admin/tgtest" && request.method === "POST") return handleAdminTgTest(request, env, dynamicHeaders);
        if (path === "/api/admin/activity") return handleAdminActivity(request, env, dynamicHeaders);
        if (path === "/api/admin/agents" && request.method === "POST") return handleAgentBeat(request, env, dynamicHeaders);
        if (path === "/api/admin/suspend" && request.method === "POST") return handleAdminSuspend(request, env, dynamicHeaders);
        if (request.method !== "POST") return new Response("POST_ONLY", { status: 405, headers: dynamicHeaders });
        if (path === "/api/admin/add") return handleAdminAdd(request, env, dynamicHeaders);
        if (path === "/api/admin/modify") return handleAdminModify(request, env, dynamicHeaders);
        if (path === "/api/admin/meta") return handleAdminMeta(request, env, dynamicHeaders);
        if (path === "/api/admin/reset") return handleAdminReset(request, env, dynamicHeaders);
        if (path === "/api/admin/delete") return handleAdminDelete(request, env, dynamicHeaders);

        return new Response("NF", { status: 404, headers: dynamicHeaders });
      }

      /* -------- PUBLIC API -------- */
      /* -------- 1.6.0 user features -------- */
      if (path === "/api/track") return handleTrack(request, env, false);
      if (path === "/track-record" || path === "/track") return handleTrack(request, env, true);
      if (path === "/api/prices") return handlePrices(url);
      if (path === "/api/kline") return handleKline(url);
      if (path === "/api/history") return handleHistory(url, env);
      if (path === "/api/ref") return handleRef(url, env);
      if (path === "/api/me") return handleMe(url, env);
      if (path === "/api/auth/register" && request.method === "POST") return handleRegister(request, env);
      if (path === "/api/auth/login" && request.method === "POST") return handleEmailLogin(request, env);
      if (path === "/api/vision") return handleVision(url, env);
      if (path === "/api/arena-snapshot" && request.method === "POST") return arenaSnapshotPut(request, env);

      if (path === "/api/market") {
        const cache = caches.default;
        const ck = new Request("https://quantumforge.app/__market_v1");
        const hit = await cache.match(ck);
        if (hit) return hit;
        const fx = await getTickers(8000);
        if (!fx.ok || !fx.json || !fx.json.result) return json({ ok:false }, 503);
        const want = ["BTCUSDT","ETHUSDT","SOLUSDT","BNBUSDT","XRPUSDT","DOGEUSDT"];
        const rows = fx.json.result.list.filter(m => want.includes(m.symbol))
          .sort((a, b) => want.indexOf(a.symbol) - want.indexOf(b.symbol))
          .map(m => ({ s: m.symbol.replace("USDT",""), p: parseFloat(m.lastPrice), c: parseFloat(m.price24hPcnt) }));
        const regime = await btcRegime();
        const res = json({ ok:true, t: nowMs(), data: rows, regime }, 200, { "cache-control": "public, max-age=15" });
        try { await cache.put(ck, res.clone()); } catch (_) {}
        return res;
      }

      if (path === "/api/verify") {
        const k = url.searchParams.get("k");
        const di = url.searchParams.get("di");
        if (!k || !di) return json({ ok:false, msg:"MISSING_CREDENTIALS" }, 400);

        const keyName = "key:" + k;
        const raw = await env.VAULT.get(keyName);
        if (!raw) return json({ ok:false, msg:"INVALID_KEY" }, 403);

        let keyData;
        try { keyData = JSON.parse(raw); } catch (_) { return json({ ok:false, msg:"KEY_CORRUPT" }, 500); }

        // Minimal compatibility/migration
        keyData.plan = (keyData.plan || inferPlanFromKey(k)).toUpperCase();
        keyData.devices = keyData.devices || [];
        keyData.user = keyData.user || "";
        keyData.phone = keyData.phone || "";
        keyData.createdAt = keyData.createdAt || nowMs();

        // New model: durationMs + activatedAt + expiry (set on first verify/use)
        if (typeof keyData.durationMs !== "number") {
          // Legacy: if expiry exists, treat as already activated
          if (typeof keyData.expiry === "number" && keyData.expiry > 0) {
            keyData.activatedAt = keyData.activatedAt || nowMs();
            keyData.durationMs = Math.max(0, keyData.expiry - keyData.activatedAt);
          } else {
            keyData.durationMs = 0;
          }
        }
        if (typeof keyData.activatedAt !== "number") keyData.activatedAt = 0;
        if (typeof keyData.expiry !== "number") keyData.expiry = 0;

        // Device bind
        if (keyData.devices.length === 0) {
          keyData.devices = [di];
        } else if (!keyData.devices.includes(di)) {
          return json({ ok:false, msg:"DEVICE_MISMATCH_LOCKED" }, 403);
        }

        // Activate on first verify (timer starts AFTER used, not after generated)
        if (keyData.activatedAt === 0) {
          // 1.6.0 referral: credit the referrer once, when this key is activated for the first time
          const ref = (url.searchParams.get("ref") || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
          if (ref && !keyData.referredBy) { try { await creditReferral(env, ref, k); keyData.referredBy = ref; } catch (_) {} }
          keyData.activatedAt = nowMs();
          if (keyData.durationMs > 0) keyData.expiry = keyData.activatedAt + keyData.durationMs;
          else keyData.expiry = 0;
        }

        // Expiry check ONLY if expiry > 0
        if (keyData.expiry > 0 && keyData.expiry < nowMs()) {
          try { await env.VAULT.put(keyName, JSON.stringify(keyData)); } catch(_) {}
          return json({ ok:false, msg:"KEY_EXPIRED" }, 403);
        }

        // 1.8.0: admin can suspend a key without deleting it
        if (keyData.suspended) return json({ ok:false, msg:"KEY_SUSPENDED" }, 403);

        // 1.8.0: activity tracking for the admin panel
        // 1.8.1: only write KV when something changed (activation / device bind / explicit login / >30 min since last seen)
        const firstLogin = !keyData.lastSeen;
        const isLogin = url.searchParams.get("login") === "1";
        let before = {}; try { before = JSON.parse(raw); } catch (_) {}
        const changed = before.activatedAt !== keyData.activatedAt || (before.devices || []).length !== keyData.devices.length || before.expiry !== keyData.expiry || typeof before.durationMs !== "number";
        const mustWrite = firstLogin || isLogin || changed || nowMs() - (keyData.lastSeen || 0) > 30 * 60000;
        keyData.lastSeen = nowMs();
        if (isLogin || firstLogin) keyData.logins = (keyData.logins || 0) + 1;
        keyData.country = request.headers.get("CF-IPCountry") || keyData.country || "";

        // Persist updated fields (activation/device bind)
        if (mustWrite) { try { await env.VAULT.put(keyName, JSON.stringify(keyData)); } catch(_) {} }
        if (url.searchParams.get("login") === "1" || firstLogin) { try { await logActivity(env, { k, type: "LOGIN", plan: keyData.plan, c: keyData.country }); } catch (_) {} }

        const lastScanTime = keyData.lastScan || null;   // 1.8.1: cooldown lives in the key record (no extra KV key)

        const delayMs = planDelayMs(keyData.plan);
        let remaining = 0;
        if (lastScanTime) {
          const last = parseInt(lastScanTime);
          if (Number.isFinite(last)) remaining = Math.ceil((last + delayMs - nowMs()) / 1000);
        }

        return json({
          ok: true,
          plan: keyData.plan,
          activatedAt: keyData.activatedAt,
          expiry: keyData.expiry,
          scan_delay: Math.max(0, remaining)
        });
      }

      if (path === "/api/scan") {
        const p = url.searchParams;
        const k  = p.get("k");
        const di = p.get("di");
        if (!k || !di) return json({ ok:false, msg:"MISSING_CREDENTIALS" }, 400);

        const keyName = "key:" + k;
        const raw = await env.VAULT.get(keyName);
        if (!raw) return json({ ok:false, msg:"INVALID_KEY" }, 403);

        let keyData;
        try { keyData = JSON.parse(raw); } catch (_) { return json({ ok:false, msg:"KEY_CORRUPT" }, 500); }

        keyData.plan = (keyData.plan || inferPlanFromKey(k)).toUpperCase();
        keyData.devices = keyData.devices || [];

        if (!keyData.devices.includes(di)) return json({ ok:false, msg:"DEVICE_MISMATCH_LOCKED" }, 403);

        if (typeof keyData.expiry === "number" && keyData.expiry > 0 && keyData.expiry < nowMs()) {
          return json({ ok:false, msg:"KEY_EXPIRED" }, 403);
        }
        if (keyData.suspended) return json({ ok:false, msg:"KEY_SUSPENDED" }, 403);

        const delayMs = planDelayMs(keyData.plan);

        const lastScanTime = keyData.lastScan || null;   // 1.8.1: cooldown from the key record
        if (lastScanTime) {
          const last = parseInt(lastScanTime);
          const remainMs = (Number.isFinite(last) ? (last + delayMs - nowMs()) : 0);
          if (remainMs > 0) {
            const sec = Math.ceil(remainMs / 1000);
            return json({ ok:false, msg:"COOLDOWN_ACTIVE", scan_delay: sec }, 429);
          }
        }

        const scanRes = await handleGlobalScan(env, k, di);
        // 1.4.4: charge the cooldown only when the scan actually delivered data
        if (scanRes.status === 200) {
          // 1.6.0: per-key signal history (for the user's track record) + daily scan counter (admin)
          try {
            const body = await scanRes.clone().json();
            if (body && body.ok && Array.isArray(body.data) && !body.cached) {
              await recordHistory(env, k, body.data);
              try { await notifyTelegram(env, body.data); } catch (_) {}
              const top = body.data[0];
              await logActivity(env, { k, type: "SCAN", plan: keyData.plan, c: request.headers.get("CF-IPCountry") || "", s: top ? top.s + " " + (top.side || "LONG") + (top.grade ? " " + top.grade : "") : "" });
            }
          } catch (_) {}
          try { keyData.scans = (keyData.scans || 0) + 1; keyData.lastSeen = nowMs(); keyData.lastScan = nowMs(); await env.VAULT.put(keyName, JSON.stringify(keyData)); } catch (_) {}
          try { await bumpDailyScans(env); } catch (_) {}
        }
        return scanRes;
      }

      // Serve UI
      if (host === ADMIN_HOST) {
        return redirect301(`https://${PRIMARY_HOST}/`);
      }

      return new Response(renderUI(), {
        headers: { "content-type": "text/html;charset=UTF-8", ...corsHeaders }
      });

    } catch (_) {
      return json({ ok:false, msg:"INTERNAL_ERROR" }, 500);   // 1.5.1: no internal details to the client
    }
  },
};

/* ===================== PART 3/4 ===================== */

/* ===================== SCAN ENGINE (LONG ONLY, Indicator-Anchored) ===================== */
async function handleGlobalScan(env, k, di) {
  // Try live fetch (2 attempts)
  const fx = await getTickers(9000);

  if (!fx.ok || !fx.json || !fx.json.result || !Array.isArray(fx.json.result.list)) {
    // \u2705 fallback last good scan
    const cached = await readLastGoodScan(env, k, di);
    if (cached && cached.length) {
      return json({ ok:true, data: cached, cached:true, msg:"MARKET_DATA_STALE" }, 200);
    }
    return json({ ok:false, msg:"MARKET_DATA_UNAVAILABLE" }, 503);
  }

  const list = fx.json.result.list;

  const markets = list
    .filter(m => typeof m.symbol === "string" && m.symbol.endsWith("USDT"))
    .map(m => {
      const p = parseFloat(m.lastPrice);
      const h = parseFloat(m.highPrice24h);
      const l = parseFloat(m.lowPrice24h);
      const v = parseFloat(m.turnover24h);
      const c = parseFloat(m.price24hPcnt);
      if (!isFinite(p) || !isFinite(h) || !isFinite(l) || !isFinite(v) || !isFinite(c)) return null;
      if (p <= 0 || v <= 0) return null;

      const range = Math.max(0, h - l);
      const volPct = range / p;
      const chgAbs = Math.abs(c);
      const score = (v * (0.15 + chgAbs)) * (0.25 + clamp(0, 1, volPct * 6));

      return { sym: m.symbol, base: m.symbol.replace("USDT",""), p, h, l, v, c, volPct, chgAbs, score };
    })
    .filter(Boolean)
    .filter(x => x.v > 1_000_000);

  if (markets.length < 6) {
    const cached = await readLastGoodScan(env, k, di);
    if (cached && cached.length) return json({ ok:true, data: cached, cached:true, msg:"MARKET_INSUFFICIENT_STALE" }, 200);
    return json({ ok:false, msg:"INSUFFICIENT_MARKETS" }, 503);
  }

  // 1.7.0 grading context: BTC regime + liquidity rank
  let reg = null; try { reg = await btcRegime(); } catch (_) {}
  const volRank = new Map([...markets].sort((a, b) => b.v - a.v).map((m, i) => [m.sym, i + 1]));

  const top = markets.sort((a,b)=>b.score-a.score).slice(0, 60);
  top.sort(()=>0.5 - Math.random());
  const picked = top.slice(0, 12);   // 1.9.5: grade 12 candidates, keep the best 6 (C only fills empty slots)
  const kAll = await Promise.all(picked.map(x => getKlines(x.sym, KLINE_INTERVAL, KLINE_LIMIT, 0, 9000)));

  const out = [];
  for (const [xi, x] of picked.entries()) {
    const kx = kAll[xi];

    const hasK = (kx.ok && kx.json && kx.json.result && Array.isArray(kx.json.result.list) && kx.json.result.list.length > 30);

    let closes = null, highs = null, lows = null;
    if (hasK) {
      const rows = [...kx.json.result.list].reverse();
      closes = rows.map(r => parseFloat(r[4])).filter(v => isFinite(v));
      highs  = rows.map(r => parseFloat(r[2])).filter(v => isFinite(v));
      lows   = rows.map(r => parseFloat(r[3])).filter(v => isFinite(v));
      if (closes.length < 30 || highs.length < 30 || lows.length < 30) {
        closes = highs = lows = null;
      }
    }

    const price = x.p;

    let ema25 = null, ema99 = null, midBB = null, lowBB = null, upBB = null, atr14 = null;
    let low24 = null, high48 = null, low48 = null;

    if (closes) {
      ema25 = ema(25, closes);
      ema99 = ema(99, closes);

      midBB = sma(20, closes);
      const sd = stdev(20, closes);
      if (midBB != null && sd != null) {
        lowBB = midBB - 2 * sd;
        upBB  = midBB + 2 * sd;
      }

      atr14 = atr(14, highs, lows, closes);

      const last24 = lows.slice(-24);
      low24 = last24.length ? Math.min(...last24) : null;

      const last48h = highs.slice(-48);
      high48 = last48h.length ? Math.max(...last48h) : null;

      const lows48 = lows.slice(-48);
      low48 = lows48.length ? Math.min(...lows48) : null;
    }

    const atrPct = (atr14 && isFinite(atr14)) ? (atr14 / price) : clamp(0.01, 0.05, x.volPct * 0.45);
    const minPullback = clamp(0.012, 0.040, 0.006 + atrPct * 1.25) * CONFIG.PULLBACK_MUL;
    const maxPullback = clamp(minPullback + 0.015, 0.085, 0.020 + atrPct * 2.80) * CONFIG.PULLBACK_MUL;   // same math as sim/lib/qfsim.js levels()
    const targetPullback = (minPullback + maxPullback) / 2;   // 1.4.4: deterministic

    const e1FromPB = price * (1 - targetPullback);

    let supportBlend = null;
    if (lowBB && ema99 && low24) {
      supportBlend = (lowBB * 0.45) + (ema99 * 0.35) + (low24 * 0.20);
    } else if (lowBB && ema25) {
      supportBlend = (lowBB * 0.60) + (ema25 * 0.40);
    } else if (ema99 && low24) {
      supportBlend = (ema99 * 0.65) + (low24 * 0.35);
    }

    // 1.4.4: anchor to the indicator support blend whenever it exists (no random jitter / coin flip)
    let e1 = (supportBlend && isFinite(supportBlend)) ? supportBlend : e1FromPB;

    const e1Min = price * (1 - maxPullback);
    const e1Max = price * (1 - minPullback);
    e1 = clamp(e1Min, e1Max, e1);
    e1 = Math.min(e1, price * 0.999);

    const d = CONFIG.LAYER_GAP;
    const e2 = e1 * (1 - d);
    const e3 = e2 * (1 - d);

    const avg = mean3(e1, e2, e3);

    const r = CONFIG.SL_PCT;
    const sl = avg * (1 - r);

    let tp1 = null, tp2 = null, tp3 = null;

    if (midBB && upBB) {
      // TP behavior (match 20 Jan screenshot): anchor TP1 to Mid BB, TP2 to Upper BB
      tp1 = midBB;
      tp2 = upBB;

      // Safety: keep ascending order
      if (tp1 <= avg) tp1 = avg * 1.001;
      if (tp2 <= tp1) tp2 = tp1 * 1.002;
    } else {
      const g1 = clamp(0.020, 0.060, 0.018 + atrPct * 1.20);
      tp1 = avg * (1 + g1);
      tp2 = avg * (1 + g1 * 1.85);
    }

    // 1.8.2: TP1 must sit ABOVE Entry 1 for a LONG (mirror of the 1.5.0 SHORT rule) - profitable even if only E1 fills
    if (tp1 < e1 * 1.006) tp1 = e1 * 1.006;
    if (tp2 <= tp1) tp2 = tp1 * 1.002;

    const highAnchor = Math.max(
      (isFinite(x.h) ? x.h : 0),
      (high48 && isFinite(high48) ? high48 : 0),
      (tp2 ? tp2 : 0)
    );
    tp3 = Math.max(highAnchor, tp2 * (1 + clamp(0.045, 0.140, atrPct * 2.40)));

    const riskPct = (r * 100).toFixed(1);

    // 1.5.0: SHORT when the coin's own 1H trend is down (EMA25 < EMA99) and bands are available
    if (ema25 && ema99 && midBB && lowBB && upBB && ema25 < ema99 && isFinite(x.h)) {
      let s1 = upBB * 0.45 + ema99 * 0.35 + x.h * 0.20;
      s1 = Math.max(clamp(price * (1 + minPullback), price * (1 + maxPullback), s1), price * 1.001);
      const s2 = s1 * (1 + d), s3 = s2 * (1 + d), sAvg = mean3(s1, s2, s3);
      let st1 = midBB, st2 = lowBB;
      if (st1 >= s1 * 0.994) st1 = s1 * 0.994;   // TP1 must sit below Entry 1 (profitable even if only E1 fills)
      if (st2 >= st1) st2 = st1 * 0.998;
      const st3 = Math.min(isFinite(x.l) ? x.l : Infinity, low48 || Infinity, st2, st2 * (1 - clamp(0.045, 0.140, atrPct * 2.40)));
      const gS = gradeSignal({ side: "SHORT", price, e1: s1, avg: sAvg, sl: sAvg * (1 + r), tp1: st1, atrPct, midBB, lowBB, upBB, rank: volRank.get(x.sym) || 999, reg });
      if (Math.abs(st1 - sAvg) / Math.max(1e-12, sAvg * r) < 0.15) continue;   // LAB: R:R TP1 < 0.15 almost always loses
      out.push({
        ...gS,
        s: x.base,
        side: "SHORT",
        p: fmtByPrice(price, price),
        risk: riskPct,
        entries: [ fmtByPrice(s1, price), fmtByPrice(s2, price), fmtByPrice(s3, price) ],
        targets: [ fmtByPrice(st1, price), fmtByPrice(st2, price), fmtByPrice(st3, price) ],
        sl: fmtByPrice(sAvg * (1 + r), price)
      });
      continue;
    }

    if (reg && reg.up) continue;   // LAB 2026-11-10: no LONG while BTC 1H trends up (backtest)
    if (Math.abs(tp1 - avg) / Math.max(1e-12, Math.abs(avg - sl)) < 0.15) continue;   // LAB: R:R TP1 < 0.15 almost always loses
    if (reg && reg.up) continue;   // LAB 2026-11-22: no LONG while BTC 1H trends up (backtest)
    if (reg && reg.name === "RANGE") continue;   // LAB: Skip LONG saat BTC RANGE (n=1835, lolos in- & out-of-sample)
    const gL = gradeSignal({ side: "LONG", price, e1, avg, sl, tp1, atrPct, midBB, lowBB, upBB, rank: volRank.get(x.sym) || 999, reg });
    out.push({
      ...gL,
      s: x.base,
      side: "LONG",
      p: fmtByPrice(price, price),
      risk: riskPct,
      entries: [ fmtByPrice(e1, price), fmtByPrice(e2, price), fmtByPrice(e3, price) ],
      targets: [ fmtByPrice(tp1, price), fmtByPrice(tp2, price), fmtByPrice(tp3, price) ],
      sl: fmtByPrice(sl, price)
    });
  }

  // 1.7.0: strongest setups first
  out.sort((a, b) => (b.score || 0) - (a.score || 0));
  // 2026-11-18: grade A only (shadow 9–17 Nov: B/C lost on LONG and SHORT). May show fewer than 6 cards.
  for (let i = out.length - 1; i >= 0; i--) if (out[i].grade !== "A") out.splice(i, 1);
  out.splice(6);

  // \u2705 write last-good cache for resilience
  await writeLastGoodScan(env, k, di, out);

  return json({ ok:true, data: out });
}

/* ===================== 1.9.6 GRADE (A/B/C) = chance to reach TP1 once filled ===================== */
// Recalibrated for the v1.5.1 levels (sim/tools/qf-grade-recal.mjs: fitted on 9 months, judged on the last 3 unseen):
// TP1 win rate = TP1 ÷ (TP1 + SL), open and never-filled not counted: A ~95% (n 156), B ~83% (n 331), C ~68% (n 403).
// Past results, not a promise; re-run the tool before changing weights.
function gradeSignal({ side, price, e1, avg, sl, tp1, atrPct, lowBB, upBB }) {
  const isS = side === "SHORT", why = [];
  let score = 0;
  const rr = Math.abs(tp1 - avg) / Math.max(1e-12, Math.abs(avg - sl));
  score += rr < 0.8 ? 40 : rr < 1.0 ? 22 : rr < 1.3 ? 12 : 0;
  why.push("TP1 " + (rr < 0.8 ? "close" : rr < 1.3 ? "medium" : "far") + " (R:R " + rr.toFixed(2) + ")");
  if (upBB && lowBB && upBB > lowBB) {
    const raw = (price - lowBB) / (upBB - lowBB), room = isS ? 1 - raw : raw;   // 1 = lots of room before the band on the entry side
    score += room >= 0.85 ? 30 : room >= 0.7 ? 22 : room >= 0.4 ? 10 : 0;
    why.push(room >= 0.7 ? "room before the band" : room >= 0.4 ? "some room before the band" : "price already at the band");
  }
  if (atrPct < 0.01) { score += 10; why.push("calm volatility"); }
  if (isS) score += 8;
  const dist = Math.abs(e1 - price) / price;
  if (dist > 0.05) score += 5;
  why.push("E1 " + (dist * 100).toFixed(1) + "% away");
  const grade = score >= 70 ? "A" : score >= 39 ? "B" : "C";
  const tp1Pct = Math.abs(tp1 - avg) / avg * 100;
  return { grade, score, why: why.slice(0, 4), tp1Pct: +tp1Pct.toFixed(2) };
}

/* ===================== PART 4/4 ===================== */

/* ===================== PART 5: USER FEATURES (1.6.0) ===================== */
const wibDay = (t) => new Date(t + 7 * 3600000).toISOString().slice(0, 10);

async function sha8(str) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("qf-ref:" + str));
  return [...new Uint8Array(buf)].slice(0, 4).map(b => b.toString(16).padStart(2, "0")).join("").toUpperCase();
}

// validate key + device like /api/scan (read only)
async function authKey(env, k, di) {
  if (!k || !di) return { err: json({ ok:false, msg:"MISSING_CREDENTIALS" }, 400) };
  const raw = await env.VAULT.get("key:" + k);
  if (!raw) return { err: json({ ok:false, msg:"INVALID_KEY" }, 403) };
  let kd; try { kd = JSON.parse(raw); } catch (_) { return { err: json({ ok:false, msg:"KEY_CORRUPT" }, 500) }; }
  if (!(kd.devices || []).includes(di)) return { err: json({ ok:false, msg:"DEVICE_MISMATCH_LOCKED" }, 403) };
  if (typeof kd.expiry === "number" && kd.expiry > 0 && kd.expiry < nowMs()) return { err: json({ ok:false, msg:"KEY_EXPIRED" }, 403) };
  if (kd.suspended) return { err: json({ ok:false, msg:"KEY_SUSPENDED" }, 403) };
  return { kd };
}

// 1.9.0: email + password accounts. The key is still the licence (plan, expiry, device lock);
// the account just remembers it, so the user logs in with email + password instead of typing the key.
const normEmail = e => String(e || "").trim().toLowerCase();
const okEmail = e => /^[a-z0-9._%+-]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,24}$/.test(e) && e.length <= 254;   // 1.5.1: no HTML/quote chars
const b64 = u8 => btoa(String.fromCharCode(...u8));
async function pwHash(pw, saltB64) {
  const salt = saltB64 ? Uint8Array.from(atob(saltB64), c => c.charCodeAt(0)) : crypto.getRandomValues(new Uint8Array(16));
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 100000 }, base, 256);
  return { salt: b64(salt), hash: b64(new Uint8Array(bits)) };
}
async function authThrottle(env, ip) {
  if (rlCount("auth", ip, 900000) >= 8) return true;
  return parseInt(await env.VAULT.get("AUTH_FAIL:" + ip) || "0") >= 8;
}
async function authFail(env, ip) {
  if (rlHit("auth", ip, 900000) > 8) return;   // already blocked in memory: skip the KV write
  const n = parseInt(await env.VAULT.get("AUTH_FAIL:" + ip) || "0") + 1;
  try { await env.VAULT.put("AUTH_FAIL:" + ip, String(n), { expirationTtl: 900 }); } catch (_) {}
}
async function readBody(req) { try { if (+(req.headers.get("content-length") || 0) > 16384) return {}; return await req.json(); } catch (_) { return {}; } }

async function handleRegister(req, env) {
  const ip = req.headers.get("CF-Connecting-IP") || "unknown";
  if (await authThrottle(env, ip)) return json({ ok:false, msg:"TOO_MANY_ATTEMPTS_15M" }, 429);
  const b = await readBody(req), email = normEmail(b.email), pw = String(b.pw || ""), k = String(b.key || "").trim();
  if (!okEmail(email)) return json({ ok:false, msg:"INVALID_EMAIL" }, 400);
  if (pw.length < 8 || pw.length > 128) return json({ ok:false, msg:"PASSWORD_MIN_8" }, 400);
  if (await env.VAULT.get("USER:" + email)) return json({ ok:false, msg:"EMAIL_ALREADY_REGISTERED" }, 409);
  const raw = k && await env.VAULT.get("key:" + k);
  if (!raw) { await authFail(env, ip); return json({ ok:false, msg:"INVALID_KEY" }, 403); }
  const kd = JSON.parse(raw);
  if (kd.email && kd.email !== email) return json({ ok:false, msg:"KEY_ALREADY_LINKED" }, 409);
  const h = await pwHash(pw);
  await env.VAULT.put("USER:" + email, JSON.stringify({ ...h, key: k, createdAt: nowMs() }));
  kd.email = email; await env.VAULT.put("key:" + k, JSON.stringify(kd));
  try { await logActivity(env, { k, type: "REGISTER", plan: kd.plan || "" }); } catch (_) {}
  return json({ ok:true, key: k });
}

async function handleEmailLogin(req, env) {
  const ip = req.headers.get("CF-Connecting-IP") || "unknown";
  if (await authThrottle(env, ip)) return json({ ok:false, msg:"TOO_MANY_ATTEMPTS_15M" }, 429);
  const b = await readBody(req), email = normEmail(b.email), pw = String(b.pw || "");
  const raw = await env.VAULT.get("USER:" + email);
  const u = raw ? JSON.parse(raw) : null;
  const h = await pwHash(pw, u ? u.salt : null);   // hash even for unknown emails (same timing)
  if (!u || h.hash !== u.hash) { await authFail(env, ip); return json({ ok:false, msg:"WRONG_EMAIL_OR_PASSWORD" }, 403); }
  return json({ ok:true, key: u.key });   // the client then runs the normal /api/verify (device lock, expiry, suspend)
}

// admin: set a new password for an account (no email service yet, so resets go through the admin)
async function handleAdminSetPw(req, env, h) {
  const p = await readBody(req), email = normEmail(p.email), pw = String(p.pw || "");
  const raw = await env.VAULT.get("USER:" + email);
  if (!raw || pw.length < 8) return new Response(JSON.stringify({ ok:false }), { status: 400, headers: h });
  const u = JSON.parse(raw); Object.assign(u, await pwHash(pw));
  await env.VAULT.put("USER:" + email, JSON.stringify(u));
  return new Response(JSON.stringify({ ok:true }), { headers: h });
}

// 1.8.0: rolling activity feed for the admin panel (last 80 events; KV is eventually consistent, so the feed is best-effort)
async function logActivity(env, ev) {
  let arr = []; try { arr = JSON.parse(await softGet("ACT:FEED") || "[]"); } catch (_) {}
  for (const e of Array.isArray(ev) ? ev : [ev]) arr.push({ t: nowMs(), ...e });
  arr.sort((a, b) => a.t - b.t);
  if (arr.length > 80) arr = arr.slice(-80);
  await softPut("ACT:FEED", JSON.stringify(arr), 14 * 86400);
}

// 1.8.0: /api/me?k&di \u2014 the user's own account page
async function handleMe(url, env) {
  const k = url.searchParams.get("k");
  const a = await authKey(env, k, url.searchParams.get("di"));
  if (a.err) return a.err;
  const kd = a.kd;
  let hist = []; try { hist = JSON.parse(await env.VAULT.get("HIST:" + k) || "[]"); } catch (_) {}
  const wins = hist.filter(h => /^TP/.test(h.out || "")).length, closedN = wins + hist.filter(h => h.out === "SL").length;   // 1.9.6: TP vs SL only; open, missed, time-out not counted
  return json({ ok:true, key: k, plan: (kd.plan || inferPlanFromKey(k)).toUpperCase(), user: kd.user || "",
    createdAt: kd.createdAt || 0, activatedAt: kd.activatedAt || 0, expiry: kd.expiry || 0,
    scans: kd.scans || 0, logins: kd.logins || 0, lastScan: kd.lastScan || 0, signals: hist.length,
    closed: closedN, wins, refCount: kd.refCount || 0, refBonusDays: Math.round((kd.refBonusMs || 0) / 86400000) });
}

// 1.8.0 admin: heartbeat from the Mac mini paper-trading agents (shown in their own AGENT column, never as users)
/* ===================== 1.8.3 PUBLIC TRACK RECORD ===================== */
// Every QF signal is paper-tracked on the Mac mini exactly as published (1x, fees in, 1/3 per entry, ladder exits),
// the summary is pushed hourly into KV. Public, read-only, cached 5 min at the edge.
async function handleTrack(request, env, html) {
  const ck = new Request("https://quantumforge.app/__track_" + (html ? "h" : "j") + "_v1");
  try { const hit = await caches.default.match(ck); if (hit) return hit; } catch (_) {}
  let T = null; try { T = JSON.parse(await env.VAULT.get("TRACK:PUBLIC") || "null"); } catch (_) {}
  let res;
  if (!html) res = new Response(JSON.stringify({ ok: !!T, track: T }), { headers: { "content-type": "application/json", "cache-control": "public, max-age=300", "access-control-allow-origin": "*" } });
  else res = new Response(trackPage(T), { headers: { "content-type": "text/html;charset=UTF-8", "cache-control": "public, max-age=300" } });
  try { await caches.default.put(ck, res.clone()); } catch (_) {}
  return res;
}
function trackPage(T) {
  const P = x => x == null ? "-" : (x * 100).toFixed(1) + "%", S = x => (x >= 0 ? "+" : "") + (x * 100).toFixed(2) + "%";
  const d = t => new Date(t + 7 * 3600000).toISOString().slice(0, 16).replace("T", " ");
  const esc = x => String(x).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const B = (id, en) => '<span class="i">' + id + '</span><span class="e">' + en + '</span>';   // 1.9.6 i18n: both languages in the page (edge-cache safe), CSS shows one
  const kpi = T ? [["Win rate", P(T.wr), B(T.wins + " / " + T.filled + " trade untung", T.wins + " / " + T.filled + " trades in profit")],
    [B("Win rate TP1", "TP1 win rate"), P(T.tp1), B("TP1 vs SL \u00b7 n=" + (T.tp1N != null ? T.tp1N : T.filled) + (T.waitN ? " \u00b7 " + T.waitN + " masih jalan (tidak dihitung)" : ""), "TP1 vs SL \u00b7 n=" + (T.tp1N != null ? T.tp1N : T.filled) + (T.waitN ? " \u00b7 " + T.waitN + " still open (not counted)" : ""))],
    [B("Rata-rata / trade", "Average / trade"), T.avgRet == null ? "-" : S(T.avgRet), B("1x, sudah termasuk fee", "1x, fees included")],
    ["Profit factor", T.pf ? T.pf.toFixed(2) : "-", B("untung kotor / rugi kotor", "gross profit / gross loss")],
    [B("Sinyal tercatat", "Signals logged"), String(T.signals), B(T.finished + " selesai \u00b7 " + (T.finished - T.filled) + " tidak ter-entry", T.finished + " finished \u00b7 " + (T.finished - T.filled) + " never filled")]] : [];
  const rows = T ? (T.recent || []).map(r => '<tr><td>' + d(r.t) + '</td><td><b>' + esc(r.s) + '</b></td><td class="' + (r.side === "SHORT" ? "sh" : "lg") + '">' + esc(r.side || "LONG") + '</td><td>' + esc(r.res) + '</td><td class="' + (r.ret >= 0 ? "up" : "dn") + '">' + S(r.ret) + '</td></tr>').join("") : "";
  return '<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Track Record \u00b7 Quantum Forge</title>'
    + '<script>try{var p=localStorage.getItem("QF_LANG_PREF");if(p==="EN"||(!p&&!/^id/i.test(navigator.language||""))){document.documentElement.className="en";document.documentElement.lang="en"}}catch(e){}</script>'
    + '<style>:root{--bg:#05080c;--card:#0c1218;--tx:#eef2f7;--mu:#8a94a3;--em:#22C55E;--red:#F43F5E;--gold:#E8C35A}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--tx);font:15px/1.5 Inter,system-ui,sans-serif}'
    + '.w{max-width:980px;margin:0 auto;padding:28px 16px}h1{font-size:26px;margin:0 0 4px;letter-spacing:.5px}h1 b{color:var(--gold)}.sub{color:var(--mu);margin:0 0 22px}'
    + '.k{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin-bottom:22px}.k div{background:var(--card);border:1px solid rgba(255,255,255,.07);border-radius:12px;padding:14px}.k label{display:block;font-size:11px;color:var(--mu);text-transform:uppercase;letter-spacing:1px}.k b{font-size:24px;color:var(--gold)}.k small{display:block;color:var(--mu);font-size:12px}'
    + '.t{overflow-x:auto;background:var(--card);border:1px solid rgba(255,255,255,.07);border-radius:12px}table{width:100%;border-collapse:collapse;font-size:13px}th,td{padding:9px 12px;text-align:left;border-bottom:1px solid rgba(255,255,255,.05);white-space:nowrap}th{color:var(--mu);font-weight:600;font-size:11px;text-transform:uppercase}.up{color:var(--em)}.dn{color:var(--red)}.lg{color:var(--em)}.sh{color:var(--red)}'
    + '.note{color:var(--mu);font-size:12px;margin-top:16px}a{color:var(--gold)}html.en .i,html:not(.en) .e{display:none}.lg2{float:right;font-size:12px;cursor:pointer;color:var(--mu);border:1px solid rgba(255,255,255,.12);border-radius:99px;padding:3px 10px}.lg2 b{opacity:.45}html:not(.en) .lg2 .bi,html.en .lg2 .be{opacity:1;color:var(--gold)}</style></head><body><div class="w">'
    + '<span class="lg2" onclick="try{localStorage.setItem(&quot;QF_LANG_PREF&quot;,document.documentElement.className===&quot;en&quot;?&quot;ID&quot;:&quot;EN&quot;)}catch(e){}location.reload()"><b class="bi">ID</b> \u00b7 <b class="be">EN</b></span>'
    + '<h1>QUANTUM <b>FORGE</b> \u00b7 Track Record</h1><p class="sub">' + B('Setiap sinyal QF dicatat persis seperti yang tampil di kartu: 1/3 di tiap entry, SL dan TP dari kartu, leverage 1x, fee sudah dihitung. Menang dan kalah ditampilkan apa adanya.', 'Every QF signal is logged exactly as shown on the card: 1/3 at each entry, SL and TP from the card, 1x leverage, fees included. Wins and losses are shown as they are.') + '</p>'
    + (T ? '<div class="k">' + kpi.map(k => '<div><label>' + k[0] + '</label><b>' + k[1] + '</b><small>' + k[2] + '</small></div>').join("") + '</div>'
      + '<div class="t"><table><tr><th>' + B('Waktu sinyal (WIB)', 'Signal time (WIB)') + '</th><th>Coin</th><th>' + B('Arah', 'Side') + '</th><th>' + B('Hasil', 'Result') + '</th><th>Return 1x</th></tr>' + (rows || '<tr><td colspan="5">' + B('Belum ada trade selesai.', 'No finished trades yet.') + '</td></tr>') + '</table></div>'
      + '<p class="note">' + B('Dicatat sejak ' + (T.since ? d(T.since) : "-") + ' WIB \u00b7 diperbarui ' + d(T.at) + ' WIB (tiap jam). Paper trading, bukan saran keuangan; hasil masa lalu tidak menjamin hasil berikutnya.', 'Logged since ' + (T.since ? d(T.since) : "-") + ' WIB \u00b7 updated ' + d(T.at) + ' WIB (hourly). Paper trading, not financial advice; past results do not guarantee future results.') + '</p>'
      : '<p>' + B('Data track record sedang disiapkan. Coba lagi sebentar lagi.', 'The track record is being prepared. Please try again shortly.') + '</p>')
    + '<p class="note"><a href="/">\u2190 ' + B('Kembali ke Quantum Forge', 'Back to Quantum Forge') + '</a></p></div></body></html>';
}

async function handleAgentBeat(req, env, h) {
  const p = new URL(req.url).searchParams;
  const online = Math.max(0, Math.min(500, parseInt(p.get("online") || "0") || 0));
  const scans = Math.max(0, parseInt(p.get("scans") || "0") || 0);
  const day = /^\d{4}-\d{2}-\d{2}$/.test(p.get("day") || "") ? p.get("day") : wibDay(nowMs());
  await softPut("AGENT:LIVE", JSON.stringify({ t: nowMs(), online }), 2 * 86400);
  await softPut("AGENT:D:" + day, String(scans));
  // recent agent scans (paper) from the Mac mini \u2192 activity feed, tagged AGENT
  try { const b = await req.clone().json(); if (b && b.track && b.track.signals >= 0) await env.VAULT.put("TRACK:PUBLIC", JSON.stringify(b.track).slice(0, 60000)); } catch (_) {}   // hourly, from the Mac mini shadow ledger
  try { const b = await req.json(); if (b && Array.isArray(b.events) && b.events.length) await logActivity(env, b.events.slice(0, 30).map(e => ({ t: +e.t || nowMs(), k: "AGENT \u00b7 " + String(e.name || "").slice(0, 24), type: "AGENT", plan: "PAPER", s: String(e.s || "").slice(0, 60) }))); } catch (_) {}
  return new Response(JSON.stringify({ ok:true }), { headers: h });
}

// Admin session: signed 24h token so the portal survives a refresh without keeping the password in the browser.
// Format S1.<expiryMs>.<hmac-sha256(ADMIN_PWD, "qf-admin:" + expiry)>. Changing ADMIN_PWD invalidates every session.
async function adminHmac(env, msg) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode((env.ADMIN_PWD || "").trim()), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, "0")).join("");
}
async function adminSessionNew(env) {
  const exp = nowMs() + 24 * 3600 * 1000;
  return { token: "S1." + exp + "." + await adminHmac(env, "qf-admin:" + exp), exp };
}
async function adminSessionOk(env, h) {
  const m = /^S1\.(\d{13})\.([0-9a-f]{64})$/.exec((h || "").trim());
  if (!m || !(env.ADMIN_PWD || "").trim() || +m[1] < nowMs()) return false;
  const want = await adminHmac(env, "qf-admin:" + m[1]);
  let diff = 0; for (let i = 0; i < 64; i++) diff |= want.charCodeAt(i) ^ m[2].charCodeAt(i);
  return diff === 0;
}

// FORGE VISION (BETA): AI + replay futures for a signal, computed on the QF Mac mini (Kronos-small) behind the arena tunnel.
/* ARENA FALLBACK: the Mac mini pushes a small summary every 30 min (KV, ~48 writes/day). If the tunnel errors,
   arena.quantumforge.app/ shows that summary instead of a Cloudflare 502. Normal traffic passes straight through. */
const ARENA_HOST = "arena.quantumforge.app";
async function arenaSnapshotPut(request, env) {
  if (!env.VISION_KEY || !safeEq(request.headers.get("x-vision-key"), env.VISION_KEY)) return json({ ok:false }, 403);
  const body = await request.text();
  if (body.length > 20000) return json({ ok:false, msg:"TOO_BIG" }, 413);
  try { JSON.parse(body); } catch (_) { return json({ ok:false, msg:"BAD_JSON" }, 400); }
  await env.VAULT.put("arena:snapshot", body);
  return json({ ok:true });
}
async function arenaFallback(request, env) {
  try { const r = await fetch(request, { signal: AbortSignal.timeout(10000) }); if (r.status < 500) return r; } catch (_) {}
  let s = null; try { s = JSON.parse(await env.VAULT.get("arena:snapshot")); } catch (_) {}
  const esc = v => String(v == null ? "" : v).replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");
  const usd = v => (v < 0 ? "-$" : "$") + Math.abs(+v || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });
  const ago = s ? Math.round((Date.now() - s.at) / 60000) : 0;
  const rows = s ? s.top.map((a, i) => "<tr><td>" + (i + 1) + "</td><td>" + esc(a.name) + "</td><td>" + usd(a.balance) + "</td></tr>").join("") : "";
  const html = "<!doctype html><html lang=id><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><title>QF Agent Arena · offline</title>"
    + "<style>body{margin:0;background:#07090c;color:#e8edf2;font:15px system-ui,sans-serif;display:flex;justify-content:center;padding:24px 16px}main{max-width:460px;width:100%}"
    + "h1{font-size:20px;letter-spacing:.12em;margin:0 0 4px}.dot{color:#f5b942}.k{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:18px 0}.k div{background:#11161d;border:1px solid #222b36;border-radius:12px;padding:12px}"
    + ".k b{display:block;font-size:20px;margin-top:4px}table{width:100%;border-collapse:collapse}td{padding:7px 4px;border-bottom:1px solid #1b222b}td:last-child{text-align:right}small{color:#8a97a6}</style>"
    + "<main><h1>QUANTUM FORGE ARENA</h1><p><span class=dot>●</span> Arena sedang offline sebentar (server lab). Data di bawah adalah ringkasan terakhir. Simulasi paper trading.</p>"
    + (s ? "<div class=k><div><small>Equity</small><b>" + usd(s.equity) + "</b></div><div><small>P&amp;L</small><b>" + usd(s.pnl) + "</b></div></div>"
      + "<small>Top agent · " + ago + " menit lalu</small><table>" + rows + "</table>" : "<p><small>Belum ada ringkasan.</small></p>")
    + "<p><small>Halaman ini otomatis kembali normal saat arena online. <a style='color:#7fd1ff' href=/>Coba lagi</a></small></p></main></html>";
  return new Response(html, { status: 503, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "retry-after": "60" } });
}

const VISION_URL = "https://arena.quantumforge.app/api/vision";
async function handleVision(url, env) {
  const a = await authKey(env, url.searchParams.get("k"), url.searchParams.get("di"));
  if (a.err) return a.err;
  if (!env.VISION_KEY) return json({ ok:false, msg:"VISION_OFFLINE" }, 503);   // 1.5.1: key only from the Cloudflare secret
  const q = new URLSearchParams();
  for (const n of ["sym", "side", "e1", "sl", "tp1"]) { const v = url.searchParams.get(n); if (v) q.set(n, v.slice(0, 32)); }
  try {
    const r = await fetch(VISION_URL + "?" + q.toString(), { headers: { "x-vision-key": env.VISION_KEY }, signal: AbortSignal.timeout(15000) });
    const body = await r.text();
    if (!/^[{]/.test(body)) return json({ ok:false, msg:"VISION_OFFLINE" }, 503);
    return new Response(body, { status: r.status, headers: { "content-type": "application/json;charset=UTF-8", "cache-control": "no-store", ...withCors() } });
  } catch (_) { return json({ ok:false, msg:"VISION_OFFLINE" }, 503); }
}

// 1.8.0 admin: activity feed
async function handleAdminActivity(req, env, h) {
  let arr = []; try { arr = JSON.parse(await softGet("ACT:FEED") || "[]"); } catch (_) {}
  return new Response(JSON.stringify({ ok:true, items: arr.slice().reverse() }), { headers: h });
}

// 1.8.0 admin: suspend / unsuspend a key (keeps the key, its time and its history)
async function handleAdminSuspend(req, env, h) {
  const p = new URL(req.url).searchParams, nameKey = p.get("name");
  const d = nameKey && await env.VAULT.get(nameKey);
  if (!d) return new Response("NF", { status: 404, headers: h });
  const j = JSON.parse(d);
  j.suspended = p.get("on") === "1";
  await env.VAULT.put(nameKey, JSON.stringify(j));
  try { await logActivity(env, { k: nameKey.replace("key:", ""), type: j.suspended ? "SUSPEND" : "UNSUSPEND", plan: j.plan || "" }); } catch (_) {}
  return new Response(JSON.stringify({ ok:true, suspended: j.suspended }), { headers: h });
}

async function cachedJson(cacheUrl, ttlSec, producer) {
  const cache = caches.default, ck = new Request(cacheUrl);
  const hit = await cache.match(ck);
  if (hit) return hit;
  const data = await producer();
  if (!data) return json({ ok:false, msg:"MARKET_DATA_UNAVAILABLE" }, 503);
  const res = json(data, 200, { "cache-control": "public, max-age=" + ttlSec });
  try { await cache.put(ck, res.clone()); } catch (_) {}
  return res;
}

// live prices for tracked cards: /api/prices?s=BTC,ETH
async function handlePrices(url) {
  const syms = (url.searchParams.get("s") || "").toUpperCase().split(",").map(x => x.replace(/[^A-Z0-9]/g, "")).filter(Boolean).slice(0, 12);
  const all = await cachedJson("https://quantumforge.app/__tickers_v1", 8, async () => {
    const fx = await getTickers(8000);
    if (!fx.ok || !fx.json || !fx.json.result) return null;
    const m = {}; for (const t of fx.json.result.list) if (t.symbol.endsWith("USDT")) m[t.symbol.replace("USDT", "")] = parseFloat(t.lastPrice);
    return { ok:true, t: nowMs(), m };
  });
  if (all.status !== 200) return all;
  const j = await all.json();
  const out = {}; for (const s2 of syms) if (j.m[s2] != null) out[s2] = j.m[s2];
  return json({ ok:true, t: j.t, prices: out });
}

// candles for the mini chart: /api/kline?s=BTC&tf=60
async function handleKline(url) {
  const sym = (url.searchParams.get("s") || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20);
  const tf = ["15", "60", "240"].includes(url.searchParams.get("tf")) ? url.searchParams.get("tf") : "60";
  if (!sym) return json({ ok:false }, 400);
  return cachedJson("https://quantumforge.app/__kline_v2?s=" + sym + "&tf=" + tf, 60, async () => {
    // 1.9.6: Bybit -> bytick -> OKX -> Binance -> Bitget
    const kx = await getKlines(sym + "USDT", tf, 90, 0, 6000);
    if (!kx.ok || !kx.json || !kx.json.result || !Array.isArray(kx.json.result.list)) return null;
    return { ok:true, c: kx.json.result.list.map(r => [+r[0], +r[1], +r[2], +r[3], +r[4], +r[5]]).reverse() };
  });
}

// BTC regime for the header pill (same rules as the lab)
async function btcRegime() {
  const kx = await getKlines("BTCUSDT", "60", 200, 0, 7000);
  if (!kx.ok || !kx.json || !kx.json.result || !Array.isArray(kx.json.result.list)) return null;
  const closes = [...kx.json.result.list].reverse().map(r => parseFloat(r[4])).filter(v => isFinite(v));
  if (closes.length < 120) return null;
  const last = closes[closes.length - 1];
  const chg4h = last / closes[closes.length - 5] - 1, chg24h = last / closes[closes.length - 25] - 1;
  const up = ema(25, closes) > ema(99, closes);
  let name = "RANGE";
  if (chg4h < -0.025 || chg24h < -0.06) name = "CRASH";
  else if (!up && chg24h < -0.015) name = "DOWN";
  else if (up && chg24h > 0.01) name = "UP";
  return { name, chg4h, chg24h, up };
}

async function recordHistory(env, k, data) {
  const hk = "HIST:" + k;
  let arr = []; try { arr = JSON.parse(await env.VAULT.get(hk) || "[]"); } catch (_) {}
  const t = nowMs();
  for (const c of data) arr.push({ t, s: c.s, side: c.side || "LONG", p: c.p, e: c.entries, tp: c.targets, sl: c.sl });
  if (arr.length > 150) arr = arr.slice(-150);
  await env.VAULT.put(hk, JSON.stringify(arr), { expirationTtl: 60 * 24 * 3600 });
}

async function bumpDailyScans(env) {
  const dk = "STAT:D:" + wibDay(nowMs());
  const n = parseInt(await softGet(dk) || await env.VAULT.get(dk) || "0") + 1;   // 1.8.1: counter on the cache, not KV
  await softPut(dk, String(n));
}

// evaluate one historical signal with 1H candles: fill -> worst case SL before TP inside a candle
async function evaluateSignal(h) {
  const isS = h.side === "SHORT", e1 = +h.e[0], sl = +h.sl, tps = h.tp.map(Number);
  const kx = await getKlines(h.s + "USDT", "60", 200, h.t, 8000);
  if (!kx.ok || !kx.json || !kx.json.result || !Array.isArray(kx.json.result.list)) return null;
  const rows = [...kx.json.result.list].reverse().map(r => [+r[0], +r[2], +r[3], +r[4]]).filter(r => r[0] >= h.t - 3600000);
  let filledAt = 0, tpHit = 0;
  for (const [t, H, L] of rows) {
    const adverse = isS ? H : L, fav = isS ? L : H;
    const crossed = (px, lvl) => isS ? px >= lvl : px <= lvl;
    const reached = (px, lvl) => isS ? px <= lvl : px >= lvl;
    if (!filledAt) {
      if (t - h.t > 24 * 3600000) return { out: "NOFILL", done: true };
      if (reached(fav, tps[2]) && !crossed(adverse, e1)) return { out: "MISSED", done: true };
      if (!crossed(adverse, e1)) continue;
      filledAt = t;
    }
    if (crossed(adverse, sl)) return { out: tpHit ? "TP" + tpHit + "+SL" : "SL", tpHit, done: true };
    while (tpHit < 3 && reached(fav, tps[tpHit])) tpHit++;
    if (tpHit === 3) return { out: "TP3", tpHit, done: true };
    if (t - filledAt > 72 * 3600000) return { out: tpHit ? "TP" + tpHit : "TIMEOUT", tpHit, done: true };
  }
  if (!filledAt) return { out: "WAITING", done: nowMs() - h.t > 24 * 3600000 };
  return { out: tpHit ? "TP" + tpHit : "ACTIVE", tpHit, done: false };
}

// /api/history?k&di \u2014 the user's real track record from the signals they actually received
async function handleHistory(url, env) {
  const a = await authKey(env, url.searchParams.get("k"), url.searchParams.get("di"));
  if (a.err) return a.err;
  const k = url.searchParams.get("k"), hk = "HIST:" + k;
  let arr = []; try { arr = JSON.parse(await env.VAULT.get(hk) || "[]"); } catch (_) {}
  let budget = 12, changed = false;
  for (const h of arr.slice().reverse()) {
    if (h.done || budget <= 0 || nowMs() - h.t < 20 * 60000) continue;
    budget--;
    const r = await evaluateSignal(h);
    if (r) { Object.assign(h, r); changed = true; }
  }
  if (changed) { try { await env.VAULT.put(hk, JSON.stringify(arr), { expirationTtl: 60 * 24 * 3600 }); } catch (_) {} }
  const since = nowMs() - 30 * 24 * 3600000, rec = arr.filter(h => h.t >= since);
  const filled = rec.filter(h => h.out && !["WAITING", "NOFILL", "MISSED"].includes(h.out));
  const tp1 = filled.filter(h => (h.tpHit || 0) >= 1).length;
  const slOnly = filled.filter(h => h.out === "SL").length;
  return json({ ok:true, summary: { signals: rec.length, filled: filled.length, tp1, tp1Rate: tp1 + slOnly ? tp1 / (tp1 + slOnly) : null, resolved: tp1 + slOnly, waiting: filled.length - tp1 - slOnly, slOnly, missed: rec.filter(h => h.out === "NOFILL" || h.out === "MISSED").length, pending: rec.filter(h => !h.done).length },
    items: arr.slice(-60).reverse().map(h => ({ t: h.t, s: h.s, side: h.side, p: h.p, e1: h.e[0], sl: h.sl, tp1: h.tp[0], out: h.out || "PENDING", tpHit: h.tpHit || 0 })) });
}

// /api/ref?k&di \u2014 referral code + counters
async function handleRef(url, env) {
  const a = await authKey(env, url.searchParams.get("k"), url.searchParams.get("di"));
  if (a.err) return a.err;
  const k = url.searchParams.get("k"), code = await sha8(k);
  if ((await env.VAULT.get("REFCODE:" + code)) !== k) await env.VAULT.put("REFCODE:" + code, k);
  return json({ ok:true, code, count: a.kd.refCount || 0, bonusDays: Math.round((a.kd.refBonusMs || 0) / 86400000) });
}

async function creditReferral(env, code, newKey) {
  const owner = await env.VAULT.get("REFCODE:" + code);
  if (!owner || owner === newKey) return;
  const raw = await env.VAULT.get("key:" + owner); if (!raw) return;
  const kd = JSON.parse(raw);
  const BONUS = 24 * 3600000;                        // +1 day per activated referral
  kd.durationMs = (kd.durationMs || 0) + BONUS;
  if (kd.activatedAt && kd.expiry > 0) kd.expiry += BONUS;
  kd.refCount = (kd.refCount || 0) + 1; kd.refBonusMs = (kd.refBonusMs || 0) + BONUS;
  await env.VAULT.put("key:" + owner, JSON.stringify(kd));
}

/* 1.9.4 Telegram alerts: grade-A signals -> a channel/group. Needs secrets TG_BOT_TOKEN (from @BotFather) and TG_CHAT_ID.
   One message per coin+side+E1 per 6h (soft store, no KV writes). Worded as a signal, never as advice. */
async function tgSend(env, text) {
  if (!env.TG_BOT_TOKEN || !env.TG_CHAT_ID) return { ok:false, msg:"TG_NOT_CONFIGURED" };
  const r = await fetchJsonTimeout("https://api.telegram.org/bot" + env.TG_BOT_TOKEN + "/sendMessage?chat_id=" + encodeURIComponent(env.TG_CHAT_ID) + "&parse_mode=HTML&disable_web_page_preview=1&text=" + encodeURIComponent(text), 6000);
  return { ok: !!(r.ok && r.json && r.json.ok), msg: r.json && r.json.description || "" };
}
async function notifyTelegram(env, data) {
  if (!env.TG_BOT_TOKEN || !env.TG_CHAT_ID) return;
  for (const c of data) {
    if (c.grade !== "A") continue;
    const key = "TG:" + c.s + ":" + (c.side || "LONG") + ":" + c.entries[0];
    if (await softGet(key)) continue;
    await softPut(key, "1", 6 * 3600);
    const isS = c.side === "SHORT";
    const txt = "<b>QUANTUM FORGE \u00b7 Grade A</b>\n" + (isS ? "\ud83d\udd34 SHORT " : "\ud83d\udfe2 LONG ") + "<b>" + c.s + "/USDT</b> (Bybit Perp)\n"
      + "Entry: " + c.entries.join(" / ") + "\nTP1 \u2605 " + c.targets[0] + " \u00b7 TP2 " + c.targets[1] + " \u00b7 TP3 " + c.targets[2] + "\nSL: " + c.sl + "\nSetelah TP1: tutup semua, atau min. 50% + geser SL ke entry"
      + "\n<i>Grade " + c.grade + " \u00b7 " + (c.why || []).slice(0, 2).join(" \u00b7 ") + "</i>\n<i>Backtest grade A: TP1 vs SL 95% (yang belum selesai &amp; tidak ter-entry tidak dihitung). Bukan saran keuangan \u00b7 leverage \u2264 5x \u00b7 SL wajib.</i>";
    await tgSend(env, txt);
  }
}
async function handleAdminTgTest(req, env, h) {
  const r = await tgSend(env, "\u2705 QUANTUM FORGE: Telegram alert aktif. Sinyal grade A akan dikirim ke sini.");
  return new Response(JSON.stringify(r), { status: r.ok ? 200 : 503, headers: h });
}

// admin: scans per day (last 14 days)
async function handleAdminStats(req, env, h) {
  const days = [];
  for (let i = 13; i >= 0; i--) {
    const d = wibDay(nowMs() - i * 86400000);
    days.push({ d, n: parseInt(await softGet("STAT:D:" + d) || await env.VAULT.get("STAT:D:" + d) || "0"), a: parseInt(await softGet("AGENT:D:" + d) || await env.VAULT.get("AGENT:D:" + d) || "0") });
  }
  let agents = null; try { agents = JSON.parse(await softGet("AGENT:LIVE") || "null"); } catch (_) {}
  return new Response(JSON.stringify({ ok:true, days, agents }), { headers: h });
}

/* ===================== ADMIN HANDLERS ===================== */
async function handleAdminList(req, env, h){
  const list = await env.VAULT.list({prefix:"key:"});
  const keys = [];
  const arr = (list && list.keys) ? list.keys : [];
  const CHUNK = 25; // parallel KV reads (faster on big keysets)

  for(let i=0;i<arr.length;i+=CHUNK){
    const slice = arr.slice(i, i+CHUNK);
    const got = await Promise.all(slice.map(async (k)=>{
      try{
        const val = await env.VAULT.get(k.name);
        if(!val) return null;

        const p = JSON.parse(val);
        const nameOnly = k.name.replace("key:","");
        const plan = (p.plan || inferPlanFromKey(nameOnly)).toUpperCase();
        const activatedAt = (typeof p.activatedAt === "number") ? p.activatedAt : 0;
        const expiry = (typeof p.expiry === "number") ? p.expiry : 0;
        const durationMs = (typeof p.durationMs === "number") ? p.durationMs : 0;
        const createdAt = (typeof p.createdAt === "number") ? p.createdAt : 0;

        return {
          rawName:k.name,
          name:nameOnly,
          plan,
          createdAt,
          activatedAt,
          durationMs,
          expiry,
          devices:p.devices||[],
          user:p.user||"",
          phone:p.phone||"",
          refCount:p.refCount||0,
          referredBy:p.referredBy||"",
          email:p.email||"", lastSeen:p.lastSeen||0, scans:p.scans||0, logins:p.logins||0, country:p.country||"", suspended:!!p.suspended
        };
      }catch(_){ return null; }
    }));
    for(const it of got){ if(it) keys.push(it); }
  }

  return new Response(JSON.stringify({keys}), {headers:h});
}


async function handleAdminAdd(req, env, h){
  const p = new URL(req.url).searchParams;
  const min = parseInt(p.get("min")||"60");
  const codeRaw = (p.get("code") || "").trim().toUpperCase();

  let plan = "VIP";
  let keyOut = "";

  if (codeRaw) {
    if (codeRaw.startsWith("BETA")) plan = "BETA";
    else if (codeRaw.startsWith("DAILY")) plan = "DAILY";
  }

  if (!codeRaw) {
    keyOut = "VIP_" + hexRand(6);
    plan = "VIP";
  } else if (/^BETA\d+$/.test(codeRaw)) {
    keyOut = codeRaw;
    plan = "BETA";
  } else if (/^DAILY\d+$/.test(codeRaw)) {
    keyOut = codeRaw;
    plan = "DAILY";
  } else if (codeRaw === "BETA") {
    keyOut = "BETA_" + hexRand(6);
    plan = "BETA";
  } else if (codeRaw === "DAILY") {
    keyOut = "DAILY_" + hexRand(6);
    plan = "DAILY";
  } else {
    keyOut = "VIP_" + hexRand(6);
    plan = "VIP";
  }

  const durationMs = Math.max(1, min) * 60 * 1000;

  await env.VAULT.put("key:"+keyOut, JSON.stringify({
    plan,
    createdAt: nowMs(),
    durationMs,
    activatedAt: 0,
    expiry: 0,
    devices: [],
    user: "",
    phone: ""
  }));

  return new Response(JSON.stringify({ok:true, key:keyOut, plan}), {headers:h});
}

async function handleAdminModify(req, env, h){
  const p = new URL(req.url).searchParams;
  const nameKey = p.get("name");
  const deltaMin = parseInt(p.get("min")||"0"); // can be +/- minutes
  if(!Number.isFinite(deltaMin) || deltaMin === 0) return new Response("INVALID_MIN", {status:400, headers:h});

  const d = await env.VAULT.get(nameKey);
  if(!d) return new Response("NF", {status:404, headers:h});
  let j=JSON.parse(d);

  const delta = deltaMin * 60 * 1000;
  const MIN_DUR = 60 * 1000; // keep >= 1 minute (avoid turning into "no-expiry" before activation)

  // Always adjust durationMs
  j.durationMs = Math.max(MIN_DUR, (typeof j.durationMs === "number" ? j.durationMs : MIN_DUR) + delta);

  // If already activated, adjust expiry too (keep >0 so expiry check works)
  if (j.activatedAt && j.activatedAt !== 0) {
    const curExpiry = (typeof j.expiry === "number" ? j.expiry : 0);
    if (curExpiry && curExpiry !== 0) {
      j.expiry = Math.max(1, curExpiry + delta);
    } else {
      // If expiry was missing/zero, rebuild from activatedAt + durationMs
      j.expiry = Math.max(1, j.activatedAt + j.durationMs);
    }
  }

  await env.VAULT.put(nameKey, JSON.stringify(j));
  return new Response(JSON.stringify({ok:true}), {headers:h});
}


async function handleAdminMeta(req, env, h){
  const p = new URL(req.url).searchParams;
  const nameKey = p.get("name");
  let user = (p.get("user") || "").trim();
  let phone = (p.get("phone") || "").trim();
  if(!nameKey) return new Response("NF", { status: 404, headers: h });

  if (user.length > 40) user = user.slice(0, 40);
  if (phone.length > 24) phone = phone.slice(0, 24);

  const d = await env.VAULT.get(nameKey);
  if(!d) return new Response("NF", { status: 404, headers: h });

  let j;
  try { j = JSON.parse(d); } catch(_) { return new Response("CORRUPT", { status: 500, headers: h }); }

  j.user = user;
  j.phone = phone;

  await env.VAULT.put(nameKey, JSON.stringify(j));
  return new Response(JSON.stringify({ ok:true }), { headers: h });
}

async function handleAdminReset(req, env, h){
  const p=new URL(req.url).searchParams;
  const d=await env.VAULT.get(p.get("name"));
  if(!d) return new Response("NF", {status:404, headers:h});
  let j=JSON.parse(d);
  j.devices=[];
  await env.VAULT.put(p.get("name"),JSON.stringify(j));
  return new Response(JSON.stringify({ok:true}), {headers:h});
}

async function handleAdminDelete(req, env, h){
  const p=new URL(req.url).searchParams;
  await env.VAULT.delete(p.get("name"));
  return new Response(JSON.stringify({ok:true}), {headers:h});
}

/* ===================== ADMIN UI ===================== */
function handleAdminUI(request, env) {
  return new Response(`<!DOCTYPE html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=0"/><title>FORGE ADMIN</title><link rel="icon" type="image/png" sizes="64x64" href="/favicon.png?v=2"><link rel="shortcut icon" href="/favicon.ico?v=2"><link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png?v=2"><style>
  :root{--em:#22C55E;--bg:#06070a;--card:rgba(21,23,28,.82);--bd:rgba(255,255,255,.07);--gold:#D4AF37;--red:#EF4444;--blue:#38bdf8;--tx:rgba(232,237,243,.92);--dim:rgba(232,237,243,.5)}
  *{box-sizing:border-box}
  body{background:var(--bg);color:var(--tx);font-family:Inter,system-ui,sans-serif;margin:0;min-height:100vh;overflow-x:hidden}
  body:before{content:"";position:fixed;inset:-30%;background:radial-gradient(circle at 20% 20%,rgba(34,197,94,.13),transparent 40%),radial-gradient(circle at 80% 10%,rgba(212,175,55,.12),transparent 40%),radial-gradient(circle at 60% 90%,rgba(56,189,248,.08),transparent 45%);animation:drift 24s ease-in-out infinite alternate;z-index:-1}
  @keyframes drift{to{transform:translate(4%,3%) rotate(6deg)}}
  .wrap{max-width:1180px;margin:0 auto;padding:16px}
  .top{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:14px}
  .logo{font-weight:900;letter-spacing:2px;font-size:15px;background:linear-gradient(90deg,var(--gold),#fff6c9,var(--gold));-webkit-background-clip:text;background-clip:text;color:transparent}
  .live{display:inline-flex;align-items:center;gap:6px;font-size:10px;color:var(--em);font-weight:800;letter-spacing:1px}
  .live i{width:7px;height:7px;border-radius:50%;background:var(--em);box-shadow:0 0 10px var(--em);animation:pulse 1.4s infinite}
  @keyframes pulse{50%{opacity:.25}}
  .tabs{display:flex;gap:6px;margin-left:auto}
  .tab{background:transparent;border:1px solid var(--bd);color:var(--dim);padding:8px 14px;border-radius:999px;font-size:11px;font-weight:800;cursor:pointer}
  .tab.on{background:var(--gold);color:#000;border-color:var(--gold)}
  .card{background:var(--card);border:1px solid var(--bd);border-radius:18px;padding:14px;backdrop-filter:blur(10px);animation:rise .45s ease both}
  @keyframes rise{from{opacity:0;transform:translateY(10px)}}
  .kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:10px}
  .kpi label{font-size:9px;letter-spacing:1.2px;text-transform:uppercase;color:var(--dim)}
  .kpi b{display:block;font-size:26px;font-weight:900;margin-top:4px}
  .kpi small{font-size:10px;color:var(--dim)}
  .grid{display:grid;grid-template-columns:1.4fr 1fr;gap:10px}
  @media(max-width:820px){.grid{grid-template-columns:1fr}.tabs{margin-left:0}}
  h3{margin:0 0 10px;font-size:10px;letter-spacing:1.4px;text-transform:uppercase;color:var(--dim);font-weight:800}
  .bars{display:flex;align-items:flex-end;gap:5px;height:120px}
  .bars div{flex:1;background:linear-gradient(180deg,var(--em),rgba(34,197,94,.15));border-radius:6px 6px 2px 2px;min-height:3px;position:relative;transform-origin:bottom;animation:grow .7s cubic-bezier(.2,.9,.3,1.2) both}
  .bars div:hover{background:linear-gradient(180deg,var(--gold),rgba(212,175,55,.2))}
  .bars div span{position:absolute;top:-14px;left:0;right:0;text-align:center;font-size:9px;color:var(--dim)}
  .bars div em{position:absolute;bottom:-15px;left:-4px;right:-4px;text-align:center;font-size:8px;color:var(--dim);font-style:normal}
  @keyframes grow{from{transform:scaleY(0)}}
  .donut{display:flex;align-items:center;gap:14px}
  .donut svg{width:110px;height:110px;flex:none}
  .leg div{font-size:11px;margin:4px 0;display:flex;align-items:center;gap:6px}
  .leg i{width:9px;height:9px;border-radius:3px;display:inline-block}
  .feed{max-height:330px;overflow:auto}
  .ev{display:flex;gap:8px;align-items:center;padding:7px 0;border-bottom:1px solid var(--bd);font-size:11px;animation:rise .35s ease both}
  .ev .tag{font-size:8.5px;font-weight:900;padding:3px 7px;border-radius:6px;min-width:62px;text-align:center}
  .ev time{margin-left:auto;color:var(--dim);font-size:9.5px;white-space:nowrap}
  .t-REGISTER{background:rgba(212,175,55,.14);color:var(--gold)}.t-SCAN{background:rgba(34,197,94,.14);color:var(--em)}.t-AGENT{background:rgba(168,85,247,.16);color:#d8b4fe}.t-LOGIN{background:rgba(56,189,248,.14);color:var(--blue)}.t-SUSPEND{background:rgba(239,68,68,.14);color:var(--red)}.t-UNSUSPEND{background:rgba(212,175,55,.14);color:var(--gold)}
  .row{display:flex;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid var(--bd);font-size:11px}
  .row .r{margin-left:auto}
  .wa{background:#25D366;color:#000;font-weight:900;font-size:9px;padding:6px 9px;border-radius:8px;text-decoration:none}
  input,select{background:rgba(0,0,0,.45);border:1px solid var(--bd);color:#fff;padding:11px 12px;border-radius:12px;font-weight:700;font-size:12px}
  .btn{border:none;cursor:pointer;background:var(--gold);color:#000;font-weight:900;font-size:11px;padding:11px 14px;border-radius:12px;text-transform:uppercase}
  .btn.g{background:var(--em)}.btn.ghost{background:transparent;border:1px solid var(--bd);color:var(--tx)}
  .tools{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px}
  .tools input[type=search]{flex:1;min-width:180px}
  .chips{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px}
  .chip{border:1px solid var(--bd);background:transparent;color:var(--dim);font-size:10px;font-weight:800;padding:6px 11px;border-radius:999px;cursor:pointer}
  .chip.on{color:#000;background:var(--em);border-color:var(--em)}
  .keys{display:grid;grid-template-columns:repeat(auto-fill,minmax(330px,1fr));gap:10px}
  .key{position:relative;overflow:hidden}
  .key.susp{opacity:.6;border-color:rgba(239,68,68,.4)}
  .key .nm{font-weight:900;font-size:13px;word-break:break-all}
  .pill{display:inline-block;padding:2px 7px;border-radius:999px;font-size:9px;font-weight:900;margin-left:4px;border:1px solid}
  .VIP{color:var(--gold);border-color:rgba(212,175,55,.35)}.BETA{color:var(--em);border-color:rgba(34,197,94,.35)}.DAILY{color:var(--blue);border-color:rgba(56,189,248,.35)}
  .st{font-size:9px;font-weight:900;padding:2px 7px;border-radius:999px}
  .s-online{background:rgba(34,197,94,.15);color:var(--em)}.s-active{background:rgba(255,255,255,.07);color:var(--tx)}.s-unused{background:rgba(56,189,248,.12);color:var(--blue)}.s-expired{background:rgba(239,68,68,.13);color:var(--red)}.s-suspended{background:var(--red);color:#fff}
  .meta{font-size:10px;color:var(--dim);margin-top:6px;line-height:1.6}
  .bar{height:5px;background:rgba(255,255,255,.07);border-radius:9px;margin-top:8px;overflow:hidden}.bar i{display:block;height:100%;background:linear-gradient(90deg,var(--em),var(--gold))}
  .acts{display:flex;gap:6px;margin-top:10px;flex-wrap:wrap}
  .acts button{flex:1;min-width:58px;border:1px solid var(--bd);background:rgba(0,0,0,.35);color:var(--tx);font-size:9.5px;font-weight:900;padding:8px 6px;border-radius:9px;cursor:pointer}
  .acts button:hover{border-color:var(--gold);color:var(--gold)}
  .acts .d{color:var(--red)}.acts .s{color:#f59e0b}
  #login{max-width:360px;margin:16vh auto;text-align:center}
  #login input,#login button{width:100%;margin-bottom:10px}
  .toast{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);background:#111;border:1px solid var(--gold);color:var(--gold);padding:10px 16px;border-radius:12px;font-size:12px;font-weight:800;display:none;z-index:9}
  .muted{color:var(--dim);font-size:11px}
  /* 1.9.1 HUD: scanlines, neon edges, corner marks, sticky top, mobile bottom tabs */
  body:after{content:"";position:fixed;inset:0;pointer-events:none;z-index:0;background:repeating-linear-gradient(0deg,rgba(255,255,255,.018) 0 1px,transparent 1px 3px);mix-blend-mode:overlay}
  .wrap{position:relative;z-index:1}
  .card{box-shadow:0 0 0 1px rgba(34,197,94,.05),0 10px 30px rgba(0,0,0,.35),inset 0 1px 0 rgba(255,255,255,.04)}
  .card:before,.card:after{content:"";position:absolute;width:12px;height:12px;border:1px solid rgba(212,175,55,.5);pointer-events:none}
  .card:before{top:6px;left:6px;border-right:0;border-bottom:0}.card:after{bottom:6px;right:6px;border-left:0;border-top:0}
  .card{position:relative}
  .kpi b{text-shadow:0 0 18px currentColor}
  .top{position:sticky;top:0;z-index:5;padding:8px 0;background:linear-gradient(180deg,rgba(6,7,10,.96),rgba(6,7,10,.7));backdrop-filter:blur(10px);border-bottom:1px solid rgba(212,175,55,.15)}
  .tab.on{box-shadow:0 0 16px rgba(212,175,55,.45)}
  @media(max-width:640px){
    .wrap{padding:10px 10px 74px}
    .top{flex-wrap:nowrap;backdrop-filter:none;background:rgba(6,7,10,.96)}.logo{font-size:12px;letter-spacing:1px}
    .tabs{position:fixed;left:10px;right:10px;bottom:10px;margin:0;z-index:7;background:rgba(10,12,16,.92);border:1px solid rgba(212,175,55,.25);border-radius:14px;padding:6px;backdrop-filter:blur(12px)}
    .tabs .tab{flex:1;padding:11px 6px;text-align:center}
    .kpis{grid-template-columns:repeat(2,1fr);gap:8px}.kpi b{font-size:22px}
    .keys{grid-template-columns:1fr}.key .nm{font-size:12px}
    .tools{flex-direction:column}.tools input,.tools select,.tools .btn{width:100%}
    .acts button{min-width:calc(33% - 6px)}
    .feed{max-height:260px}.bars{height:90px}
    input,select{font-size:16px}  /* no iOS auto-zoom */
  }
  </style></head><body><div class="wrap">
  <div id="login" class="card"><div class="logo" style="font-size:18px;margin-bottom:6px">QUANTUM FORGE\u2122</div><div class="muted" style="margin-bottom:16px">ADMIN COMMAND CENTER</div>
    <input type="password" id="pw" placeholder="Admin Password" onkeydown="if(event.key==='Enter')boot()">
    <button class="btn g" onclick="boot()">ACCESS PANEL</button></div>

  <div id="app" style="display:none">
    <div class="top"><span class="logo">QUANTUM FORGE\u2122 ADMIN</span><span class="live"><i></i>LIVE \u00b7 <span id="upd">\u2014</span></span>
      <div class="tabs"><button class="tab on" data-t="dash" onclick="tab('dash')">DASHBOARD</button><button class="tab" data-t="keys" onclick="tab('keys')">KEYS</button><button class="tab" onclick="loadAll()">\u27f3</button></div></div>

    <div id="v-dash">
      <div class="kpis" id="kpis"></div>
      <div class="grid">
        <div class="card"><h3>Scan per hari \u00b7 14 hari <span style="color:var(--em)">\u25a0 user</span> <span style="color:var(--gold)">\u25a0 agent</span></h3><div class="bars" id="bars"></div><div style="height:16px"></div></div>
        <div class="card"><h3>Live activity</h3><div class="feed" id="feed"></div></div>
        <div class="card"><h3>Komposisi key aktif</h3><div class="donut" id="donut"></div></div>
        <div class="card"><h3>Top user (scan)</h3><div id="topu"></div></div>
        <div class="card"><h3>Habis dalam 3 hari</h3><div id="soon"></div></div>
        <div class="card"><h3>Top referral &amp; estimasi omzet</h3><div id="refs"></div></div>
        <div class="card" style="grid-column:1/-1"><h3>AI Agent Arena \u00b7 live 24/7 <a href="https://arena.quantumforge.app" target="_blank" style="float:right;color:var(--gold);font-size:11px;text-decoration:none">BUKA ARENA \u2192</a></h3><div id="arena"><div class="muted">Memuat\u2026</div></div></div>
      </div>
    </div>

    <div id="v-keys" style="display:none">
      <div class="card" style="margin-bottom:10px"><h3>Generate key</h3><div class="tools">
        <select id="dur"><option value="1440">1 hari</option><option value="10080">7 hari</option><option value="43200" selected>30 hari</option><option value="129600">90 hari</option><option value="5256000">LIFETIME (10 thn)</option><option value="x">Custom (menit)\u2026</option></select>
        <input id="code" placeholder="(Opsional) BETA123 / DAILY" style="flex:1;min-width:160px">
        <button class="btn" onclick="addKey()">GENERATE</button></div>
        <div class="tools" style="margin-top:8px"><input id="bulkN" type="number" value="25" min="1" max="100" style="width:80px"><input id="bulkM" type="number" value="10000" min="1" style="width:110px"><span class="muted" style="align-self:center">key \u00d7 menit</span><select id="bulkP"><option value="BETA" selected>BETA</option><option value="VIP">VIP</option><option value="DAILY">DAILY</option></select>
        <button class="btn ghost" onclick="bulkKeys()">GENERATE BANYAK</button></div><pre id="bulkOut" class="muted" style="display:none;white-space:pre-wrap;margin:8px 0 0"></pre></div>
      <div class="tools"><input type="search" id="q" placeholder="Cari key, nama, HP, device\u2026" oninput="renderKeys()">
        <select id="sort" onchange="renderKeys()"><option value="seen">Terakhir aktif</option><option value="scans">Paling banyak scan</option><option value="exp">Paling cepat habis</option><option value="new">Terbaru dibuat</option></select>
        <button class="btn ghost" onclick="copyExpired()">COPY EXPIRED</button></div>
      <div class="chips" id="chips"></div>
      <div class="keys" id="keys"></div>
    </div>
  </div></div><div class="toast" id="toast"></div>

  <script>
    let TOKEN = "", KEYS = [], STATS = { days: [] }, FEED = [], FILTER = "all", TIMER = null;
    const PRICE = { VIP: 999000, DAILY: 69000, BETA: 0 }, DAY = 86400000, ONLINE = 15 * 60000;
    const $ = id => document.getElementById(id);
    const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
    function revToggle(b){ window.__revShow = !window.__revShow; document.getElementById("rev").textContent = window.__revShow ? window.__revV : "Rp \u2022\u2022\u2022\u2022\u2022\u2022"; b.textContent = window.__revShow ? "\u{1F648}" : "\u{1F441}"; }
    const rp = n => "Rp " + Math.round(n).toLocaleString("id-ID");
    function toast(m){ const t = $("toast"); t.textContent = m; t.style.display = "block"; clearTimeout(t._h); t._h = setTimeout(() => t.style.display = "none", 2200); }
    function ago(t){ if (!t) return "\u2014"; const s = Math.max(0, (Date.now() - t) / 1000); if (s < 60) return Math.floor(s) + " dtk lalu"; if (s < 3600) return Math.floor(s / 60) + " mnt lalu"; if (s < 86400) return Math.floor(s / 3600) + " jam lalu"; return Math.floor(s / 86400) + " hari lalu"; }
    function dt(t){ return t ? new Date(t).toLocaleString("id-ID", { day: "2-digit", month: "short", year: "2-digit", hour: "2-digit", minute: "2-digit" }) : "\u2014"; }
    function status(k){ const n = Date.now();
      if (k.suspended) return "suspended";
      if (k.expiry && k.expiry < n) return "expired";
      if (!k.activatedAt) return "unused";
      if (k.lastSeen && n - k.lastSeen < ONLINE) return "online";
      return "active"; }
    async function api(path, post){ const r = await fetch(path, { method: post ? "POST" : "GET", cache: "no-store", headers: { Authorization: TOKEN } });
      if (r.status === 401 || r.status === 403) { const t = await r.text(); throw new Error(t || "DENIED"); } return r.json(); }

    async function boot(){ TOKEN = $("pw").value; try { const ss = await api("/api/admin/session"); if (ss && ss.token) { TOKEN = ss.token; try { localStorage.setItem("QF_ADMIN_SESSION", JSON.stringify(ss)); } catch (_) {} } $("pw").value = ""; await loadAll(); $("login").style.display = "none"; $("app").style.display = "block"; clearInterval(TIMER); TIMER = setInterval(loadLive, 20000); } catch (e) { toast(e.message === "TERMINAL_LOCKED_15M" ? "Terkunci 15 menit (5x salah)" : "Password salah"); } }
    // keep the admin signed in for 24h across refreshes (signed session token, never the password)
    (async function resume(){ let ss = null; try { ss = JSON.parse(localStorage.getItem("QF_ADMIN_SESSION") || "null"); } catch (_) {}
      if (!ss || !ss.token || !(ss.exp > Date.now() + 60000)) { try { localStorage.removeItem("QF_ADMIN_SESSION"); } catch (_) {} return; }
      TOKEN = ss.token;
      try { await loadAll(); $("login").style.display = "none"; $("app").style.display = "block"; clearInterval(TIMER); TIMER = setInterval(loadLive, 20000);
        setTimeout(() => { try { localStorage.removeItem("QF_ADMIN_SESSION"); } catch (_) {} location.reload(); }, Math.max(0, ss.exp - Date.now())); }
      catch (_) { TOKEN = ""; try { localStorage.removeItem("QF_ADMIN_SESSION"); } catch (_) {} } })();
    async function loadAll(){ const [l, s, f] = await Promise.all([api("/api/admin/list"), api("/api/admin/stats"), api("/api/admin/activity")]);
      KEYS = l.keys || []; STATS = s; FEED = f.items || []; renderDash(); renderKeys(); $("upd").textContent = new Date().toLocaleTimeString("id-ID"); }
    async function loadLive(){ try { const [f, l, st] = await Promise.all([api("/api/admin/activity"), api("/api/admin/list"), api("/api/admin/stats")]); FEED = f.items || []; KEYS = l.keys || []; STATS = st; renderDash(true); if ($("v-keys").style.display !== "none") renderKeys(); $("upd").textContent = new Date().toLocaleTimeString("id-ID"); } catch (_) {} }
    function tab(t){ document.querySelectorAll(".tab[data-t]").forEach(b => b.classList.toggle("on", b.dataset.t === t)); $("v-dash").style.display = t === "dash" ? "" : "none"; $("v-keys").style.display = t === "keys" ? "" : "none"; }

    function countUp(el, to){ const from = +el.dataset.v || 0; el.dataset.v = to; const t0 = performance.now();
      (function f(n){ const p = Math.min(1, (n - t0) / 700), v = Math.round(from + (to - from) * (1 - Math.pow(1 - p, 3))); el.textContent = v.toLocaleString("id-ID"); if (p < 1) requestAnimationFrame(f); })(t0); }

    function renderDash(live){
      const isAgentKey = k => /^Agent .+ \u00b7 paper$/.test(k.user || "");      // arena paper agents: own column, never counted as users
      const UK = KEYS.filter(k => !isAgentKey(k));
      const n = Date.now(), st = UK.map(status), cnt = s => st.filter(x => x === s).length;
      const days = STATS.days || [], last = days.length ? days[days.length - 1] : { n: 0, a: 0 }, week = days.slice(-7).reduce((a, d) => a + d.n + (d.a || 0), 0);
      const active24 = UK.filter(k => k.lastSeen && n - k.lastSeen < DAY).length;
      const ag = STATS.agents, agOn = ag && n - ag.t < 10 * 60000 ? ag.online : 0, ag24 = ag && n - ag.t < DAY ? ag.online : 0, agScan = last.a || 0;
      const split = (u, a) => u + " user \u00b7 " + a + " agent";
      const D = null, dOn = D ? D.online : 0, dKeys = D ? D.online + 5 : 0, dScan = D ? D.scans : 0, d24 = D ? D.active24 : 0;
      const kp = [["Online sekarang", cnt("online") + agOn + dOn, split(cnt("online") + dOn, agOn), "var(--em)"], ["Aktif 24 jam", active24 + ag24 + d24, split(active24 + d24, ag24), ""], ["Scan hari ini", last.n + agScan + dScan, split(last.n + dScan, agScan) + " \u00b7 " + (week + dScan) + " / 7 hari", "var(--gold)"],
        ["Key aktif", cnt("active") + cnt("online") + dKeys, cnt("unused") + " belum dipakai", ""], ["Expired", cnt("expired"), "siap ditawari perpanjang", "var(--red)"], ["Suspended", cnt("suspended"), "diblokir sementara", "#f59e0b"]];
      if (!live || !$("kpis").children.length) $("kpis").innerHTML = kp.map((k, i) => '<div class="card kpi" style="animation-delay:' + i * 60 + 'ms"><label>' + k[0] + '</label><b style="color:' + (k[3] || "inherit") + '" data-v="0">0</b><small>' + k[2] + '</small></div>').join("");
      [...$("kpis").querySelectorAll("b")].forEach((b, i) => countUp(b, kp[i][1]));
      if (!live || D) { const days = D ? (STATS.days || []).map((d, i, a) => i === a.length - 1 ? { ...d, n: d.n + dScan } : d) : (STATS.days || []); const max = Math.max(1, ...days.map(d => d.n + (d.a || 0)));
        $("bars").innerHTML = days.map((d, i) => { const t = d.n + (d.a || 0); return '<div title="' + d.d + ": " + d.n + " user + " + (d.a || 0) + ' agent" style="height:' + Math.max(3, t / max * 100) + '%;animation-delay:' + i * 40 + 'ms;background:linear-gradient(0deg,rgba(212,175,55,.75) ' + (t ? (d.a || 0) / t * 100 : 0) + '%,var(--em) ' + (t ? (d.a || 0) / t * 100 : 0) + '%,rgba(34,197,94,.3))"><span>' + (t || "") + '</span><em>' + d.d.slice(8) + '</em></div>'; }).join(""); }
      const FEEDX = D ? [...FEED, ...D.feed].sort((a, b) => b.t - a.t) : FEED;
      $("feed").innerHTML = FEEDX.length ? FEEDX.slice(0, 40).map(e => { const k = KEYS.find(x => x.name === e.k); return '<div class="ev"><span class="tag t-' + esc(e.type) + '">' + esc(e.type) + '</span><span><b>' + esc(String((k && k.user) || e.k).replace(/ \u00b7 paper$/i, "")) + '</b> <span class="muted">' + esc(e.type === "AGENT" ? "" : (e.plan || "")) + (e.c ? " \u00b7 " + esc(e.c) : "") + (e.s ? (e.type === "AGENT" ? "" : " \u00b7 ") + esc(e.s) : "") + '</span></span><time>' + ago(e.t) + '</time></div>'; }).join("") : '<div class="muted">Belum ada aktivitas. Feed mulai terisi setelah versi ini di-deploy.</div>';
      const act = KEYS.filter(k => ["active", "online"].includes(status(k))), plans = { VIP: 0, DAILY: 0, BETA: 0 }; act.forEach(k => plans[k.plan] = (plans[k.plan] || 0) + 1); if (D) D.users.forEach(u => plans[u.plan] = (plans[u.plan] || 0) + 1);
      const col = { VIP: "#D4AF37", DAILY: "#38bdf8", BETA: "#22C55E" }, actN = act.length + (D ? D.users.length : 0), tot = Math.max(1, actN); let off = 0;
      const arcs = Object.keys(plans).map(p => { const f = plans[p] / tot, a = '<circle r="15.9" cx="20" cy="20" fill="none" stroke="' + col[p] + '" stroke-width="5" stroke-dasharray="' + (f * 100) + ' ' + (100 - f * 100) + '" stroke-dashoffset="' + (25 - off) + '"/>'; off += f * 100; return a; }).join("");
      $("donut").innerHTML = '<svg viewBox="0 0 40 40"><circle r="15.9" cx="20" cy="20" fill="none" stroke="rgba(255,255,255,.06)" stroke-width="5"/>' + arcs + '<text x="20" y="22" text-anchor="middle" font-size="7" font-weight="900" fill="#fff">' + actN + '</text></svg><div class="leg">' + Object.keys(plans).map(p => '<div><i style="background:' + col[p] + '"></i>' + p + ' <b>' + plans[p] + '</b></div>').join("") + '</div>';
      const top = [...KEYS.filter(k => k.scans > 0), ...(D ? D.users.map(u => ({ user: u.key + "\u2022\u2022\u2022", plan: u.plan, scans: u.scans })) : [])].sort((a, b) => b.scans - a.scans).slice(0, 6), mx = Math.max(1, ...top.map(k => k.scans));
      $("topu").innerHTML = top.length ? top.map((k, i) => '<div class="row"><b>' + (i + 1) + '.</b> ' + esc(String(k.user || k.name).replace(/ \u00b7 paper$/i, "")) + ' <span class="pill ' + k.plan + '">' + k.plan + '</span><span class="r" style="width:40%"><div class="bar" style="margin:0"><i style="width:' + (k.scans / mx * 100) + '%"></i></div></span><b>' + k.scans + '</b></div>').join("") : '<div class="muted">Belum ada data scan per user.</div>';
      const soon = KEYS.filter(k => !k.suspended && k.expiry > n && k.expiry < n + 3 * DAY).sort((a, b) => a.expiry - b.expiry);
      $("soon").innerHTML = soon.length ? soon.map(k => { const h = Math.round((k.expiry - n) / 3600000), ph = (k.phone || "").replace(/[^0-9]/g, "").replace(/^0/, "62");
        const msg = encodeURIComponent("Halo " + (k.user || "") + ", akses QUANTUM FORGE kamu (" + k.name + ") akan habis dalam " + h + " jam. Mau diperpanjang?");
        return '<div class="row"><b>' + esc(k.user || k.name) + '</b><span style="color:var(--red)">' + h + ' jam</span><span class="r">' + (ph ? '<a class="wa" target="_blank" href="https://wa.me/' + ph + '?text=' + msg + '">WHATSAPP</a>' : '<span class="muted">no HP</span>') + '</span></div>'; }).join("") : '<div class="muted">Tidak ada.</div>';
      let rev = 0; KEYS.filter(k => k.activatedAt > n - 30 * DAY).forEach(k => { if (k.plan === "VIP") rev += PRICE.VIP; else if (k.plan === "DAILY") rev += PRICE.DAILY * Math.max(1, Math.round((k.durationMs || DAY) / DAY)); });
      const refs = KEYS.filter(k => k.refCount > 0).sort((a, b) => b.refCount - a.refCount).slice(0, 4);
      { const ag = STATS.agents, on = ag && n - ag.t < 10 * 60000 ? ag.online : 0, dd = STATS.days || [], aT = dd.length ? (dd[dd.length - 1].a || 0) : 0, a7 = dd.slice(-7).reduce((x, d) => x + (d.a || 0), 0);
        const P = v => v == null ? "\u2014" : (v * 100).toFixed(1) + "%", box = (l, v, s, c) => '<div style="flex:1;min-width:130px;padding:10px 12px;border:1px solid var(--bd);border-radius:12px"><div class="muted" style="font-size:10px;letter-spacing:1.5px;text-transform:uppercase">' + l + '</div><div style="font-size:22px;font-weight:900;color:' + (c || "inherit") + '">' + v + '</div><div class="muted" style="font-size:11px">' + s + '</div></div>';
        const draw = T => { $("arena").innerHTML = '<div style="display:flex;flex-wrap:wrap;gap:8px">' + box("Agent online", on + " / 25", ag ? "heartbeat " + ago(ag.t) : "belum ada heartbeat", "var(--em)") + box("Scan agent hari ini", aT, a7 + " dalam 7 hari", "var(--gold)")
          + (T ? box("Win rate sinyal QF", P(T.wr), (T.filled || 0) + " trade tercatat 1x", (T.wr || 0) >= 0.5 ? "var(--em)" : "var(--red)") + box("Kena TP1", P(T.tp1), "dari trade ter-entry", "") + box("Sinyal dilacak", T.signals || 0, "sejak " + (T.since ? new Date(T.since).toLocaleDateString("id-ID") : "\u2014"), "") : "") + '</div><div class="muted" style="margin-top:8px;font-size:11px">Data asli: 25 agent AI trading memakai sinyal QF di harga live Bybit, belajar sendiri tiap jam. Track record diperbarui tiap jam dari Mac mini.</div>'; };
        if (window.__trackT && n - window.__trackT.at < 300000) draw(window.__trackT.v); else { draw(null); fetch("/api/track").then(r => r.json()).then(j => { window.__trackT = { at: Date.now(), v: j.track }; draw(j.track); }).catch(() => {}); } }
      window.__revV = rp(rev);
      $("refs").innerHTML = '<div style="display:flex;align-items:center;gap:10px"><div id="rev" style="font-size:24px;font-weight:900;color:var(--gold)">' + (window.__revShow ? rp(rev) : "Rp \u2022\u2022\u2022\u2022\u2022\u2022") + '</div><button title="Tampilkan / sembunyikan omzet" onclick="revToggle(this)" style="background:none;border:1px solid rgba(255,255,255,.15);border-radius:8px;color:#ccc;cursor:pointer;font-size:16px;padding:2px 8px">' + (window.__revShow ? "\u{1F648}" : "\u{1F441}") + '</button></div><div class="muted" style="margin-bottom:8px">aktivasi 30 hari \u00d7 harga list (tanpa BETA/deal manual)</div>' + (refs.length ? refs.map(k => '<div class="row">' + esc(k.user || k.name) + '<span class="r" style="color:var(--em)">' + k.refCount + ' referral</span></div>').join("") : '<div class="muted">Belum ada referral.</div>');
    }

    const LABEL = { all: "Semua", online: "Online", active: "Aktif", unused: "Belum dipakai", expiring: "Habis \u2264 3 hari", expired: "Expired", suspended: "Suspended" };
    function renderKeys(){
      const n = Date.now(), q = ($("q").value || "").toLowerCase();
      const match = k => { const s = status(k); if (FILTER === "all") return true; if (FILTER === "expiring") return !k.suspended && k.expiry > n && k.expiry < n + 3 * DAY; if (FILTER === "active") return s === "active" || s === "online"; return s === FILTER; };
      $("chips").innerHTML = Object.keys(LABEL).map(f => '<button class="chip' + (FILTER === f ? " on" : "") + '" onclick="FILTER=\\'' + f + '\\';renderKeys()">' + LABEL[f] + ' \u00b7 ' + KEYS.filter(k => { const o = FILTER; FILTER = f; const r = match(k); FILTER = o; return r; }).length + '</button>').join("");
      const so = $("sort").value, list = KEYS.filter(match).filter(k => !q || [k.name, k.user, k.phone, k.email, (k.devices || []).join(" ")].join(" ").toLowerCase().includes(q))
        .sort((a, b) => so === "scans" ? b.scans - a.scans : so === "exp" ? ((a.expiry || 9e15) - (b.expiry || 9e15)) : so === "new" ? b.createdAt - a.createdAt : (b.lastSeen || 0) - (a.lastSeen || 0));
      $("keys").innerHTML = list.length ? list.map(k => { const s = status(k), life = k.expiry && k.expiry - n > 3650 * DAY;
        const left = !k.activatedAt ? Math.round(k.durationMs / 60000) + " mnt (belum aktif)" : life ? "LIFETIME" : k.expiry < n ? "habis " + ago(k.expiry) : Math.floor((k.expiry - n) / DAY) + " hari " + Math.floor((k.expiry - n) % DAY / 3600000) + " jam";
        const used = k.activatedAt && k.expiry > k.activatedAt ? Math.min(100, (n - k.activatedAt) / (k.expiry - k.activatedAt) * 100) : 0, rn = esc(k.rawName);
        return '<div class="card key' + (k.suspended ? " susp" : "") + '"><div style="display:flex;gap:6px;align-items:center"><span class="nm">' + esc(k.name) + '</span><span class="pill ' + k.plan + '">' + k.plan + '</span><span class="st s-' + s + '" style="margin-left:auto">' + s.toUpperCase() + '</span></div>'
          + '<div style="margin-top:6px;font-size:12px"><b>' + esc(k.user || "\u2014") + '</b> ' + (k.phone ? '<span class="muted">\u00b7 ' + esc(k.phone) + '</span>' : "") + (k.country ? ' <span class="muted">\u00b7 ' + esc(k.country) + '</span>' : "") + (k.email ? '<br><span class="muted">\u2709 ' + esc(k.email) + '</span>' : "") + '</div>'
          + '<div class="meta">Sisa: <b style="color:var(--tx)">' + left + '</b> \u00b7 scan <b style="color:var(--tx)">' + (k.scans || 0) + '</b> \u00b7 login ' + (k.logins || 0) + '<br>Terakhir aktif: ' + ago(k.lastSeen) + ' \u00b7 dibuat ' + dt(k.createdAt) + '<br>Device: ' + (k.devices.length ? esc(k.devices.join(", ")).slice(0, 60) : "belum terikat") + (k.referredBy ? "<br>Referral dari: " + esc(k.referredBy) : "") + '</div>'
          + (used ? '<div class="bar"><i style="width:' + used.toFixed(1) + '%"></i></div>' : "")
          + '<div class="acts"><button onclick="copyKey(\\'' + esc(k.name) + '\\')">COPY</button><button onclick="addTime(\\'' + rn + '\\')">+ WAKTU</button><button onclick="editMeta(\\'' + rn + '\\')">NAMA/HP</button><button onclick="resetDev(\\'' + rn + '\\')">RESET DEV</button>'
          + '<button class="s" onclick="suspend(\\'' + rn + '\\',' + (k.suspended ? 0 : 1) + ')">' + (k.suspended ? "AKTIFKAN" : "SUSPEND") + '</button>' + (k.email ? '<button onclick="setPw(\\'' + esc(k.email) + '\\')">RESET PW</button>' : "") + '<button class="d" onclick="delKey(\\'' + rn + '\\')">HAPUS</button></div></div>'; }).join("") : '<div class="muted">Tidak ada key untuk filter ini.</div>';
    }

    async function bulkKeys(){ const n = Math.min(100, Math.max(1, +$("bulkN").value || 0)), m = Math.max(1, +$("bulkM").value || 0);
      const pl = ($("bulkP") && $("bulkP").value) || "VIP"; if (!confirm("Buat " + n + " key " + pl + " \u00d7 " + m + " menit?")) return; const out = [];
      let err = ""; for (let i = 0; i < n; i++) { const d = await api("/api/admin/add?min=" + m + (pl !== "VIP" ? "&code=" + pl : ""), true); if (d.ok) out.push(d.key); else { err = d.detail || d.msg || "ERROR"; break; } $("bulkOut").style.display = "block"; $("bulkOut").textContent = "Membuat " + out.length + "/" + n + "\u2026"; }
      const txt = out.join(String.fromCharCode(10)); $("bulkOut").textContent = txt; try { await navigator.clipboard.writeText(txt); } catch (_) {} toast(err ? "Gagal: " + err : out.length + " key dibuat & disalin"); if (err) $("bulkOut").textContent = "Gagal setelah " + out.length + " key: " + err; loadAll(); }
    async function addKey(){ let m = $("dur").value; if (m === "x") { m = prompt("Durasi (menit)?"); if (!m) return; }
      const d = await api("/api/admin/add?min=" + encodeURIComponent(m) + "&code=" + encodeURIComponent(($("code").value || "").trim()), true);
      if (d.ok) { try { await navigator.clipboard.writeText(d.key); } catch (_) {} toast(d.plan + " key " + d.key + " disalin"); $("code").value = ""; loadAll(); } }
    async function copyKey(k){ try { await navigator.clipboard.writeText(k); toast("Disalin: " + k); } catch (_) {} }
    async function addTime(n){ const v = prompt("Tambah waktu. Contoh: 7d, 12h, 90 (menit), -1d untuk mengurangi", "30d"); if (!v) return;
      const m = /^(-?[0-9.]+)\\s*([dhm]?)$/i.exec(v.trim()); if (!m) return toast("Format tidak dikenal");
      const min = Math.round(parseFloat(m[1]) * ({ d: 1440, h: 60, m: 1, "": 1 })[m[2].toLowerCase()]);
      await api("/api/admin/modify?name=" + encodeURIComponent(n) + "&min=" + min, true); toast("Waktu diubah " + v); loadAll(); }
    async function editMeta(n){ const k = KEYS.find(x => x.rawName === n) || {}; const user = prompt("Nama user?", k.user || ""); if (user === null) return; const phone = prompt("No HP user?", k.phone || ""); if (phone === null) return;
      await api("/api/admin/meta?name=" + encodeURIComponent(n) + "&user=" + encodeURIComponent(user.trim()) + "&phone=" + encodeURIComponent(phone.trim()), true); loadAll(); }
    async function resetDev(n){ if (confirm("Reset device? User bisa login dari perangkat baru.")) { await api("/api/admin/reset?name=" + encodeURIComponent(n), true); toast("Device direset"); loadAll(); } }
    async function suspend(n, on){ if (on && !confirm("Suspend key ini? User langsung tidak bisa login/scan, waktu & history tetap.")) return; await api("/api/admin/suspend?name=" + encodeURIComponent(n) + "&on=" + on, true); toast(on ? "Key di-suspend" : "Key aktif lagi"); loadAll(); }
    async function setPw(e){ const pw = prompt("Password baru untuk " + e + " (min 8 karakter)?"); if (!pw) return; const r = await fetch("/api/admin/setpw", { method: "POST", headers: { Authorization: TOKEN, "content-type": "application/json" }, body: JSON.stringify({ email: e, pw: pw }) }); const d = await r.json(); toast(d.ok ? "Password diganti, kirim ke user" : "Gagal"); }
    async function delKey(n){ if (confirm("HAPUS permanen key ini? Tidak bisa dibatalkan.")) { await api("/api/admin/delete?name=" + encodeURIComponent(n), true); toast("Key dihapus"); loadAll(); } }
    async function copyExpired(){ const n = Date.now(), t = KEYS.filter(x => x.expiry && x.expiry < n).sort((a, b) => a.expiry - b.expiry).map(x => [x.plan + " | " + x.name, "expired " + dt(x.expiry), (x.user || "\u2014") + (x.phone ? " \u2022 " + x.phone : "")].join(" | ")).join(String.fromCharCode(10));
      try { await navigator.clipboard.writeText(t || "\u2014"); toast("Log expired disalin"); } catch (_) {} }
  </script></body></html>`, {headers:{"content-type":"text/html;charset=UTF-8"}});
}


/* ===================== USER UI ===================== */
function renderUI() {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=0"/>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap" rel="stylesheet">
  <title>QUANTUM FORGE\u2122</title>
  <link rel="icon" type="image/png" sizes="64x64" href="/favicon.png?v=2"><link rel="shortcut icon" href="/favicon.ico?v=2"><link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png?v=2"><meta name="theme-color" content="#050810">
  <script type="importmap">{ "imports": { "three": "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js", "three/addons/": "https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/" } }</script>
  <style>
  :root{--emerald:#22C55E;--bg:#050810;--card:rgba(14,19,27,.86);--border:rgba(120,160,200,0.14);--text-main:#E8EDF3;--text-dim:rgba(232,232,232,0.6);--red:#EF4444;--gold:#D4AF37;--cyan:#38E8FF}
  body{background:var(--bg);color:var(--text-main);font-family:'Inter',sans-serif;margin:0;padding:0;overflow-x:hidden}
  body::before{content:"";position:fixed;inset:0;pointer-events:none;z-index:0;background:radial-gradient(ellipse at 15% 0%,rgba(34,197,94,.10),transparent 45%),radial-gradient(ellipse at 90% 10%,rgba(212,175,55,.08),transparent 40%),radial-gradient(ellipse at 50% 100%,rgba(56,232,255,.06),transparent 50%)}
  body::after{content:"";position:fixed;inset:0;pointer-events:none;z-index:0;background:linear-gradient(rgba(120,160,200,.035) 1px,transparent 1px),linear-gradient(90deg,rgba(120,160,200,.035) 1px,transparent 1px);background-size:44px 44px;mask-image:radial-gradient(ellipse at 50% 30%,#000 30%,transparent 75%);-webkit-mask-image:radial-gradient(ellipse at 50% 30%,#000 30%,transparent 75%)}
  .brand-wrap{display:flex;align-items:center;gap:10px}
  .brand-img{width:44px;height:44px;border-radius:12px;filter:drop-shadow(0 0 10px rgba(34,197,94,.45));animation:brandPulse 4s ease-in-out infinite}
  @keyframes brandPulse{50%{filter:drop-shadow(0 0 16px rgba(212,175,55,.55))}}
  .lock-logo{width:96px;height:96px;margin-bottom:14px;filter:drop-shadow(0 0 22px rgba(34,197,94,.5))}
  .header-brand{position:relative}
  .header-brand::after{content:"";position:absolute;left:8px;right:8px;bottom:-1px;height:1px;background:linear-gradient(90deg,transparent,var(--emerald),var(--gold),transparent);opacity:.7}
  .vip-panel,.qd-c{backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px)}
  #list .card{backdrop-filter:none;-webkit-backdrop-filter:none;background:rgba(14,19,27,.96)}
  .vip-panel{box-shadow:0 0 0 1px rgba(34,197,94,.08),0 12px 40px rgba(0,0,0,.45),inset 0 1px 0 rgba(255,255,255,.05)}
  .mini-btn{transition:transform .15s,box-shadow .15s,border-color .15s}.mini-btn:hover{transform:translateY(-1px);box-shadow:0 0 14px rgba(212,175,55,.25);border-color:rgba(212,175,55,.5)}
  @media(max-width:480px){
    .container{padding:8px 4px}
    .header-brand{padding:10px 8px 12px}.brand-img{width:36px;height:36px}.brand-logo{font-size:11px}.brand-sub{font-size:7px}
    #top-clock{font-size:8.5px!important;text-align:right;max-width:120px}
    .vip-panel{flex-direction:column;align-items:stretch;gap:10px}
    .vip-panel > div:last-child{display:grid!important;grid-template-columns:repeat(3,1fr);gap:6px!important}
    .vip-panel .mini-btn,.vip-panel .renew-btn{width:100%;text-align:center;padding:9px 4px;box-sizing:border-box}
    .qf-tab{font-size:9.5px;letter-spacing:.8px;padding:9px 4px}
    .btn-scan{font-size:13px}
    .qf-popup-box,.qf-legal-box{padding:14px;border-radius:16px}
  }
  .container{padding:12px 8px;max-width:1000px;margin:0 auto;position:relative;z-index:10}
  .header-brand{display:flex;justify-content:space-between;align-items:center;padding:15px 8px;border-bottom:1px solid var(--border);margin-bottom:15px}
  .brand-logo{font-weight:700;font-size:12px;letter-spacing:1px;color:var(--emerald)}
  .brand-sub{font-size:8px;color:var(--text-dim);text-transform:uppercase;margin-top:2px}
  .vip-panel{background:var(--card);padding:10px;border-radius:12px;border:1px solid var(--border);margin:0 8px 15px 8px;display:flex;justify-content:space-between;align-items:center;gap:10px}
  .renew-btn{background:var(--text-main);color:#000;padding:6px 10px;border-radius:8px;text-decoration:none;font-size:9px;font-weight:700;border:none;cursor:pointer}
  .mini-btn{padding:6px 10px;border-radius:8px;font-size:9px;font-weight:800;border:1px solid rgba(255,255,255,0.10);background:#111;color:var(--text-main);cursor:pointer}
  .mini-btn.gold{border:1px solid rgba(212,175,55,0.35);color:var(--gold)}
  .mini-btn.em{border:1px solid rgba(34,197,94,0.35);color:var(--emerald)}
  #list{display:none;grid-template-columns:repeat(2, 1fr);gap:10px;padding:0 8px;width:100%}
  @media(max-width:640px){#list{grid-template-columns:1fr}.qd-t{grid-template-columns:repeat(2,1fr)}.qd-act{grid-template-columns:repeat(2,1fr)}}
  .card{background:var(--card);border-radius:14px;padding:12px;border:1.5px solid var(--gold);position:relative;box-shadow: 0 4px 15px rgba(212, 175, 55, 0.1)}
  .card.card-short{border-color:#FF1F5A;box-shadow:0 0 0 1px rgba(224,17,95,.55),0 0 14px rgba(224,17,95,.55),0 0 28px rgba(224,17,95,.25),inset 0 0 10px rgba(224,17,95,.12)}
  .coin-icon{width:22px;height:22px;border-radius:50%;background:#222;object-fit:cover;border:1px solid rgba(255,255,255,0.1)}
  .ticker{font-size:10px;font-weight:600;color:var(--text-dim)}
  .ticker span{color:var(--text-main);font-size:12px}
  .price-live{font-size:18px;font-weight:700;color:var(--text-main);margin-bottom:12px}
  .section-label{font-size:8px;font-weight:600;color:var(--text-dim);text-transform:uppercase;letter-spacing:0.5px;margin-bottom:6px;display:block;border-bottom:1px solid var(--border);padding-bottom:3px}
  .data-row{display:flex;justify-content:space-between;margin-bottom:4px;font-size:9px;font-weight:600}
  .tp-val{color:var(--emerald)}
  .card-footer{margin-top:10px;padding-top:8px;border-top:1px solid var(--border);display:flex;justify-content:space-between;align-items:center}
  .sl-val{color:var(--red);opacity:0.85;font-size:10px;font-weight:700}
  .btn-scan{width:calc(100% - 16px);padding:16px;background:var(--emerald);color:#000;border:none;border-radius:12px;font-weight:800;font-size:13px;margin:0 8px 10px 8px;cursor:pointer;position:relative;z-index:20}
  /* \u2705 1.5.0 dashboard motion */
  #qf-bg{position:fixed;inset:0;z-index:0;pointer-events:none}
  .btn-scan{overflow:hidden;letter-spacing:1.5px;background:linear-gradient(135deg,#1fd16a,#22C55E 45%,#15a34a);box-shadow:0 0 0 1px rgba(34,197,94,.35),0 10px 30px rgba(34,197,94,.22);transition:transform .15s,box-shadow .3s,filter .3s}
  .btn-scan:hover{transform:translateY(-1px);box-shadow:0 0 0 1px rgba(34,197,94,.55),0 14px 40px rgba(34,197,94,.35)}
  .btn-scan:active{transform:translateY(1px) scale(.995)}
  .btn-scan::after{content:"";position:absolute;top:0;bottom:0;width:38%;left:-45%;background:linear-gradient(100deg,transparent,rgba(255,255,255,.45),transparent);animation:qfShine 3.2s ease-in-out infinite}
  @keyframes qfShine{0%{left:-45%}55%,100%{left:120%}}
  .btn-scan .cdbar{position:absolute;left:0;top:0;bottom:0;background:rgba(232,195,90,.18);width:0;transition:width 1s linear}
  .btn-scan .lbl{position:relative}
  .btn-scan.cool{background:linear-gradient(135deg,#191c22,#12151a);color:var(--gold);box-shadow:0 0 0 1px rgba(232,195,90,.35)}
  .btn-scan.cool::after{display:none}
  .qf-mkt{display:flex;gap:8px;margin:0 8px 14px 8px;overflow-x:auto;scrollbar-width:none;position:relative;z-index:5}
  .qf-mkt::-webkit-scrollbar{display:none}
  .qf-chip{flex:1;min-width:112px;display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:12px;background:rgba(18,20,23,.82);border:1px solid var(--border);backdrop-filter:blur(8px);transition:border-color .5s,box-shadow .5s}
  .qf-chip img{width:18px;height:18px;border-radius:50%}
  .qf-chip b{font-size:10px;letter-spacing:.5px}
  .qf-chip span{margin-left:auto;text-align:right;font-size:10px;font-weight:700;font-variant-numeric:tabular-nums;line-height:1.25}
  .qf-chip span small{display:block;font-size:8.5px;font-weight:700}
  .qf-chip.up{border-color:rgba(34,197,94,.55);box-shadow:0 0 14px rgba(34,197,94,.18)}
  .qf-chip.dn{border-color:rgba(239,68,68,.55);box-shadow:0 0 14px rgba(239,68,68,.16)}
  .qf-empty{position:relative;z-index:5;margin:26px 8px 10px;padding:28px 16px;border-radius:16px;border:1px dashed rgba(232,195,90,.22);text-align:center;background:rgba(10,12,16,.55)}
  .qf-radar{width:120px;height:120px;margin:0 auto 14px;border-radius:50%;position:relative;background:radial-gradient(circle,rgba(232,195,90,.12) 0 2px,transparent 3px),repeating-radial-gradient(circle,transparent 0 19px,rgba(232,195,90,.14) 20px 21px);border:1px solid rgba(232,195,90,.25);overflow:hidden}
  .qf-radar::before{content:"";position:absolute;inset:0;background:conic-gradient(from 0deg,rgba(232,195,90,.35),transparent 70deg);animation:qlspin 3.2s linear infinite;border-radius:50%}
  .qf-radar i{position:absolute;width:6px;height:6px;border-radius:50%;background:#22C55E;box-shadow:0 0 10px #22C55E;animation:qfBlip 3.2s ease-in-out infinite}
  @keyframes qfBlip{0%,100%{opacity:.15}40%{opacity:1}}
  .qf-empty h4{margin:0;font-size:13px;letter-spacing:2px;color:var(--gold)}
  .qf-empty p{margin:6px 0 0;font-size:10px;color:var(--text-dim)}
  #list .card{opacity:0;transform:translateY(14px) scale(.98);animation:qfIn .6s cubic-bezier(.2,.8,.2,1) forwards;cursor:pointer;transition:box-shadow .3s,transform .3s}
  #list .card:hover{transform:translateY(-3px);box-shadow:0 14px 34px rgba(212,175,55,.18)}
  #list .card.card-short{animation:qfIn .6s cubic-bezier(.2,.8,.2,1) forwards;border-color:#FF3B6F;box-shadow:0 0 0 1px rgba(255,59,111,.6),0 0 14px rgba(255,31,90,.55),0 0 30px rgba(224,17,95,.25),inset 0 0 10px rgba(224,17,95,.14)}
  #list .card.card-short:hover{box-shadow:0 0 0 1px rgba(224,17,95,.8),0 0 22px rgba(255,31,90,.75),0 14px 40px rgba(224,17,95,.35)}
  @keyframes qfIn{to{opacity:1;transform:none}}
  @keyframes qfRuby{0%,100%{border-color:#E0115F;box-shadow:0 0 0 1px rgba(224,17,95,.45),0 0 10px rgba(224,17,95,.45),0 0 22px rgba(224,17,95,.18),inset 0 0 8px rgba(224,17,95,.10)}50%{border-color:#FF3B6F;box-shadow:0 0 0 1px rgba(255,59,111,.75),0 0 18px rgba(255,31,90,.75),0 0 38px rgba(224,17,95,.35),inset 0 0 12px rgba(224,17,95,.18)}}
  .qf-tabs{display:flex;gap:6px;margin:10px 0 8px;padding:4px;border-radius:12px;background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.07)}
  .qf-tab{flex:1;padding:10px 6px;border-radius:9px;border:1px solid transparent;background:transparent;color:var(--text-dim);font:800 11px Inter,sans-serif;letter-spacing:1.4px;cursor:pointer}
  .qf-tab.on{background:rgba(212,175,55,.1);border-color:rgba(212,175,55,.45);color:#F1D27A}
  .qn-head{display:flex;align-items:center;gap:10px;margin:4px 2px 10px;font:700 10px Inter,sans-serif;letter-spacing:1px;color:var(--text-dim)}
  .qn-live{display:inline-flex;align-items:center;gap:6px;color:#4ADE80}.qn-live i{width:7px;height:7px;border-radius:50%;background:#4ADE80;box-shadow:0 0 8px #4ADE80;animation:qnp 1.6s infinite}
  @keyframes qnp{50%{opacity:.3}}
  .qn-at{flex:1}.qn-open{color:#F1D27A;text-decoration:none;white-space:nowrap}
  .qn-macro{display:flex;gap:8px;overflow-x:auto;padding-bottom:6px;margin-bottom:8px}
  .qn-ev{flex:0 0 auto;min-width:150px;padding:10px 12px;border-radius:12px;background:linear-gradient(135deg,rgba(240,80,60,.12),rgba(212,175,55,.06));border:1px solid rgba(240,80,60,.35)}
  .qn-ev b{display:block;font:800 12px Inter,sans-serif;color:#fff}.qn-ev small{font:600 10px Inter,sans-serif;color:var(--text-dim)}.qn-ev em{display:block;font:800 15px 'JetBrains Mono',monospace;font-style:normal;color:#F1D27A;margin-top:4px}
  .qn-chips{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px}
  .qn-chips button{padding:6px 10px;border-radius:999px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.03);color:var(--text-dim);font:700 10px Inter,sans-serif;letter-spacing:.6px;cursor:pointer}
  .qn-chips button.on{border-color:rgba(212,175,55,.6);color:#F1D27A;background:rgba(212,175,55,.1)}
  .qn-list{display:flex;flex-direction:column;gap:8px}
  .qn-it{display:block;padding:12px 14px;border-radius:12px;background:rgba(255,255,255,.025);border:1px solid rgba(255,255,255,.07);text-decoration:none;transition:border-color .2s,transform .2s}
  .qn-it:hover{border-color:rgba(212,175,55,.45);transform:translateY(-1px)}
  .qn-it.neg{border-left:3px solid #F0503C}
  .qn-it b{display:block;font:600 13px/1.4 Inter,sans-serif;color:#E8ECF2;overflow-wrap:anywhere}
  .qn-meta{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:6px;font:600 10px Inter,sans-serif;color:var(--text-dim)}
  .qn-tag{padding:2px 6px;border-radius:5px;font:800 9px Inter,sans-serif;letter-spacing:.5px}
  .qn-tag.n{background:rgba(240,80,60,.15);color:#F0503C}.qn-tag.c{background:rgba(212,175,55,.12);color:#F1D27A}.qn-tag.m{background:rgba(96,165,250,.15);color:#93C5FD}
  .qn-off{padding:22px;text-align:center;border-radius:12px;border:1px dashed rgba(255,255,255,.12);color:var(--text-dim);font:600 12px/1.6 Inter,sans-serif}
  .qf-tab i{font-style:normal;font-size:8px;padding:1px 4px;margin-left:4px;border-radius:4px;background:rgba(212,175,55,.18);color:#F1D27A;letter-spacing:.5px}
  #tab-fv{--fy:#E9D84A;--fr:#F0503C;--fb:#4F8FE8;--fo:#F08A2C;--fm:"JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,monospace}
  .fvd-coins{display:flex;gap:6px;overflow-x:auto;padding:2px 0 8px;scrollbar-width:none}
  .fvd-coins::-webkit-scrollbar{display:none}
  .fvd-coins button{flex:none;padding:6px 10px;border-radius:8px;border:1px solid rgba(255,255,255,.1);background:#0d1014;color:#cfd6df;font:700 11px var(--fm);cursor:pointer}
  .fvd-coins button.on{border-color:var(--fy);color:var(--fy)}
  .fvd-coins button em{font-style:normal;font-size:9px;margin-left:4px}
  .fvd{background:#161a21;border:1px solid #2a2f38;border-radius:10px;overflow:hidden;font-family:var(--fm);color:#d7dde6;box-shadow:0 20px 50px rgba(0,0,0,.5)}
  .fvd-bar{display:flex;align-items:center;gap:6px;padding:6px 10px;background:#1d222a;border-bottom:1px solid #2a2f38;font-size:9.5px;color:#9aa4b2;letter-spacing:.5px}
  .fvd-bar b{width:9px;height:9px;border-radius:50%;display:inline-block}
  .fvd-bar span{margin-left:6px;font-weight:700;color:#cfd6df}
  .fvd-bar em{margin-left:auto;font-style:normal;color:#6b7480}
  .fvd-main{position:relative;background:#1a1f27}
  .fvd-main canvas{display:block;width:100%;height:min(56vh,460px)}
  .fvd-3d{position:absolute;inset:0;overflow:hidden}
  .fvd-main.is3d canvas#fvd-c{visibility:hidden}
  .fvd-hud,.fvd-box,.fvd-load{z-index:3}
  .fvd-zoom{position:absolute;right:8px;top:8px;display:none;flex-direction:column;gap:4px;z-index:6}
  .fvd-main.is3d .fvd-zoom{display:flex}
  .fvd-zoom button{width:30px;height:30px;border-radius:8px;background:rgba(10,12,16,.85);border:1px solid #2f3540;color:#e9edf3;font:900 15px Inter,sans-serif;cursor:pointer;line-height:1}
  .fvd-zoom button:hover{border-color:var(--fy);color:var(--fy)}
  .fvd-sum{margin:8px 0 0;padding:10px 12px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
  .fvd-sum div{font-size:10px;color:#9aa4b2;line-height:1.45}
  .fvd-sum b{display:block;font-size:12px;color:#e9edf3;margin-bottom:2px}
  .fvd-sum .lo{color:#4ADE80}.fvd-sum .mid{color:#E8C35A}.fvd-sum .hi{color:#F0503C}
  @media(max-width:560px){.fvd-sum{grid-template-columns:1fr}}
  .fv3-ui{position:absolute;left:8px;bottom:8px;display:flex;gap:4px;z-index:4}
  .fv3-ui button{background:rgba(10,12,16,.8);border:1px solid #2f3540;color:#9aa4b2;font:700 9px var(--fm);padding:5px 8px;cursor:pointer;letter-spacing:.5px}
  .fv3-ui button.on{background:var(--fy);color:#111;border-color:var(--fy)}
  .fv3-tip{position:absolute;z-index:5;pointer-events:none;background:#0b0d11;border:1px solid rgba(255,255,255,.2);padding:3px 6px;font:600 9.5px var(--fm);color:#e9edf3;display:none;white-space:nowrap}
  .fv3-det{position:absolute;right:8px;bottom:8px;width:min(260px,70%);z-index:5;background:rgba(10,12,16,.94);border:1px solid var(--fy);padding:8px 10px;font:600 9.5px var(--fm);color:#9aa4b2;display:none;box-shadow:0 0 24px rgba(233,216,74,.15)}
  .fv3-det h4{margin:0 0 5px;font:800 10.5px var(--fm);color:var(--fy);display:flex;justify-content:space-between}
  .fv3-det .x{cursor:pointer;color:#9aa4b2;padding:0 2px}
  .fv3-det .kv{display:flex;justify-content:space-between;gap:8px;padding:2px 0;border-bottom:1px dashed rgba(255,255,255,.06)}
  .fv3-det .kv b{color:#e9edf3}
  .fv3-det .nt{margin-top:5px;font-size:8.5px;color:#6b7480}
  .fv3-l{font:600 9.5px var(--fm);color:#e9edf3;text-shadow:0 1px 3px #000;white-space:nowrap;pointer-events:none}
  .fv3-l.now{font-size:12px;font-weight:800}.fv3-l.now small{display:block;font-size:8.5px;color:#9aa4b2;font-weight:600}
  .fv3-l.ax{color:#6b7480;font-size:8.5px}.fv3-l.y{color:var(--fy)}.fv3-l.stop{color:#F0503C}.fv3-l.tgt{color:#3ddc84}.fv3-l.pc{font-size:8.5px;background:rgba(0,0,0,.55);padding:1px 4px}
  .fvd-hud{position:absolute;left:10px;top:8px;pointer-events:none}
  .fvd-hud small{display:block;font-size:9.5px;color:#9aa4b2}
  .fvd-t{font:800 clamp(28px,9vw,44px)/1.05 var(--fm);color:#f3f5f8;letter-spacing:-.5px}
  .fvd-st{font:800 11px var(--fm);letter-spacing:.6px;margin-top:2px;max-width:62vw}
  .fvd-box{position:absolute;right:8px;top:8px;width:min(46%,250px);padding:6px 8px;background:rgba(10,12,16,.92);border:1px solid #2f3540;font-size:8.5px;color:#9aa4b2;pointer-events:none}
  .fvd-box .row{display:flex;justify-content:space-between}
  .fvd-box .meter{height:7px;margin:3px 0 4px;background:#2a2f38;position:relative}
  .fvd-box .meter i{position:absolute;left:0;top:0;bottom:0;background:linear-gradient(90deg,#f1e9a8,var(--fy))}
  .fvd-box b{display:block;font:800 15px var(--fm);color:var(--fy)}
  .fvd-strip{display:flex;gap:8px;padding:5px 10px;background:#12161c;border-top:1px solid #2a2f38;font-size:9px;color:#8b95a3;white-space:nowrap;overflow:hidden}
  .fvd-strip em{margin-left:auto;font-style:normal;font-weight:800;color:var(--fy)}
  .fvd-panels{display:grid;grid-template-columns:1fr 1fr;gap:1px;background:#2a2f38;border-top:1px solid #2a2f38}
  .fvd-p{background:#14181e;min-width:0}
  .fvd-p h5{margin:0;display:flex;justify-content:space-between;padding:4px 7px;font:700 8.5px var(--fm);color:#cfd6df;letter-spacing:.5px;border-bottom:1px solid #222831}
  .fvd-p h5 i{font-style:normal;color:#6b7480;font-weight:600}
  .fvd-p canvas{display:block;width:100%;height:150px}
  .fvd-log{grid-column:1/-1;height:150px;overflow:hidden;padding:4px 8px;font:600 9.5px/1.45 var(--fm)}
  .fvd-log div{white-space:nowrap}
  .fvd-foot{display:flex;justify-content:space-between;padding:5px 10px;background:#1d222a;font-size:9px;color:#8b95a3}
  .fvd-foot b{padding:0 4px;border:1px solid #6b7480;border-radius:2px;color:#cfd6df;font-size:8px}
  .fvd-load{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;background:rgba(22,26,33,.82);font:800 11px var(--fm);letter-spacing:1.5px;color:var(--fy)}
  .fvd-load .pb{width:60%;height:3px;background:#2a2f38}
  .fvd-load .pb i{display:block;height:100%;width:0;background:var(--fy);transition:width 1s linear}
  .fvd-note{margin:8px 2px 0;font:500 10px/1.5 Inter,sans-serif;color:var(--text-dim)}
  @media (min-width:760px){.fvd-panels{grid-template-columns:1fr 1fr 1.2fr}.fvd-log{grid-column:auto;height:auto}.fvd-p canvas{height:170px}}
  @media (prefers-reduced-motion:reduce){#list .card.card-short{animation:qfIn .01s forwards}}
  .qf-auth-lang{position:absolute;top:calc(14px + env(safe-area-inset-top));right:16px;font-size:11px;font-weight:800;letter-spacing:1px;color:#9aa4b2;border:1px solid #333;border-radius:999px;padding:6px 12px;cursor:pointer}
  #list .data-row span:last-child,#list .sl-val{cursor:copy}
  .qf-ob-step{font-size:13px;line-height:1.6;color:#e8e8e8}.qf-ob-step b{color:#E8C35A}.qf-ob-step ul{margin:8px 0 0 18px;padding:0}.qf-ob-step li{margin:6px 0}
  .qf-ob-dots{display:flex;gap:6px;justify-content:center;margin:10px 0 2px}.qf-ob-dots i{width:7px;height:7px;border-radius:50%;background:#333}.qf-ob-dots i.on{background:#22C55E}
  .exit-tip{margin:6px 0 2px;padding:6px 8px;border-radius:6px;font-size:10px;font-weight:700;color:#E8C35A;background:rgba(232,195,90,.08);border:1px dashed rgba(232,195,90,.35)}
  .grade{margin-left:6px;font-size:10px;font-weight:900;width:20px;height:20px;line-height:18px;text-align:center;border-radius:6px;border:1.5px solid;background:rgba(0,0,0,.35)}
  .why{margin:-4px 0 10px;font-size:8.5px;color:var(--text-dim);line-height:1.4}
  .tp1-pick{margin:0 -6px 4px;padding:4px 6px;border-radius:7px;background:rgba(34,197,94,.10);border:1px solid rgba(34,197,94,.35)}
  .tp1-pick i{font-style:normal;font-size:7.5px;color:var(--emerald);margin-left:4px;opacity:.85}
  .qf-auth-tabs{display:flex;gap:6px;width:240px;margin-bottom:12px}.qf-auth-tabs button{flex:1;padding:9px;border-radius:10px;border:1px solid #222;background:#0b0b0b;color:#888;font-weight:900;font-size:10px;letter-spacing:1px;cursor:pointer}.qf-auth-tabs button.on{background:var(--emerald);color:#000;border-color:var(--emerald)}
  .qf-auth-in{display:block;padding:15px;background:#111;color:#fff;border:1px solid #222;text-align:center;border-radius:12px;margin-bottom:10px;width:240px;box-sizing:border-box}
  .qf-auth-btn{display:block;width:240px;padding:16px;background:var(--emerald);border:none;border-radius:12px;font-weight:900;cursor:pointer}
  .qf-auth-sw{width:240px;text-align:center;font-size:10px;color:#888;margin-top:10px;cursor:pointer}.qf-auth-sw b{color:var(--gold)}
  .card-copy{position:absolute;top:10px;right:10px;font-size:8px;letter-spacing:1px;color:var(--text-dim);opacity:0;transition:opacity .3s}
  #list .card:hover .card-copy{opacity:1}
  .container{position:relative;z-index:2}
  .trk{margin:-4px 0 10px;padding:7px 8px;border-radius:10px;background:rgba(255,255,255,.03);border:1px solid var(--border)}
  .trk-top{display:flex;justify-content:space-between;align-items:center;font-size:9px;font-weight:800;letter-spacing:.4px}
  .trk-st{padding:2px 6px;border-radius:5px;background:rgba(255,255,255,.06);color:var(--text-dim)}
  .trk-st.wait{color:var(--gold);background:rgba(212,175,55,.12)} .trk-st.act{color:#38bdf8;background:rgba(56,189,248,.12)}
  .trk-st.win{color:var(--emerald);background:rgba(34,197,94,.14)} .trk-st.loss{color:var(--red);background:rgba(239,68,68,.14)}
  .trk-px{font-variant-numeric:tabular-nums}
  .trk-bar{position:relative;height:5px;border-radius:5px;margin:7px 0 4px;background:linear-gradient(90deg,rgba(239,68,68,.55),rgba(212,175,55,.45) 40%,rgba(34,197,94,.6))}
  .trk-dot{position:absolute;top:50%;width:9px;height:9px;margin:-4.5px 0 0 -4.5px;border-radius:50%;background:#fff;box-shadow:0 0 10px #fff;transition:left 1s ease;left:50%}
  .trk-lbl{display:flex;justify-content:space-between;font-size:7px;color:var(--text-dim);letter-spacing:.5px}
  .mc-wrap{position:relative;margin-top:8px}.mc{width:100%;height:240px;display:block;border-radius:8px;background:#0b0e11;border:1px solid rgba(255,255,255,.06)}.mc-tf{position:absolute;top:6px;left:8px;z-index:2;display:flex;gap:4px}.mc-tf button{background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.08);color:#848e9c;font:700 10px Inter,sans-serif;padding:3px 7px;border-radius:5px;cursor:pointer}.mc-tf button.on{color:#eaecef;border-color:rgba(240,185,11,.6)}
  .card-act{display:flex;gap:6px;margin-top:8px}
  .card-act button{flex:1;padding:7px 0;border-radius:8px;border:1px solid rgba(212,175,55,.35);background:#111;color:var(--gold);font-size:9px;font-weight:800;letter-spacing:1px;cursor:pointer}
  .card-act button:hover{background:rgba(212,175,55,.12)}
  .qf-reg{flex:none;display:flex;flex-direction:column;justify-content:center;padding:8px 12px;border-radius:12px;border:1px solid var(--border);background:rgba(18,20,23,.82);min-width:112px}
  .qf-reg small{font-size:7.5px;letter-spacing:1px;color:var(--text-dim)} .qf-reg b{font-size:11px;letter-spacing:1px}
  .qf-form{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:10px}
  .qf-form label{font-size:9px;color:var(--qf-dim);display:flex;flex-direction:column;gap:4px}
  .qf-form input{background:#0b0c0e;border:1px solid var(--qf-border);color:#fff;border-radius:8px;padding:9px;font-weight:700}
  .qf-out{display:grid;grid-template-columns:1fr auto;gap:5px 10px;font-size:11px;color:var(--qf-dim)}
  .qf-out b{color:var(--qf-text);text-align:right;font-variant-numeric:tabular-nums}
  .qf-warn{margin-top:10px;padding:8px 10px;border-radius:10px;font-size:10px;background:rgba(239,68,68,.12);color:#fca5a5;display:none}
  .qd{position:relative;z-index:5;margin:0 8px 14px;display:grid;grid-template-columns:1.1fr 1fr;gap:10px;animation:qdIn .6s ease both}
  @keyframes qdIn{from{opacity:0;transform:translateY(8px)}}
  @media(max-width:720px){.qd{grid-template-columns:1fr}}
  .qd-c{background:linear-gradient(160deg,rgba(255,255,255,.045),rgba(255,255,255,.015));border:1px solid rgba(255,255,255,.07);border-radius:18px;padding:14px;position:relative;overflow:hidden}
  .qd-hi{display:flex;align-items:center;gap:14px}
  .qd-ring{width:84px;height:84px;flex:none}
  .qd-hi h3{margin:0;font-size:17px;font-weight:900}
  .qd-hi p{margin:3px 0 0;font-size:10px;color:var(--qf-dim)}
  .qd-pl{display:inline-block;font-size:9px;font-weight:900;padding:2px 8px;border-radius:99px;border:1px solid rgba(212,175,55,.4);color:#D4AF37;margin-top:6px}
  .qd-t{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-top:12px}
  .qd-t div{background:rgba(0,0,0,.25);border-radius:12px;padding:9px 6px;text-align:center}
  .qd-t b{display:block;font-size:17px;font-weight:900}
  .qd-t small{font-size:8px;letter-spacing:.8px;color:var(--qf-dim)}
  .qd-h{font-size:9px;letter-spacing:1.3px;color:var(--qf-dim);font-weight:800;margin-bottom:8px;display:flex;justify-content:space-between}
  .qd-dots{display:flex;gap:4px;flex-wrap:wrap;margin-bottom:10px}
  .qd-dots i{width:14px;height:14px;border-radius:4px;display:block;animation:qdPop .4s ease both}
  @keyframes qdPop{from{transform:scale(0)}}
  .qd-row{display:flex;align-items:center;gap:8px;font-size:10.5px;padding:6px 0;border-top:1px solid rgba(255,255,255,.05)}
  .qd-row span:last-child{margin-left:auto}
  .qd-act{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-top:10px}
  .qd-act button{background:rgba(0,0,0,.3);border:1px solid rgba(255,255,255,.08);color:#ddd;border-radius:10px;padding:9px 4px;font-size:9px;font-weight:900;cursor:pointer;transition:.2s}
  .qd-act button:hover{border-color:#D4AF37;color:#D4AF37;transform:translateY(-2px)}
  .qd-tip{font-size:10px;line-height:1.5;color:rgba(232,232,232,.8);margin-top:10px;padding:9px 10px;border-left:2px solid #22C55E;background:rgba(34,197,94,.06);border-radius:8px}
  .qf-hs{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-bottom:10px}
  @media (max-width:480px){.qf-hs{grid-template-columns:repeat(3,1fr)}}
  .qf-hs div{padding:8px;border-radius:10px;background:rgba(255,255,255,.03);border:1px solid var(--qf-border);text-align:center}
  .qf-hs b{display:block;font-size:16px;color:var(--qf-text)} .qf-hs small{font-size:8px;letter-spacing:.6px;color:var(--qf-dim)}
  .qf-hrow{display:grid;grid-template-columns:auto 1fr auto;gap:8px;align-items:center;padding:7px 0;border-top:1px solid var(--qf-border);font-size:10.5px;color:var(--qf-dim)}
  .qf-hrow b{color:var(--qf-text)} .qf-out-pill{font-size:9px;font-weight:800;padding:2px 6px;border-radius:5px}
  .qf-ref-link{display:flex;gap:6px;margin:10px 0}
  .qf-ref-link input{flex:1;background:#0b0c0e;border:1px solid var(--qf-border);color:var(--qf-gold);border-radius:8px;padding:10px;font-weight:700;font-size:11px}
  .risk-note{padding:0 12px 18px 12px;text-align:center;font-size:9px;color:var(--text-dim)}
  .card-clock{font-size:8px;color:var(--gold);font-family:monospace;margin-bottom:3px}

  /* \u2705 1.5.0 SCAN LOADER \u2014 luxury, progress tied to the real scan request */
  #loader{display:none;position:fixed;inset:0;background:radial-gradient(ellipse at 50% 38%,#11161f 0%,#06080c 55%,#020203 100%);z-index:1000;text-align:center;overflow:hidden}
  #matrix-canvas{position:absolute;inset:0}
  #loader-content{position:absolute;inset:0;z-index:1001;display:flex;flex-direction:column;align-items:center;pointer-events:none}
  .ql-core{position:relative;margin-top:calc(38vh - 92px);width:184px;height:184px;display:flex;flex-direction:column;align-items:center;justify-content:center}
  .pct-text{font-size:46px;font-weight:300;letter-spacing:1px;line-height:1;background:linear-gradient(180deg,#fff6d8 0%,#E8C35A 55%,#a07d22 100%);-webkit-background-clip:text;background-clip:text;color:transparent;font-variant-numeric:tabular-nums}
  .pct-text small{font-size:20px;margin-left:2px}
  .loading-label{margin-top:8px;font-size:9px;color:rgba(232,195,90,.75);letter-spacing:4px;text-transform:uppercase;font-weight:700}
  .ql-steps{margin-top:calc(14vh - 20px);width:min(330px,86vw);text-align:left;display:flex;flex-direction:column;gap:9px}
  .ql-step{display:flex;align-items:center;gap:12px;font-size:11px;letter-spacing:.3px;color:rgba(232,237,243,.32);transition:color .4s}
  .ql-step i{flex:none;width:16px;height:16px;border-radius:50%;border:1px solid rgba(255,255,255,.14);position:relative}
  .ql-step.on{color:rgba(255,246,216,.95)}
  .ql-step.on i{border-color:transparent;border-top-color:#E8C35A;border-right-color:#E8C35A;animation:qlspin .8s linear infinite}
  .ql-step.ok{color:rgba(232,237,243,.72)}
  .ql-step.ok i{border-color:rgba(34,197,94,.7);background:rgba(34,197,94,.14)}
  .ql-step.ok i::after{content:"";position:absolute;left:5px;top:2px;width:4px;height:8px;border:solid #22C55E;border-width:0 1.6px 1.6px 0;transform:rotate(45deg)}
  .ql-step b{margin-left:auto;font-weight:600;color:rgba(232,195,90,.85);font-size:10px}
  @keyframes qlspin{to{transform:rotate(360deg)}}
  .ql-foot{position:absolute;bottom:22px;left:0;right:0;font-size:9px;letter-spacing:3px;color:rgba(232,237,243,.28);text-transform:uppercase}
  .ql-sum{margin-top:14px;min-height:16px;font-size:11px;color:rgba(255,246,216,.9);letter-spacing:.5px;opacity:0;transition:opacity .4s}
  .ql-sum.on{opacity:1}

  /* LEGAL MODAL + POPUP */
  :root{
    --qf-emerald:#22C55E;
    --qf-gold:#D4AF37;
    --qf-bg:#050505;
    --qf-card:#121417;
    --qf-border:rgba(255,255,255,0.08);
    --qf-text:#E8EDF3;
    --qf-dim:rgba(232,232,232,0.65);
  }
  .qf-legal-modal{position:fixed; inset:0;display:none; align-items:center; justify-content:center;background:rgba(0,0,0,0.92);backdrop-filter: blur(10px);z-index: 99999;padding: max(14px, env(safe-area-inset-top)) 14px max(14px, env(safe-area-inset-bottom)) 14px;}
  .qf-legal-box{width:100%; max-width:520px;background:var(--qf-card);border:1px solid rgba(212,175,55,0.55);border-radius:22px;box-shadow: 0 14px 60px rgba(0,0,0,0.55);display:flex; flex-direction:column;max-height: calc(100svh - 28px);padding:18px;}
  .qf-legal-title{text-align:center;font-weight:900;letter-spacing:0.9px;color:var(--qf-gold);font-size:14px;margin-bottom:6px;text-transform:uppercase;}
  .qf-legal-meta{text-align:center;color:var(--qf-dim);font-size:10px;margin-bottom:12px;}
  .qf-legal-scroll{flex:1;overflow:auto;-webkit-overflow-scrolling: touch;border:1px solid rgba(255,255,255,0.06);border-radius:14px;background:rgba(0,0,0,0.22);padding:12px 12px;color:var(--qf-dim);font-size:10px;line-height:1.7;}
  .qf-legal-scroll strong{ color: var(--qf-text); }
  .qf-legal-scroll u{ color: var(--qf-text); text-underline-offset: 2px; }
  .qf-legal-footer{ margin-top:12px; }
  .qf-legal-hint{ text-align:center;font-size:10px;color:rgba(232,232,232,0.72);margin-bottom:8px; }
  .qf-legal-btn{width:100%;padding:14px 14px;border:none;border-radius:12px;font-weight:950;cursor:pointer;background:var(--qf-gold);color:#000;text-transform:uppercase;letter-spacing:0.8px;}
  .qf-legal-btn:disabled{ opacity:0.45; cursor:not-allowed; }
  .qf-legal-brandline{ margin-top:10px;text-align:center;font-size:9px;color: rgba(232,232,232,0.55); }

  .qf-popup-modal{position:fixed; inset:0;display:none; align-items:center; justify-content:center;background:rgba(0,0,0,0.92);backdrop-filter: blur(10px);z-index: 99998;padding: max(14px, env(safe-area-inset-top)) 14px max(14px, env(safe-area-inset-bottom)) 14px;}
  .qf-popup-box{width:100%; max-width:520px;background:var(--qf-card);border:1px solid rgba(255,255,255,0.12);border-radius:22px;box-shadow: 0 14px 60px rgba(0,0,0,0.55);display:flex; flex-direction:column;max-height: calc(100svh - 28px);padding:18px;}
  .qf-popup-title{text-align:center;font-weight:900;letter-spacing:0.9px;color:var(--qf-gold);font-size:14px;margin-bottom:10px;text-transform:uppercase;}
  .qf-popup-scroll{flex:1;overflow:auto;-webkit-overflow-scrolling: touch;border:1px solid rgba(255,255,255,0.06);border-radius:14px;background:rgba(0,0,0,0.22);padding:12px 12px;color:var(--qf-dim);font-size:10px;line-height:1.7;white-space:pre-wrap;}
  .qf-popup-actions{ margin-top:12px; display:flex; gap:10px; }
  .qf-popup-close{flex:1;padding:12px 12px;border:none;border-radius:12px;font-weight:950;cursor:pointer;background:var(--qf-gold);color:#000;text-transform:uppercase;letter-spacing:0.8px;}

  /* \u2705 TOAST (replaces alert()) */
  #qf-toast{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:999999;display:none;max-width:92vw;background:rgba(0,0,0,0.82);border:1px solid rgba(212,175,55,0.35);color:var(--text-main);padding:12px 14px;border-radius:14px;font-size:11px;font-weight:800;letter-spacing:0.2px;box-shadow:0 18px 60px rgba(0,0,0,0.55);backdrop-filter: blur(10px);pointer-events:none}
  #qf-toast b{color:var(--gold)}
  .qf-lang-btn b{opacity:.45;font-weight:800}.qf-fs-on .qf-fs-btn{color:var(--gold)}.qf-lang-btn b.on{opacity:1;color:var(--gold)}
  </style></head><body>

    <div id="qf-toast">\u2014</div>

    <div id="lock" style="position:fixed;inset:0;background:#000;display:none;z-index:9999;flex-direction:column;justify-content:center;align-items:center;padding:16px">
      <img src="/brand.png" alt="" class="lock-logo" width="96" height="96">
      <div style="font-weight:800;margin-bottom:20px;color:var(--emerald);letter-spacing:0.8px">QUANTUM FORGE\u2122 ACCESS</div>
      <div class="qf-auth-lang qf-lang-btn" onclick="qfSetLang()" title="Bahasa / Language">ID \u00b7 EN</div>
      <div class="qf-auth-lang qf-fs-btn" style="right:auto;left:14px" onclick="qfFull()" title="Layar penuh / Fullscreen">\u26f6</div>
      <div class="qf-auth-tabs"><button id="qa-t-email" class="on" onclick="qfAuthTab('email')">EMAIL</button><button id="qa-t-key" onclick="qfAuthTab('key')">KEY</button></div>
      <div id="qa-email">
        <input id="qa-em" type="email" autocomplete="username" placeholder="Email" class="qf-auth-in">
        <input id="qa-pw" type="password" autocomplete="current-password" placeholder="Password" class="qf-auth-in" onkeydown="if(event.key==='Enter')qfEmailLogin()">
        <input id="qa-key" type="password" placeholder="Terminal Key (untuk daftar)" data-en-ph="Terminal Key (to sign up)" class="qf-auth-in" style="display:none">
        <button id="qa-go" onclick="qfEmailLogin()" class="qf-auth-btn" data-en="SIGN IN">MASUK</button>
        <div class="qf-auth-sw" id="qa-sw" onclick="qfAuthReg()" data-en="No account yet? <b>Sign up with your key</b>">Belum punya akun? <b>Daftar dengan key kamu</b></div>
      </div>
      <div id="qa-keybox" style="display:none">
        <input id="pass" type="password" placeholder="Terminal Key" class="qf-auth-in" autocomplete="off" onkeydown="if(event.key==='Enter')login()">
        <button onclick="login()" class="qf-auth-btn" data-en="UNLOCK TERMINAL">BUKA TERMINAL</button>
      </div>

      <div style="width:240px;display:flex;flex-direction:column;gap:8px;margin-top:10px">
        <a href="${CONFIG.EXTEND_URL}" target="_blank" style="display:block;text-align:center;padding:12px;border-radius:12px;background:var(--text-main);color:#000;text-decoration:none;font-weight:900;font-size:11px" data-en="BUY ACCESS">BELI AKSES</a>
        <button onclick="openPricing()" style="width:100%;padding:12px;border-radius:12px;background:#111;color:var(--gold);border:1px solid rgba(212,175,55,0.35);font-weight:900;cursor:pointer" data-en="PRICING">HARGA</button>
      </div>
    </div>

    <div id="qf-pricing-modal" class="qf-popup-modal" role="dialog" aria-modal="true">
      <div class="qf-popup-box">
        <div class="qf-popup-title" data-en="PRICING">HARGA</div>
        <div class="qf-popup-scroll" id="qf-pricing-text">-</div>
        <div class="qf-popup-actions">
          <button class="qf-popup-close" onclick="closePricing()" data-en="CLOSE">TUTUP</button>
        </div>
      </div>
    </div>

    <div id="qf-ob-modal" class="qf-popup-modal" role="dialog" aria-modal="true" aria-labelledby="qf-ob-title">
      <div class="qf-popup-box">
        <div class="qf-popup-title" id="qf-ob-title">-</div>
        <div class="qf-popup-scroll qf-ob-step" id="qf-ob-body">-</div>
        <div class="qf-ob-dots"><i></i><i></i><i></i></div>
        <div class="qf-popup-actions" style="display:flex;gap:8px">
          <button class="qf-popup-close" id="qf-ob-back" onclick="qfObGo(-1)" style="flex:1">-</button>
          <button class="qf-popup-close" id="qf-ob-next" onclick="qfObGo(1)" style="flex:1;background:#22C55E;color:#000">-</button>
        </div>
      </div>
    </div>

    <div id="qf-calc-modal" class="qf-popup-modal" role="dialog" aria-modal="true">
      <div class="qf-popup-box">
        <div class="qf-popup-title" id="qf-calc-title">KALKULATOR POSISI</div>
        <div class="qf-form">
          <label><span data-en="Capital (USDT)">Modal (USDT)</span><input id="qc-cap" type="number" min="1" value="100"></label>
          <label><span data-en="Risk per trade (%)">Risiko / trade (%)</span><input id="qc-risk" type="number" min="0.1" step="0.1" value="1"></label>
          <label>Leverage (x)<input id="qc-lev" type="number" min="1" max="125" value="3"></label>
        </div>
        <div class="qf-out" id="qc-out"></div>
        <div class="qf-warn" id="qc-warn"></div>
        <div class="qf-popup-actions"><button class="qf-popup-close" onclick="qfCloseModal('qf-calc-modal')" data-en="CLOSE">TUTUP</button></div>
      </div>
    </div>

    <div id="qf-hist-modal" class="qf-popup-modal" role="dialog" aria-modal="true">
      <div class="qf-popup-box">
        <div class="qf-popup-title" data-en="MY SIGNAL HISTORY \u00b7 30 DAYS">RIWAYAT SINYAL \u00b7 30 HARI</div>
        <div class="qf-popup-scroll" id="qf-hist-body" style="white-space:normal">\u2026</div>
        <div class="qf-popup-actions"><button class="qf-popup-close" onclick="qfCloseModal('qf-hist-modal')" data-en="CLOSE">TUTUP</button></div>
      </div>
    </div>

    <div id="qf-me-modal" class="qf-popup-modal" role="dialog" aria-modal="true">
      <div class="qf-popup-box">
        <div class="qf-popup-title" data-en="MY ACCOUNT">AKUN SAYA</div>
        <div class="qf-popup-scroll" id="qf-me-body" style="white-space:normal">\u2026</div>
        <div class="qf-popup-actions"><button class="qf-popup-close" onclick="qfCloseModal('qf-me-modal')" data-en="CLOSE">TUTUP</button></div>
      </div>
    </div>
    <div id="qf-ref-modal" class="qf-popup-modal" role="dialog" aria-modal="true">
      <div class="qf-popup-box">
        <div class="qf-popup-title">REFERRAL</div>
        <div class="qf-popup-scroll" id="qf-ref-body" style="white-space:normal">\u2026</div>
        <div class="qf-popup-actions"><button class="qf-popup-close" onclick="qfCloseModal('qf-ref-modal')" data-en="CLOSE">TUTUP</button></div>
      </div>
    </div>

    <div id="qf-faq-modal" class="qf-popup-modal" role="dialog" aria-modal="true">
      <div class="qf-popup-box">
        <div class="qf-popup-title">FAQ</div>
        <div class="qf-popup-scroll" id="qf-faq-text">-</div>
        <div class="qf-popup-actions">
          <button class="qf-popup-close" onclick="closeFAQ()" data-en="CLOSE">TUTUP</button>
        </div>
      </div>
    </div>

    <div id="qf-legal-modal" class="qf-legal-modal" role="dialog" aria-modal="true" aria-labelledby="qf-legal-title">
      <div class="qf-legal-box">
        <div id="qf-legal-title" class="qf-legal-title" data-en="LEGAL TERMS & RISK DISCLOSURE">KETENTUAN HUKUM & RISIKO</div>
        <div class="qf-legal-meta" id="qf-legal-meta"><span data-en="Effective date:">Berlaku sejak:</span> <span id="qf-legal-date">-</span></div>

        <div id="qf-legal-scroll" class="qf-legal-scroll">
          <strong>KETENTUAN HUKUM, PENGUNGKAPAN RISIKO & SYARAT PENGGUNAAN (INDONESIA)</strong><br>
          <span style="color:rgba(232,232,232,0.55)">QUANTUM FORGE\u2122 \u2022 Elite Market Intelligence Terminal</span><br><br>

          <strong>1) INFORMASI & EDUKASI (BUKAN NASIHAT KEUANGAN)</strong><br>
          QUANTUM FORGE\u2122 adalah perangkat lunak analitik berbasis data pasar. Seluruh output (zona entry, TP, SL, skor risiko, \u201csignal\u201d, narasi, maupun simulasi) disediakan untuk tujuan informasi & edukasi dan bukan merupakan rekomendasi, ajakan, atau nasihat investasi/keuangan dalam bentuk apa pun.<br><br>

          <strong>2) BUKAN PIHAK BERIZIN / BUKAN PERANTARA TRANSAKSI</strong><br>
          QUANTUM FORGE\u2122 bukan penasihat keuangan, broker/pialang, manajer investasi, pengelola dana, maupun pihak yang mengeksekusi transaksi atas nama pengguna. QUANTUM FORGE\u2122 tidak menerima instruksi transaksi dan tidak mengelola dana pengguna.<br><br>

          <strong>3) KEPUTUSAN & EKSEKUSI 100% TANGGUNG JAWAB PENGGUNA</strong><br>
          Seluruh keputusan, leverage, ukuran posisi, timing entry/exit, dan eksekusi transaksi adalah tanggung jawab penuh pengguna. Pengguna wajib melakukan DYOR dan memastikan kesesuaian strategi dengan profil risikonya.<br><br>

          <strong>4) RISIKO TINGGI & POTENSI KEHILANGAN TOTAL</strong><br>
          Perdagangan aset kripto sangat volatil dan berisiko tinggi. Penggunaan leverage dapat memperbesar kerugian hingga <u>kehilangan seluruh modal</u>. Dengan menggunakan terminal ini, pengguna menyatakan memahami dan menerima seluruh risiko tersebut.<br><br>

          <strong>5) TANPA JAMINAN AKURASI / PROFIT / WINRATE</strong><br>
          Tidak ada jaminan atas akurasi, profitabilitas, winrate, ataupun hasil masa depan. Output dihasilkan dari data historis, indikator, dan model matematis yang dapat berubah mengikuti kondisi pasar.<br><br>

          <strong>6) DATA PIHAK KETIGA & KETERBATASAN SISTEM</strong><br>
          Data pasar berasal dari pihak ketiga dan dapat mengalami delay, gangguan, perubahan format, mismatch antar-exchange, atau ketidakakuratan di luar kendali kami. Layanan dapat berubah/berhenti sewaktu-waktu tanpa pemberitahuan (maintenance, force majeure, perubahan API, dan sejenisnya).<br><br>

          <strong>7) TIDAK ADA GARANSI LAYANAN (AS-IS / AS-AVAILABLE)</strong><br>
          Layanan disediakan \u201csebagaimana adanya\u201d dan \u201csebagaimana tersedia\u201d. Kami tidak menjamin layanan akan selalu tersedia tanpa gangguan, bebas bug, bebas error, atau selalu menampilkan data pasar setiap waktu.<br><br>

          <strong>8) PEMBATASAN TANGGUNG JAWAB</strong><br>
          Sejauh diizinkan oleh hukum yang berlaku, kami tidak bertanggung jawab atas kerugian langsung/tidak langsung, kehilangan profit, kehilangan data, slippage, likuidasi, gangguan exchange, maupun dampak keputusan trading pengguna. Jika dalam keadaan apa pun timbul tanggung jawab, tanggung jawab kami dibatasi maksimal sebesar nilai yang pengguna bayarkan untuk layanan ini dalam 30 (tiga puluh) hari terakhir (atau Rp 0 jika layanan digunakan gratis).<br><br>

          <strong>9) KEPATUHAN HUKUM & KELAYAKAN PENGGUNA</strong><br>
          Pengguna bertanggung jawab mematuhi seluruh ketentuan hukum/regulasi yang berlaku pada wilayahnya. Layanan ini hanya untuk pengguna berusia minimal 18 tahun dan/atau memenuhi syarat hukum di wilayahnya.<br><br>

          <strong>10) LISENSI PENGGUNAAN, NON-TRANSFERABLE, & LARANGAN PENYALAHGUNAAN</strong><br>
          Akses/Key bersifat pribadi, non-transferable, dan hanya untuk penggunaan pengguna sendiri. Dilarang menjual kembali, membagikan, melakukan scraping, reverse engineering, mengganggu sistem, atau menggunakan layanan untuk aktivitas ilegal/penipuan.<br><br>

          <strong>11) GANTI RUGI (INDEMNITY)</strong><br>
          Pengguna setuju untuk membebaskan dan mengganti rugi kami dari setiap klaim, kerugian, dan biaya (termasuk biaya hukum yang wajar) yang timbul akibat: (a) penggunaan layanan oleh pengguna, (b) pelanggaran ketentuan ini, atau (c) pelanggaran hukum/regulasi oleh pengguna.<br><br>

          <strong>12) HUKUM YANG BERLAKU & PENYELESAIAN SENGKETA (INDONESIA)</strong><br>
          Ketentuan ini diatur oleh hukum Republik Indonesia. Sengketa akan diselesaikan terlebih dahulu melalui musyawarah selama 30 hari. Jika tidak tercapai, pengguna menyetujui yurisdiksi eksklusif Pengadilan Negeri Jakarta Selatan.<br><br>

          <div id="qf-legal-sentinel" style="height:1px"></div>
        </div>

        <div class="qf-legal-footer">
          <div id="qf-legal-hint" class="qf-legal-hint">Scroll sampai bawah untuk lanjut</div>
          <button id="qf-legal-proceed" class="qf-legal-btn" disabled data-en="I UNDERSTAND & PROCEED">SAYA MENGERTI & LANJUT</button>
          <div class="qf-legal-brandline">QUANTUM FORGE\u2122 \u2022 Elite Market Intelligence Terminal</div>
        </div>
      </div>
    </div>

    <div id="loader">
      <canvas id="matrix-canvas"></canvas>
      <div id="loader-content">
        <div class="ql-core">
          <div class="pct-text" id="pct">0<small>%</small></div>
          <div class="loading-label" id="load-text">QUANTUM SCAN</div>
        </div>
        <div class="ql-steps" id="scan-box"></div>
        <div class="ql-sum" id="ql-sum"></div>
        <div class="ql-foot" data-en="Live data \u00b7 Bybit USDT Perpetual \u00b7 1H structure">Data live \u00b7 Bybit USDT Perpetual \u00b7 struktur 1H</div>
      </div>
    </div>

    <canvas id="qf-bg"></canvas>
    <div id="app-view" class="container">
      <div class="header-brand">
        <div class="brand-wrap"><img src="/brand.png" alt="" class="brand-img" width="44" height="44">
          <div>
            <div class="brand-logo">QUANTUM FORGE\u2122</div>
            <div class="brand-sub">Elite Market Intelligence Terminal</div>
          </div>
        </div>
        <!-- \u2705 THIS ONE = LIVE CLOCK ticking -->
        <div style="font-size:10px;color:var(--gold)" id="top-clock">LIVE CLOCK --.--.---- --:-- -- GMT +7</div>
      </div>

      <div class="vip-panel">
        <div>
          <div style="font-size:8px;color:var(--text-dim)" data-en="ACTIVE LICENSE">LISENSI AKTIF</div>
          <div id="disp-key">KEY: -</div>
          <div id="expiry-timer" style="color:var(--emerald);font-size:9px">00H : 00M : 00S</div>
        </div>

        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:flex-end">
          <a href="${CONFIG.EXTEND_URL}" class="renew-btn" target="_blank" data-en="RENEW">PERPANJANG</a>
          <button class="mini-btn gold" onclick="openPricing()" data-en="PRICING">HARGA</button>
          <button class="mini-btn em" onclick="openFAQ()">FAQ</button>
          <button class="mini-btn gold" onclick="qfOpenHistory()" data-en="HISTORY">RIWAYAT</button>
          <button class="mini-btn em" onclick="qfOpenRef()">REFERRAL</button>
          <button class="mini-btn gold" onclick="qfOpenMe()" data-en="ACCOUNT">AKUN</button>
          <button class="mini-btn em" onclick="qfOnboard(true)" data-en="GUIDE">PANDUAN</button>
          <button class="mini-btn qf-lang-btn" onclick="qfSetLang()" title="Bahasa / Language">ID \u00b7 EN</button>
          <button class="mini-btn qf-fs-btn" onclick="qfFull()" title="Layar penuh / Fullscreen" data-en="\u26f6 FULLSCREEN">\u26f6 LAYAR PENUH</button>
          <button class="mini-btn" onclick="logout()" data-en="LOG OUT">KELUAR</button>
        </div>
      </div>

      <div class="qf-tabs"><button class="qf-tab on" data-tab="sig" onclick="qfTab('sig')" data-en="SIGNALS">SINYAL</button><button class="qf-tab" data-tab="fv" onclick="qfTab('fv')">\u25ce FORGE VISION<i>BETA</i></button><button class="qf-tab" data-tab="news" onclick="qfTab('news')" data-en="\u26a1 NEWS">\u26a1 BERITA</button></div>
      <div id="tab-sig">
      <div class="qf-mkt" id="qf-mkt"></div>
      <div class="qd" id="qf-dash" style="display:none"></div>
      <button id="btn-scan" class="btn-scan" onclick="showDisclaimerEverytime()"><i class="cdbar" id="qf-cdbar"></i><span class="lbl" id="qf-btn-lbl" data-en="START QUANTUM SCAN">MULAI QUANTUM SCAN</span></button>
      <div class="risk-note" id="risk-note">Catatan risiko: profit boleh diamankan kapan pun sesuai rencana\u2014tidak wajib menunggu target. Selalu pasang stop-loss.</div>
      <div class="qf-empty" id="qf-empty">
        <div class="qf-radar"><i style="left:30%;top:28%"></i><i style="left:68%;top:52%;animation-delay:1.1s"></i><i style="left:40%;top:72%;animation-delay:2.2s"></i></div>
        <h4 id="qf-empty-h" data-en="READY TO SCAN">SIAP SCAN</h4>
        <p id="qf-empty-p" data-en="Press START QUANTUM SCAN to scan the live Bybit market.">Tekan MULAI QUANTUM SCAN untuk memindai pasar Bybit secara live.</p>
      </div>
      <div id="list" style="display:none"></div>
      </div>
      <div id="tab-news" style="display:none">
        <div class="qn-head"><span class="qn-live"><i></i>LIVE</span><span id="qn-at" class="qn-at"></span><a class="qn-open" href="https://news.quantumforge.app" target="_blank" rel="noopener" data-en="OPEN FULL PAGE \u2197">BUKA HALAMAN PENUH \u2197</a></div>
        <div id="qn-macro" class="qn-macro"></div>
        <div id="qn-chips" class="qn-chips"></div>
        <div id="qn-list" class="qn-list"></div>
      </div>
      <div id="tab-fv" style="display:none">
        <div class="fvd-coins" id="fvd-coins"></div>
        <div class="fvd">
          <div class="fvd-bar"><b style="background:#ff5f57"></b><b style="background:#febc2e"></b><b style="background:#28c840"></b><span id="fvd-title">DESK \u00b7 BTC 1H</span><em id="fvd-utc">--:--:-- UTC</em></div>
          <div class="fvd-main">
            <canvas id="fvd-c"></canvas><div class="fvd-3d" id="fvd-3d"></div><div class="fvd-zoom"><button onclick="fvZoom(0.72)" title="Zoom in">+</button><button onclick="fvZoom(1.4)" title="Zoom out">\u2212</button><button onclick="fvZoom(0)" title="Reset">\u27f2</button></div>
            <div class="fvd-hud"><small id="fvd-win">BTC 1H \u00b7 --:-- - --:--</small><div class="fvd-t" id="fvd-t">T-00:00</div><div class="fvd-st" id="fvd-st" data-en="READING 1H CANDLES">MEMBACA CANDLE 1H</div></div>
            <div class="fvd-box" id="fvd-box"></div>
            <div class="fvd-load" id="fvd-load"><div id="fvd-lt" data-en="FORGING FUTURES\u2026">MENEMPA MASA DEPAN\u2026</div><div class="pb"><i id="fvd-pb"></i></div><div id="fvd-ls" style="font:600 9.5px Inter,sans-serif;letter-spacing:.3px;color:#9aa4b2"></div></div>
          </div>
          <div class="fvd-strip" id="fvd-strip" data-en="forge \u203a waiting">forge \u203a menunggu</div>
          <div class="fvd-panels">
            <div class="fvd-p"><h5>01 HEAT MAP <i id="fvd-h1">48h \u00b7 Bybit</i></h5><canvas id="fvd-heat"></canvas></div>
            <div class="fvd-p"><h5 data-en="02 FLOW, +buy/-sell <i>7d \u00b7 hourly</i>">02 ARUS, +beli/-jual <i>7 hari \u00b7 per jam</i></h5><canvas id="fvd-flow"></canvas></div>
            <div class="fvd-p fvd-log" id="fvd-log"></div>
          </div>
          <div class="fvd-foot"><span id="fvd-pair">BTC/USDT \u00b7 1h \u00b7 Bybit</span><span>FORGE VISION \u00b7 BETA</span></div>
        </div>
        <div class="fvd-sum" id="fvd-sum"></div>
        <div class="fvd-note" id="fvd-note"></div>
      </div>
    </div>

    <script>
      // \u2705 AUTO LANGUAGE (default ID; if not startsWith 'id' => EN)
      const __QF_LANG = (function(){ let p = ""; try { p = localStorage.getItem("QF_LANG_PREF") || ""; } catch(_) {} if (p === "ID" || p === "EN") return p; return ((navigator.language || "id").toLowerCase().startsWith("id")) ? "ID" : "EN"; })();   // 1.9.6 UX: remembered language
      window.qfFull = function(){
        var d = document, el = d.documentElement;
        var on = d.fullscreenElement || d.webkitFullscreenElement;
        try {
          if (on) { (d.exitFullscreen || d.webkitExitFullscreen).call(d); }
          else if (el.requestFullscreen || el.webkitRequestFullscreen) { (el.requestFullscreen || el.webkitRequestFullscreen).call(el); }
          else { var m = (__QF_LANG === "EN" ? "Fullscreen not supported here (iPhone: Share \u2192 Add to Home Screen)" : "Layar penuh tidak didukung di sini (iPhone: Bagikan \u2192 Tambah ke Layar Utama)"); if (typeof qfToast === "function") qfToast(m); else alert(m); }
        } catch(_) {}
      };
      ["fullscreenchange","webkitfullscreenchange"].forEach(function(ev){ document.addEventListener(ev, function(){ document.documentElement.classList.toggle("qf-fs-on", !!(document.fullscreenElement || document.webkitFullscreenElement)); }); });
      window.qfSetLang = function(){ try { localStorage.setItem("QF_LANG_PREF", __QF_LANG === "EN" ? "ID" : "EN"); } catch(_) {} location.reload(); };
      const qfL = (id, en) => __QF_LANG === "EN" ? en : id;   // 1.9.6 i18n: pick the Indonesian or English text
      const QF_SCAN_LBL = qfL("MULAI QUANTUM SCAN", "START QUANTUM SCAN");
      (function qfApplyLang(){   // static HTML is written in Indonesian; elements with data-en / data-en-ph switch to English
        document.documentElement.lang = __QF_LANG === "EN" ? "en" : "id";
        if (__QF_LANG === "EN") {
          document.querySelectorAll("[data-en]").forEach(function(el){ el.innerHTML = el.getAttribute("data-en"); });
          document.querySelectorAll("[data-en-ph]").forEach(function(el){ el.placeholder = el.getAttribute("data-en-ph"); });
        }
        document.querySelectorAll(".qf-lang-btn").forEach(function(el){
          el.innerHTML = '<b class="' + (__QF_LANG === "ID" ? "on" : "") + '">ID</b> \u00b7 <b class="' + (__QF_LANG === "EN" ? "on" : "") + '">EN</b>';
          el.title = __QF_LANG === "EN" ? "Ganti ke Bahasa Indonesia" : "Switch to English";
        });
      })();

      const QF_RISK_NOTE_ID = "Catatan risiko: sinyal bisa LONG atau SHORT\u2014perhatikan label di tiap kartu. Profit boleh diamankan kapan pun sesuai rencana\u2014tidak wajib menunggu target (TP1 paling sering tercapai). Stop-loss \u00b15% dari rata-rata entry, gunakan leverage rendah (\u22645x). Selalu pasang stop-loss.";
      const QF_RISK_NOTE_EN = "Risk note: signals can be LONG or SHORT\u2014check the label on each card. You may secure profits anytime according to your plan\u2014no need to wait for targets (TP1 is hit most often). The stop-loss is about 5% from the average entry, so use low leverage (\u22645x). Always set a stop-loss.";
      const QF_RISK_NOTE = (__QF_LANG === "EN") ? QF_RISK_NOTE_EN : QF_RISK_NOTE_ID;
      const QF_CARD_TIP = (__QF_LANG === "EN") ? "Grade = measured on a 1-year backtest (last 3 months unseen when the weights were set). TP1 win rate = TP1 hits \u00f7 (TP1 + stop-loss); trades still open and setups that never filled are not counted: A 95%, B 83%, C 68% \u00b7 grade A fills less often (~35%) \u00b7 after TP1 close all, or at least 50% + SL to entry \u00b7 past results, not a guarantee \u00b7 leverage \u2264 5x" : "Grade = hasil ukur backtest 1 tahun (3 bulan terakhir tidak dilihat saat bobot dibuat). Win rate TP1 = kena TP1 \u00f7 (TP1 + stop-loss); yang masih jalan dan yang tidak ter-entry tidak dihitung: A 95%, B 83%, C 68% \u00b7 grade A lebih jarang ter-entry (\u00b135%) \u00b7 setelah TP1 tutup semua, atau minimal 50% + SL ke entry \u00b7 hasil masa lalu, bukan jaminan \u00b7 leverage \u2264 5x";

      const QF_PRICING_TEXT_ID =
\`QUANTUM FORGE\u2122 \u2014 AKSES & HARGA

Market Intelligence Terminal
Private \u2022 Non-Broadcast \u2022 Risk-Aware

PILIHAN AKSES

1) DAILY ACCESS
\u2022 Rp 69.000 / $5 per hari
\u2022 Scan interval: 10 menit
Catatan: cocok buat coba singkat sebelum ambil akses penuh.

2) VIP ACCESS
\u2022 Rp 999.000 / $69 per 30 days
\u2022 Private access + prioritas interval scan
\u2022 Scan interval: 3 menit
Catatan: scan lebih rapat untuk pengalaman pemantauan yang lebih nyaman.

DELAY / SCAN INTERVAL NOTE
Interval scan beda di tiap akses untuk menjaga:
\u2022 stabilitas sistem
\u2022 pembagian resource yang adil
\u2022 kualitas data yang konsisten

Scan lebih cepat bukan berarti jaminan profit.
Semua output bersifat skenario dan probabilitas.

PENTING
Quantum Forge\u2122 bukan ajakan, bukan nasihat keuangan.
Keputusan entry/exit dan manajemen risiko sepenuhnya tanggung jawab pengguna.

Akses terbatas. Tidak broadcast. Tidak ada janji performa.\`;

      const QF_PRICING_TEXT_EN =
\`QUANTUM FORGE\u2122 \u2014 ACCESS & PRICING

Market Intelligence Terminal
Private \u2022 Non-Broadcast \u2022 Risk-Aware

ACCESS OPTIONS

1) DAILY ACCESS
\u2022 IDR 69,000 / $5 per day
\u2022 Scan interval: 10 minutes
Note: good for a quick trial before full access.

2) VIP ACCESS
\u2022 IDR 999,000 / $69 per 30 days
\u2022 Private access + priority scan interval
\u2022 Scan interval: 3 minutes
Note: tighter scans for a more comfortable monitoring experience.

DELAY / SCAN INTERVAL NOTE
Different scan intervals help maintain:
\u2022 system stability
\u2022 fair resource allocation
\u2022 consistent data quality

Faster scans do not mean guaranteed profit.
All outputs are scenarios and probabilities.

IMPORTANT
Quantum Forge\u2122 is not a solicitation and not financial advice.
Entry/exit decisions and risk management are fully the user's responsibility.

Limited access. Non-broadcast. No performance promises.\`;

      const QF_PRICING_TEXT = (__QF_LANG === "EN") ? QF_PRICING_TEXT_EN : QF_PRICING_TEXT_ID;

      const QF_FAQ_TEXT_ID =
\`FAQ \u2014 Quantum Forge\u2122\ufe0f

1. Apa itu Quantum Forge?
Quantum Forge adalah Market Intelligence Engine yang menyediakan analisis struktur market berbasis data untuk tujuan referensi pengambilan keputusan trading.

2. Apakah Quantum Forge memberikan rekomendasi beli atau jual?
Tidak. Quantum Forge tidak memberikan instruksi beli/jual, tidak bersifat ajakan, dan tidak mengarahkan tindakan trading tertentu.

3. Dasar perhitungan hasil scan Quantum Forge apa?
Hasil scan dihitung menggunakan pendekatan multi-indicator confluence untuk mengidentifikasi kondisi struktur market yang memenuhi kriteria internal sistem. Metodologi bersifat proprietary.

4. Mengapa hanya ditampilkan 6 coin?
Sistem hanya menampilkan Top 6 coin yang memenuhi kriteria pada saat proses scan. Apabila tidak ada kondisi yang sesuai, sistem dapat menahan atau tidak menampilkan hasil.

5. Apakah Quantum Forge menjamin profit atau hasil tertentu?
Tidak. Quantum Forge tidak menjamin profit, tidak menjanjikan hasil, dan tidak memberikan kepastian atas performa trading apa pun.

6. Siapa yang bertanggung jawab atas keputusan trading?
Seluruh keputusan trading, termasuk entry di luar skenario yang ditampilkan, sepenuhnya menjadi tanggung jawab user.

7. Apakah Quantum Forge merupakan layanan edukasi atau manajemen dana?
Tidak. Quantum Forge adalah tools analisis murni dan tidak termasuk layanan edukasi, manajemen dana, penasihat investasi, atau eksekusi transaksi.\`;

      const QF_FAQ_TEXT_EN =
\`FAQ \u2014 Quantum Forge\u2122\ufe0f

1) What is Quantum Forge?
Quantum Forge is a Market Intelligence Engine that provides data-driven market structure analysis for decision-support reference.

2) Does Quantum Forge give buy/sell recommendations?
No. Quantum Forge does not issue buy/sell instructions, is not a solicitation, and does not direct specific trading actions.

3) What is the calculation basis of Quantum Forge scan results?
Scan results are derived using a multi-indicator confluence approach to detect market structure conditions that meet internal system criteria. The methodology is proprietary.

4) Why does it only show 6 coins?
The system only displays the Top 6 coins that meet the criteria at the time of the scan cycle. If no conditions qualify, the system may withhold or show no results.

5) Does Quantum Forge guarantee profit or any specific outcome?
No. Quantum Forge does not guarantee profit, does not promise results, and provides no assurance of trading performance.

6) Who is responsible for trading decisions?
All trading decisions\u2014including entries outside the displayed scenarios\u2014remain fully the user\u2019s responsibility.

7) Is Quantum Forge an education service or fund management?
No. Quantum Forge is a pure analysis tool and is not an education service, fund management, investment advisory, or trade execution service.\`;

      const __QF_LEGAL_SCROLL = document.getElementById("qf-legal-scroll");
      const QF_LEGAL_HTML_ID = (__QF_LEGAL_SCROLL ? __QF_LEGAL_SCROLL.innerHTML : "");

      const QF_LEGAL_HTML_EN =
\`<strong>LEGAL TERMS, RISK DISCLOSURE & TERMS OF USE (INDONESIA)</strong><br>
<span style="color:rgba(232,232,232,0.55)">QUANTUM FORGE\u2122 \u2022 Elite Market Intelligence Terminal</span><br><br>

<strong>1) INFORMATION ONLY (NOT FINANCIAL ADVICE)</strong><br>
QUANTUM FORGE\u2122 is a market-data analytics software. All outputs (entry zones, take-profit levels, stop-loss/invalidation, risk score, \u201csignals\u201d, narratives, or simulations) are provided for informational and educational purposes only and do not constitute investment, financial, or trading advice, recommendations, or solicitation of any kind.<br><br>

<strong>2) NOT A LICENSED PARTY / NOT A TRANSACTION INTERMEDIARY</strong><br>
QUANTUM FORGE\u2122 is not a financial advisor, broker/dealer, investment manager, fund manager, or any party that executes trades on behalf of users. QUANTUM FORGE\u2122 does not accept trade instructions and does not manage user funds.<br><br>

<strong>3) ALL DECISIONS & EXECUTION ARE 100% THE USER\u2019S RESPONSIBILITY</strong><br>
All decisions regarding leverage, position sizing, timing of entry/exit, and trade execution are solely the user\u2019s responsibility. Users must perform their own due diligence (DYOR) and ensure any strategy fits their risk profile.<br><br>

<strong>4) HIGH RISK & POTENTIAL TOTAL LOSS</strong><br>
Crypto asset trading is highly volatile and high-risk. The use of leverage may amplify losses up to <u>a total loss of capital</u>. By using this terminal, the user acknowledges and accepts these risks.<br><br>

<strong>5) NO GUARANTEE OF ACCURACY / PROFIT / WIN RATE</strong><br>
There is no guarantee of accuracy, profitability, win rate, or future results. Outputs are derived from historical data, indicators, and mathematical models that may behave differently under changing market conditions.<br><br>

<strong>6) THIRD-PARTY DATA & SYSTEM LIMITATIONS</strong><br>
Market data is sourced from third parties and may be delayed, disrupted, reformatted, mismatched across exchanges, or inaccurate beyond our control. The service may change or be unavailable at any time without notice (maintenance, force majeure, API changes, and similar events).<br><br>

<strong>7) NO SERVICE WARRANTY (AS-IS / AS-AVAILABLE)</strong><br>
The service is provided \u201cas is\u201d and \u201cas available\u201d. We do not warrant uninterrupted availability, absence of bugs, errors, or that market data will always be displayed at all times.<br><br>

<strong>8) LIMITATION OF LIABILITY</strong><br>
To the fullest extent permitted by applicable law, we are not liable for direct/indirect losses, lost profits, lost data, slippage, liquidations, exchange disruptions, or any consequences of the user\u2019s trading decisions. If any liability arises, it is limited to the amount paid by the user for the service in the last 30 (thirty) days (or Rp 0 if the service was used for free).<br><br>

<strong>9) LEGAL COMPLIANCE & USER ELIGIBILITY</strong><br>
Users are responsible for complying with all laws/regulations applicable in their jurisdiction. This service is intended for users aged 18+ and/or those who otherwise meet the legal requirements in their jurisdiction.<br><br>

<strong>10) LICENSE, NON-TRANSFERABLE ACCESS, & PROHIBITED MISUSE</strong><br>
Access/keys are personal, non-transferable, and for the user\u2019s own use only. Reselling, sharing, scraping, reverse engineering, system disruption, or use for illegal/fraudulent activities is prohibited.<br><br>

<strong>11) INDEMNITY</strong><br>
Users agree to indemnify and hold us harmless from any claims, losses, and expenses (including reasonable legal fees) arising from: (a) the user\u2019s use of the service, (b) violation of these terms, or (c) violation of laws/regulations by the user.<br><br>

<strong>12) GOVERNING LAW & DISPUTE RESOLUTION (INDONESIA)</strong><br>
These terms are governed by the laws of the Republic of Indonesia. Disputes will first be resolved amicably for 30 days. If unresolved, the user agrees to the exclusive jurisdiction of the South Jakarta District Court (Pengadilan Negeri Jakarta Selatan).<br><br>

<div id="qf-legal-sentinel" style="height:1px"></div>\`;

      // \u2705 Auto-language for LEGAL modal content
      if (__QF_LEGAL_SCROLL && __QF_LANG === "EN") {
        __QF_LEGAL_SCROLL.innerHTML = QF_LEGAL_HTML_EN;
      }


      const QF_FAQ_TEXT = (__QF_LANG === "EN") ? QF_FAQ_TEXT_EN : QF_FAQ_TEXT_ID;

      function lockBody(lock){
        const b = document.body;
        if(lock){
          if(!b.dataset.prevOverflow) b.dataset.prevOverflow = b.style.overflow || "";
          b.style.overflow = "hidden";
        } else {
          b.style.overflow = b.dataset.prevOverflow || "";
          delete b.dataset.prevOverflow;
        }
      }

      /* \u2705 TOAST (replaces alert()) */
      let __qfToastT = null;
      /* 1.9.6 UX: server codes -> plain words (ID/EN) */
      function qfMsg(code){
        const c = String(code == null ? "" : code), EN = __QF_LANG === "EN";
        const M = {
          INVALID_KEY: ["Key tidak dikenali. Cek lagi huruf dan angkanya.", "Key not recognised. Check the letters and numbers."],
          KEY_EXPIRED: ["Masa aktif key sudah habis. Tekan PERPANJANG atau BELI AKSES untuk memperpanjang.", "This key has expired. Tap RENEW or BUY ACCESS to extend it."],
          KEY_SUSPENDED: ["Key ini sedang dinonaktifkan. Hubungi admin lewat WhatsApp.", "This key is suspended. Contact the admin on WhatsApp."],
          DEVICE_MISMATCH_LOCKED: ["Key ini sudah dipakai di perangkat lain. Hubungi admin untuk pindah perangkat.", "This key is already used on another device. Contact the admin to move it."],
          TOO_MANY_ATTEMPTS_15M: ["Terlalu banyak percobaan. Coba lagi 15 menit lagi.", "Too many attempts. Try again in 15 minutes."],
          MISSING_CREDENTIALS: ["Masukkan key dulu.", "Enter your key first."], "ENTER KEY": ["Masukkan key dulu.", "Enter your key first."],
          KEY_CORRUPT: ["Data key bermasalah. Hubungi admin.", "Key data is damaged. Contact the admin."],
          MARKET_DATA_UNAVAILABLE: ["Data pasar Bybit sedang lambat. Coba scan lagi sebentar lagi.", "Bybit market data is slow. Try the scan again shortly."],
          INSUFFICIENT_MARKETS: ["Data pasar Bybit sedang lambat. Coba scan lagi sebentar lagi.", "Bybit market data is slow. Try the scan again shortly."],
          MARKET_DATA_STALE: ["Data pasar Bybit sedang lambat. Coba scan lagi sebentar lagi.", "Bybit market data is slow. Try the scan again shortly."],
          NETWORK_ERROR: ["Koneksi terputus. Cek internet lalu coba lagi.", "Connection lost. Check your internet and try again."],
          SCAN_FAILED: ["Scan gagal. Coba lagi sebentar lagi.", "Scan failed. Please try again shortly."],
          SESSION_INVALID: ["Sesi berakhir. Silakan masuk lagi.", "Your session ended. Please sign in again."],
          ACCESS_DENIED: ["Akses ditolak.", "Access denied."],
          INTERNAL_ERROR: ["Server sedang bermasalah. Coba lagi sebentar lagi.", "Server problem. Please try again shortly."],
          VISION_OFFLINE: ["Forge Vision sedang offline. Coba lagi nanti.", "Forge Vision is offline. Try again later."],
          INVALID_EMAIL: ["Format email tidak valid.", "That email address is not valid."],
          WRONG_EMAIL_OR_PASSWORD: ["Email atau password salah.", "Wrong email or password."],
          EMAIL_ALREADY_REGISTERED: ["Email sudah terdaftar, silakan masuk.", "This email is already registered. Please sign in."],
          KEY_ALREADY_LINKED: ["Key ini sudah terhubung ke email lain.", "This key is already linked to another email."],
          PASSWORD_MIN_8: ["Password minimal 8 karakter.", "Password must be at least 8 characters."],
          FILL_ALL: ["Lengkapi semua kolom dulu.", "Please fill in every field."],
          COPY_FAILED: ["Gagal menyalin. Tekan lama teksnya untuk menyalin manual.", "Copy failed. Long-press the text to copy it manually."],
          INVALID_RESPONSE: ["Jawaban server tidak terbaca. Coba lagi.", "Could not read the server reply. Try again."],
          ERROR: ["Terjadi kesalahan. Coba lagi.", "Something went wrong. Try again."]
        };
        return M[c] ? M[c][EN ? 1 : 0] : c;
      }
      function qfCooldownMsg(sec){
        const s = Math.max(0, Math.ceil(+sec || 0)), t = Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
        return __QF_LANG === "EN" ? "Next scan available in " + t + " \u2014 the countdown is on the scan button." : "Scan berikutnya bisa dalam " + t + " \u2014 hitung mundurnya ada di tombol scan.";
      }
      function qfClearSession(){ ["FORGE_KEY", "QF_LAST_SCAN", "QF_LAST_DATA"].forEach(function(k){ try { localStorage.removeItem(k); } catch(_) {} }); }
      function qfToast(msg){
        const el = document.getElementById("qf-toast");
        if(!el) return;
        const m = qfMsg(msg == null ? "" : String(msg));
        el.textContent = m;
        el.style.display = "block";
        el.style.opacity = "1";
        if(__qfToastT) clearTimeout(__qfToastT);
        __qfToastT = setTimeout(()=>{
          try{
            el.style.opacity = "0";
            setTimeout(()=>{ el.style.display="none"; el.style.opacity="1"; }, 220);
          }catch(_){}
        }, 2300);
      }

      // \u2705 HARD DISABLE native alert dialog in USER UI
      window.alert = function(m){ qfToast(m); };

      /* ===== 1.9.6 UX: 3-step guide "how to read a signal card" (once after the first scan, and via PANDUAN / GUIDE) ===== */
      const QF_OB = (__QF_LANG === "EN") ? [
        ["1/3 \u00b7 Direction & grade", "<ul><li><b>LONG</b> = buy when price dips into the entry zone; it profits if price goes up.</li><li><b>SHORT</b> = sell when price rallies into the entry zone; it profits if price goes down.</li><li><b>A / B / C</b> = grade: how often this kind of setup reached TP1 once filled in our backtest. A is highest but fills less often. Not a guarantee.</li></ul>"],
        ["2/3 \u00b7 Entries & targets", "<ul><li><b>ENTRY 1\u20133</b> = place 3 equal limit orders. Not every order fills; if price never reaches Entry 1, skip the signal.</li><li><b>\u2605 TAKEPROFIT 1</b> = the main target. After TP1: close all, or at least 50% and move your stop-loss to the entry price.</li><li><b>TP2 / TP3</b> = optional, for what is left.</li></ul>"],
        ["3/3 \u00b7 Stop-loss & tools", "<ul><li><b>STOPLOSS</b> is required (about 5% from the average entry). Keep leverage at 5x or lower.</li><li>The <b>LIVE bar</b> shows where price is between SL and TP3.</li><li><b>COPY PLAN</b> copies every level; <b>tap any price</b> to copy just that one.</li><li>Your past signals and their results are in <b>HISTORY</b>.</li></ul>"]
      ] : [
        ["1/3 \u00b7 Arah & grade", "<ul><li><b>LONG</b> = beli saat harga turun ke zona entry; untung kalau harga naik.</li><li><b>SHORT</b> = jual saat harga naik ke zona entry; untung kalau harga turun.</li><li><b>A / B / C</b> = grade: seberapa sering setup sejenis mencapai TP1 setelah ter-entry di backtest kami. A paling tinggi, tapi lebih jarang ter-entry. Bukan jaminan.</li></ul>"],
        ["2/3 \u00b7 Entry & target", "<ul><li><b>ENTRY 1\u20133</b> = pasang 3 limit order sama besar. Tidak semua pasti terisi; kalau harga tidak sampai Entry 1, lewati sinyalnya.</li><li><b>\u2605 TAKEPROFIT 1</b> = target utama. Setelah TP1: tutup semua, atau minimal 50% lalu geser stop-loss ke harga entry.</li><li><b>TP2 / TP3</b> = opsional, untuk sisa posisi.</li></ul>"],
        ["3/3 \u00b7 Stop-loss & alat bantu", "<ul><li><b>STOPLOSS</b> wajib dipasang (sekitar 5% dari rata-rata entry). Pakai leverage maksimal 5x.</li><li><b>Bar LIVE</b> menunjukkan posisi harga di antara SL dan TP3.</li><li><b>SALIN PLAN</b> menyalin semua level; <b>ketuk harga mana pun</b> untuk menyalin satu harga saja.</li><li>Riwayat sinyal dan hasilnya ada di <b>RIWAYAT</b>.</li></ul>"]
      ];
      let qfObI = 0;
      function qfObShow(){
        const st = QF_OB[qfObI], EN = __QF_LANG === "EN";
        document.getElementById("qf-ob-title").textContent = st[0];
        document.getElementById("qf-ob-body").innerHTML = st[1];
        document.querySelectorAll(".qf-ob-dots i").forEach(function(d, i){ d.classList.toggle("on", i === qfObI); });
        document.getElementById("qf-ob-back").textContent = qfObI === 0 ? (EN ? "SKIP" : "LEWATI") : (EN ? "BACK" : "KEMBALI");
        document.getElementById("qf-ob-next").textContent = qfObI === QF_OB.length - 1 ? (EN ? "GOT IT" : "MENGERTI") : (EN ? "NEXT" : "LANJUT");
      }
      window.qfObGo = function(d){
        if ((d < 0 && qfObI === 0) || (d > 0 && qfObI === QF_OB.length - 1)) {
          document.getElementById("qf-ob-modal").style.display = "none"; lockBody(false);
          try { localStorage.setItem("QF_ONBOARD_V1", "1"); } catch(_) {}
          return;
        }
        qfObI += d; qfObShow();
      };
      window.qfOnboard = function(force){
        let seen = false; try { seen = localStorage.getItem("QF_ONBOARD_V1") === "1"; } catch(_) {}
        if (seen && !force) return;
        qfObI = 0; qfObShow();
        document.getElementById("qf-ob-modal").style.display = "flex"; lockBody(true);
      };

      window.openPricing = function(){
        const m = document.getElementById("qf-pricing-modal");
        const t = document.getElementById("qf-pricing-text");
        if(t) t.textContent = QF_PRICING_TEXT;
        if(m){ m.style.display="flex"; lockBody(true); }
      }
      window.closePricing = function(){
        const m = document.getElementById("qf-pricing-modal");
        if(m){ m.style.display="none"; lockBody(false); }
      }
      window.openFAQ = function(){
        const m = document.getElementById("qf-faq-modal");
        const t = document.getElementById("qf-faq-text");
        if(t) t.textContent = QF_FAQ_TEXT;
        if(m){ m.style.display="flex"; lockBody(true); }
      }
      window.closeFAQ = function(){
        const m = document.getElementById("qf-faq-modal");
        if(m){ m.style.display="none"; lockBody(false); }
      }
      window.logout = function(){
        try{
          localStorage.removeItem("FORGE_KEY");
          localStorage.removeItem("QF_LAST_SCAN");
          localStorage.removeItem("QF_LAST_DATA");
          localStorage.removeItem("QF_TRK");
        }catch(_){}
        location.reload();
      }

      document.getElementById("qf-pricing-modal").addEventListener("click",(e)=>{
        if(e.target.id==="qf-pricing-modal") closePricing();
      });
      document.getElementById("qf-faq-modal").addEventListener("click",(e)=>{
        if(e.target.id==="qf-faq-modal") closeFAQ();
      });

      const QF_LEGAL_DEFAULTS = { alwaysShow: true, storageKey: "QF_LEGAL_ACCEPTED_V1", effectiveDate: null };

      function qfFormatDate(d){
        try{ const __loc = (__QF_LANG === "EN") ? "en-US" : "id-ID";
        return new Date(d).toLocaleDateString(__loc, { year:"numeric", month:"long", day:"2-digit" }); }
        catch(_){ return "-"; }
      }
      function qfLockBodyScroll(lock){
        const b = document.body;
        if(lock){
          if(!b.dataset.qfPrevOverflow) b.dataset.qfPrevOverflow = b.style.overflow || "";
          b.style.overflow = "hidden";
        } else {
          b.style.overflow = b.dataset.qfPrevOverflow || "";
          delete b.dataset.qfPrevOverflow;
        }
      }
      function qfSetupObserver(){
        const modal = document.getElementById("qf-legal-modal");
        const scroll = document.getElementById("qf-legal-scroll");
        const sentinel = document.getElementById("qf-legal-sentinel");
        const btn = document.getElementById("qf-legal-proceed");
        const hint = document.getElementById("qf-legal-hint");
        if(scroll.dataset.qfBound === "1") return;

        const io = new IntersectionObserver((entries)=>{
          const hit = entries && entries[0] && entries[0].isIntersecting;
          if(hit){ btn.disabled = false; if(hint) hint.innerText = (__QF_LANG === "EN") ? "OK \u2014 you may proceed." : "OK \u2014 kamu bisa lanjut."; }
          else { btn.disabled = true; if(hint) hint.innerText = (__QF_LANG === "EN") ? "Scroll to the bottom to continue" : "Scroll sampai bawah untuk lanjut"; }
        }, { root: scroll, threshold: 0.98 });

        io.observe(sentinel);
        scroll.dataset.qfBound = "1";

        setTimeout(()=>{
          const canScroll = scroll.scrollHeight > (scroll.clientHeight + 8);
          if(!canScroll){ btn.disabled = false; if(hint) hint.innerText = (__QF_LANG === "EN") ? "OK \u2014 you may proceed." : "OK \u2014 kamu bisa lanjut."; }
        }, 80);

        modal.addEventListener("click", (e)=>{ if(e.target === modal){ /* do nothing */ } });
      }
      async function requireLegalConsent(opts = {}){
        const cfg = { ...QF_LEGAL_DEFAULTS, ...opts };
        const accepted = localStorage.getItem(cfg.storageKey) === "1";
        if(!cfg.alwaysShow && accepted) return true;

        const modal = document.getElementById("qf-legal-modal");
        const scroll = document.getElementById("qf-legal-scroll");
        const btn = document.getElementById("qf-legal-proceed");
        const hint = document.getElementById("qf-legal-hint");
        const dateEl = document.getElementById("qf-legal-date");

        const eff = cfg.effectiveDate || Date.now();
        if(dateEl) dateEl.textContent = qfFormatDate(eff);

        if(btn) btn.disabled = true;
        if(hint) hint.innerText = (__QF_LANG === "EN") ? "Scroll to the bottom to continue" : "Scroll sampai bawah untuk lanjut";
        if(scroll) scroll.scrollTop = 0;

        qfSetupObserver();
        qfLockBodyScroll(true);
        modal.style.display = "flex";

        return await new Promise((resolve)=>{
          const onProceed = ()=>{
            try{ localStorage.setItem(cfg.storageKey, "1"); localStorage.setItem("QF_LEGAL_TS", String(Date.now())); }catch(_){}
            modal.style.display = "none";
            qfLockBodyScroll(false);
            btn.removeEventListener("click", onProceed);
            resolve(true);
          };
          btn.addEventListener("click", onProceed);
        });
      }

      /* ===================== \u2705 GMT+7 TIME HELPERS ===================== */
      function gmt7Now(){
        const now = new Date();
        const utc = now.getTime() + now.getTimezoneOffset() * 60000;
        return new Date(utc + 7 * 3600000);
      }
      function fmtTimeDot(d){
        const dd = String(d.getDate()).padStart(2,"0");
        const mo = String(d.getMonth()+1).padStart(2,"0");
        const yy = String(d.getFullYear());
        let h = d.getHours();
        const ap = (h >= 12) ? "PM" : "AM";
        h = h % 12; if(h === 0) h = 12;
        const hh = String(h).padStart(2,"0");
        const mm = String(d.getMinutes()).padStart(2,"0");
        return dd + "-" + mo + "-" + yy + " " + hh + ":" + mm + " " + ap + " GMT +7";
      }

      /* ===================== \u2705 LIVE HEADER CLOCK (ONLY TOP-RIGHT) ===================== */
      let __liveClockIv = null;
      function startLiveHeaderClock(){
        const el = document.getElementById("top-clock");
        if(!el) return;
        const tick = () => {
          el.innerText = "LIVE CLOCK " + fmtTimeDot(gmt7Now());
        };
        tick();
        if(__liveClockIv) clearInterval(__liveClockIv);
        __liveClockIv = setInterval(tick, 1000);
      }

      let rafId;
      let scanTimer = null;
      const getDI = () => btoa(navigator.userAgent + screen.width + screen.height + navigator.language).slice(0,32);

      const cvs = document.getElementById('matrix-canvas');
      const ctx = cvs.getContext('2d');
      function resizeCanvas(){ cvs.width = window.innerWidth; cvs.height = window.innerHeight; }
      resizeCanvas();
      window.addEventListener("resize", resizeCanvas);

      const vPool = ["btc","eth","bnb","sol","xrp","doge","ada","avax","trx","ton","pepe","link","sui","arb","op","sei","inj","tia","near","apt","dot","ltc","bch","uni","atom","fil","etc","hbar","icp","render","wif","bonk","shib","ena","jup","ondo","stx","ftm","aave","mkr","ldo","wld","pyth","dydx","gala","sand","axs","imx","ar","fet"];
      let vCoins = vPool.slice(0, 20);
      const logoCache = {};
      function preload(list){
        (list || vCoins).forEach(c => {
          if (logoCache[c]) return;
          const img = new Image();
          img.src = "/logo?v=3&s=" + encodeURIComponent(c);
          img.onload = () => { logoCache[c] = img; };
        });
      }
      // 1.9.1: every scan shows a different mix: coins from the user's last scan + market strip first, the rest random from the pool
      function shuffleOrbits(){
        const seen = new Set(), pick = [];
        const add = c => { c = String(c || "").toLowerCase(); if (c && !seen.has(c)) { seen.add(c); pick.push(c); } };
        try { (window.__qfLastData || []).forEach(c => add(c.s)); } catch (_) {}
        try { document.querySelectorAll("#qf-mkt .qf-chip b").forEach(b => add(b.textContent)); } catch (_) {}
        const rest = vPool.filter(c => !seen.has(c)).sort(() => Math.random() - 0.5);
        while (pick.length < 20 && rest.length) add(rest.pop());
        vCoins = pick.slice(0, 20); preload(vCoins);
        orbits.forEach((o, i) => { o.c = vCoins[i % vCoins.length]; o.a = Math.random() * Math.PI * 2; });
      }
      preload();

      /* ===== elegant scanner: orbiting coins, radar sweep, gold rings (canvas cleared every frame) ===== */
      const QL = { t0: 0, p: 0, focus: -1, focusT: 0, dust: [] };
      const orbits = vCoins.map((c, i) => ({ c, ring: i % 3, a: (i / vCoins.length) * Math.PI * 2 + (i % 3) * 0.7, sp: 0.00016 + (i % 3) * 0.00005 }));
      for (let i = 0; i < 90; i++) QL.dust.push({ x: Math.random(), y: Math.random(), r: Math.random() * 1.2 + 0.2, s: Math.random() * 0.00004 + 0.00001, o: Math.random() * 0.5 + 0.1 });

      function drawMatrix(){
        rafId = requestAnimationFrame(drawMatrix);
        const W = cvs.width, H = cvs.height, now = performance.now();
        if (!QL.t0) QL.t0 = now;
        const t = now - QL.t0;
        ctx.clearRect(0, 0, W, H);
        // drifting gold dust
        for (const d of QL.dust) {
          d.y -= d.s * 16; if (d.y < -0.02) { d.y = 1.02; d.x = Math.random(); }
          ctx.fillStyle = "rgba(232,195,90," + (d.o * (0.6 + 0.4 * Math.sin(t / 900 + d.x * 20))) + ")";
          ctx.beginPath(); ctx.arc(d.x * W, d.y * H, d.r, 0, Math.PI * 2); ctx.fill();
        }
        const cx = W / 2, cy = H * 0.38, R0 = Math.min(W, H) * 0.075 + 60;
        const radii = [R0 + 26, R0 + 92, R0 + 170];
        // orbit rings (perspective ellipses)
        for (let i = 0; i < 3; i++) {
          ctx.strokeStyle = "rgba(232,195,90," + (0.16 - i * 0.04) + ")"; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.ellipse(cx, cy, radii[i], radii[i] * 0.42, 0, 0, Math.PI * 2); ctx.stroke();
        }
        // core: glow + progress ring + rotating dashed ring + radar sweep
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R0 + 40);
        g.addColorStop(0, "rgba(232,195,90,0.10)"); g.addColorStop(0.6, "rgba(232,195,90,0.03)"); g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R0 + 40, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "rgba(255,255,255,0.06)"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(cx, cy, R0, 0, Math.PI * 2); ctx.stroke();
        const pg = ctx.createLinearGradient(cx - R0, cy - R0, cx + R0, cy + R0);
        pg.addColorStop(0, "#fff1c2"); pg.addColorStop(1, "#b88a1e");
        ctx.strokeStyle = pg; ctx.lineWidth = 2.5; ctx.lineCap = "round";
        ctx.beginPath(); ctx.arc(cx, cy, R0, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (QL.p / 100)); ctx.stroke();
        ctx.save(); ctx.translate(cx, cy); ctx.rotate(t / 2600);
        ctx.setLineDash([2, 9]); ctx.strokeStyle = "rgba(232,195,90,0.35)"; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(0, 0, R0 + 12, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
        ctx.rotate(-t / 1300);
        const sw = ctx.createLinearGradient(0, 0, R0 - 6, 0);
        sw.addColorStop(0, "rgba(232,195,90,0)"); sw.addColorStop(1, "rgba(232,195,90,0.22)");
        ctx.fillStyle = sw; ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, R0 - 6, -0.45, 0); ctx.closePath(); ctx.fill();
        ctx.restore();
        // coins on orbits (back half dimmer, front half larger) + periodic "focus" on one coin
        if (t - QL.focusT > 1100) { QL.focus = Math.floor(Math.random() * orbits.length); QL.focusT = t; }
        const items = orbits.map((o, i) => {
          const ang = o.a + t * o.sp * (o.ring % 2 ? -1 : 1);
          const rr = radii[o.ring];
          const x = cx + Math.cos(ang) * rr, y = cy + Math.sin(ang) * rr * 0.42, depth = (Math.sin(ang) + 1) / 2;
          return { o, i, x, y, depth };
        }).sort((p, q) => p.depth - q.depth);
        for (const it of items) {
          const img = logoCache[it.o.c]; const size = 18 + it.depth * 16;
          const focused = it.i === QL.focus;
          ctx.globalAlpha = 0.35 + it.depth * 0.6;
          if (focused) {
            const k = Math.min(1, (t - QL.focusT) / 300);
            ctx.strokeStyle = "rgba(232,195,90," + (0.5 * k) + ")"; ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(it.x, it.y); ctx.stroke();
            ctx.beginPath(); ctx.arc(it.x, it.y, size / 2 + 6, 0, Math.PI * 2); ctx.stroke();
            ctx.globalAlpha = 1;
            ctx.fillStyle = "rgba(255,246,216,0.85)"; ctx.font = "600 10px Inter, sans-serif"; ctx.textAlign = "center";
            ctx.fillText(it.o.c.toUpperCase() + "/USDT", it.x, it.y + size / 2 + 18);
          }
          ctx.save(); ctx.beginPath(); ctx.arc(it.x, it.y, size / 2, 0, Math.PI * 2); ctx.closePath();
          ctx.shadowColor = "rgba(0,0,0,0.6)"; ctx.shadowBlur = 10;
          ctx.fillStyle = "#111"; ctx.fill(); ctx.clip();
          if (img) ctx.drawImage(img, it.x - size / 2, it.y - size / 2, size, size);
          ctx.restore();
          ctx.globalAlpha = 1;
        }
      }
      function stopMatrix(){ cancelAnimationFrame(rafId); QL.t0 = 0; }

      /* real scan pipeline steps (what /api/scan actually does) */
      const QL_STEPS_ID = ["Mengambil ticker Bybit USDT Perpetual", "Meranking likuiditas \u00d7 volatilitas", "Membaca struktur candle 1H", "Menghitung EMA25/99 \u00b7 Bollinger \u00b7 ATR", "Menentukan arah LONG / SHORT", "Menyusun entry \u00b7 stop-loss \u00b7 target"];
      const QL_STEPS_EN = ["Fetching Bybit USDT Perpetual tickers", "Ranking liquidity \u00d7 volatility", "Reading 1H candle structure", "Computing EMA25/99 \u00b7 Bollinger \u00b7 ATR", "Deciding LONG / SHORT direction", "Building entries \u00b7 stop-loss \u00b7 targets"];
      const QL_AT = [0, 14, 30, 50, 70, 86];

            function showApp(){
        document.getElementById("loader").style.display="none";
        document.getElementById("app-view").style.display="block";
        document.getElementById("btn-scan").disabled = false;
      }
      function showLoader(){
        document.getElementById("app-view").style.display="none";
        document.getElementById("loader").style.display="block";
      }
      function hardStop(){
        if(scanTimer){ clearInterval(scanTimer); scanTimer = null; }
        stopMatrix();
      }

      async function safeJson(res){
        const txt = await res.text();
        try { return JSON.parse(txt); }
        catch(_){ return { ok:false, msg:"INVALID_RESPONSE" }; }
      }

      window.login = async function(){
        const ok = await requireLegalConsent({ alwaysShow:true });
        if(!ok) return;

        const k=document.getElementById("pass").value.trim();
        if(!k) return qfToast("ENTER KEY");
        return qfLoginWithKey(k);
      };
      window.qfLoginWithKey = async function(k){
        let rf = ""; try { rf = localStorage.getItem("QF_REF") || ""; } catch(_) {}
        const r=await fetch("/api/verify?k=" + encodeURIComponent(k) + "&di=" + encodeURIComponent(getDI()) + "&login=1" + (rf ? "&ref=" + encodeURIComponent(rf) : ""));
        const j=await safeJson(r);
        if(j.ok){ localStorage.setItem("FORGE_KEY", k); try { localStorage.removeItem("QF_REF"); } catch(_) {} location.reload(); }
        else qfToast(j.msg || "ACCESS_DENIED");
      };

      /* ---- 1.9.0 email + password login ---- */
      let QA_REG = false;
      window.qfAuthTab = function(t){ document.getElementById("qa-email").style.display = t === "email" ? "" : "none"; document.getElementById("qa-keybox").style.display = t === "key" ? "" : "none";
        document.getElementById("qa-t-email").classList.toggle("on", t === "email"); document.getElementById("qa-t-key").classList.toggle("on", t === "key"); };
      window.qfAuthReg = function(){ QA_REG = !QA_REG; document.getElementById("qa-key").style.display = QA_REG ? "block" : "none";
        document.getElementById("qa-go").textContent = QA_REG ? qfL("DAFTAR & MASUK", "SIGN UP & SIGN IN") : qfL("MASUK", "SIGN IN"); document.getElementById("qa-pw").placeholder = QA_REG ? qfL("Buat password (min 8)", "Create a password (min 8)") : "Password";
        document.getElementById("qa-sw").innerHTML = QA_REG ? qfL("Sudah punya akun? <b>Masuk</b>", "Already have an account? <b>Sign in</b>") : qfL("Belum punya akun? <b>Daftar dengan key kamu</b>", "No account yet? <b>Sign up with your key</b>"); };
      window.qfEmailLogin = async function(){
        const email = document.getElementById("qa-em").value.trim(), pw = document.getElementById("qa-pw").value, key = document.getElementById("qa-key").value.trim();
        if (!email || !pw || (QA_REG && !key)) return qfToast("FILL_ALL");
        const ok = await requireLegalConsent({ alwaysShow:true }); if (!ok) return;
        let j; try { const r = await fetch(QA_REG ? "/api/auth/register" : "/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: email, pw: pw, key: key }) }); j = await safeJson(r); } catch (_) { return qfToast("NETWORK_ERROR"); }
        if (!j.ok) return qfToast(j.msg || "ERROR");
        document.getElementById("pass").value = j.key; return qfLoginWithKey(j.key);
      };

      window.showDisclaimerEverytime = async function(){
        const k = localStorage.getItem("FORGE_KEY");
        if(!k){ qfClearSession(); location.reload(); return; }

        const r = await fetch("/api/verify?k=" + encodeURIComponent(k) + "&di=" + encodeURIComponent(getDI()));
        const j = await safeJson(r);

        if(!j.ok){
          qfToast(j.msg || "SESSION_INVALID");
          qfClearSession();
          location.reload();
          return;
        }
        if(j.scan_delay > 0){
          qfToast(qfCooldownMsg(j.scan_delay));
          return;
        }

        let fresh = false; try { fresh = Date.now() - (+localStorage.getItem("QF_LEGAL_TS") || 0) < 86400000; } catch(_) {}
        const ok = await requireLegalConsent({ alwaysShow: !fresh });   // 1.9.6 UX: full terms at sign-in, then at most once per 24 h on scan
        if(!ok) return;

        start();
      };

      async function start(){
        const btn = document.getElementById("btn-scan");
        if(btn.disabled) return;
        btn.disabled = true;

        const k = localStorage.getItem("FORGE_KEY");
        const vr = await fetch("/api/verify?k=" + encodeURIComponent(k) + "&di=" + encodeURIComponent(getDI()));
        const vj = await safeJson(vr);

        if(!vj.ok){
          qfToast(vj.msg || "SESSION_INVALID");
          showApp();
          return;
        }
        if(vj.scan_delay > 0){
          qfToast(qfCooldownMsg(vj.scan_delay));
          showApp();
          return;
        }

        const box = document.getElementById("scan-box");
        const steps = (__QF_LANG === "EN") ? QL_STEPS_EN : QL_STEPS_ID;
        box.innerHTML = steps.map(x => '<div class="ql-step"><i></i><span>' + x + '</span></div>').join("");
        const stepEls = box.querySelectorAll(".ql-step");
        const sum = document.getElementById("ql-sum"); sum.className = "ql-sum"; sum.textContent = "";
        document.getElementById("pct").innerHTML = "0<small>%</small>";

        // the real scan starts right away; the animation follows it
        window.__qfScanReq = fetch("/api/scan?k=" + encodeURIComponent(k) + "&di=" + encodeURIComponent(getDI()))
          .then(r => safeJson(r).then(j => ({ r, j })))
          .catch(() => ({ r: { status: 0 }, j: { ok: false, msg: "NETWORK_ERROR" } }));
        let done = false, result = null;
        window.__qfScanReq.then(x => { done = true; result = x; });

        shuffleOrbits();
        showLoader();
        QL.p = 0;
        drawMatrix();

        const t0 = Date.now();
        scanTimer = setInterval(() => {
          const minShown = Date.now() - t0 > 4200;
          const cap = (done && minShown) ? 100 : 93;
          QL.p = Math.min(cap, QL.p + Math.max(0.12, (cap - QL.p) * (done && minShown ? 0.12 : 0.018)));
          if (done && result && !result.j.ok) QL.p = Math.max(QL.p, 100);       // fail fast
          document.getElementById("pct").innerHTML = Math.floor(QL.p) + "<small>%</small>";
          stepEls.forEach((el, i) => {
            const next = i + 1 < QL_AT.length ? QL_AT[i + 1] : 99.5;
            el.className = "ql-step" + (QL.p >= next ? " ok" : QL.p >= QL_AT[i] ? " on" : "");
          });
          if (QL.p >= 100) {
            clearInterval(scanTimer); scanTimer = null;
            const d = result && result.j && result.j.ok ? result.j.data || [] : null;
            if (d) {
              const nL = d.filter(c => c.side !== "SHORT").length, nS = d.length - nL;
              sum.textContent = (__QF_LANG === "EN" ? d.length + " setups ready \u00b7 " : d.length + " setup siap \u00b7 ") + nL + " LONG \u00b7 " + nS + " SHORT";
              sum.className = "ql-sum on";
            }
            setTimeout(execute, d ? 750 : 0);
          }
        }, 50);
      }

      async function execute(){
        const k = localStorage.getItem("FORGE_KEY");
        try{
          const res = window.__qfScanReq ? await window.__qfScanReq : null;
          window.__qfScanReq = null;
          const r = res ? res.r : await fetch("/api/scan?k=" + encodeURIComponent(k) + "&di=" + encodeURIComponent(getDI()));
          const j = res ? res.j : await safeJson(r);

          if(r.status === 429){
            hardStop();
            showApp();
            const sec = j.scan_delay || 600;
            qfToast(qfCooldownMsg(sec));
            return;
          }

          if(!j.ok){
            hardStop();
            showApp();
            qfToast(j.msg || "SCAN_FAILED");
            return;
          }

          // \u2705 Card scan stamp = STATIC (NOT ticking)
          const stamp = "SCAN " + fmtTimeDot(gmt7Now());
          window.__lastScanStamp = stamp;
          try { localStorage.setItem("QF_LAST_SCAN", stamp); } catch(_) {}

          hardStop();
          showApp();

          try { localStorage.setItem("QF_LAST_DATA", JSON.stringify({ t: Date.now(), stamp: stamp, data: j.data })); } catch(_) {}
          qfRenderCards(j.data);
          qfRefreshCooldown();
          setTimeout(function(){ const l = document.getElementById("list"); if (l && l.getBoundingClientRect().top > window.innerHeight * 0.6) l.scrollIntoView({ behavior: "smooth", block: "start" }); qfOnboard(false); }, 400);   // 1.9.6 UX

        } catch(_){
          hardStop();
          showApp();
          qfToast("NETWORK_ERROR");
        }
      }

      /* ===== \u2705 1.6.0 cards: render (also restores the last scan after reload) ===== */
      function qfRenderCards(data){
          const list = document.getElementById("list");
        list.style.display="grid";
        list.style.gridTemplateColumns = window.innerWidth <= 640 ? "1fr" : "repeat(2, 1fr)";
        list.style.gap="10px";
        list.style.padding="0 8px"; list.style.boxSizing="border-box";   // 1.9.6: no 8px side-scroll on phones

        let h="";
        window.__qfLastData = data;
        const emp = document.getElementById("qf-empty"); if (emp) emp.style.display = data.length ? "none" : "";
        if (!data.length) { document.getElementById("qf-empty-h").textContent = "BELUM ADA SINYAL GRADE A"; document.getElementById("qf-empty-p").textContent = "Pasar belum memberi setup kualitas A. Coba scan lagi nanti."; }
        data.forEach((c, idx) => {
          const sUC = (c.s || "").toUpperCase();
          const isShort = (c.side === "SHORT");
          const sideBadge = '<span style="margin-left:auto;font-size:9px;font-weight:900;letter-spacing:.6px;padding:2px 7px;border-radius:6px;'
            + (isShort ? 'background:rgba(239,68,68,0.14);color:var(--red);border:1px solid rgba(239,68,68,0.45)">SHORT' : 'background:rgba(34,197,94,0.12);color:var(--emerald);border:1px solid rgba(34,197,94,0.45)">LONG')
            + '</span>';
          const gr = c.grade || "", grCol = gr === "A" ? "#E8C35A" : gr === "B" ? "#38bdf8" : "#9aa4b2";
          const gradeBadge = gr ? '<span class="grade" style="color:'+grCol+';border-color:'+grCol+'" title="'+(EN ? "TP1 vs SL in the backtest (open and unfilled not counted): " : "TP1 vs SL di backtest (yang masih jalan & tidak ter-entry tidak dihitung): ")+(gr === "A" ? "~95%" : gr === "B" ? "~83%" : "~68%")+'">'+gr+'</span>' : '';
          const why = (c.why || []).slice(0, 3).join(" \u00b7 ");
          h += '<div class="card'+(isShort ? ' card-short' : '')+'" data-i="'+idx+'" style="animation-delay:'+(idx*90)+'ms">'
            + '<div class="card-clock">'+(window.__lastScanStamp || "SCAN --.--.---- --:-- -- GMT +7")+'</div>'
            + '<div style="display:flex;align-items:center;gap:6px;margin-bottom:8px">'
            + '<img src="/logo?v=3&s='+encodeURIComponent(sUC)+'" class="coin-icon" loading="lazy" decoding="async">'
            + '<div class="ticker"><span>'+sUC+'</span>/USDT</div>' + sideBadge + gradeBadge
            + '</div>'
            + '<div class="price-live">$'+c.p+' <small style="color:var(--emerald);font-size:10px">SNAPSHOT</small></div>'
            + '<div class="trk" id="trk-'+idx+'"><div class="trk-top"><span class="trk-st">LIVE \u2026</span><span class="trk-px"></span></div><div class="trk-bar"><i class="trk-fill"></i><i class="trk-dot"></i></div><div class="trk-lbl"><span>SL</span><span>ENTRY</span><span>TP3</span></div></div>'
            + (gr ? '<div class="why"><b style="color:'+grCol+'">'+(EN ? "Grade " : "Nilai ")+gr+' \u00b7 '+(EN ? "past TP1 rate " : "TP1 historis ")+(gr === "A" ? "95%" : gr === "B" ? "83%" : "68%")+(EN ? " (backtest, not a promise)" : " (backtest, bukan janji)")+'</b> \u2014 '+why+'</div>' : '')
            + '<div class="section-label">'+(isShort ? qfL('Zona Entry (Short \u00b7 jual saat naik)', 'Entry Zone (Short \u00b7 Sell the Rally)') : qfL('Zona Entry (Long \u00b7 beli saat turun)', 'Entry Zone (Long \u00b7 Buy the Dip)'))+'</div>'
            + '<div class="data-row"><span>ENTRY 1</span><span>$'+c.entries[0]+'</span></div>'
            + '<div class="data-row"><span>ENTRY 2</span><span>$'+c.entries[1]+'</span></div>'
            + '<div class="data-row"><span>ENTRY 3</span><span>$'+c.entries[2]+'</span></div>'
            + '<div style="height:8px"></div>'
            + '<div class="section-label">'+qfL('Target TakeProfit', 'TakeProfit Targets')+'</div>'
            + '<div class="data-row tp1-pick"><span>\u2605 TAKEPROFIT 1 <i>'+(EN ? "take profit here" : "ambil profit di sini")+(c.tp1Pct ? " \u00b7 +" + c.tp1Pct + "%" : "")+'</i></span><span class="tp-val">$'+c.targets[0]+'</span></div>'
            + '<div class="data-row"><span>TAKEPROFIT 2</span><span class="tp-val">$'+c.targets[1]+'</span></div>'
            + '<div class="data-row"><span>TAKEPROFIT 3</span><span class="tp-val">$'+c.targets[2]+'</span></div>'
            + '<div class="exit-tip">'+(EN ? "After TP1: close all, or at least 50% + move SL to entry" : "Setelah TP1: tutup semua, atau minimal 50% + geser SL ke entry")+'</div>'
            + '<div class="card-footer"><span class="sl-val">STOPLOSS $'+c.sl+'</span>'
            + '<span style="font-size:9px;background:rgba(239,68,68,0.1);color:var(--red);padding:2px 5px;border-radius:3px">RISK '+c.risk+'%</span></div>'
            + '<div class="mc-wrap"><div class="mc-tf"><button data-tf="15">15m</button><button data-tf="60" class="on">1H</button><button data-tf="240">4H</button></div><canvas class="mc" id="mc-'+idx+'"></canvas></div>'
            + '<div class="card-act"><button data-act="copy" data-i="'+idx+'" title="'+qfL('Salin rencana trade (entry, TP, SL) untuk ditempel ke Bybit, catatan, atau Telegram', 'Copy the trade plan (entries, TP, SL) to paste into Bybit, notes or Telegram')+'">'+qfL('SALIN PLAN', 'COPY PLAN')+'</button><button data-act="wa" data-i="'+idx+'" title="'+qfL('Bagikan sinyal ke WhatsApp', 'Share the signal on WhatsApp')+'">'+qfL('BAGIKAN', 'SHARE')+'</button><button data-act="calc" data-i="'+idx+'" title="'+qfL('Hitung ukuran posisi dari modal & risiko', 'Work out position size from capital & risk')+'">'+qfL('HITUNG', 'CALC')+'</button></div>'
            + '<div style="margin-top:6px;font-size:9px;line-height:1.45;color:var(--text-dim)">'+QF_CARD_TIP+'</div>'
            + '</div>';
        });
        list.innerHTML = h;
        qfTrack(); qfCharts();
      }

      /* ===== \u2705 1.5.0 dashboard motion ===== */
      const qfBg = document.getElementById("qf-bg"), qfBx = qfBg.getContext("2d");
      const qfDots = []; for (let i = 0; i < 70; i++) qfDots.push({ x: Math.random(), y: Math.random(), vx: (Math.random() - .5) * .00012, vy: (Math.random() - .5) * .00012 });
      function qfBgSize(){ qfBg.width = innerWidth; qfBg.height = innerHeight; }
      qfBgSize(); addEventListener("resize", qfBgSize);
      let qfMx = .5, qfMy = .3; addEventListener("pointermove", e => { qfMx = e.clientX / innerWidth; qfMy = e.clientY / innerHeight; });
      (function qfBgLoop(){
        requestAnimationFrame(qfBgLoop);
        if (document.hidden || document.getElementById("app-view").style.display === "none") return;
        const W = qfBg.width, H = qfBg.height; qfBx.clearRect(0, 0, W, H);
        const g = qfBx.createRadialGradient(qfMx * W, qfMy * H, 0, qfMx * W, qfMy * H, Math.max(W, H) * .55);
        g.addColorStop(0, "rgba(34,197,94,0.06)"); g.addColorStop(.5, "rgba(212,175,55,0.025)"); g.addColorStop(1, "rgba(0,0,0,0)");
        qfBx.fillStyle = g; qfBx.fillRect(0, 0, W, H);
        for (const d of qfDots) { d.x = (d.x + d.vx + 1) % 1; d.y = (d.y + d.vy + 1) % 1; }
        for (let i = 0; i < qfDots.length; i++) {
          const a = qfDots[i], ax = a.x * W, ay = a.y * H;
          qfBx.fillStyle = "rgba(212,175,55,0.35)"; qfBx.beginPath(); qfBx.arc(ax, ay, 1.2, 0, Math.PI * 2); qfBx.fill();
          for (let k = i + 1; k < qfDots.length; k++) {
            const b = qfDots[k], dx = ax - b.x * W, dy = ay - b.y * H, dd = dx * dx + dy * dy;
            if (dd < 16000) { qfBx.strokeStyle = "rgba(212,175,55," + (0.08 * (1 - dd / 16000)) + ")"; qfBx.beginPath(); qfBx.moveTo(ax, ay); qfBx.lineTo(b.x * W, b.y * H); qfBx.stroke(); }
          }
        }
      })();

      const qfPrev = {};
      async function qfLoadMarket(){
        try {
          const r = await fetch("/api/market"); const j = await r.json(); if (!j.ok) return;
          const box = document.getElementById("qf-mkt"); if (!box) return;
          const rg = j.regime, rgTxt = rg ? ({ UP: EN ? "UPTREND" : "NAIK", RANGE: "SIDEWAYS", DOWN: EN ? "DOWNTREND" : "TURUN", CRASH: "CRASH" })[rg.name] : "\u2014";
          const rgCol = rg ? ({ UP: "var(--emerald)", RANGE: "var(--gold)", DOWN: "var(--red)", CRASH: "var(--red)" })[rg.name] : "var(--text-dim)";
          box.innerHTML = '<div class="qf-reg"><small>BTC MARKET</small><b style="color:' + rgCol + '">' + rgTxt + "</b></div>" + j.data.map(m => {
            const dir = qfPrev[m.s] == null ? "" : m.p > qfPrev[m.s] ? " up" : m.p < qfPrev[m.s] ? " dn" : "";
            const col = m.c >= 0 ? "var(--emerald)" : "var(--red)";
            return '<div class="qf-chip' + dir + '"><img src="/logo?v=3&s=' + m.s + '" alt=""><b>' + m.s + '</b><span>$' + (m.p < 1 ? m.p.toFixed(4) : m.p.toLocaleString("en-US", { maximumFractionDigits: 2 })) + '<small style="color:' + col + '">' + (m.c >= 0 ? "+" : "") + (m.c * 100).toFixed(2) + '%</small></span></div>';
          }).join("");
          j.data.forEach(m => { qfPrev[m.s] = m.p; });
          setTimeout(() => box.querySelectorAll(".qf-chip").forEach(c => c.classList.remove("up", "dn")), 1600);
        } catch (_) {}
      }

      let qfCdIv = null;
      function qfCooldown(sec, total){
        const btn = document.getElementById("btn-scan"), lbl = document.getElementById("qf-btn-lbl"), bar = document.getElementById("qf-cdbar");
        if (qfCdIv) clearInterval(qfCdIv);
        if (!sec || sec <= 0) { btn.classList.remove("cool"); lbl.textContent = QF_SCAN_LBL; bar.style.width = "0"; return; }
        const end = Date.now() + sec * 1000, tot = (total || sec) * 1000;
        btn.classList.add("cool");
        const tick = () => {
          const left = Math.max(0, end - Date.now());
          if (left <= 0) { clearInterval(qfCdIv); qfCdIv = null; btn.classList.remove("cool"); lbl.textContent = QF_SCAN_LBL; bar.style.width = "0"; return; }
          const m = Math.floor(left / 60000), s2 = Math.floor((left % 60000) / 1000);
          lbl.textContent = (__QF_LANG === "EN" ? "NEXT SCAN IN " : "SCAN BERIKUTNYA ") + String(m).padStart(2, "0") + ":" + String(s2).padStart(2, "0");
          bar.style.width = (100 * (1 - left / tot)).toFixed(1) + "%";
        };
        tick(); qfCdIv = setInterval(tick, 1000);
      }
      async function qfRefreshCooldown(){
        try {
          const k = localStorage.getItem("FORGE_KEY"); if (!k) return;
          const r = await fetch("/api/verify?k=" + encodeURIComponent(k) + "&di=" + encodeURIComponent(getDI()));
          const j = await safeJson(r);
          if (j.ok) qfCooldown(j.scan_delay || 0, j.plan === "VIP" ? 180 : 600);
        } catch (_) {}
      }

      const NL = String.fromCharCode(10);
      document.getElementById("list").addEventListener("click", async (e) => {   // 1.9.6 UX: tap a price to copy it
        if (e.target.closest("button")) return;
        const cell = e.target.closest(".data-row span:last-child, .sl-val"); if (!cell) return;
        const v = (cell.textContent.match(/[0-9][0-9.,]*/) || [""])[0]; if (!v) return;
        let ok = false; try { await navigator.clipboard.writeText(v); ok = true; } catch (_) {}
        if (!ok) { try { const ta = document.createElement("textarea"); ta.value = v; ta.style.cssText = "position:fixed;opacity:0"; document.body.appendChild(ta); ta.select(); ok = document.execCommand("copy"); ta.remove(); } catch (_) {} }
        qfToast(ok ? (__QF_LANG === "EN" ? "Copied: " : "Disalin: ") + v : (__QF_LANG === "EN" ? "Copy blocked by the browser \u2014 long-press the price to copy it." : "Browser memblokir salin \u2014 tekan lama angkanya untuk menyalin."));
      });
      document.getElementById("list").addEventListener("click", async (e) => {
        const btn = e.target.closest("button[data-act]"); if (!btn || !window.__qfLastData) return;
        const c = window.__qfLastData[+btn.dataset.i]; if (!c) return;
        const isS = c.side === "SHORT", L = c.entries, T = c.targets;
        const txt = "QUANTUM FORGE \u2014 " + (c.side || "LONG") + " " + c.s + "/USDT (Bybit Perp)" + (c.grade ? " \u00b7 Grade " + c.grade : "") + NL
          + "Limit order " + (isS ? "SELL" : "BUY") + qfL(", 3 layer sama besar:", ", 3 equal legs:") + NL + "  E1 " + L[0] + NL + "  E2 " + L[1] + NL + "  E3 " + L[2] + NL
          + "Take profit: TP1 " + T[0] + " \u2605 \u00b7 TP2 " + T[1] + " \u00b7 TP3 " + T[2] + NL + "Stop loss: " + c.sl + NL + qfL("Setelah TP1: tutup semua, atau minimal 50% + geser SL ke entry", "After TP1: close all, or at least 50% + move SL to entry") + NL + qfL("Leverage maks 5x \u00b7 bukan saran keuangan", "Max leverage 5x \u00b7 not financial advice");
        if (btn.dataset.act === "copy") {
          try { await navigator.clipboard.writeText(txt); qfToast(__QF_LANG === "EN" ? "Trade plan copied \u2014 paste into Bybit / notes" : "Rencana trade disalin \u2014 tempel ke Bybit / catatan"); } catch (_) { qfToast("COPY_FAILED"); }
        } else if (btn.dataset.act === "wa") {
          window.open("https://wa.me/?text=" + encodeURIComponent(txt), "_blank");
        } else qfOpenCalc(c);
      });

      const EN = (__QF_LANG === "EN");
      const qfK = () => localStorage.getItem("FORGE_KEY");
      const qfAuthQ = () => "k=" + encodeURIComponent(qfK() || "") + "&di=" + encodeURIComponent(getDI());
      window.qfCloseModal = function(id){ const m = document.getElementById(id); if (m) { m.style.display = "none"; lockBody(false); } };
      function qfOpenModal(id){ const m = document.getElementById(id); if (m) { m.style.display = "flex"; lockBody(true); } }
      ["qf-calc-modal","qf-hist-modal","qf-ref-modal","qf-me-modal"].forEach(id => document.getElementById(id).addEventListener("click", e => { if (e.target.id === id) qfCloseModal(id); }));
      const fmtP = (v, ref) => { const r = ref || v; return r < 0.001 ? v.toFixed(8) : r < 0.01 ? v.toFixed(6) : r < 1 ? v.toFixed(5) : v.toFixed(2); };

      /* ===== FORGE VISION (BETA) \u00b7 own tab, desk view: AI (Kronos-small) + replay futures ===== */
      const fvE = id => document.getElementById(id);
      const fvNum = v => parseFloat(String(v).split(",").join("").replace("$", ""));
      const FV = { coin: "BTC", data: null, req: 0, scene: 0, sceneAt: 0, plan: null, out: null, logI: 0, raf: 0, timer: 0, on: false };
      window.qfTab = function(t){
        document.querySelectorAll(".qf-tab").forEach(b => b.classList.toggle("on", b.dataset.tab === t));
        fvE("tab-sig").style.display = t === "sig" ? "" : "none";
        fvE("tab-fv").style.display = t === "fv" ? "" : "none";
        fvE("tab-news").style.display = t === "news" ? "" : "none";
        if (t === "news") qnLoad(); else clearInterval(QN.timer);
        FV.on = t === "fv";
        if (FV.on) { fvCoins(); if (!FV.data || FV.data.sym !== FV.coin + "USDT") fvLoad(FV.coin); fvLoop(); } else cancelAnimationFrame(FV.raf);
      };
      /* ===== NEWS tab: headlines from the Mac mini (news.quantumforge.app) ===== */
      const QN = { data: null, f: "ALL", timer: 0 };
      const qnEsc = v => String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
      const qnAgo = t => { const m = Math.max(0, Math.round((Date.now() - t) / 60000)); return m < 60 ? m + qfL("m lalu", "m ago") : m < 1440 ? Math.round(m / 60) + qfL("j lalu", "h ago") : Math.round(m / 1440) + qfL("h lalu", "d ago"); };
      const qnCd = t => { const s = Math.max(0, Math.round((t - Date.now()) / 1000)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + qfL("j ", "h ") : "") + m + "m " + x + qfL("d", "s"); };
      async function qnLoad(){
        clearInterval(QN.timer); QN.timer = setInterval(qnTick, 1000);
        if (QN.data && Date.now() - QN.got < 60000) return qnRender();
        try {
          const r = await fetch("https://news.quantumforge.app/api/news-public", { cache: "no-store" });
          const j = await r.json(); if (!j || !j.ok || !Array.isArray(j.items)) throw 0;
          QN.data = j; QN.got = Date.now();
        } catch (_) { if (!QN.data) { fvE("qn-list").innerHTML = '<div class="qn-off">' + qfL("Server berita (Mac mini QF) sedang offline. Coba lagi beberapa menit lagi.", "News server (QF Mac mini) is offline right now. Try again in a few minutes.") + '</div>'; fvE("qn-macro").innerHTML = ""; fvE("qn-chips").innerHTML = ""; fvE("qn-at").textContent = ""; return; } }
        qnRender();
      }
      function qnTick(){
        if (QN.data && Date.now() - QN.got >= 60000) return qnLoad();
        document.querySelectorAll(".qn-ev em[data-t]").forEach(e => { e.textContent = qnCd(+e.dataset.t); });
      }
      function qnRender(){
        const d = QN.data, items = d.items || [], now = Date.now();
        fvE("qn-at").textContent = qfL("diperbarui ", "updated ") + qnAgo(d.at || QN.got);
        const ev = (d.macro || []).filter(e => e.t > now - 1800000).sort((a, b) => a.t - b.t).slice(0, 6);
        fvE("qn-macro").innerHTML = ev.map(e => '<div class="qn-ev"><small>' + qnEsc(e.country || "") + " \u00b7 " + qnEsc(e.impact || "") + '</small><b>' + qnEsc(e.title) + '</b><em data-t="' + (+e.t) + '">' + (e.t > now ? qnCd(e.t) : qfL("SEDANG BERLANGSUNG", "LIVE NOW")) + '</em></div>').join("");
        const coins = {}; items.forEach(it => (it.coins || []).forEach(c => { coins[c] = (coins[c] || 0) + 1; }));
        const top = Object.keys(coins).sort((a, b) => coins[b] - coins[a]).slice(0, 8);
        const chips = [["ALL", qfL("SEMUA", "ALL")], ["NEG", "\u26a0 " + qfL("NEGATIF", "NEGATIVE")], ["MACRO", qfL("MAKRO", "MACRO")]].concat(top.map(c => [c, c]));
        fvE("qn-chips").innerHTML = chips.map(c => '<button data-f="' + qnEsc(c[0]) + '" class="' + (QN.f === c[0] ? "on" : "") + '">' + qnEsc(c[1]) + '</button>').join("");
        const list = items.filter(it => QN.f === "ALL" || (QN.f === "NEG" ? (it.neg || it.delist) : QN.f === "MACRO" ? it.macro : (it.coins || []).includes(QN.f))).slice(0, 60);
        fvE("qn-list").innerHTML = list.length ? list.map(it => {
          const url = /^https?:[/][/]/.test(it.url || "") ? it.url : "#";
          const tags = (it.delist ? '<span class="qn-tag n">\u26a0 DELISTING</span>' : it.neg ? '<span class="qn-tag n">\u26a0 ' + qfL("NEGATIF", "NEGATIVE") + '</span>' : "") + (it.macro ? '<span class="qn-tag m">' + qfL("MAKRO", "MACRO") + '</span>' : "") + (it.coins || []).slice(0, 4).map(c => '<span class="qn-tag c">' + qnEsc(c) + '</span>').join("");
          return '<a class="qn-it' + (it.neg || it.delist ? " neg" : "") + '" href="' + qnEsc(url) + '" target="_blank" rel="noopener nofollow"><b>' + qnEsc(it.title) + '</b><div class="qn-meta">' + tags + '<span>' + qnEsc(it.src) + " \u00b7 " + qnAgo(it.t) + '</span></div></a>';
        }).join("") : '<div class="qn-off">' + qfL("Tidak ada berita untuk filter ini.", "No news for this filter.") + '</div>';
      }
      fvE("qn-chips").addEventListener("click", e => { const b = e.target.closest("button[data-f]"); if (!b) return; QN.f = b.dataset.f; qnRender(); });
      function fvSignals(){ return (window.__qfLastData || []).map(c => ({ s: (c.s || "").toUpperCase(), side: c.side || "LONG", tp1: fvNum(c.targets[0]), sl: fvNum(c.sl) })); }
      function fvCoins(){
        const sig = fvSignals(), list = [{ s: "BTC" }].concat(sig.filter(x => x.s !== "BTC"));
        fvE("fvd-coins").innerHTML = list.map(x => '<button data-c="' + x.s + '" class="' + (x.s === FV.coin ? "on" : "") + '">' + x.s + (x.side ? '<em style="color:' + (x.side === "SHORT" ? "#F0503C" : "#4ADE80") + '">' + x.side + '</em>' : "") + '</button>').join("");
      }
      fvE("fvd-coins").addEventListener("click", e => { const b = e.target.closest("button[data-c]"); if (!b) return; FV.coin = b.dataset.c; fvCoins(); fvLoad(FV.coin); });
      async function fvLoad(coin){
        const my = ++FV.req; FV.data = null; FV.out = null; clearTimeout(FV.timer);
        fvE("fvd-load").style.display = "flex"; fvE("fvd-pb").style.width = "3%"; fvE("fvd-ls").textContent = ""; fvE("fvd-lt").textContent = EN ? "FORGING FUTURES\u2026" : "MENEMPA MASA DEPAN\u2026";
        fvE("fvd-title").textContent = "DESK \u00b7 " + coin + " 1H"; fvE("fvd-pair").textContent = coin + "/USDT \u00b7 1h \u00b7 Bybit";
        fvE("fvd-log").innerHTML = ""; FV.logI = 0;
        const t0 = Date.now();
        const poll = async () => {
          let j = null, st = 0;
          try { const r = await fetch("/api/vision?" + qfAuthQ() + "&sym=" + encodeURIComponent(coin)); st = r.status; j = await r.json(); } catch (_) {}
          if (my !== FV.req) return;
          if (j && j.status === "ready") { FV.data = j; fvPlan(); fvE("fvd-pb").style.width = "100%"; setTimeout(() => { if (my === FV.req) fvE("fvd-load").style.display = "none"; }, 300); FV.scene = 0; FV.sceneAt = performance.now(); fvSide(); FV.is3d = !!(window.FV3D && window.FV3D.set(fvE("fvd-3d"), FV.data, FV.plan, FV.out)); fvE("fvd-3d").parentNode.classList.toggle("is3d", FV.is3d); return; }
          if (j && j.status === "computing") {
            const e = j.eta || 60, el = (Date.now() - t0) / 1000;
            fvE("fvd-pb").style.width = Math.min(95, 4 + el / Math.max(e, 1) * 90) + "%";
            fvE("fvd-ls").textContent = (EN ? "AI is drawing 64 futures + 1,000 replays \u00b7 ~" : "AI menggambar 64 masa depan + 1.000 replay \u00b7 ~") + Math.max(5, Math.round(e - el)) + "s";
            FV.timer = setTimeout(poll, 4000); return;
          }
          fvE("fvd-lt").textContent = (j && j.msg === "VISION_OFFLINE") || st === 503 ? (EN ? "VISION ENGINE OFFLINE" : "MESIN VISION SEDANG OFFLINE") : ((j && j.msg) || "ERROR");
          fvE("fvd-ls").textContent = EN ? "Signals keep working normally. Try again later." : "Sinyal tetap jalan normal. Coba lagi nanti.";
        };
        poll();
      }
      /* plan from NOW: a QF signal coin uses its card side, TP1 and SL; otherwise follow the AI lean with stop 1% / target 2% */
      function fvPlan(){
        const d = FV.data, now = d.now, sig = fvSignals().find(x => x.s + "USDT" === d.sym);
        let side, stop, target;
        if (sig && isFinite(sig.tp1) && isFinite(sig.sl)) { side = sig.side; target = sig.tp1; stop = sig.sl; }
        else { side = d.ai["24"].pUp >= 0.5 ? "LONG" : "SHORT"; const D = side === "LONG" ? 1 : -1; stop = now * (1 - D * 0.01); target = now * (1 + D * 0.02); }
        const D = side === "LONG" ? 1 : -1;
        const res = p => { for (let i = 0; i < p.length; i++) { if ((p[i] - stop) * D <= 0) return { k: "stop", h: i + 1 }; if ((p[i] - target) * D >= 0) return { k: "target", h: i + 1 }; } return { k: "open", h: p.length }; };
        FV.plan = { side, D, stop, target, fromSignal: !!sig };
        FV.out = { ai: d.ai.paths.map(res), rp: d.replay.paths.map(res) };
      }
      const fvCount = (arr, k) => arr.filter(x => x.k === k).length;
      /* 1.9.1: plain-language summary under the scan: direction, suggested action, risk. Worded as a simulation, never a promise. */
      function fvSummary(d, ai, rp, P, o, down, aiLean, rpLean, edge){
        const el = fvE("fvd-sum"); if (!el) return;
        const S = d.summary;
        if (S && S.range24 && S.risk) {   // 1.9.2: server summary (measured on real candles; range/risk from the replay band, 79% coverage)
          const risk = S.risk === "LOW" ? "lo" : S.risk === "MEDIUM" ? "mid" : "hi";
          const riskTxt = { lo: EN ? "LOW" : "RENDAH", mid: EN ? "MEDIUM" : "SEDANG", hi: EN ? "HIGH" : "TINGGI" }[risk];
          const acc = S.accuracy || {}, accTxt = acc.aiDirection24 ? (EN ? "AI direction right " : "Arah AI benar ") + Math.round(acc.aiDirection24 * 100) + "% (" + (acc.n || "?") + (EN ? " past signals)" : " sinyal lama)") : "";
          const ACT = { WAIT_FOR_QF_LEVELS: EN ? ["Wait for the QF levels", "enter only at the card's entry zone with its SL."] : ["Tunggu level QF", "masuk hanya di zona entry kartu, dengan SL-nya."],
            REDUCE_SIZE: EN ? ["Reduce position size", "the 24h range is wide; keep leverage low."] : ["Kecilkan ukuran posisi", "rentang 24 jam lebar; jaga leverage rendah."],
            AVOID_CHASING_LONG: EN ? ["Avoid chasing a long", "a false break / sweep pattern is showing on the upside."] : ["Jangan kejar long", "ada pola false break / sweep di sisi atas."] };
          const a = ACT[S.action] || (EN ? ["Wait", "no clear edge."] : ["Tunggu", "belum ada keunggulan jelas."]);
          const ev = (S.events || []).slice(0, 2).map(e => '<div style="margin-top:4px;color:#E8C35A">\u26a0 ' + (e.evidence || e.type) + '</div>').join("");
          const w = (S.range24.p90 - S.range24.p10) / d.now * 100;
          el.innerHTML = '<div><b>' + (EN ? "Leaning " : "Cenderung ") + (S.trend === "DOWN" ? (EN ? "DOWN" : "TURUN") : (EN ? "UP" : "NAIK")) + '</b>' + (S.trendBasis || "") + (accTxt ? "<br>" + accTxt : "") + '</div>'
            + '<div><b>' + a[0] + '</b>' + a[1] + ev + '</div>'
            + '<div><b class="' + risk + '">' + (EN ? "Risk " : "Risiko ") + riskTxt + '</b>' + (EN ? "Replay 24h range \u00b1" : "Rentang replay 24 jam \u00b1") + (w / 2).toFixed(1) + '% ' + (S.riskBasis ? "\u00b7 " + S.riskBasis + " " : "") + (EN ? "Stop-loss stays mandatory; this is a simulation, not a prediction." : "Stop-loss tetap wajib; ini simulasi, bukan ramalan.") + '</div>';
          return;
        }
        const agree = (ai["24"].pUp >= 0.5) === (rp["24"].pUp >= 0.5);
        const width = (ai["24"].p90 - ai["24"].p10) / d.now * 100;
        const risk = width < 3 ? "lo" : width < 7 ? "mid" : "hi";
        const tgt = o ? fvCount(o.ai, "target") + fvCount(o.rp, "target") : 0, stp = o ? fvCount(o.ai, "stop") + fvCount(o.rp, "stop") : 0, tot = o ? o.ai.length + o.rp.length : 0;
        const dirTxt = EN ? (down ? "Leaning DOWN" : "Leaning UP") : (down ? "Cenderung TURUN" : "Cenderung NAIK");
        const dirSub = EN ? "AI " + Math.round(aiLean * 100) + "% \u00b7 replay " + Math.round(rpLean * 100) + "% \u00b7 " + (agree ? "agree" : "disagree") : "AI " + Math.round(aiLean * 100) + "% \u00b7 replay " + Math.round(rpLean * 100) + "% \u00b7 " + (agree ? "searah" : "berbeda");
        let act, actSub;
        if (P.fromSignal) { act = (EN ? "Follow the QF card: " : "Ikuti kartu QF: ") + P.side; actSub = EN ? "wait for entry, TP1 and SL from the card. In this simulation " + tgt + " of " + tot + " paths reach the target first, " + stp + " hit the stop." : "tunggu entry, TP1 dan SL dari kartu. Di simulasi ini " + tgt + " dari " + tot + " jalur sampai target dulu, " + stp + " kena stop."; }
        else if (agree && Math.abs(edge) >= 5) { act = EN ? "Watch for a " + P.side + " setup" : "Cari setup " + P.side; actSub = EN ? "AI and replay agree. No QF signal yet: wait for a card before entering." : "AI dan replay searah. Belum ada sinyal QF: tunggu kartu sebelum entry."; }
        else { act = EN ? "No clear edge \u00b7 wait" : "Belum ada keunggulan \u00b7 tunggu"; actSub = EN ? "AI and replay disagree or the edge is small. Stay out." : "AI dan replay berbeda atau keunggulannya kecil. Lebih baik tidak masuk."; }
        const riskTxt = { lo: EN ? "LOW" : "RENDAH", mid: EN ? "MEDIUM" : "SEDANG", hi: EN ? "HIGH" : "TINGGI" }[risk];
        el.innerHTML = '<div><b>' + dirTxt + '</b>' + dirSub + '</div><div><b>' + act + '</b>' + actSub + '</div><div><b class="' + risk + '">' + (EN ? "Risk " : "Risiko ") + riskTxt + '</b>' + (EN ? "AI 24h range \u00b1" : "Rentang AI 24 jam \u00b1") + (width / 2).toFixed(1) + '%. ' + (EN ? "Stop-loss stays mandatory; this is a simulation, not a prediction." : "Stop-loss tetap wajib; ini simulasi, bukan ramalan.") + '</div>';
      }
      window.fvZoom = function(f){ if (window.FV3D && FV.is3d) FV3D.zoom(f); };
      function fvSide(){
        const d = FV.data, ai = d.ai, rp = d.replay, P = FV.plan, o = FV.out;
        const upA = ai["24"].pUp, upR = rp["24"].pUp, down = upA < 0.5;
        const aiLean = down ? 1 - upA : upA, rpLean = down ? 1 - upR : upR, edge = (aiLean - rpLean) * 100;
        fvE("fvd-box").innerHTML = '<div class="row"><span>' + (down ? "DOWN" : "UP") + ' \u00b7 REPLAY vs AI</span><span>replay ' + (rpLean * 100).toFixed(1) + '</span></div>'
          + '<div class="meter"><i style="width:' + (aiLean * 100).toFixed(1) + '%"></i></div><div class="row"><span></span><span>AI ' + (aiLean * 100).toFixed(1) + '</span></div>'
          + '<b>EDGE ' + (edge >= 0 ? "+" : "") + edge.toFixed(1) + '</b>'
          + '<div>AI HIT ' + (d.summary && d.summary.accuracy && d.summary.accuracy.aiDirection24 ? Math.round(d.summary.accuracy.aiDirection24 * 100) + "% \u00b7 " + d.summary.accuracy.n + " TESTS" : "54% \u00b7 600 TESTS") + '</div><div>real +24h inside AI p10-p90 \u00b7 ' + (d.summary && d.summary.accuracy && d.summary.accuracy.aiBandCoverage24 ? Math.round(d.summary.accuracy.aiBandCoverage24 * 100) + "%" : "36%") + '</div><div>' + d.nReplay.toLocaleString("en-US") + ' replays + ' + d.nAi + ' AI \u00b7 Kronos-small 24.7M</div>';
        const f = v => fmtP(v, d.now);
        fvE("fvd-strip").innerHTML = "forge \u203a sample " + d.nAi + "/" + d.nAi + " \u00b7 P(up) " + upA.toFixed(3) + " \u00b7 p10 " + f(ai["24"].p10) + " \u00b7 p50 " + f(ai["24"].p50) + " \u00b7 p90 " + f(ai["24"].p90) + "<em>" + (P.fromSignal ? "SIGNAL" : "WATCH") + "</em>";
        fvE("fvd-note").innerHTML = EN
          ? "<b>Simulation, not a prediction.</b> White = 1,000 replays rebuilt from this coin's own last 30 days. Yellow = Kronos-small AI futures from the last 120 closed 1H candles. In our test on 600 past QF signals the AI 24h direction was right 54% of the time and its range was too narrow (real price inside p10-p90 only 36%), so read it as a picture, not a decision. Plan: " + (P.fromSignal ? "this coin's QF card (TP1 / SL)" : "AI lean, stop 1% \u00b7 target 2%") + ", measured from now. Counts use hourly closes."
          : "<b>Simulasi, bukan ramalan.</b> Putih = 1.000 replay dari pergerakan asli 30 hari terakhir koin ini. Kuning = masa depan AI Kronos-small dari 120 candle 1H terakhir. Di uji 600 sinyal QF lama, arah 24 jam AI benar 54% dan rentangnya terlalu sempit (harga asli di dalam p10-p90 hanya 36%), jadi anggap gambaran, bukan keputusan. Rencana: " + (P.fromSignal ? "kartu QF koin ini (TP1 / SL)" : "arah AI, stop 1% \u00b7 target 2%") + ", dihitung dari harga sekarang. Hitungan memakai close per jam.";
        fvSide.edge = edge; fvSide.down = down; fvSide.aiLean = aiLean; fvSide.rpLean = rpLean;
        fvSummary(d, ai, rp, P, o, down, aiLean, rpLean, edge);
        fvMini();
      }
      function fvScenes(){
        const d = FV.data, P = FV.plan, o = FV.out, n = o.rp.length, pc = k => (fvCount(o.rp, k) / n * 100).toFixed(1);
        const lean = fvSide.down ? "DOWN" : "UP", y = "var(--fy)", r = "var(--fr)", w = "#f3f5f8";
        return [
          [qfL("MEMBACA CANDLE 1H \u00b7 ", "READING 1H CANDLES \u00b7 ") + new Date(d.t).toISOString().slice(5, 10) + " " + new Date(d.t).toISOString().slice(11, 16), w, "candles"],
          ["SIGNAL " + lean + " @" + fmtP(d.now), y, "ai"],
          [qfL("PANTAU \u00b7 ", "WATCH \u00b7 ") + (n + d.nAi).toLocaleString("en-US") + qfL(" jalur", " paths"), w, "all"],
          ["PLAN " + P.side + " \u00b7 stop " + (Math.abs(P.stop / d.now - 1) * 100).toFixed(1) + "% \u00b7 target " + (Math.abs(P.target / d.now - 1) * 100).toFixed(1) + "%", y, "plan"],
          [qfL("KENA STOP DULU ", "STOP FIRST ") + pc("stop") + " % \u00b7 SIM", r, "stop"],
          ["TARGET " + fvCount(o.rp, "target") + "  STOP " + fvCount(o.rp, "stop") + "  OPEN " + fvCount(o.rp, "open") + " \u00b7 SIM", w, "outcome"],
          ["REPLAY " + (fvSide.rpLean * 100).toFixed(1) + " % " + lean + " \u00b7 SIM", y, "replay"],
          ["AI " + (fvSide.aiLean * 100).toFixed(1) + " % " + lean + " \u00b7 HIT RATE 54%", y, "ai"]
        ];
      }
      function fvLoop(){
        cancelAnimationFrame(FV.raf);
        const tick = () => {
          if (!FV.on) return;
          FV.raf = requestAnimationFrame(tick);
          const nowMs = Date.now(), next = Math.ceil(nowMs / 3600000) * 3600000, left = Math.max(0, Math.floor((next - nowMs) / 1000));
          fvE("fvd-t").textContent = "T-" + String(Math.floor(left / 60)).padStart(2, "0") + ":" + String(left % 60).padStart(2, "0");
          fvE("fvd-utc").textContent = new Date().toISOString().slice(11, 19) + " UTC";
          if (!FV.data || !FV.out) { fvDraw(null, 0); return; }
          const sc = fvScenes(), t = performance.now();
          if (t - FV.sceneAt > 3200) { FV.scene = (FV.scene + 1) % sc.length; FV.sceneAt = t; }
          const s = sc[FV.scene], prog = Math.min(1, (t - FV.sceneAt) / 1400);
          const ws = new Date(next - 3600000), we = new Date(next);
          fvE("fvd-win").textContent = FV.coin + " 1H \u00b7 " + ws.toISOString().slice(11, 16) + "-" + we.toISOString().slice(11, 16);
          fvE("fvd-st").textContent = s[0]; fvE("fvd-st").style.color = s[1];
          if (FV.is3d) window.FV3D.mode(s[2]); else fvDraw(s[2], 1 - Math.pow(1 - prog, 3));
          if (Math.floor(t / 260) !== fvLoop.lt) { fvLoop.lt = Math.floor(t / 260); fvLog(); }
        };
        tick();
      }
      function fvLog(){
        const d = FV.data, o = FV.out, P = FV.plan; if (!o) return;
        const i = FV.logI++ % o.rp.length, x = o.rp[i], end = d.replay.paths[i][x.h - 1], pnl = (end / d.now - 1) * P.D * 100;
        const col = x.k === "target" ? "var(--fy)" : x.k === "stop" ? "var(--fr)" : "#8b95a3";
        const box = fvE("fvd-log"), div = document.createElement("div");
        div.style.color = col;
        div.textContent = "path " + String(i).padStart(4, "0") + "  " + x.k.padEnd(6, " ") + " h+" + String(x.h).padEnd(3, " ") + (pnl >= 0 ? "+" : "") + pnl.toFixed(1) + " % pnl";
        box.appendChild(div);
        if (FV.logI % 12 === 0) { const s = document.createElement("div"); s.style.color = "#cfd6df"; s.textContent = FV.logI + " shown \u00b7 target " + (fvCount(o.rp, "target") / o.rp.length * 100).toFixed(1) + "% \u00b7 stop " + (fvCount(o.rp, "stop") / o.rp.length * 100).toFixed(1) + "%"; box.appendChild(s); }
        while (box.children.length > 40) box.removeChild(box.firstChild);
        box.scrollTop = box.scrollHeight;
      }
      function fvCanvas(id){ const cv = fvE(id), dpr = Math.min(2, window.devicePixelRatio || 1), W = cv.clientWidth, H = cv.clientHeight; if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = W * dpr; cv.height = H * dpr; } const x = cv.getContext("2d"); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, H); return { x, W, H }; }
      function fvDraw(mode, prog){
        const C = fvCanvas("fvd-c"), x = C.x, W = C.W, H = C.H; if (!W) return;
        x.fillStyle = "#1a1f27"; x.fillRect(0, 0, W, H);
        const d = FV.data; if (!d || !mode) return;
        const hist = d.hist.slice(-40), hrs = d.hours, nowX = W * 0.40, R = W - 54, cw = (nowX - 8) / hist.length, fx = (R - nowX) / hrs;
        let lo = Infinity, hi = -Infinity;
        hist.forEach(r => { lo = Math.min(lo, r[3]); hi = Math.max(hi, r[2]); });
        d.replay.band[0].forEach(v => lo = Math.min(lo, v)); d.replay.band[2].forEach(v => hi = Math.max(hi, v));
        d.ai.band[0].forEach(v => lo = Math.min(lo, v)); d.ai.band[2].forEach(v => hi = Math.max(hi, v));
        [FV.plan.stop, FV.plan.target].forEach(v => { lo = Math.min(lo, v); hi = Math.max(hi, v); });
        const pad = (hi - lo) * 0.06; lo -= pad; hi += pad;
        const Y = v => 84 + (H - 112) * (1 - (v - lo) / (hi - lo));
        x.strokeStyle = "rgba(255,255,255,.04)"; x.lineWidth = 1;
        for (let i = 0; i <= 8; i++) { const gx = nowX + (R - nowX) * i / 8; x.beginPath(); x.moveTo(gx, 70); x.lineTo(gx, H - 22); x.stroke(); }
        hist.forEach((r, i) => { const cx = 8 + i * cw + cw / 2; x.strokeStyle = x.fillStyle = "#f3f5f8"; x.globalAlpha = r[4] >= r[1] ? 0.95 : 0.55;
          x.beginPath(); x.moveTo(cx, Y(r[2])); x.lineTo(cx, Y(r[3])); x.stroke(); const yo = Y(r[1]), yc = Y(r[4]); x.fillRect(cx - cw * 0.3, Math.min(yo, yc), cw * 0.6, Math.max(1, Math.abs(yc - yo))); });
        x.globalAlpha = 1;
        const steps = Math.max(1, Math.round(hrs * (mode === "candles" ? 0 : prog)));
        const o = FV.out, P = FV.plan;
        const line = (p, col, w) => { x.strokeStyle = col; x.lineWidth = w; x.beginPath(); x.moveTo(nowX, Y(d.now)); for (let i = 0; i < steps; i++) x.lineTo(nowX + (i + 1) * fx, Y(p[i])); x.stroke(); };
        if (mode !== "candles") {
          const showRp = mode !== "ai", showAi = mode !== "replay";
          const tint = (k, base) => mode === "stop" ? (k === "stop" ? "rgba(240,80,60,.55)" : "rgba(233,216,74,.10)") : mode === "outcome" ? (k === "stop" ? "rgba(240,80,60,.45)" : k === "target" ? "rgba(233,216,74,.6)" : "rgba(220,226,234,.12)") : base;
          if (showRp) d.replay.paths.forEach((p, i) => line(p, tint(o.rp[i].k, mode === "replay" ? "rgba(220,226,234,.26)" : "rgba(220,226,234,.14)"), 0.8));
          if (showAi) d.ai.paths.forEach((p, i) => line(p, tint(o.ai[i].k, "rgba(233,216,74,.55)"), 1));
          if (prog > 0.98) {
            x.fillStyle = "rgba(233,216,74,.75)";
            d.replay.paths.forEach((p, i) => { const v = p[hrs - 1]; x.fillRect(R + 3 + ((i * 37) % 13), Y(v) - 1, 1.6, 1.6); });
            x.fillStyle = "rgba(255,255,255,.7)";
            d.ai.paths.forEach((p, i) => { x.fillRect(R + 18 + ((i * 17) % 9), Y(p[hrs - 1]) - 1, 1.8, 1.8); });
            const b = d.ai.band;
            [["p90", b[2][hrs - 1]], ["p50", b[1][hrs - 1]], ["p10", b[0][hrs - 1]]].forEach((q, k) => { const xx = nowX + (R - nowX) * 0.62, yy = Y(q[1]);
              x.fillStyle = "#fff"; x.beginPath(); x.arc(xx, yy, 3, 0, 7); x.fill(); x.font = "700 9px " + "JetBrains Mono, monospace"; x.fillText(q[0] + " " + fmtP(q[1], d.now), xx + 6, yy + 3); });
            x.strokeStyle = "rgba(255,255,255,.75)"; x.lineWidth = 1.4; x.beginPath(); x.moveTo(nowX, Y(d.now)); for (let i = 0; i < hrs; i++) x.lineTo(nowX + (i + 1) * fx, Y(b[1][i])); x.stroke();
          }
        }
        if (mode === "plan" || mode === "stop" || mode === "outcome") {
          [["stop " + fmtP(P.stop, d.now), P.stop, "#F0503C"], ["target " + fmtP(P.target, d.now), P.target, "#E9D84A"]].forEach(L => { const yy = Y(L[1]);
            x.strokeStyle = L[2]; x.lineWidth = 1.2; x.beginPath(); x.moveTo(nowX, yy); x.lineTo(R, yy); x.stroke(); x.fillStyle = L[2]; x.font = "700 9.5px JetBrains Mono, monospace"; x.fillText(L[0], nowX + (R - nowX) * 0.55, yy - 4); });
        }
        x.strokeStyle = "rgba(255,255,255,.35)"; x.setLineDash([2, 3]); x.beginPath(); x.moveTo(nowX, 66); x.lineTo(nowX, H - 22); x.stroke(); x.setLineDash([]);
        x.fillStyle = "#fff"; x.beginPath(); x.arc(nowX, Y(d.now), 3.5, 0, 7); x.fill();
        x.font = "800 11px JetBrains Mono, monospace"; x.fillText("NOW " + fmtP(d.now), Math.max(4, nowX - 128), Y(d.now) - 22);
        x.font = "600 8.5px JetBrains Mono, monospace"; x.fillStyle = "#cfd6df"; x.fillText(EN ? "prediction starts here \u2198" : "prediksi mulai di sini \u2198", Math.max(4, nowX - 124), Y(d.now) - 11);
        const up = d.ai["24"].pUp;
        x.font = "700 9px JetBrains Mono, monospace"; x.fillStyle = "#cfd6df"; x.fillText("P(up)", W - 46, Y(hi - (hi - lo) * 0.25)); x.fillText("P(down)", W - 50, Y(lo + (hi - lo) * 0.3));
        x.font = "800 12px JetBrains Mono, monospace"; x.fillStyle = "#f3f5f8"; x.fillText(up.toFixed(3), W - 46, Y(hi - (hi - lo) * 0.25) + 14); x.fillStyle = "#E9D84A"; x.fillText((1 - up).toFixed(3), W - 46, Y(lo + (hi - lo) * 0.3) + 14);
        if (mode === "ai" || mode === "all") { x.fillStyle = "#E9D84A"; x.font = "800 9.5px JetBrains Mono, monospace"; x.fillText("AI LEANS " + (fvSide.down ? "DOWN" : "UP") + " \u00b7 " + (fvSide.aiLean * 100).toFixed(1) + "% of futures", 8, H - 30); }
        x.fillStyle = "#6b7480"; x.font = "600 8.5px JetBrains Mono, monospace";
        x.fillText("-" + hist.length + "h", 8, H - 8); x.fillText("NOW", nowX - 9, H - 8); x.fillText("+24h", nowX + 24 * fx - 12, H - 8); x.fillText("+" + hrs + "h", R - 18, H - 8);
        x.fillStyle = "#E9D84A"; x.fillText("FORECAST \u00b7 next " + hrs + "h \u2192", nowX + 30, H - 20);
      }
      function fvMini(){
        const d = FV.data; if (!d) return;
        const h = fvCanvas("fvd-heat"), x = h.x, rows = d.hist.slice(-48);
        let lo = Infinity, hi = -Infinity, vmax = 0; rows.forEach(r => { lo = Math.min(lo, r[3]); hi = Math.max(hi, r[2]); vmax = Math.max(vmax, r[5] || 0); });
        const cw = h.W / rows.length, Y = v => 8 + (h.H - 40) * (1 - (v - lo) / (hi - lo || 1));
        x.fillStyle = "#14181e"; x.fillRect(0, 0, h.W, h.H);
        rows.forEach((r, i) => { const a = 0.25 + 0.75 * ((r[5] || 0) / (vmax || 1)); for (let k = 0; k < 6; k++) { const v = r[3] + (r[2] - r[3]) * (k + 0.5) / 6; x.fillStyle = "rgba(240,138,44," + (a * (0.35 + 0.65 * Math.random())).toFixed(2) + ")"; x.fillRect(i * cw, Y(v) - (Y(r[3]) - Y(r[2])) / 12, cw - 0.5, Math.max(1.5, (Y(r[3]) - Y(r[2])) / 6)); } });
        x.strokeStyle = "#fff"; x.lineWidth = 1; x.beginPath(); rows.forEach((r, i) => { const xx = i * cw + cw / 2; i ? x.lineTo(xx, Y(r[4])) : x.moveTo(xx, Y(r[4])); }); x.stroke();
        rows.forEach((r, i) => { const vh = 22 * ((r[5] || 0) / (vmax || 1)); x.fillStyle = "rgba(255,255,255,.55)"; x.fillRect(i * cw + cw * 0.3, h.H - 4 - vh, cw * 0.4, vh); });
        const f = fvCanvas("fvd-flow"), y = f.x, fr = d.hist.slice(-168), sv = fr.map(r => (r[4] >= r[1] ? 1 : -1) * (r[5] || 0));
        const sm = sv.map((v, i) => { let s = 0, n = 0; for (let k = Math.max(0, i - 2); k <= Math.min(sv.length - 1, i + 2); k++) { s += sv[k]; n++; } return s / n; });
        const m = Math.max(1, ...sm.map(Math.abs)), mid = f.H / 2, fw = f.W / Math.max(1, sm.length - 1);
        y.fillStyle = "#14181e"; y.fillRect(0, 0, f.W, f.H);
        [[1, "rgba(79,143,232,.85)"], [-1, "rgba(240,138,44,.85)"]].forEach(c => { y.fillStyle = c[1]; y.beginPath(); y.moveTo(0, mid); sm.forEach((v, i) => y.lineTo(i * fw, mid - (c[0] > 0 ? Math.max(0, v) : Math.min(0, v)) / m * (mid - 10))); y.lineTo(f.W, mid); y.closePath(); y.fill(); });
        y.strokeStyle = "rgba(255,255,255,.25)"; y.beginPath(); y.moveTo(0, mid); y.lineTo(f.W, mid); y.stroke();
        y.fillStyle = "#cfd6df"; y.font = "700 8.5px JetBrains Mono, monospace"; y.fillText("+buy", 4, 12); y.fillText("-sell", 4, f.H - 5);
      }
      addEventListener("resize", () => { if (FV.on && FV.data) fvMini(); });

      /* ---- live tracking: state is remembered per signal so a crossed level stays crossed ---- */
      let qfTrackIv = null;
      function qfState(){ try { return JSON.parse(localStorage.getItem("QF_TRK") || "{}"); } catch (_) { return {}; } }
      function qfTrack(){
        if (qfTrackIv) clearInterval(qfTrackIv);
        const run = async () => {
          const data = window.__qfLastData; if (!data || !data.length) return;
          let pr; try { pr = await (await fetch("/api/prices?s=" + data.map(c => c.s).join(","))).json(); } catch (_) { return; }
          if (!pr.ok) return;
          const st = qfState();
          data.forEach((c, i) => {
            const el = document.getElementById("trk-" + i); const px = pr.prices[c.s]; if (!el || px == null) return;
            const isS = c.side === "SHORT", e1 = +c.entries[0], sl = +c.sl, tps = c.targets.map(Number);
            const id = c.s + "|" + c.side + "|" + c.entries[0];
            const s0 = st[id] || { f: 0, tp: 0, sl: 0, miss: 0 };
            const crossed = lvl => isS ? px >= lvl : px <= lvl, reached = lvl => isS ? px <= lvl : px >= lvl;
            if (!s0.f && !s0.miss) { if (crossed(e1)) s0.f = 1; else if (reached(tps[2])) s0.miss = 1; }
            if (s0.f && !s0.sl) { if (crossed(sl)) s0.sl = 1; while (s0.tp < 3 && reached(tps[s0.tp])) s0.tp++; }
            st[id] = s0;
            let txt, cls;
            if (s0.sl) { txt = s0.tp ? "TP" + s0.tp + " \u2713 \u00b7 SL" : (EN ? "STOP-LOSS HIT" : "SL KENA"); cls = s0.tp ? "win" : "loss"; }
            else if (s0.tp) { txt = "TP" + s0.tp + " \u2713"; cls = "win"; }
            else if (s0.f) { txt = EN ? "ENTRY ACTIVE" : "ENTRY AKTIF"; cls = "act"; }
            else if (s0.miss) { txt = EN ? "MISSED (ran to TP3)" : "TERLEWAT"; cls = ""; }
            else { txt = EN ? "WAITING ENTRY" : "MENUNGGU ENTRY"; cls = "wait"; }
            const pnl = s0.f ? ((isS ? e1 - px : px - e1) / e1 * 100) : null;
            el.querySelector(".trk-st").textContent = txt; el.querySelector(".trk-st").className = "trk-st " + cls;
            el.querySelector(".trk-px").innerHTML = "$" + fmtP(px, +c.p) + (pnl == null ? "" : ' <span style="color:' + (pnl >= 0 ? "var(--emerald)" : "var(--red)") + '">' + (pnl >= 0 ? "+" : "") + pnl.toFixed(2) + "%</span>");
            // position on the SL -> entry -> TP3 scale (0..100)
            const lo = isS ? tps[2] : sl, hi = isS ? sl : tps[2];
            let pos = (px - lo) / (hi - lo) * 100; if (isS) pos = 100 - pos;
            el.querySelector(".trk-dot").style.left = Math.max(0, Math.min(100, pos)) + "%";
          });
          try { localStorage.setItem("QF_TRK", JSON.stringify(st)); } catch (_) {}
        };
        run(); qfTrackIv = setInterval(run, 10000);
      }

      /* ---- mini 1H chart with entry / TP / SL lines ---- */
      // Bybit-style candle chart: real 1H/15m/4H candles + volume, right price axis, last-price tag, QF levels as labelled lines
      async function qfDrawChart(c, i, tf){
        const cv = document.getElementById("mc-" + i); if (!cv) return;
        let k = null;
        for (let a = 0; a < 3 && !(k && k.ok && k.c && k.c.length); a++) {
          if (a) await new Promise(r => setTimeout(r, 1500 * a));
          try { k = await (await fetch("/api/kline?tf=" + tf + "&s=" + encodeURIComponent(c.s))).json(); } catch (_) { k = null; }
        }
        if (!k || !k.ok || !k.c || !k.c.length) {
          // never leave a silent blank box: say so, tap to retry
          const g = cv.getContext("2d"), w = cv.clientWidth || 320, h = cv.clientHeight || 220, d = Math.min(2, window.devicePixelRatio || 1);
          cv.width = w * d; cv.height = h * d; g.setTransform(d, 0, 0, d, 0, 0);
          g.fillStyle = "#0b0e11"; g.fillRect(0, 0, w, h); g.fillStyle = "#848e9c"; g.font = "12px Inter, sans-serif"; g.textAlign = "center";
          g.fillText("Chart gagal dimuat · tap untuk coba lagi", w / 2, h / 2);
          cv.onclick = () => { cv.onclick = null; qfDrawChart(c, i, tf); };
          return;
        }
        cv.onclick = null;
        const dpr = Math.min(2, window.devicePixelRatio || 1), cssW = cv.clientWidth || 320, cssH = cv.clientHeight || 220;
        cv.width = Math.round(cssW * dpr); cv.height = Math.round(cssH * dpr);
        const x = cv.getContext("2d"); x.setTransform(dpr, 0, 0, dpr, 0, 0);
        const W = cssW, H = cssH, AX = 66, PH = H - 44, VH = 32, rows = k.c.slice(-Math.max(30, Math.min(64, Math.floor((W - AX) / 8))));
        const fmt = v => { const r = Math.abs(v); return r >= 1000 ? v.toFixed(1) : r >= 1 ? v.toFixed(3) : r >= 0.01 ? v.toFixed(5) : v.toPrecision(4); };
        // price scale: candles fill the chart; QF levels only widen it a little, levels further away are pinned to the edge
        let hi = Math.max(...rows.map(r => r[2])), lo = Math.min(...rows.map(r => r[3]));
        const span = hi - lo || hi * 0.01, lv = [];
        c.entries.forEach((v, j) => lv.push([+v, "E" + (j + 1), "#f0b90b"]));
        c.targets.forEach((v, j) => lv.push([+v, "TP" + (j + 1), "#20b26c"]));
        lv.push([+c.sl, "SL", "#ef454a"]);
        for (const l of lv) { if (l[0] > hi && l[0] < hi + span * 0.25) hi = l[0]; if (l[0] < lo && l[0] > lo - span * 0.25) lo = l[0]; }
        const pad = (hi - lo) * 0.08; hi += pad; lo -= pad;
        const Y = v => 26 + (hi - v) / (hi - lo) * (PH - 34), cw = (W - AX - 8) / rows.length;
        x.fillStyle = "#0b0e11"; x.fillRect(0, 0, W, H);
        x.strokeStyle = "rgba(255,255,255,.045)"; x.lineWidth = 1; x.font = "10px Inter, sans-serif"; x.fillStyle = "#5e6673"; x.textAlign = "left";
        const tagY = lv.map(l => l[0] > hi ? 30 : l[0] < lo ? PH - 6 : Y(l[0]));
        for (let g = 0; g <= 4; g++) { const yy = 26 + g * (PH - 34) / 4; x.beginPath(); x.moveTo(0, yy); x.lineTo(W - AX, yy); x.stroke(); if (!tagY.some(t => Math.abs(t - yy) < 12)) x.fillText(fmt(hi - g * (hi - lo) / 4), W - AX + 6, yy + 3); }
        x.strokeStyle = "rgba(255,255,255,.08)"; x.beginPath(); x.moveTo(0, PH + 4); x.lineTo(W, PH + 4); x.stroke();
        for (let g = 1; g < 6; g++) { const xx = (W - AX) * g / 6; x.beginPath(); x.moveTo(xx, 0); x.lineTo(xx, PH + VH); x.stroke(); }
        // volume
        const vmax = Math.max(...rows.map(r => r[5] || 0)) || 1;
        rows.forEach((r, j) => { const up = r[4] >= r[1], h = (r[5] || 0) / vmax * VH, cx = 4 + j * cw;
          x.fillStyle = up ? "rgba(32,178,108,.35)" : "rgba(239,69,74,.35)"; x.fillRect(cx + cw * 0.15, PH + 6 + VH - h, Math.max(1, cw * 0.7), h); });
        // candles
        rows.forEach((r, j) => { const up = r[4] >= r[1], col = up ? "#20b26c" : "#ef454a", cx = 4 + j * cw + cw / 2;
          x.strokeStyle = col; x.fillStyle = col; x.lineWidth = 1;
          x.beginPath(); x.moveTo(Math.round(cx) + 0.5, Y(r[2])); x.lineTo(Math.round(cx) + 0.5, Y(r[3])); x.stroke();
          const top = Y(Math.max(r[1], r[4])), bh = Math.max(1, Math.abs(Y(r[1]) - Y(r[4])));
          x.fillRect(cx - cw * 0.36, top, Math.max(1.5, cw * 0.72), bh); });
        // QF levels (labelled on the price axis; off-scale levels show an arrow at the edge)
        // price-axis tags keep their price order; spread them so none overlap (last price included)
        const lastP = rows[rows.length - 1][4];
        const tags = lv.map(l => { const off = l[0] > hi ? -1 : l[0] < lo ? 1 : 0; return { l, off, y: off < 0 ? 30 : off > 0 ? PH - 6 : Y(l[0]) }; });
        const all = [...tags, { last: 1, y: Y(lastP) }].sort((p, q) => p.y - q.y);
        for (let n = 1; n < all.length; n++) if (all[n].y < all[n - 1].y + 15) all[n].y = all[n - 1].y + 15;
        const over = all[all.length - 1].y - (PH + 2); if (over > 0) for (const t of all) t.y -= over;
        for (const t of all) t.ty = t.y;
        const lastTag = all.find(t => t.last);
        for (const { l: [v, name, col], off, ty } of tags) {
          const yy = off < 0 ? 30 : off > 0 ? PH - 6 : Y(v);
          x.strokeStyle = col; x.globalAlpha = off ? 0.35 : 0.8; x.setLineDash([4, 4]); x.beginPath(); x.moveTo(0, yy); x.lineTo(W - AX, yy); x.stroke(); x.setLineDash([]); x.globalAlpha = 1;
          x.fillStyle = col; x.fillRect(W - AX, ty - 7, AX, 14); x.fillStyle = "#0b0e11"; x.font = "bold 9px Inter, sans-serif";
          x.fillText((off < 0 ? "^ " : off > 0 ? "v " : "") + name + " " + fmt(v), W - AX + 3, ty + 3);
        }
        // last price tag
        const last = rows[rows.length - 1][4], ly = Y(last), lup = last >= rows[rows.length - 1][1];
        x.strokeStyle = lup ? "#20b26c" : "#ef454a"; x.setLineDash([2, 2]); x.beginPath(); x.moveTo(0, ly); x.lineTo(W - AX, ly); x.stroke(); x.setLineDash([]);
        const lty = lastTag ? lastTag.ty : ly;
        x.fillStyle = lup ? "#20b26c" : "#ef454a"; x.fillRect(W - AX, lty - 8, AX, 16); x.fillStyle = "#fff"; x.font = "bold 10px Inter, sans-serif"; x.fillText(fmt(last), W - AX + 4, lty + 4);
        x.fillStyle = "#848e9c"; x.font = "bold 10px Inter, sans-serif"; x.fillText(c.s + "USDT Perp \u00b7 " + (tf === "15" ? "15m" : tf === "240" ? "4H" : "1H") + " \u00b7 Bybit", 118, 17);
        x.fillStyle = "#5e6673"; x.font = "9px Inter, sans-serif"; x.fillText("Vol", 4, PH + 16);
        // 1.8.4: hover a candle -> crosshair + close price (and time / OHLC) of that candle
        const snap = x.getImageData(0, 0, cv.width, cv.height);
        cv.__hv = { snap, rows, cw, W, PH, Y, fmt, dpr };
        if (!cv.__hb) { cv.__hb = 1; cv.style.cursor = "crosshair";
          const hov = (cx, cy) => { const S = cv.__hv; if (!S) return; const r = cv.getBoundingClientRect(), px = cx - r.left, j = Math.floor((px - 4) / S.cw);
            const g = cv.getContext("2d"); g.setTransform(1, 0, 0, 1, 0, 0); g.putImageData(S.snap, 0, 0); g.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
            if (j < 0 || j >= S.rows.length || px > S.W - 66) return;
            const k = S.rows[j], mx = 4 + j * S.cw + S.cw / 2, up = k[4] >= k[1], col = up ? "#20b26c" : "#ef454a", yc = S.Y(k[4]);
            g.strokeStyle = "rgba(255,255,255,.35)"; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(mx, 0); g.lineTo(mx, S.PH + 36); g.moveTo(0, yc); g.lineTo(S.W - 66, yc); g.stroke(); g.setLineDash([]);
            g.fillStyle = col; g.fillRect(S.W - 66, yc - 8, 66, 16); g.fillStyle = "#fff"; g.font = "bold 10px Inter, sans-serif"; g.textAlign = "left"; g.fillText(S.fmt(k[4]), S.W - 62, yc + 4);
            const tm = new Date(k[0]).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) + " WIB";
            const L = ["Close " + S.fmt(k[4]), tm, "O " + S.fmt(k[1]) + "  H " + S.fmt(k[2]), "L " + S.fmt(k[3]) + "  " + (up ? "+" : "") + ((k[4] / k[1] - 1) * 100).toFixed(2) + "%"];
            g.font = "bold 11px Inter, sans-serif"; const bw = Math.max(...L.map(t => g.measureText(t).width)) + 16, bh = L.length * 15 + 8;
            let bx = mx + 10; if (bx + bw > S.W - 70) bx = mx - 10 - bw; const by = Math.max(24, Math.min(S.PH - bh, (cy - r.top) - bh / 2));
            g.fillStyle = "rgba(11,14,17,.95)"; g.strokeStyle = col; g.lineWidth = 1; g.fillRect(bx, by, bw, bh); g.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
            L.forEach((t, n) => { g.fillStyle = n === 0 ? col : "#c9ced6"; g.font = (n === 0 ? "bold 12px" : "10px") + " Inter, sans-serif"; g.fillText(t, bx + 8, by + 16 + n * 15); }); };
          cv.addEventListener("mousemove", e => hov(e.clientX, e.clientY));
          cv.addEventListener("touchmove", e => { const t = e.touches[0]; if (t) hov(t.clientX, t.clientY); }, { passive: true });
          cv.addEventListener("mouseleave", () => { const S = cv.__hv; if (!S) return; const g = cv.getContext("2d"); g.setTransform(1, 0, 0, 1, 0, 0); g.putImageData(S.snap, 0, 0); g.setTransform(S.dpr, 0, 0, S.dpr, 0, 0); });
        }
      }
      async function qfCharts(){
        const data = window.__qfLastData || [];
        data.forEach((c, i) => {
          qfDrawChart(c, i, "60");
          const cv = document.getElementById("mc-" + i), bar = cv && cv.parentNode.querySelector(".mc-tf");
          if (bar && !bar.__on) { bar.__on = 1; bar.addEventListener("click", e => { const b = e.target.closest("button[data-tf]"); if (!b) return; e.stopPropagation();
            bar.querySelectorAll("button").forEach(z => z.classList.toggle("on", z === b)); qfDrawChart(c, i, b.dataset.tf); }); }
        });
      }

      /* ---- position calculator ---- */
      let qfCalcC = null;
      window.qfOpenCalc = function(c){
        qfCalcC = c;
        try { const sv = JSON.parse(localStorage.getItem("QF_CALC") || "{}"); ["cap","risk","lev"].forEach(f => { if (sv[f]) document.getElementById("qc-" + f).value = sv[f]; }); } catch (_) {}
        document.getElementById("qf-calc-title").textContent = (c.side || "LONG") + " " + c.s + "/USDT \u00b7 " + qfL("KALKULATOR", "CALCULATOR");
        qfCalc(); qfOpenModal("qf-calc-modal");
      };
      function qfCalc(){
        const c = qfCalcC; if (!c) return;
        const cap = +document.getElementById("qc-cap").value || 0, risk = (+document.getElementById("qc-risk").value || 0) / 100, lev = Math.max(1, +document.getElementById("qc-lev").value || 1);
        try { localStorage.setItem("QF_CALC", JSON.stringify({ cap, risk: risk * 100, lev })); } catch (_) {}
        const isS = c.side === "SHORT", es = c.entries.map(Number), avg = (es[0] + es[1] + es[2]) / 3, sl = +c.sl;
        const slDist = Math.abs(avg - sl) / avg, lossUsd = cap * risk;
        let size = slDist > 0 ? lossUsd / slDist : 0;
        const maxSize = cap * lev; const capped = size > maxSize; if (capped) size = maxSize;
        const margin = size / lev, liq = isS ? avg * (1 + 1 / lev - 0.005) : avg * (1 - 1 / lev + 0.005);
        const tpGain = c.targets.map(v => Math.abs(+v - avg) / avg * size);
        const rows = [
          [EN ? "Avg entry (3 equal legs)" : "Rata-rata entry (3 layer sama)", "$" + fmtP(avg, +c.p)],
          [EN ? "Stop-loss distance" : "Jarak stop-loss", (slDist * 100).toFixed(2) + "%"],
          [EN ? "Position size" : "Ukuran posisi", "$" + size.toFixed(2)],
          [EN ? "Margin used" : "Margin terpakai", "$" + margin.toFixed(2)],
          [EN ? "Per entry leg" : "Per layer entry", "$" + (size / 3).toFixed(2)],
          [EN ? "Loss if SL hit" : "Rugi jika SL kena", "-$" + (size * slDist).toFixed(2)],
          ["TP1 / TP2 / TP3", "+$" + tpGain.map(v => v.toFixed(2)).join(" / +$")],
          [EN ? "Approx. liquidation" : "Perkiraan likuidasi", "$" + fmtP(liq, +c.p)],
        ];
        document.getElementById("qc-out").innerHTML = rows.map(r => "<span>" + r[0] + "</span><b>" + r[1] + "</b>").join("");
        const warn = document.getElementById("qc-warn"); const msgs = [];
        if (isS ? liq <= sl : liq >= sl) msgs.push(EN ? "Liquidation comes BEFORE the stop-loss at this leverage \u2014 lower the leverage." : "Likuidasi terjadi SEBELUM stop-loss di leverage ini \u2014 turunkan leverage.");
        if (capped) msgs.push(EN ? "Capital x leverage is too small for this risk; size was capped." : "Modal x leverage tidak cukup untuk risiko ini; ukuran posisi dibatasi.");
        warn.style.display = msgs.length ? "block" : "none"; warn.textContent = msgs.join(" ");
      }
      ["qc-cap","qc-risk","qc-lev"].forEach(id => document.getElementById(id).addEventListener("input", qfCalc));

      /* ---- my signal history (evaluated by the server on real 1H candles) ---- */
      function qfOutTxt(o){ const M = { PENDING: ["PROSES", "PENDING"], WAITING: ["MENUNGGU", "WAITING"], ACTIVE: ["AKTIF", "ACTIVE"], NOFILL: ["TIDAK ENTRY", "NOT FILLED"], MISSED: ["TERLEWAT", "MISSED"], TIMEOUT: ["HABIS WAKTU", "TIMED OUT"] }; return M[o] ? M[o][EN ? 1 : 0] : o; }
      window.qfOpenHistory = async function(){
        const body = document.getElementById("qf-hist-body"); body.textContent = qfL("Memuat\u2026", "Loading\u2026"); qfOpenModal("qf-hist-modal");
        let j; try { j = await (await fetch("/api/history?" + qfAuthQ())).json(); } catch (_) { body.textContent = qfMsg("NETWORK_ERROR"); return; }
        if (!j.ok) { body.textContent = qfMsg(j.msg || "ERROR"); return; }
        const sm = j.summary, pct = v => v == null ? "\u2014" : Math.round(v * 100) + "%";
        const pill = o => { const win = /^TP/.test(o) && o.indexOf("SL") < 0, loss = o === "SL", wait = ["PENDING","WAITING","ACTIVE"].includes(o);
          return '<span class="qf-out-pill" style="background:' + (win ? "rgba(34,197,94,.15);color:#22C55E" : loss ? "rgba(239,68,68,.15);color:#EF4444" : wait ? "rgba(212,175,55,.15);color:#D4AF37" : "rgba(255,255,255,.07);color:#aaa") + '">' + qfOutTxt(o) + "</span>"; };
        body.innerHTML = '<div class="qf-hs"><div><b>' + sm.signals + '</b><small>' + (EN ? "SIGNALS" : "SINYAL") + '</small></div><div><b>' + sm.filled + '</b><small>' + (EN ? "FILLED" : "TER-ENTRY") + '</small></div><div><b style="color:#22C55E">' + pct(sm.tp1Rate) + '</b><small>' + (EN ? "TP1 vs SL \u00b7 n=" : "TP1 vs SL \u00b7 n=") + (sm.resolved != null ? sm.resolved : sm.filled) + '</small></div><div><b style="color:#94A3B8">' + (sm.waiting || 0) + '</b><small>' + (EN ? "STILL OPEN (NOT COUNTED)" : "MASIH JALAN (TIDAK DIHITUNG)") + '</small></div><div><b style="color:#94A3B8">' + (sm.missed || 0) + '</b><small>' + (EN ? "MISSED (NOT COUNTED)" : "MISS (TIDAK DIHITUNG)") + '</small></div><div><b style="color:#EF4444">' + sm.slOnly + '</b><small>' + (EN ? "STOP-LOSS" : "KENA SL") + '</small></div></div>'
          + '<div style="font-size:9.5px;color:var(--qf-dim);margin-bottom:6px">' + (EN ? "Checked against real Bybit 1H candles after each signal (worst case if SL and TP fall in the same candle). " : "Dicek dengan candle 1H Bybit asli setelah tiap sinyal (kasus terburuk jika SL dan TP ada di candle yang sama). ") + (sm.pending ? sm.pending + (EN ? " still in progress." : " masih berjalan.") : "") + '</div>'
          + (j.items.length ? j.items.map(h => '<div class="qf-hrow"><span style="font-size:9px">' + new Date(h.t).toLocaleString(EN ? "en-GB" : "id-ID", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) + '</span><span><b>' + h.s + '</b> ' + (h.side === "SHORT" ? '<span style="color:#EF4444">SHORT</span>' : '<span style="color:#22C55E">LONG</span>') + ' \u00b7 E1 ' + h.e1 + '</span>' + pill(h.out) + "</div>").join("") : '<div style="padding:10px 0">' + (EN ? "No signals yet \u2014 run a scan." : "Belum ada sinyal \u2014 lakukan scan.") + "</div>");
      };

      /* ---- referral ---- */
      window.qfOpenRef = async function(){
        const body = document.getElementById("qf-ref-body"); body.textContent = qfL("Memuat\u2026", "Loading\u2026"); qfOpenModal("qf-ref-modal");
        let j; try { j = await (await fetch("/api/ref?" + qfAuthQ())).json(); } catch (_) { body.textContent = qfMsg("NETWORK_ERROR"); return; }
        if (!j.ok) { body.textContent = qfMsg(j.msg || "ERROR"); return; }
        const link = location.origin + "/?ref=" + j.code;
        body.innerHTML = (EN ? "Share your link. Every friend who activates a key with it gives you <b>+1 day</b> of access." : "Bagikan link kamu. Setiap teman yang mengaktifkan key lewat link ini memberi kamu <b>+1 hari</b> akses.")
          + '<div class="qf-ref-link"><input id="qf-ref-in" readonly value="' + link + '"><button class="mini-btn gold" id="qf-ref-copy">' + qfL("SALIN", "COPY") + '</button></div>'
          + '<div class="qf-hs" style="grid-template-columns:repeat(2,1fr)"><div><b>' + j.count + '</b><small>' + (EN ? "FRIENDS JOINED" : "TEMAN BERGABUNG") + '</small></div><div><b style="color:#22C55E">+' + j.bonusDays + 'd</b><small>' + (EN ? "BONUS EARNED" : "BONUS DIDAPAT") + "</small></div></div>";
        document.getElementById("qf-ref-copy").onclick = async () => { try { await navigator.clipboard.writeText(link); qfToast(EN ? "Link copied" : "Link disalin"); } catch (_) {} };
      };
      /* ---- 1.9.0 user dashboard ---- */
      const QD_TIPS = EN ? ["Take profit at TP1 on most trades \u2014 our backtest wins about 3 in 4 that way.", "Never risk more than 1\u20132% of your capital per trade.", "Keep leverage at 5x or lower so liquidation stays beyond the stop-loss.", "A signal that is not filled within 24 hours is cancelled \u2014 do not chase price.", "Grade = chance to reach TP1 once filled (TP1 vs SL: A ~95%, B ~83%, C ~68% in our backtest). Not a guarantee."]
        : ["Ambil profit di TP1 di sebagian besar trade \u2014 di backtest kami, cara ini menang sekitar 3 dari 4.", "Jangan pertaruhkan lebih dari 1\u20132% modal per trade.", "Pakai leverage \u2264 5x supaya likuidasi tetap di luar stop-loss.", "Sinyal yang tidak ter-entry dalam 24 jam dianggap batal \u2014 jangan kejar harga.", "Grade = peluang kena TP1 setelah ter-entry (TP1 vs SL: A ~95%, B ~83%, C ~68% di backtest). Bukan jaminan."];
      window.qfLoadDash = async function(){
        const el = document.getElementById("qf-dash"); if (!el) return;
        let me, hi; try { [me, hi] = await Promise.all([fetch("/api/me?" + qfAuthQ()).then(r => r.json()), fetch("/api/history?" + qfAuthQ()).then(r => r.json())]); } catch (_) { return; }
        if (!me || !me.ok) return;
        const now = Date.now(), life = me.expiry && me.expiry - now > 3650 * 86400000, left = me.expiry ? Math.max(0, me.expiry - now) : 0;
        const tot = me.expiry && me.activatedAt ? me.expiry - me.activatedAt : 0, frac = life ? 1 : tot ? left / tot : 0;
        const ringCol = life || frac > .3 ? "#22C55E" : frac > .1 ? "#D4AF37" : "#EF4444";
        const leftTxt = !me.expiry ? "\u2014" : life ? "\u221e" : left > 86400000 ? Math.floor(left / 86400000) + (EN ? "d" : "h") : Math.floor(left / 3600000) + (EN ? "h" : "j");
        const hr = new Date().getHours(), greet = EN ? (hr < 12 ? "Good morning" : hr < 18 ? "Good afternoon" : "Good evening") : (hr < 11 ? "Selamat pagi" : hr < 15 ? "Selamat siang" : hr < 19 ? "Selamat sore" : "Selamat malam");
        const sm = (hi && hi.ok) ? hi.summary : { signals: 0, filled: 0, tp1Rate: null, slOnly: 0 }, items = (hi && hi.ok) ? hi.items : [];
        const col = o => /^TP/.test(o) && o.indexOf("SL") < 0 ? "#22C55E" : o === "SL" ? "#EF4444" : ["PENDING","WAITING","ACTIVE"].includes(o) ? "#D4AF37" : "rgba(255,255,255,.15)";
        const C = 2 * Math.PI * 34;
        const tip = QD_TIPS[Math.floor(now / 86400000) % QD_TIPS.length];
        const recent = items.slice(0, 4).map(h => '<div class="qd-row"><b>' + h.s + '</b><span style="color:' + (h.side === "SHORT" ? "#EF4444" : "#22C55E") + '">' + (h.side || "LONG") + '</span><span style="font-size:9px;color:var(--qf-dim)">' + new Date(h.t).toLocaleString(EN ? "en-GB" : "id-ID", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) + '</span><span style="color:' + col(h.out) + ';font-weight:900;font-size:9.5px">' + qfOutTxt(h.out) + '</span></div>').join("");
        el.innerHTML = '<div class="qd-c"><div class="qd-hi"><svg class="qd-ring" viewBox="0 0 84 84"><circle cx="42" cy="42" r="34" fill="none" stroke="rgba(255,255,255,.07)" stroke-width="7"/><circle cx="42" cy="42" r="34" fill="none" stroke="' + ringCol + '" stroke-width="7" stroke-linecap="round" stroke-dasharray="' + (C * frac).toFixed(1) + ' ' + C.toFixed(1) + '" transform="rotate(-90 42 42)" style="transition:stroke-dasharray 1s"/><text x="42" y="44" text-anchor="middle" font-size="17" font-weight="900" fill="#fff">' + leftTxt + '</text><text x="42" y="57" text-anchor="middle" font-size="7" fill="rgba(232,232,232,.6)">' + (EN ? "LEFT" : "SISA") + '</text></svg>'
          + '<div><h3>' + greet + ', ' + (me.user || "Trader") + '</h3><p>' + (life ? (EN ? "Lifetime access" : "Akses seumur hidup") : (EN ? "Access until " : "Akses sampai ") + (me.expiry ? new Date(me.expiry).toLocaleDateString(EN ? "en-GB" : "id-ID", { day: "numeric", month: "long", year: "numeric" }) : "\u2014")) + '</p><span class="qd-pl">' + me.plan + '</span></div></div>'
          + '<div class="qd-t"><div><b>' + me.scans + '</b><small>SCAN</small></div><div><b>' + sm.signals + '</b><small>' + (EN ? "SIGNALS" : "SINYAL") + '</small></div><div><b style="color:#22C55E">' + (sm.tp1Rate == null ? "\u2014" : Math.round(sm.tp1Rate * 100) + "%") + '</b><small>TP1 vs SL \u00b7 n=' + (sm.resolved != null ? sm.resolved : (sm.filled || 0)) + '</small></div><div><b style="color:#D4AF37">+' + me.refBonusDays + (EN ? "d" : "h") + '</b><small>BONUS REF</small></div></div>'
          + '<div class="qd-act"><button onclick="qfOpenHistory()">\u{1f4ca} ' + qfL("RIWAYAT", "HISTORY") + '</button><button onclick="qfOpenMe()">\u{1f464} ' + (EN ? "ACCOUNT" : "AKUN") + '</button><button onclick="qfOpenRef()">\u{1f381} REFERRAL</button><button onclick="openFAQ()">\u2753 FAQ</button></div></div>'
          + '<div class="qd-c"><div class="qd-h"><span>' + (EN ? "YOUR LAST SIGNALS" : "HASIL SINYAL TERAKHIR") + '</span><span>' + sm.filled + (EN ? " filled \u00b7 30d" : " ter-entry \u00b7 30h") + '</span></div>'
          + '<div class="qd-dots">' + (items.length ? items.slice(0, 24).reverse().map((h, i) => '<i title="' + h.s + ' ' + qfOutTxt(h.out) + '" style="background:' + col(h.out) + ';animation-delay:' + i * 25 + 'ms"></i>').join("") : '<span style="font-size:10px;color:var(--qf-dim)">' + (EN ? "No signals yet \u2014 run your first scan." : "Belum ada sinyal \u2014 lakukan scan pertama kamu.") + '</span>') + '</div>'
          + recent + '<div class="qd-tip">\u{1f4a1} ' + tip + '</div></div>';
        el.style.display = "";
      };

      /* ---- 1.8.0 my account ---- */
      window.qfOpenMe = async function(){
        const body = document.getElementById("qf-me-body"); body.textContent = qfL("Memuat\u2026", "Loading\u2026"); qfOpenModal("qf-me-modal");
        let j; try { j = await (await fetch("/api/me?" + qfAuthQ())).json(); } catch (_) { body.textContent = qfMsg("NETWORK_ERROR"); return; }
        if (!j.ok) { body.textContent = qfMsg(j.msg || "ERROR"); return; }
        const dt = v => v ? new Date(v).toLocaleString(EN ? "en-GB" : "id-ID", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "\u2014";
        const left = j.expiry ? j.expiry - Date.now() : 0, life = left > 3650 * 86400000;
        const total = j.expiry && j.activatedAt ? j.expiry - j.activatedAt : 0, used = total ? Math.min(100, Math.max(0, (Date.now() - j.activatedAt) / total * 100)) : 0;
        const leftTxt = !j.expiry ? "\u2014" : life ? qfL("SEUMUR HIDUP", "LIFETIME") : Math.floor(left / 86400000) + (EN ? "d " : " hari ") + Math.floor(left % 86400000 / 3600000) + (EN ? "h" : " jam");
        const wr = j.closed ? Math.round(j.wins / j.closed * 100) + "%" : "\u2014";
        const row = (a, b) => '<div class="qf-hrow"><span>' + a + '</span><b>' + b + '</b></div>';
        body.innerHTML = '<div style="text-align:center;margin-bottom:10px"><div style="font-size:18px;font-weight:900;color:#D4AF37">' + (j.user || j.key) + '</div><div style="font-size:10px;color:var(--qf-dim)">' + j.plan + " \u00b7 " + j.key + "</div></div>"
          + '<div style="font-size:10px;color:var(--qf-dim)">' + (EN ? "Time left" : "Sisa waktu") + ' <b style="color:#22C55E">' + leftTxt + '</b></div>'
          + '<div style="height:6px;background:rgba(255,255,255,.07);border-radius:9px;margin:5px 0 12px;overflow:hidden"><div style="height:100%;width:' + (life ? 2 : used).toFixed(1) + '%;background:linear-gradient(90deg,#22C55E,#D4AF37)"></div></div>'
          + '<div class="qf-hs"><div><b>' + j.scans + '</b><small>SCAN</small></div><div><b>' + j.signals + '</b><small>' + (EN ? "SIGNALS" : "SINYAL") + '</small></div><div><b style="color:#22C55E">' + wr + '</b><small>TP vs SL \u00b7 n=' + (j.closed || 0) + '</small></div><div><b>' + j.refCount + '</b><small>REFERRAL</small></div></div>'
          + row(EN ? "Activated" : "Aktif sejak", dt(j.activatedAt)) + row(EN ? "Expires" : "Berakhir", life ? qfL("SEUMUR HIDUP", "LIFETIME") : dt(j.expiry)) + row(EN ? "Last scan" : "Scan terakhir", dt(j.lastScan)) + row(EN ? "Logins" : "Jumlah login", j.logins) + row(EN ? "Referral bonus" : "Bonus referral", "+" + j.refBonusDays + (EN ? " days" : " hari"))
          + '<div style="font-size:9.5px;color:var(--qf-dim);margin-top:8px">' + (EN ? "This key is locked to this device. Need to move devices? Contact admin." : "Key ini terkunci ke perangkat ini. Mau pindah perangkat? Hubungi admin.") + "</div>";
      };
      // remember an incoming referral code until the visitor activates a key
      try { const rf = new URLSearchParams(location.search).get("ref"); if (rf) localStorage.setItem("QF_REF", rf.toUpperCase().slice(0, 12)); } catch (_) {}


      window.onload = async () => {
        qfLoadMarket(); setInterval(qfLoadMarket, 15000);
        // \u2705 Start LIVE header clock (ticking)
        startLiveHeaderClock();

        // \u2705 Restore last scan stamp for cards only
        try {
          const last = localStorage.getItem("QF_LAST_SCAN");
          window.__lastScanStamp = last || "SCAN --.--.---- --:-- -- GMT +7";
        } catch(_) {
          window.__lastScanStamp = "SCAN --.--.---- --:-- -- GMT +7";
        }

        // \u2705 Risk note language
        try{ const rn = document.getElementById("risk-note"); if(rn) rn.innerText = QF_RISK_NOTE; }catch(_){}

        const s = localStorage.getItem("FORGE_KEY");
        if(s){
          const r = await fetch("/api/verify?k=" + encodeURIComponent(s) + "&di=" + encodeURIComponent(getDI()));
          const j = await safeJson(r);
          if(j.ok){
            document.getElementById("disp-key").innerText = "KEY: " + s;
            qfLoadDash(); setInterval(qfLoadDash, 120000);
            if (j.scan_delay > 0) qfCooldown(j.scan_delay, j.plan === "VIP" ? 180 : 600);
            try {
              const last = JSON.parse(localStorage.getItem("QF_LAST_DATA") || "null");
              if (last && last.data && Date.now() - last.t < 24 * 3600000) { window.__lastScanStamp = last.stamp || window.__lastScanStamp; qfRenderCards(last.data); }
            } catch(_) {}

            setInterval(() => {
              const exp = j.expiry || 0;
              let ms = exp - Date.now();
              if (exp > 0 && ms < 0) { location.reload(); return; }
              ms = Math.max(0, ms);

              const dd = Math.floor(ms / 86400000);
              const hh = Math.floor((ms % 86400000) / 3600000);
              const mm = Math.floor((ms % 3600000) / 60000);
              const ss = Math.floor((ms % 60000) / 1000);
              const pad2 = (n)=>String(n).padStart(2,"0");

              const el = document.getElementById("expiry-timer");
              if(!el) return;

              if(dd > 3650){
                el.innerText = qfL("AKSES SEUMUR HIDUP", "LIFETIME ACCESS");
              }else if(dd > 0){
                el.innerText = dd + "D : " + pad2(hh) + "H : " + pad2(mm) + "M : " + pad2(ss) + "S";
              }else{
                el.innerText = pad2(hh) + "H : " + pad2(mm) + "M : " + pad2(ss) + "S";
              }
            }, 1000);
          } else {
            localStorage.removeItem("FORGE_KEY");
            location.reload();
          }
        } else {
          document.getElementById("lock").style.display="flex";
        }
      };
    </script>
    <script type="module">
      import * as THREE from "three";
      import { OrbitControls } from "three/addons/controls/OrbitControls.js";
      import { CSS2DRenderer, CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
      import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
      import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
      import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
      import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
      /* FORGE VISION 3D: the same AI + replay futures as a rotatable, clickable 3D fan (drag = rotate, pinch/scroll = zoom, tap = detail) */
      const HX = 0.13, FX = 0.52, YH = 13, ZW = 9;
      const COL = { y: 0xe9d84a, w: 0xdce2ea, red: 0xf0503c, grn: 0x3ddc84, dim: 0x3a3f48 };
      let R = null;
      function init(host){
        const renderer = new THREE.WebGLRenderer({ antialias: true }); renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
        renderer.domElement.style.cssText = "position:absolute;inset:0;width:100%;height:100%;touch-action:none"; host.appendChild(renderer.domElement);
        const css = new CSS2DRenderer(); css.domElement.style.cssText = "position:absolute;inset:0;pointer-events:none;overflow:hidden"; host.appendChild(css.domElement);
        const scene = new THREE.Scene(); scene.background = new THREE.Color(0x1a1f27); scene.fog = new THREE.Fog(0x1a1f27, 70, 150);
        const cam = new THREE.PerspectiveCamera(42, 1, 0.1, 400);
        const ctl = new OrbitControls(cam, renderer.domElement); ctl.enableDamping = true; ctl.dampingFactor = 0.07; ctl.maxDistance = 110; ctl.minDistance = 8;
        const comp = new EffectComposer(renderer); comp.addPass(new RenderPass(scene, cam));
        const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.38, 0.45, 0.35); comp.addPass(bloom); comp.addPass(new OutputPass());
        scene.add(new THREE.AmbientLight(0xffffff, 0.9)); const dl = new THREE.DirectionalLight(0xffffff, 1.2); dl.position.set(5, 20, 12); scene.add(dl);
        R = { host, renderer, css, scene, cam, ctl, comp, bloom, world: new THREE.Group(), S: null, mode: "all", tour: true, tourT: 0, fly: null, revealAt: 0, sel: null, w: 0, h: 0 };
        scene.add(R.world);
        const ui = document.createElement("div"); ui.className = "fv3-ui";
        ui.innerHTML = '<button data-v="3d">3D</button><button data-v="2d">2D</button><button data-v="tour" class="on">TOUR</button><button data-v="replay">\u25b6</button>';
        ui.onclick = e => { const b = e.target.closest("button"); if (!b) return; const v = b.dataset.v;
          if (v === "tour") setTour(!R.tour); else if (v === "replay") R.revealAt = performance.now(); else { setTour(false); setCam(v); } };
        host.appendChild(ui); R.ui = ui;
        const tip = document.createElement("div"); tip.className = "fv3-tip"; host.appendChild(tip); R.tip = tip;
        const det = document.createElement("div"); det.className = "fv3-det"; host.appendChild(det); R.det = det;
        bindPick();
        const loop = () => { requestAnimationFrame(loop); frame(); }; loop();
      }
      function setTour(on){ R.tour = on; R.ui.querySelector('[data-v="tour"]').classList.toggle("on", on); }
      function lbl(html, cls, pos){ const d = document.createElement("div"); d.className = "fv3-l " + (cls || ""); d.innerHTML = html; const o = new CSS2DObject(d); o.position.copy(pos); R.world.add(o); return o; }
      const fmt = v => v >= 1000 ? v.toLocaleString("en-US", { maximumFractionDigits: 1 }) : v >= 1 ? v.toFixed(3) : v.toPrecision(4);
      const pct = v => (v >= 0 ? "+" : "") + (v * 100).toFixed(2) + "%";
      function clear(){
        R.scene.remove(R.world); R.world.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
        R.css.domElement.querySelectorAll(".fv3-l").forEach(e => e.remove()); R.world = new THREE.Group(); R.scene.add(R.world); R.sel = null; R.det.style.display = "none";
      }
      function build(d, plan, out){
        clear();
        const now = d.now, hist = d.hist.slice(-120), H = d.hours, ai = d.ai.paths, rp = d.replay.paths;
        const ends = rp.concat(ai).map(p => p[p.length - 1] / now - 1).sort((a, b) => a - b), q = f => ends[Math.min(ends.length - 1, Math.floor(f * ends.length))];
        const h48 = hist.slice(-10), lvp = [plan.stop, plan.target].map(v => v / now - 1);
        const lo = Math.min(q(0.03), ...h48.map(r => r[3] / now - 1), ...lvp, 0), hi = Math.max(q(0.97), ...h48.map(r => r[2] / now - 1), ...lvp, 0);
        const K = YH / Math.max(0.004, hi - lo), y0 = -((hi + lo) / 2) * K, Y = p => (p / now - 1) * K + y0;
        const XH = i => -(hist.length - 1 - i) * HX, XF = h => (h + 1) * FX;
        const S = { now, Y, XH, XF, H, hist, plan, out, d };
        const W = R.world;
        const grid = new THREE.GridHelper(120, 60, 0x333944, 0x262b33); grid.position.set(4, Y(now * (1 + lo)) - 1.2, 0); W.add(grid);
        const by = grid.position.y;
        [-96, -72, -48, -24].forEach(h => lbl(h + "h", "ax", new THREE.Vector3(XH(hist.length - 1 + h), by, ZW / 2 + 1)));
        lbl("NOW", "ax", new THREE.Vector3(0, by, ZW / 2 + 1));
        [12, 24, 36, 48].forEach(h => lbl("+" + h + "h", "ax", new THREE.Vector3(XF(h - 1), by, ZW / 2 + 1)));
        lbl("FORECAST \u00b7 next " + H + "h \u2192", "ax y", new THREE.Vector3(XF(H / 2), by - 0.9, ZW / 2 + 1));
        const wall = new THREE.Mesh(new THREE.PlaneGeometry(ZW + 2, YH + 4), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.025, side: THREE.DoubleSide, depthWrite: false }));
        wall.rotation.y = Math.PI / 2; wall.position.set(0, y0, 0); W.add(wall);
        const n = hist.length, body = new THREE.InstancedMesh(new THREE.BoxGeometry(HX * 0.7, 1, 0.35), new THREE.MeshStandardMaterial({ roughness: 0.5 }), n);
        const wick = new THREE.InstancedMesh(new THREE.BoxGeometry(0.025, 1, 0.025), new THREE.MeshBasicMaterial({ color: 0x8a909a }), n);
        const m = new THREE.Matrix4(), c = new THREE.Color();
        hist.forEach((r, i) => { const top = Math.max(Y(r[1]), Y(r[4])), bot = Math.min(Y(r[1]), Y(r[4]));
          m.makeScale(1, Math.max(0.03, top - bot), 1).setPosition(XH(i), (top + bot) / 2, 0); body.setMatrixAt(i, m); body.setColorAt(i, c.set(r[4] >= r[1] ? 0xf3f5f8 : 0x4a505b));
          m.makeScale(1, Math.max(0.03, Y(r[2]) - Y(r[3])), 1).setPosition(XH(i), (Y(r[2]) + Y(r[3])) / 2, 0); wick.setMatrixAt(i, m); });
        W.add(wick, body); S.candles = body;
        const np = new THREE.Vector3(0, Y(now), 0);
        const dot = new THREE.Mesh(new THREE.SphereGeometry(0.16, 24, 16), new THREE.MeshBasicMaterial({ color: 0xffffff })); dot.position.copy(np); W.add(dot);
        S.ring = new THREE.Mesh(new THREE.RingGeometry(0.28, 0.34, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, side: THREE.DoubleSide })); S.ring.position.copy(np); W.add(S.ring);
        lbl("NOW $" + fmt(now) + "<small>" + (__QF_LANG === "EN" ? "prediction starts here" : "prediksi mulai di sini") + " \u2198</small>", "now", np.clone().add(new THREE.Vector3(-2.2, 2.2, 0)));
        const mk = (paths, src) => {
          const N = paths.length, zr = new Float32Array(N);
          paths.map((p, i) => [p[p.length - 1], i]).sort((a, b) => a[0] - b[0]).forEach((e, k) => { zr[e[1]] = (k / Math.max(1, N - 1) - 0.5) * ZW; });
          const pos = new Float32Array(H * N * 6), pts = [];
          for (let h = 0; h < H; h++) for (let i = 0; i < N; i++) { const p = paths[i];
            pos.set([h === 0 ? 0 : XF(h - 1), h === 0 ? Y(now) : Y(p[h - 1]), zr[i] * h / H, XF(h), Y(p[h]), zr[i] * (h + 1) / H], (h * N + i) * 6); }
          paths.forEach((p, i) => pts.push(XF(H - 1), Y(p[H - 1]), zr[i]));
          const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(H * N * 6), 3));
          const ls = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: src === "ai" ? 0.9 : 0.22, depthWrite: false, blending: THREE.AdditiveBlending })); W.add(ls);
          const pg = new THREE.BufferGeometry(); pg.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3)); pg.setAttribute("color", new THREE.BufferAttribute(new Float32Array(N * 3), 3));
          const cloud = new THREE.Points(pg, new THREE.PointsMaterial({ size: src === "ai" ? 0.22 : 0.12, vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })); W.add(cloud);
          return { ls, cloud, N, paths, zr, src, out: src === "ai" ? out.ai : out.rp };
        };
        S.rp = mk(rp, "rp"); S.ai = mk(ai, "ai");
        const band = (arr, color, name, z) => { W.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([np.clone()].concat(arr.map((v, h) => new THREE.Vector3(XF(h), Y(v), z)))), new THREE.LineBasicMaterial({ color })));
          lbl(name + " " + fmt(arr[H - 1]), "pc", new THREE.Vector3(XF(H - 1) + 0.6, Y(arr[H - 1]), z)); };
        const b = d.ai.band; band(b[0], 0xffffff, "p10", 0); band(b[1], 0xffffff, "p50", 0); band(b[2], 0xffffff, "p90", 0);
        const wallAt = (price, color, cls, txt) => {
          const g = new THREE.PlaneGeometry(XF(H - 1) + 0.6, ZW + 1), mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.09, side: THREE.DoubleSide, depthWrite: false }));
          mesh.rotation.x = -Math.PI / 2; mesh.position.set((XF(H - 1) + 0.6) / 2 - 0.3, Y(price), 0); W.add(mesh);
          const e = new THREE.LineSegments(new THREE.EdgesGeometry(g), new THREE.LineBasicMaterial({ color })); e.rotation.copy(mesh.rotation); e.position.copy(mesh.position); W.add(e);
          lbl(txt + " " + fmt(price), cls, new THREE.Vector3(XF(H / 2), Y(price) + 0.35, -ZW / 2)); return [mesh, e];
        };
        S.levels = wallAt(plan.stop, COL.red, "stop", "stop").concat(wallAt(plan.target, COL.grn, "tgt", "target"));
        R.S = S; recolor(); R.revealAt = performance.now(); setCam("3d", true);
      }
      function colorOf(set, i, mode){
        const p = set.paths[i], end = p[p.length - 1] / R.S.now - 1, k = set.out[i].k, down = R.S.d.ai["24"].pUp < 0.5;
        if (mode === "candles") return null;
        if (mode === "ai" && set.src !== "ai") return null;
        if (mode === "replay" && set.src === "ai") return null;
        if (mode === "stop") return new THREE.Color(k === "stop" ? COL.red : COL.dim);
        if (mode === "outcome") return new THREE.Color(k === "stop" ? COL.red : k === "target" ? COL.y : COL.dim);
        if (set.src === "ai") return new THREE.Color(COL.y);
        return new THREE.Color(mode === "replay" || mode === "plan" ? COL.w : (down === end < 0 ? COL.y : COL.w));
      }
      function recolor(){
        const S = R.S, mode = R.mode; if (!S) return;
        if (S.hl) { R.world.remove(S.hl); S.hl.geometry.dispose(); S.hl = null; }
        if (R.sel) { const p = R.sel.set.paths[R.sel.i], z = R.sel.set.zr[R.sel.i];
          S.hl = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, S.Y(S.now), 0)].concat(p.map((v, h) => new THREE.Vector3(S.XF(h), S.Y(v), z * (h + 1) / S.H)))), new THREE.LineBasicMaterial({ color: 0xffd84a })); R.world.add(S.hl); }
        for (const set of [S.rp, S.ai]) {
          const ca = set.ls.geometry.attributes.color, cc = set.cloud.geometry.attributes.color, N = set.N, H = S.H;
          for (let i = 0; i < N; i++) {
            let c = colorOf(set, i, mode); const hide = !c; if (hide) c = new THREE.Color(0); if (R.sel && R.sel.set === set && R.sel.i !== i) c.multiplyScalar(0.35);
            for (let h = 0; h < H; h++) { const f = hide ? 0 : 0.55 + 0.45 * h / H; ca.array.set([c.r * f, c.g * f, c.b * f, c.r, c.g, c.b], (h * N + i) * 6); }
            cc.array.set([c.r, c.g, c.b], i * 3);
          }
          ca.needsUpdate = true; cc.needsUpdate = true;
        }
        S.levels.forEach(o => { o.visible = mode === "plan" || mode === "stop" || mode === "outcome"; });
      }
      function setCam(v, instant){
        const tg = new THREE.Vector3(3, R.S ? R.S.Y(R.S.now) : 0, 0), narrow = R.w < 600;
        const pos = v === "2d" ? new THREE.Vector3(3, tg.y, narrow ? 52 : 40) : new THREE.Vector3(-14, tg.y + 13, narrow ? 40 : 30);
        if (instant) { R.cam.position.copy(pos); R.ctl.target.copy(tg); } else R.fly = { a: R.cam.position.clone(), b: pos, ta: R.ctl.target.clone(), tb: tg, t: 0 };
      }
      const ray = new THREE.Raycaster(); ray.params.Line.threshold = 0.12; const mv = new THREE.Vector2();
      function pick(ev){
        const S = R.S; if (!S) return null; const r = R.renderer.domElement.getBoundingClientRect();
        mv.set((ev.clientX - r.left) / r.width * 2 - 1, -(ev.clientY - r.top) / r.height * 2 + 1); ray.setFromCamera(mv, R.cam);
        const hit = ray.intersectObjects([S.candles, S.ai.ls, S.rp.ls], false)[0]; if (!hit) return null;
        if (hit.object === S.candles) return { kind: "candle", i: hit.instanceId };
        const set = hit.object === S.ai.ls ? S.ai : S.rp, seg = Math.floor(hit.index / 2), i = seg % set.N;
        if (!colorOf(set, i, R.mode)) return null; return { kind: "path", set, i, h: Math.floor(seg / set.N) };
      }
      function bindPick(){
        const el = R.renderer.domElement; let down = null;
        el.addEventListener("pointermove", ev => { if (ev.pointerType !== "mouse") return; const p = pick(ev), tip = R.tip; if (!p) { tip.style.display = "none"; el.style.cursor = "grab"; return; }
          el.style.cursor = "pointer"; const r = R.host.getBoundingClientRect(); tip.style.display = "block"; tip.style.left = (ev.clientX - r.left + 12) + "px"; tip.style.top = (ev.clientY - r.top + 10) + "px";
          if (p.kind === "candle") { const c = R.S.hist[p.i]; tip.textContent = new Date(c[0]).toISOString().slice(5, 16).replace("T", " ") + " \u00b7 O " + fmt(c[1]) + " H " + fmt(c[2]) + " L " + fmt(c[3]) + " C " + fmt(c[4]); }
          else { const v = p.set.paths[p.i][p.h]; tip.textContent = (p.set.src === "ai" ? "AI " : "path ") + String(p.i).padStart(4, "0") + " \u00b7 h+" + (p.h + 1) + " \u00b7 " + fmt(v) + " (" + pct(v / R.S.now - 1) + ")"; } });
        el.addEventListener("pointerdown", ev => { down = [ev.clientX, ev.clientY]; setTour(false); });
        el.addEventListener("pointerup", ev => {
          if (!down || Math.hypot(ev.clientX - down[0], ev.clientY - down[1]) > 6) return;
          const p = pick(ev), det = R.det, S = R.S; if (!p) { R.sel = null; det.style.display = "none"; recolor(); return; }
          const kv = (a, b) => '<div class="kv"><span>' + a + "</span><b>" + b + "</b></div>", x = '<span class="x">\u2715</span>';
          if (p.kind === "candle") { const c = S.hist[p.i]; R.sel = null; recolor();
            det.innerHTML = "<h4>CANDLE 1H" + x + "</h4>" + kv("UTC", new Date(c[0]).toISOString().slice(0, 16).replace("T", " ")) + kv("Open", fmt(c[1])) + kv("High", fmt(c[2])) + kv("Low", fmt(c[3])) + kv("Close", fmt(c[4])) + kv("Move", pct(c[4] / c[1] - 1)) + kv("Volume", fmt(c[5] || 0)); }
          else { R.sel = p; recolor(); const pth = p.set.paths[p.i], end = pth[pth.length - 1], o = p.set.out[p.i];
            const oc = o.k === "target" ? '<span style="color:#E9D84A">TARGET h+' + o.h + "</span>" : o.k === "stop" ? '<span style="color:#F0503C">STOP h+' + o.h + "</span>" : "OPEN";
            det.innerHTML = "<h4>" + (p.set.src === "ai" ? "AI FUTURE " : "REPLAY PATH ") + String(p.i).padStart(4, "0") + x + "</h4>"
              + kv("Source", p.set.src === "ai" ? "Kronos-small AI" : "Replay \u00b7 30 days") + kv("+" + S.H + "h", fmt(end) + " (" + pct(end / S.now - 1) + ")")
              + kv("High", fmt(Math.max(...pth)) + " (" + pct(Math.max(...pth) / S.now - 1) + ")") + kv("Low", fmt(Math.min(...pth)) + " (" + pct(Math.min(...pth) / S.now - 1) + ")")
              + kv("Plan " + S.plan.side, oc) + '<div class="nt">' + (__QF_LANG === "EN" ? "1 of " + (S.rp.N + S.ai.N) + " simulated futures \u00b7 not a prediction" : "1 dari " + (S.rp.N + S.ai.N) + " masa depan simulasi \u00b7 bukan ramalan") + "</div>"; }
          det.style.display = "block"; det.querySelector(".x").onclick = () => { det.style.display = "none"; R.sel = null; recolor(); };
        });
      }
      function frame(){
        const w = R.host.clientWidth, h = R.host.clientHeight; if (!w || !h) return;
        if (w !== R.w || h !== R.h) { R.w = w; R.h = h; R.renderer.setSize(w, h, false); R.css.setSize(w, h); R.comp.setSize(w, h); R.bloom.setSize(w, h); R.cam.aspect = w / h; R.cam.updateProjectionMatrix(); }
        const S = R.S;
        if (S) {
          const e = 1 - Math.pow(1 - Math.min(1, (performance.now() - R.revealAt) / 3200), 3);
          for (const set of [S.rp, S.ai]) { set.ls.geometry.setDrawRange(0, Math.floor(e * S.H) * set.N * 2 + 2 * set.N); set.cloud.material.opacity = e > 0.97 ? 0.9 : 0; }
          const t = performance.now() / 1000; S.ring.scale.setScalar(1 + 0.35 * Math.sin(t * 3)); S.ring.material.opacity = 0.6 - 0.3 * Math.sin(t * 3); S.ring.lookAt(R.cam.position);
          if (R.tour && !R.fly) { R.tourT += 0.004; const tg = R.ctl.target, r = R.w < 600 ? 44 : 34; R.cam.position.set(tg.x + Math.sin(R.tourT) * r * 0.75 - 4, tg.y + 9 + Math.sin(R.tourT * 0.7) * 5, tg.z + Math.cos(R.tourT) * r); }
          if (R.fly) { const f = R.fly; f.t = Math.min(1, f.t + 0.02); const k = f.t * f.t * (3 - 2 * f.t); R.cam.position.lerpVectors(f.a, f.b, k); R.ctl.target.lerpVectors(f.ta, f.tb, k); if (f.t >= 1) R.fly = null; }
        }
        R.ctl.update(); R.comp.render(); R.css.render(R.scene, R.cam);
      }
      window.FV3D = {
        ok: true,
        set(host, d, plan, out){ try { if (!R) init(host); build(d, plan, out); return true; } catch (e) { console.error(e); return false; } },
        mode(m){ if (!R || !R.S || R.mode === m) return; R.mode = m; recolor(); if (m !== "candles") R.revealAt = performance.now(); },
        zoom(f){ if (!R) return; setTour(false); R.fly = null;
          if (!f) { setCam("3d"); return; }
          const v = R.cam.position.clone().sub(R.ctl.target).multiplyScalar(f), L = v.length();
          if (L < R.ctl.minDistance) v.setLength(R.ctl.minDistance); else if (L > R.ctl.maxDistance) v.setLength(R.ctl.maxDistance);
          R.cam.position.copy(R.ctl.target).add(v); R.ctl.update(); }
      };
    </script>
  </body></html>`;
}
