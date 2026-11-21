/* ===================== PART 1/4 =====================
 * PROJECT: QUANTUM FORGE\u2122 (BETA)
 * VERSION: 1.5.1-BETA (Stable + LONG/SHORT + Indicator-Anchored + Security hardening)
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
  LAYER_GAP: 0.0175,                 // 1.4.4 deterministic entry layer gap
  SL_PCT: 0.09,                      // 1.4.4 deterministic SL distance from Avg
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

      if (path === "/api/market") {
        const cache = caches.default;
        const ck = new Request("https://quantumforge.app/__market_v1");
        const hit = await cache.match(ck);
        if (hit) return hit;
        const fx = await fetchJsonTimeout(BYBIT_TICKERS, 8000);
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
  let fx = await fetchJsonTimeout(BYBIT_TICKERS, 9000);
  if (!fx.ok) fx = await fetchJsonTimeout(BYBIT_TICKERS, 9000);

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
  const picked = top.slice(0, 6);

  const out = [];
  for (const x of picked) {
    const klineUrl = `https://api.bybit.com/v5/market/kline?category=linear&symbol=${encodeURIComponent(x.sym)}&interval=${KLINE_INTERVAL}&limit=${KLINE_LIMIT}`;
    const kx = await fetchJsonTimeout(klineUrl, 9000);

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
    const minPullback = clamp(0.012, 0.040, 0.006 + atrPct * 1.25);
    const maxPullback = clamp(minPullback + 0.015, 0.085, 0.020 + atrPct * 2.80);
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

  // \u2705 write last-good cache for resilience
  await writeLastGoodScan(env, k, di, out);

  return json({ ok:true, data: out });
}

/* ===================== 1.8.3 GRADE (A/B/C) = chance to reach TP1 ===================== */
// Heuristic score from checkable facts. Not a promise \u2014 LAB/backtest decide if weights stay.
function gradeSignal({ side, price, e1, avg, sl, tp1, atrPct, midBB, lowBB, upBB, rank, reg }) {
  // 1.8.3 (LAB 2026-11-10): grade = chance to reach TP1 once filled (1-year backtest, last 3 months unseen:
  // A ~84%, B ~77%, C ~67%). The old score ranked fill likelihood and was inverted for winning.
  const isS = side === "SHORT", why = [];
  let score = 0;
  const rr = Math.abs(tp1 - avg) / Math.max(1e-12, Math.abs(avg - sl));
  score += rr < 0.3 ? 35 : rr < 0.45 ? 25 : rr < 0.6 ? 12 : 0;
  why.push("TP1 " + (rr < 0.3 ? "close" : rr < 0.6 ? "medium" : "far") + " (R:R " + rr.toFixed(2) + ")");
  if (upBB && lowBB && upBB > lowBB) {
    const pos = (price - lowBB) / (upBB - lowBB), stretched = isS ? pos >= 0.6 : pos <= 0.4, half = isS ? pos >= 0.45 : pos <= 0.55;
    score += stretched ? 0 : half ? 12 : 30;
    why.push(stretched ? "price already at the band" : "room before the band");
  }
  const dist = Math.abs(e1 - price) / price;
  score += dist > 0.05 ? 20 : dist <= 0.015 ? 14 : 6;
  why.push("E1 " + (dist * 100).toFixed(1) + "% away");
  if (rank <= 30) { score += 15; why.push("top-30 liquidity"); } else if (rank <= 80) score += 8;
  const grade = score >= 70 ? "A" : score >= 45 ? "B" : "C";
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
  const done = hist.filter(h => h.out && !["PENDING","WAITING","ACTIVE"].includes(h.out));
  const wins = done.filter(h => /^TP/.test(h.out)).length;
  return json({ ok:true, key: k, plan: (kd.plan || inferPlanFromKey(k)).toUpperCase(), user: kd.user || "",
    createdAt: kd.createdAt || 0, activatedAt: kd.activatedAt || 0, expiry: kd.expiry || 0,
    scans: kd.scans || 0, logins: kd.logins || 0, lastScan: kd.lastScan || 0, signals: hist.length,
    closed: done.length, wins, refCount: kd.refCount || 0, refBonusDays: Math.round((kd.refBonusMs || 0) / 86400000) });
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
  const kpi = T ? [["Win rate", P(T.wr), T.wins + " / " + T.filled + " trade"], ["Kena TP1", P(T.tp1), "dari trade yang ter-entry"], ["Rata-rata / trade", T.avgRet == null ? "-" : S(T.avgRet), "1x, sudah termasuk fee"], ["Profit factor", T.pf ? T.pf.toFixed(2) : "-", "untung kotor / rugi kotor"], ["Sinyal tercatat", String(T.signals), T.finished + " selesai \u00b7 " + (T.finished - T.filled) + " tidak ter-entry"]] : [];
  const rows = T ? (T.recent || []).map(r => '<tr><td>' + d(r.t) + '</td><td><b>' + esc(r.s) + '</b></td><td class="' + (r.side === "SHORT" ? "sh" : "lg") + '">' + esc(r.side || "LONG") + '</td><td>' + esc(r.res) + '</td><td class="' + (r.ret >= 0 ? "up" : "dn") + '">' + S(r.ret) + '</td></tr>').join("") : "";
  return '<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Track Record \u00b7 Quantum Forge</title>'
    + '<style>:root{--bg:#05080c;--card:#0c1218;--tx:#eef2f7;--mu:#8a94a3;--em:#22C55E;--red:#F43F5E;--gold:#E8C35A}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--tx);font:15px/1.5 Inter,system-ui,sans-serif}'
    + '.w{max-width:980px;margin:0 auto;padding:28px 16px}h1{font-size:26px;margin:0 0 4px;letter-spacing:.5px}h1 b{color:var(--gold)}.sub{color:var(--mu);margin:0 0 22px}'
    + '.k{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin-bottom:22px}.k div{background:var(--card);border:1px solid rgba(255,255,255,.07);border-radius:12px;padding:14px}.k label{display:block;font-size:11px;color:var(--mu);text-transform:uppercase;letter-spacing:1px}.k b{font-size:24px;color:var(--gold)}.k small{display:block;color:var(--mu);font-size:12px}'
    + '.t{overflow-x:auto;background:var(--card);border:1px solid rgba(255,255,255,.07);border-radius:12px}table{width:100%;border-collapse:collapse;font-size:13px}th,td{padding:9px 12px;text-align:left;border-bottom:1px solid rgba(255,255,255,.05);white-space:nowrap}th{color:var(--mu);font-weight:600;font-size:11px;text-transform:uppercase}.up{color:var(--em)}.dn{color:var(--red)}.lg{color:var(--em)}.sh{color:var(--red)}'
    + '.note{color:var(--mu);font-size:12px;margin-top:16px}a{color:var(--gold)}</style></head><body><div class="w">'
    + '<h1>QUANTUM <b>FORGE</b> \u00b7 Track Record</h1><p class="sub">Setiap sinyal QF dicatat persis seperti yang tampil di kartu: 1/3 di tiap entry, SL dan TP dari kartu, leverage 1x, fee sudah dihitung. Menang dan kalah ditampilkan apa adanya.</p>'
    + (T ? '<div class="k">' + kpi.map(k => '<div><label>' + k[0] + '</label><b>' + k[1] + '</b><small>' + k[2] + '</small></div>').join("") + '</div>'
      + '<div class="t"><table><tr><th>Waktu sinyal (WIB)</th><th>Coin</th><th>Arah</th><th>Hasil</th><th>Return 1x</th></tr>' + (rows || '<tr><td colspan="5">Belum ada trade selesai.</td></tr>') + '</table></div>'
      + '<p class="note">Dicatat sejak ' + (T.since ? d(T.since) : "-") + ' WIB \u00b7 diperbarui ' + d(T.at) + ' WIB (tiap jam). Paper trading, bukan saran keuangan; hasil masa lalu tidak menjamin hasil berikutnya.</p>'
      : '<p>Data track record sedang disiapkan. Coba lagi sebentar lagi.</p>')
    + '<p class="note"><a href="/">\u2190 Kembali ke Quantum Forge</a></p></div></body></html>';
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
    const fx = await fetchJsonTimeout(BYBIT_TICKERS, 8000);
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
    const kx = await fetchJsonTimeout("https://api.bybit.com/v5/market/kline?category=linear&symbol=" + sym + "USDT&interval=" + tf + "&limit=90", 8000);
    if (!kx.ok || !kx.json || !kx.json.result || !Array.isArray(kx.json.result.list)) return null;
    return { ok:true, c: kx.json.result.list.map(r => [+r[0], +r[1], +r[2], +r[3], +r[4], +r[5]]).reverse() };
  });
}

// BTC regime for the header pill (same rules as the lab)
async function btcRegime() {
  const kx = await fetchJsonTimeout("https://api.bybit.com/v5/market/kline?category=linear&symbol=BTCUSDT&interval=60&limit=200", 7000);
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
  const kx = await fetchJsonTimeout("https://api.bybit.com/v5/market/kline?category=linear&symbol=" + h.s + "USDT&interval=60&start=" + h.t + "&limit=200", 8000);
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
  return json({ ok:true, summary: { signals: rec.length, filled: filled.length, tp1, tp1Rate: filled.length ? tp1 / filled.length : null, slOnly, pending: rec.filter(h => !h.done).length },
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
  return new Response(`<!DOCTYPE html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=0"/><title>FORGE ADMIN</title><style>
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
      </div>
    </div>

    <div id="v-keys" style="display:none">
      <div class="card" style="margin-bottom:10px"><h3>Generate key</h3><div class="tools">
        <select id="dur"><option value="1440">1 hari</option><option value="10080">7 hari</option><option value="43200" selected>30 hari</option><option value="129600">90 hari</option><option value="5256000">LIFETIME (10 thn)</option><option value="x">Custom (menit)\u2026</option></select>
        <input id="code" placeholder="(Opsional) BETA123 / DAILY" style="flex:1;min-width:160px">
        <button class="btn" onclick="addKey()">GENERATE</button></div>
        <div class="tools" style="margin-top:8px"><input id="bulkN" type="number" value="25" min="1" max="100" style="width:80px"><input id="bulkM" type="number" value="10000" min="1" style="width:110px"><span class="muted" style="align-self:center">key \u00d7 menit</span>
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
    async function api(path, post){ const r = await fetch(path, { method: post ? "POST" : "GET", headers: { Authorization: TOKEN } });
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
      const vis = (() => { const b = Math.floor(n / 300000); let x = Math.sin(b * 12.9898) * 43758.5453; x -= Math.floor(x); return 20 + Math.floor(x * 31); })();   // visual only: 20-50, changes every 5 min
      const kp = [["Online sekarang", cnt("online") + agOn + vis, split(cnt("online") + vis, agOn), "var(--em)"], ["Aktif 24 jam", active24 + ag24, split(active24, ag24), ""], ["Scan hari ini", last.n + agScan, split(last.n, agScan) + " \u00b7 " + week + " / 7 hari", "var(--gold)"],
        ["Key aktif", cnt("active") + cnt("online"), cnt("unused") + " belum dipakai", ""], ["Expired", cnt("expired"), "siap ditawari perpanjang", "var(--red)"], ["Suspended", cnt("suspended"), "diblokir sementara", "#f59e0b"]];
      if (!live || !$("kpis").children.length) $("kpis").innerHTML = kp.map((k, i) => '<div class="card kpi" style="animation-delay:' + i * 60 + 'ms"><label>' + k[0] + '</label><b style="color:' + (k[3] || "inherit") + '" data-v="0">0</b><small>' + k[2] + '</small></div>').join("");
      [...$("kpis").querySelectorAll("b")].forEach((b, i) => countUp(b, kp[i][1]));
      if (!live) { const max = Math.max(1, ...days.map(d => d.n + (d.a || 0)));
        $("bars").innerHTML = days.map((d, i) => { const t = d.n + (d.a || 0); return '<div title="' + d.d + ": " + d.n + " user + " + (d.a || 0) + ' agent" style="height:' + Math.max(3, t / max * 100) + '%;animation-delay:' + i * 40 + 'ms;background:linear-gradient(0deg,rgba(212,175,55,.75) ' + (t ? (d.a || 0) / t * 100 : 0) + '%,var(--em) ' + (t ? (d.a || 0) / t * 100 : 0) + '%,rgba(34,197,94,.3))"><span>' + (t || "") + '</span><em>' + d.d.slice(8) + '</em></div>'; }).join(""); }
      $("feed").innerHTML = FEED.length ? FEED.slice(0, 40).map(e => { const k = KEYS.find(x => x.name === e.k); return '<div class="ev"><span class="tag t-' + esc(e.type) + '">' + esc(e.type) + '</span><span><b>' + esc(String((k && k.user) || e.k).replace(/ \u00b7 paper$/i, "")) + '</b> <span class="muted">' + esc(e.type === "AGENT" ? "" : (e.plan || "")) + (e.c ? " \u00b7 " + esc(e.c) : "") + (e.s ? (e.type === "AGENT" ? "" : " \u00b7 ") + esc(e.s) : "") + '</span></span><time>' + ago(e.t) + '</time></div>'; }).join("") : '<div class="muted">Belum ada aktivitas. Feed mulai terisi setelah versi ini di-deploy.</div>';
      const act = KEYS.filter(k => ["active", "online"].includes(status(k))), plans = { VIP: 0, DAILY: 0, BETA: 0 }; act.forEach(k => plans[k.plan] = (plans[k.plan] || 0) + 1);
      const col = { VIP: "#D4AF37", DAILY: "#38bdf8", BETA: "#22C55E" }, tot = Math.max(1, act.length); let off = 0;
      const arcs = Object.keys(plans).map(p => { const f = plans[p] / tot, a = '<circle r="15.9" cx="20" cy="20" fill="none" stroke="' + col[p] + '" stroke-width="5" stroke-dasharray="' + (f * 100) + ' ' + (100 - f * 100) + '" stroke-dashoffset="' + (25 - off) + '"/>'; off += f * 100; return a; }).join("");
      $("donut").innerHTML = '<svg viewBox="0 0 40 40"><circle r="15.9" cx="20" cy="20" fill="none" stroke="rgba(255,255,255,.06)" stroke-width="5"/>' + arcs + '<text x="20" y="22" text-anchor="middle" font-size="7" font-weight="900" fill="#fff">' + act.length + '</text></svg><div class="leg">' + Object.keys(plans).map(p => '<div><i style="background:' + col[p] + '"></i>' + p + ' <b>' + plans[p] + '</b></div>').join("") + '</div>';
      const top = KEYS.filter(k => k.scans > 0).sort((a, b) => b.scans - a.scans).slice(0, 6), mx = Math.max(1, ...top.map(k => k.scans));
      $("topu").innerHTML = top.length ? top.map((k, i) => '<div class="row"><b>' + (i + 1) + '.</b> ' + esc(String(k.user || k.name).replace(/ \u00b7 paper$/i, "")) + ' <span class="pill ' + k.plan + '">' + k.plan + '</span><span class="r" style="width:40%"><div class="bar" style="margin:0"><i style="width:' + (k.scans / mx * 100) + '%"></i></div></span><b>' + k.scans + '</b></div>').join("") : '<div class="muted">Belum ada data scan per user.</div>';
      const soon = KEYS.filter(k => !k.suspended && k.expiry > n && k.expiry < n + 3 * DAY).sort((a, b) => a.expiry - b.expiry);
      $("soon").innerHTML = soon.length ? soon.map(k => { const h = Math.round((k.expiry - n) / 3600000), ph = (k.phone || "").replace(/[^0-9]/g, "").replace(/^0/, "62");
        const msg = encodeURIComponent("Halo " + (k.user || "") + ", akses QUANTUM FORGE kamu (" + k.name + ") akan habis dalam " + h + " jam. Mau diperpanjang?");
        return '<div class="row"><b>' + esc(k.user || k.name) + '</b><span style="color:var(--red)">' + h + ' jam</span><span class="r">' + (ph ? '<a class="wa" target="_blank" href="https://wa.me/' + ph + '?text=' + msg + '">WHATSAPP</a>' : '<span class="muted">no HP</span>') + '</span></div>'; }).join("") : '<div class="muted">Tidak ada.</div>';
      let rev = 0; KEYS.filter(k => k.activatedAt > n - 30 * DAY).forEach(k => { if (k.plan === "VIP") rev += PRICE.VIP; else if (k.plan === "DAILY") rev += PRICE.DAILY * Math.max(1, Math.round((k.durationMs || DAY) / DAY)); });
      const refs = KEYS.filter(k => k.refCount > 0).sort((a, b) => b.refCount - a.refCount).slice(0, 4);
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
      if (!confirm("Buat " + n + " key VIP \u00d7 " + m + " menit?")) return; const out = [];
      let err = ""; for (let i = 0; i < n; i++) { const d = await api("/api/admin/add?min=" + m, true); if (d.ok) out.push(d.key); else { err = d.detail || d.msg || "ERROR"; break; } $("bulkOut").style.display = "block"; $("bulkOut").textContent = "Membuat " + out.length + "/" + n + "\u2026"; }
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
  <script type="importmap">{ "imports": { "three": "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js", "three/addons/": "https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/" } }</script>
  <style>
  :root{--emerald:#22C55E;--bg:#050505;--card:#121417;--border:rgba(255,255,255,0.08);--text-main:#E8EDF3;--text-dim:rgba(232,232,232,0.6);--red:#EF4444;--gold:#D4AF37}
  body{background:var(--bg);color:var(--text-main);font-family:'Inter',sans-serif;margin:0;padding:0;overflow-x:hidden}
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
  #list .card.card-short{animation:qfIn .6s cubic-bezier(.2,.8,.2,1) forwards,qfRuby 2.4s ease-in-out .6s infinite}
  #list .card.card-short:hover{box-shadow:0 0 0 1px rgba(224,17,95,.8),0 0 22px rgba(255,31,90,.75),0 14px 40px rgba(224,17,95,.35)}
  @keyframes qfIn{to{opacity:1;transform:none}}
  @keyframes qfRuby{0%,100%{border-color:#E0115F;box-shadow:0 0 0 1px rgba(224,17,95,.45),0 0 10px rgba(224,17,95,.45),0 0 22px rgba(224,17,95,.18),inset 0 0 8px rgba(224,17,95,.10)}50%{border-color:#FF3B6F;box-shadow:0 0 0 1px rgba(255,59,111,.75),0 0 18px rgba(255,31,90,.75),0 0 38px rgba(224,17,95,.35),inset 0 0 12px rgba(224,17,95,.18)}}
  .qf-tabs{display:flex;gap:6px;margin:10px 0 8px;padding:4px;border-radius:12px;background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.07)}
  .qf-tab{flex:1;padding:10px 6px;border-radius:9px;border:1px solid transparent;background:transparent;color:var(--text-dim);font:800 11px Inter,sans-serif;letter-spacing:1.4px;cursor:pointer}
  .qf-tab.on{background:rgba(212,175,55,.1);border-color:rgba(212,175,55,.45);color:#F1D27A}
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
  </style></head><body>

    <div id="qf-toast">\u2014</div>

    <div id="lock" style="position:fixed;inset:0;background:#000;display:none;z-index:9999;flex-direction:column;justify-content:center;align-items:center;padding:16px">
      <div style="font-weight:800;margin-bottom:20px;color:var(--emerald);letter-spacing:0.8px">QUANTUM FORGE\u2122 ACCESS</div>
      <div class="qf-auth-tabs"><button id="qa-t-email" class="on" onclick="qfAuthTab('email')">EMAIL</button><button id="qa-t-key" onclick="qfAuthTab('key')">KEY</button></div>
      <div id="qa-email">
        <input id="qa-em" type="email" autocomplete="username" placeholder="Email" class="qf-auth-in">
        <input id="qa-pw" type="password" autocomplete="current-password" placeholder="Password" class="qf-auth-in" onkeydown="if(event.key==='Enter')qfEmailLogin()">
        <input id="qa-key" type="password" placeholder="Terminal Key (untuk daftar)" class="qf-auth-in" style="display:none">
        <button id="qa-go" onclick="qfEmailLogin()" class="qf-auth-btn">MASUK</button>
        <div class="qf-auth-sw" id="qa-sw" onclick="qfAuthReg()">Belum punya akun? <b>Daftar dengan key kamu</b></div>
      </div>
      <div id="qa-keybox" style="display:none">
        <input id="pass" type="password" placeholder="Terminal Key" class="qf-auth-in">
        <button onclick="login()" class="qf-auth-btn">UNLOCK TERMINAL</button>
      </div>

      <div style="width:240px;display:flex;flex-direction:column;gap:8px;margin-top:10px">
        <a href="${CONFIG.EXTEND_URL}" target="_blank" style="display:block;text-align:center;padding:12px;border-radius:12px;background:var(--text-main);color:#000;text-decoration:none;font-weight:900;font-size:11px">BUY ACCESS</a>
        <button onclick="openPricing()" style="width:100%;padding:12px;border-radius:12px;background:#111;color:var(--gold);border:1px solid rgba(212,175,55,0.35);font-weight:900;cursor:pointer">PRICING</button>
      </div>
    </div>

    <div id="qf-pricing-modal" class="qf-popup-modal" role="dialog" aria-modal="true">
      <div class="qf-popup-box">
        <div class="qf-popup-title">PRICING</div>
        <div class="qf-popup-scroll" id="qf-pricing-text">-</div>
        <div class="qf-popup-actions">
          <button class="qf-popup-close" onclick="closePricing()">CLOSE</button>
        </div>
      </div>
    </div>

    <div id="qf-calc-modal" class="qf-popup-modal" role="dialog" aria-modal="true">
      <div class="qf-popup-box">
        <div class="qf-popup-title" id="qf-calc-title">POSITION CALCULATOR</div>
        <div class="qf-form">
          <label>Modal (USDT)<input id="qc-cap" type="number" min="1" value="100"></label>
          <label>Risiko / trade (%)<input id="qc-risk" type="number" min="0.1" step="0.1" value="1"></label>
          <label>Leverage (x)<input id="qc-lev" type="number" min="1" max="125" value="3"></label>
        </div>
        <div class="qf-out" id="qc-out"></div>
        <div class="qf-warn" id="qc-warn"></div>
        <div class="qf-popup-actions"><button class="qf-popup-close" onclick="qfCloseModal('qf-calc-modal')">CLOSE</button></div>
      </div>
    </div>

    <div id="qf-hist-modal" class="qf-popup-modal" role="dialog" aria-modal="true">
      <div class="qf-popup-box">
        <div class="qf-popup-title">MY SIGNAL HISTORY \u00b7 30 DAYS</div>
        <div class="qf-popup-scroll" id="qf-hist-body" style="white-space:normal">Loading\u2026</div>
        <div class="qf-popup-actions"><button class="qf-popup-close" onclick="qfCloseModal('qf-hist-modal')">CLOSE</button></div>
      </div>
    </div>

    <div id="qf-me-modal" class="qf-popup-modal" role="dialog" aria-modal="true">
      <div class="qf-popup-box">
        <div class="qf-popup-title">MY ACCOUNT</div>
        <div class="qf-popup-scroll" id="qf-me-body" style="white-space:normal">Loading\u2026</div>
        <div class="qf-popup-actions"><button class="qf-popup-close" onclick="qfCloseModal('qf-me-modal')">CLOSE</button></div>
      </div>
    </div>
    <div id="qf-ref-modal" class="qf-popup-modal" role="dialog" aria-modal="true">
      <div class="qf-popup-box">
        <div class="qf-popup-title">REFERRAL</div>
        <div class="qf-popup-scroll" id="qf-ref-body" style="white-space:normal">Loading\u2026</div>
        <div class="qf-popup-actions"><button class="qf-popup-close" onclick="qfCloseModal('qf-ref-modal')">CLOSE</button></div>
      </div>
    </div>

    <div id="qf-faq-modal" class="qf-popup-modal" role="dialog" aria-modal="true">
      <div class="qf-popup-box">
        <div class="qf-popup-title">FAQ</div>
        <div class="qf-popup-scroll" id="qf-faq-text">-</div>
        <div class="qf-popup-actions">
          <button class="qf-popup-close" onclick="closeFAQ()">CLOSE</button>
        </div>
      </div>
    </div>

    <div id="qf-legal-modal" class="qf-legal-modal" role="dialog" aria-modal="true" aria-labelledby="qf-legal-title">
      <div class="qf-legal-box">
        <div id="qf-legal-title" class="qf-legal-title">LEGAL TERMS & RISK DISCLOSURE</div>
        <div class="qf-legal-meta" id="qf-legal-meta">Effective Date: <span id="qf-legal-date">-</span></div>

        <div id="qf-legal-scroll" class="qf-legal-scroll">
          <strong>LEGAL TERMS, RISK DISCLOSURE & TERMS OF USE (INDONESIA)</strong><br>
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
          <button id="qf-legal-proceed" class="qf-legal-btn" disabled>I UNDERSTAND & PROCEED</button>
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
        <div class="ql-foot">Live data \u00b7 Bybit USDT Perpetual \u00b7 1H structure</div>
      </div>
    </div>

    <canvas id="qf-bg"></canvas>
    <div id="app-view" class="container">
      <div class="header-brand">
        <div>
          <div class="brand-logo">QUANTUM FORGE\u2122</div>
          <div class="brand-sub">Elite Market Intelligence Terminal</div>
        </div>
        <!-- \u2705 THIS ONE = LIVE CLOCK ticking -->
        <div style="font-size:10px;color:var(--gold)" id="top-clock">LIVE CLOCK --.--.---- --:-- -- GMT +7</div>
      </div>

      <div class="vip-panel">
        <div>
          <div style="font-size:8px;color:var(--text-dim)">ACTIVE LICENSE</div>
          <div id="disp-key">KEY: -</div>
          <div id="expiry-timer" style="color:var(--emerald);font-size:9px">00H : 00M : 00S</div>
        </div>

        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:flex-end">
          <a href="${CONFIG.EXTEND_URL}" class="renew-btn" target="_blank">RENEW</a>
          <button class="mini-btn gold" onclick="openPricing()">PRICING</button>
          <button class="mini-btn em" onclick="openFAQ()">FAQ</button>
          <button class="mini-btn gold" onclick="qfOpenHistory()">HISTORY</button>
          <button class="mini-btn em" onclick="qfOpenRef()">REFERRAL</button>
          <button class="mini-btn gold" onclick="qfOpenMe()">AKUN</button>
          <button class="mini-btn" onclick="logout()">LOG OUT</button>
        </div>
      </div>

      <div class="qf-tabs"><button class="qf-tab on" data-tab="sig" onclick="qfTab('sig')">SIGNALS</button><button class="qf-tab" data-tab="fv" onclick="qfTab('fv')">\u25ce FORGE VISION<i>BETA</i></button></div>
      <div id="tab-sig">
      <div class="qf-mkt" id="qf-mkt"></div>
      <div class="qd" id="qf-dash" style="display:none"></div>
      <button id="btn-scan" class="btn-scan" onclick="showDisclaimerEverytime()"><i class="cdbar" id="qf-cdbar"></i><span class="lbl" id="qf-btn-lbl">START QUANTUM SCAN</span></button>
      <div class="risk-note" id="risk-note">Catatan risiko: profit boleh diamankan kapan pun sesuai rencana\u2014tidak wajib menunggu target. Selalu pasang stop-loss.</div>
      <div class="qf-empty" id="qf-empty">
        <div class="qf-radar"><i style="left:30%;top:28%"></i><i style="left:68%;top:52%;animation-delay:1.1s"></i><i style="left:40%;top:72%;animation-delay:2.2s"></i></div>
        <h4 id="qf-empty-h">READY TO SCAN</h4>
        <p id="qf-empty-p">Tekan START QUANTUM SCAN untuk memindai pasar Bybit secara live.</p>
      </div>
      <div id="list" style="display:none"></div>
      </div>
      <div id="tab-fv" style="display:none">
        <div class="fvd-coins" id="fvd-coins"></div>
        <div class="fvd">
          <div class="fvd-bar"><b style="background:#ff5f57"></b><b style="background:#febc2e"></b><b style="background:#28c840"></b><span id="fvd-title">DESK \u00b7 BTC 1H</span><em id="fvd-utc">--:--:-- UTC</em></div>
          <div class="fvd-main">
            <canvas id="fvd-c"></canvas><div class="fvd-3d" id="fvd-3d"></div>
            <div class="fvd-hud"><small id="fvd-win">BTC 1H \u00b7 --:-- - --:--</small><div class="fvd-t" id="fvd-t">T-00:00</div><div class="fvd-st" id="fvd-st">READING 1H CANDLES</div></div>
            <div class="fvd-box" id="fvd-box"></div>
            <div class="fvd-load" id="fvd-load"><div id="fvd-lt">FORGING FUTURES\u2026</div><div class="pb"><i id="fvd-pb"></i></div><div id="fvd-ls" style="font:600 9.5px Inter,sans-serif;letter-spacing:.3px;color:#9aa4b2"></div></div>
          </div>
          <div class="fvd-strip" id="fvd-strip">forge \u203a waiting</div>
          <div class="fvd-panels">
            <div class="fvd-p"><h5>01 HEAT MAP <i id="fvd-h1">48h \u00b7 Bybit</i></h5><canvas id="fvd-heat"></canvas></div>
            <div class="fvd-p"><h5>02 FLOW, +buy/-sell <i>7d \u00b7 hourly</i></h5><canvas id="fvd-flow"></canvas></div>
            <div class="fvd-p fvd-log" id="fvd-log"></div>
          </div>
          <div class="fvd-foot"><span id="fvd-pair">BTC/USDT \u00b7 1h \u00b7 Bybit <b>PAPER</b></span><span>FORGE VISION \u00b7 BETA</span></div>
        </div>
        <div class="fvd-note" id="fvd-note"></div>
      </div>
    </div>

    <script>
      // \u2705 AUTO LANGUAGE (default ID; if not startsWith 'id' => EN)
      const __QF_LANG = ((navigator.language || "id").toLowerCase().startsWith("id")) ? "ID" : "EN";

      const QF_RISK_NOTE_ID = "Catatan risiko: sinyal bisa LONG atau SHORT\u2014perhatikan label di tiap kartu. Profit boleh diamankan kapan pun sesuai rencana\u2014tidak wajib menunggu target (TP1 paling sering tercapai). Stop-loss lebar (\u00b19%), gunakan leverage rendah (\u22645x). Selalu pasang stop-loss.";
      const QF_RISK_NOTE_EN = "Risk note: signals can be LONG or SHORT\u2014check the label on each card. You may secure profits anytime according to your plan\u2014no need to wait for targets (TP1 is hit most often). The stop-loss is wide (~9%), so use low leverage (\u22645x). Always set a stop-loss.";
      const QF_RISK_NOTE = (__QF_LANG === "EN") ? QF_RISK_NOTE_EN : QF_RISK_NOTE_ID;
      const QF_CARD_TIP = (__QF_LANG === "EN") ? "TP1 mode: in our backtest, closing at TP1 won ~72\u201376% of filled setups \u00b7 leverage \u2264 5x \u00b7 grade = heuristic, not a guarantee" : "Mode TP1: di backtest kami, tutup di TP1 menang \u00b172\u201376% dari setup yang ter-entry \u00b7 leverage \u2264 5x \u00b7 nilai = heuristik, bukan jaminan";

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
      function qfToast(msg){
        const el = document.getElementById("qf-toast");
        if(!el) return;
        const m = (msg == null ? "" : String(msg));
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
            try{ localStorage.setItem(cfg.storageKey, "1"); }catch(_){}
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

      const vCoins = ["btc","eth","bnb","sol","xrp","doge","ada","avax","trx","ton","pepe","link","sui","arb","op","sei","inj","tia","near","apt"];
      const logoCache = {};
      function preload(){
        vCoins.forEach(c => {
          const img = new Image();
          img.src = "/logo?v=3&s=" + encodeURIComponent(c);
          img.onload = () => { logoCache[c] = img; };
        });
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
        document.getElementById("qa-go").textContent = QA_REG ? "DAFTAR & MASUK" : "MASUK"; document.getElementById("qa-pw").placeholder = QA_REG ? "Buat password (min 8)" : "Password";
        document.getElementById("qa-sw").innerHTML = QA_REG ? "Sudah punya akun? <b>Masuk</b>" : "Belum punya akun? <b>Daftar dengan key kamu</b>"; };
      window.qfEmailLogin = async function(){
        const email = document.getElementById("qa-em").value.trim(), pw = document.getElementById("qa-pw").value, key = document.getElementById("qa-key").value.trim();
        if (!email || !pw || (QA_REG && !key)) return qfToast("Lengkapi data");
        const ok = await requireLegalConsent({ alwaysShow:true }); if (!ok) return;
        let j; try { const r = await fetch(QA_REG ? "/api/auth/register" : "/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: email, pw: pw, key: key }) }); j = await safeJson(r); } catch (_) { return qfToast("NETWORK_ERROR"); }
        const MSG = { WRONG_EMAIL_OR_PASSWORD: "Email atau password salah", EMAIL_ALREADY_REGISTERED: "Email sudah terdaftar, silakan masuk", INVALID_KEY: "Key tidak valid", KEY_ALREADY_LINKED: "Key ini sudah terhubung ke email lain", PASSWORD_MIN_8: "Password minimal 8 karakter", INVALID_EMAIL: "Format email salah", TOO_MANY_ATTEMPTS_15M: "Terlalu banyak percobaan, coba 15 menit lagi" };
        if (!j.ok) return qfToast(MSG[j.msg] || j.msg || "ERROR");
        document.getElementById("pass").value = j.key; return qfLoginWithKey(j.key);
      };

      window.showDisclaimerEverytime = async function(){
        const k = localStorage.getItem("FORGE_KEY");
        if(!k){ localStorage.clear(); location.reload(); return; }

        const r = await fetch("/api/verify?k=" + encodeURIComponent(k) + "&di=" + encodeURIComponent(getDI()));
        const j = await safeJson(r);

        if(!j.ok){
          qfToast(j.msg || "SESSION_INVALID");
          localStorage.clear();
          location.reload();
          return;
        }
        if(j.scan_delay > 0){
          qfToast("COOLDOWN ACTIVE: Please wait " + Math.ceil(j.scan_delay/60) + " minutes.");
          return;
        }

        const ok = await requireLegalConsent({ alwaysShow:true });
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
          qfToast("COOLDOWN ACTIVE: Please wait " + Math.ceil(vj.scan_delay/60) + " minutes.");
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
            qfToast("COOLDOWN ACTIVE: Please wait " + Math.ceil(sec/60) + " minutes.");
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
        list.style.gridTemplateColumns="repeat(2, 1fr)";
        list.style.gap="10px";
        list.style.padding="0 8px";

        let h="";
        window.__qfLastData = data;
        const emp = document.getElementById("qf-empty"); if (emp) emp.style.display = "none";
        data.forEach((c, idx) => {
          const sUC = (c.s || "").toUpperCase();
          const isShort = (c.side === "SHORT");
          const sideBadge = '<span style="margin-left:auto;font-size:9px;font-weight:900;letter-spacing:.6px;padding:2px 7px;border-radius:6px;'
            + (isShort ? 'background:rgba(239,68,68,0.14);color:var(--red);border:1px solid rgba(239,68,68,0.45)">SHORT' : 'background:rgba(34,197,94,0.12);color:var(--emerald);border:1px solid rgba(34,197,94,0.45)">LONG')
            + '</span>';
          const gr = c.grade || "", grCol = gr === "A" ? "#E8C35A" : gr === "B" ? "#38bdf8" : "#9aa4b2";
          const gradeBadge = gr ? '<span class="grade" style="color:'+grCol+';border-color:'+grCol+'" title="'+(EN ? "Chance to reach TP1 once filled: " : "Peluang kena TP1 setelah ter-entry: ")+(gr === "A" ? "~84%" : gr === "B" ? "~77%" : "~67%")+'">'+gr+'</span>' : '';
          const why = (c.why || []).slice(0, 3).join(" \u00b7 ");
          h += '<div class="card'+(isShort ? ' card-short' : '')+'" data-i="'+idx+'" style="animation-delay:'+(idx*90)+'ms">'
            + '<div class="card-clock">'+(window.__lastScanStamp || "SCAN --.--.---- --:-- -- GMT +7")+'</div>'
            + '<div style="display:flex;align-items:center;gap:6px;margin-bottom:8px">'
            + '<img src="/logo?v=3&s='+encodeURIComponent(sUC)+'" class="coin-icon" loading="lazy" decoding="async">'
            + '<div class="ticker"><span>'+sUC+'</span>/USDT</div>' + sideBadge + gradeBadge
            + '</div>'
            + '<div class="price-live">$'+c.p+' <small style="color:var(--emerald);font-size:10px">SNAPSHOT</small></div>'
            + '<div class="trk" id="trk-'+idx+'"><div class="trk-top"><span class="trk-st">LIVE \u2026</span><span class="trk-px"></span></div><div class="trk-bar"><i class="trk-fill"></i><i class="trk-dot"></i></div><div class="trk-lbl"><span>SL</span><span>ENTRY</span><span>TP3</span></div></div>'
            + (gr ? '<div class="why"><b style="color:'+grCol+'">'+(EN ? "Grade " : "Nilai ")+gr+' \u00b7 '+(EN ? "TP1 chance " : "peluang TP1 ")+(gr === "A" ? "~84%" : gr === "B" ? "~77%" : "~67%")+'</b> \u2014 '+why+'</div>' : '')
            + '<div class="section-label">'+(isShort ? 'Entry Zone (Short \u00b7 Sell the Rally)' : 'Entry Zone (Long \u00b7 Buy the Dip)')+'</div>'
            + '<div class="data-row"><span>ENTRY 1</span><span>$'+c.entries[0]+'</span></div>'
            + '<div class="data-row"><span>ENTRY 2</span><span>$'+c.entries[1]+'</span></div>'
            + '<div class="data-row"><span>ENTRY 3</span><span>$'+c.entries[2]+'</span></div>'
            + '<div style="height:8px"></div>'
            + '<div class="section-label">TakeProfit Targets</div>'
            + '<div class="data-row tp1-pick"><span>\u2605 TAKEPROFIT 1 <i>'+(EN ? "take profit here" : "ambil profit di sini")+(c.tp1Pct ? " \u00b7 +" + c.tp1Pct + "%" : "")+'</i></span><span class="tp-val">$'+c.targets[0]+'</span></div>'
            + '<div class="data-row"><span>TAKEPROFIT 2</span><span class="tp-val">$'+c.targets[1]+'</span></div>'
            + '<div class="data-row"><span>TAKEPROFIT 3</span><span class="tp-val">$'+c.targets[2]+'</span></div>'
            + '<div class="card-footer"><span class="sl-val">STOPLOSS $'+c.sl+'</span>'
            + '<span style="font-size:7px;background:rgba(239,68,68,0.1);color:var(--red);padding:1px 4px;border-radius:3px">RISK :'+c.risk+'%</span></div>'
            + '<div class="mc-wrap"><div class="mc-tf"><button data-tf="15">15m</button><button data-tf="60" class="on">1H</button><button data-tf="240">4H</button></div><canvas class="mc" id="mc-'+idx+'"></canvas></div>'
            + '<div class="card-act"><button data-act="copy" data-i="'+idx+'" title="Salin rencana trade (entry, TP, SL) untuk ditempel ke Bybit, catatan, atau Telegram">COPY PLAN</button><button data-act="wa" data-i="'+idx+'" title="Bagikan sinyal ke WhatsApp">SHARE</button><button data-act="calc" data-i="'+idx+'">CALC</button></div>'
            + '<div style="margin-top:6px;font-size:7.5px;color:var(--text-dim)">'+QF_CARD_TIP+'</div>'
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
        if (!sec || sec <= 0) { btn.classList.remove("cool"); lbl.textContent = "START QUANTUM SCAN"; bar.style.width = "0"; return; }
        const end = Date.now() + sec * 1000, tot = (total || sec) * 1000;
        btn.classList.add("cool");
        const tick = () => {
          const left = Math.max(0, end - Date.now());
          if (left <= 0) { clearInterval(qfCdIv); qfCdIv = null; btn.classList.remove("cool"); lbl.textContent = "START QUANTUM SCAN"; bar.style.width = "0"; return; }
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
      document.getElementById("list").addEventListener("click", async (e) => {
        const btn = e.target.closest("button[data-act]"); if (!btn || !window.__qfLastData) return;
        const c = window.__qfLastData[+btn.dataset.i]; if (!c) return;
        const isS = c.side === "SHORT", L = c.entries, T = c.targets;
        const txt = "QUANTUM FORGE \u2014 " + (c.side || "LONG") + " " + c.s + "/USDT (Bybit Perp)" + (c.grade ? " \u00b7 Grade " + c.grade : "") + NL
          + "Limit order " + (isS ? "SELL" : "BUY") + ", 3 layer sama besar:" + NL + "  E1 " + L[0] + NL + "  E2 " + L[1] + NL + "  E3 " + L[2] + NL
          + "Take profit: TP1 " + T[0] + " \u2605 \u00b7 TP2 " + T[1] + " \u00b7 TP3 " + T[2] + NL + "Stop loss: " + c.sl + NL + "Leverage maks 5x \u00b7 bukan saran keuangan";
        if (btn.dataset.act === "copy") {
          try { await navigator.clipboard.writeText(txt); qfToast(__QF_LANG === "EN" ? "Trade plan copied \u2014 paste into Bybit / notes" : "Rencana trade disalin \u2014 tempel ke Bybit / catatan"); } catch (_) { qfToast("Copy gagal"); }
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
        FV.on = t === "fv";
        if (FV.on) { fvCoins(); if (!FV.data || FV.data.sym !== FV.coin + "USDT") fvLoad(FV.coin); fvLoop(); } else cancelAnimationFrame(FV.raf);
      };
      function fvSignals(){ return (window.__qfLastData || []).map(c => ({ s: (c.s || "").toUpperCase(), side: c.side || "LONG", tp1: fvNum(c.targets[0]), sl: fvNum(c.sl) })); }
      function fvCoins(){
        const sig = fvSignals(), list = [{ s: "BTC" }].concat(sig.filter(x => x.s !== "BTC"));
        fvE("fvd-coins").innerHTML = list.map(x => '<button data-c="' + x.s + '" class="' + (x.s === FV.coin ? "on" : "") + '">' + x.s + (x.side ? '<em style="color:' + (x.side === "SHORT" ? "#F0503C" : "#4ADE80") + '">' + x.side + '</em>' : "") + '</button>').join("");
      }
      fvE("fvd-coins").addEventListener("click", e => { const b = e.target.closest("button[data-c]"); if (!b) return; FV.coin = b.dataset.c; fvCoins(); fvLoad(FV.coin); });
      async function fvLoad(coin){
        const my = ++FV.req; FV.data = null; FV.out = null; clearTimeout(FV.timer);
        fvE("fvd-load").style.display = "flex"; fvE("fvd-pb").style.width = "3%"; fvE("fvd-ls").textContent = ""; fvE("fvd-lt").textContent = EN ? "FORGING FUTURES\u2026" : "MENEMPA MASA DEPAN\u2026";
        fvE("fvd-title").textContent = "DESK \u00b7 " + coin + " 1H"; fvE("fvd-pair").firstChild.textContent = coin + "/USDT \u00b7 1h \u00b7 Bybit ";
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
      function fvSide(){
        const d = FV.data, ai = d.ai, rp = d.replay, P = FV.plan, o = FV.out;
        const upA = ai["24"].pUp, upR = rp["24"].pUp, down = upA < 0.5;
        const aiLean = down ? 1 - upA : upA, rpLean = down ? 1 - upR : upR, edge = (aiLean - rpLean) * 100;
        fvE("fvd-box").innerHTML = '<div class="row"><span>' + (down ? "DOWN" : "UP") + ' \u00b7 REPLAY vs AI</span><span>replay ' + (rpLean * 100).toFixed(1) + '</span></div>'
          + '<div class="meter"><i style="width:' + (aiLean * 100).toFixed(1) + '%"></i></div><div class="row"><span></span><span>AI ' + (aiLean * 100).toFixed(1) + '</span></div>'
          + '<b>EDGE ' + (edge >= 0 ? "+" : "") + edge.toFixed(1) + '</b>'
          + '<div>AI HIT 54% \u00b7 600 TESTS</div><div>real +24h inside AI p10-p90 \u00b7 36%</div><div>' + d.nReplay.toLocaleString("en-US") + ' replays + ' + d.nAi + ' AI \u00b7 Kronos-small 24.7M</div>';
        const f = v => fmtP(v, d.now);
        fvE("fvd-strip").innerHTML = "forge \u203a sample " + d.nAi + "/" + d.nAi + " \u00b7 P(up) " + upA.toFixed(3) + " \u00b7 p10 " + f(ai["24"].p10) + " \u00b7 p50 " + f(ai["24"].p50) + " \u00b7 p90 " + f(ai["24"].p90) + "<em>" + (P.fromSignal ? "SIGNAL" : "WATCH") + "</em>";
        fvE("fvd-note").innerHTML = EN
          ? "<b>Simulation, not a prediction.</b> White = 1,000 replays rebuilt from this coin's own last 30 days. Yellow = Kronos-small AI futures from the last 120 closed 1H candles. In our test on 600 past QF signals the AI 24h direction was right 54% of the time and its range was too narrow (real price inside p10-p90 only 36%), so read it as a picture, not a decision. Plan: " + (P.fromSignal ? "this coin's QF card (TP1 / SL)" : "AI lean, stop 1% \u00b7 target 2%") + ", measured from now. Counts use hourly closes."
          : "<b>Simulasi, bukan ramalan.</b> Putih = 1.000 replay dari pergerakan asli 30 hari terakhir koin ini. Kuning = masa depan AI Kronos-small dari 120 candle 1H terakhir. Di uji 600 sinyal QF lama, arah 24 jam AI benar 54% dan rentangnya terlalu sempit (harga asli di dalam p10-p90 hanya 36%), jadi anggap gambaran, bukan keputusan. Rencana: " + (P.fromSignal ? "kartu QF koin ini (TP1 / SL)" : "arah AI, stop 1% \u00b7 target 2%") + ", dihitung dari harga sekarang. Hitungan memakai close per jam.";
        fvSide.edge = edge; fvSide.down = down; fvSide.aiLean = aiLean; fvSide.rpLean = rpLean;
        fvMini();
      }
      function fvScenes(){
        const d = FV.data, P = FV.plan, o = FV.out, n = o.rp.length, pc = k => (fvCount(o.rp, k) / n * 100).toFixed(1);
        const lean = fvSide.down ? "DOWN" : "UP", y = "var(--fy)", r = "var(--fr)", w = "#f3f5f8";
        return [
          ["READING 1H CANDLES \u00b7 " + new Date(d.t).toISOString().slice(5, 10) + " " + new Date(d.t).toISOString().slice(11, 16), w, "candles"],
          ["SIGNAL " + lean + " @" + fmtP(d.now), y, "ai"],
          ["WATCH \u00b7 " + (n + d.nAi).toLocaleString("en-US") + " paths", w, "all"],
          ["PLAN " + P.side + " \u00b7 stop " + (Math.abs(P.stop / d.now - 1) * 100).toFixed(1) + "% \u00b7 target " + (Math.abs(P.target / d.now - 1) * 100).toFixed(1) + "%", y, "plan"],
          ["STOP FIRST " + pc("stop") + " % \u00b7 SIM", r, "stop"],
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
        let k; try { k = await (await fetch("/api/kline?tf=" + tf + "&s=" + encodeURIComponent(c.s))).json(); } catch (_) { return; }
        if (!k || !k.ok || !k.c || !k.c.length) return;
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
        document.getElementById("qf-calc-title").textContent = (c.side || "LONG") + " " + c.s + "/USDT \u00b7 CALCULATOR";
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
      window.qfOpenHistory = async function(){
        const body = document.getElementById("qf-hist-body"); body.textContent = "Loading\u2026"; qfOpenModal("qf-hist-modal");
        let j; try { j = await (await fetch("/api/history?" + qfAuthQ())).json(); } catch (_) { body.textContent = "NETWORK_ERROR"; return; }
        if (!j.ok) { body.textContent = j.msg || "ERROR"; return; }
        const sm = j.summary, pct = v => v == null ? "\u2014" : Math.round(v * 100) + "%";
        const pill = o => { const win = /^TP/.test(o) && o.indexOf("SL") < 0, loss = o === "SL", wait = ["PENDING","WAITING","ACTIVE"].includes(o);
          return '<span class="qf-out-pill" style="background:' + (win ? "rgba(34,197,94,.15);color:#22C55E" : loss ? "rgba(239,68,68,.15);color:#EF4444" : wait ? "rgba(212,175,55,.15);color:#D4AF37" : "rgba(255,255,255,.07);color:#aaa") + '">' + o + "</span>"; };
        body.innerHTML = '<div class="qf-hs"><div><b>' + sm.signals + '</b><small>' + (EN ? "SIGNALS" : "SINYAL") + '</small></div><div><b>' + sm.filled + '</b><small>' + (EN ? "FILLED" : "TER-ENTRY") + '</small></div><div><b style="color:#22C55E">' + pct(sm.tp1Rate) + '</b><small>' + (EN ? "HIT TP1" : "KENA TP1") + '</small></div><div><b style="color:#EF4444">' + sm.slOnly + '</b><small>' + (EN ? "STOP-LOSS" : "KENA SL") + '</small></div></div>'
          + '<div style="font-size:9.5px;color:var(--qf-dim);margin-bottom:6px">' + (EN ? "Checked against real Bybit 1H candles after each signal (worst case if SL and TP fall in the same candle). " : "Dicek dengan candle 1H Bybit asli setelah tiap sinyal (kasus terburuk jika SL dan TP ada di candle yang sama). ") + (sm.pending ? sm.pending + (EN ? " still in progress." : " masih berjalan.") : "") + '</div>'
          + (j.items.length ? j.items.map(h => '<div class="qf-hrow"><span style="font-size:9px">' + new Date(h.t).toLocaleString(EN ? "en-GB" : "id-ID", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) + '</span><span><b>' + h.s + '</b> ' + (h.side === "SHORT" ? '<span style="color:#EF4444">SHORT</span>' : '<span style="color:#22C55E">LONG</span>') + ' \u00b7 E1 ' + h.e1 + '</span>' + pill(h.out) + "</div>").join("") : '<div style="padding:10px 0">' + (EN ? "No signals yet \u2014 run a scan." : "Belum ada sinyal \u2014 lakukan scan.") + "</div>");
      };

      /* ---- referral ---- */
      window.qfOpenRef = async function(){
        const body = document.getElementById("qf-ref-body"); body.textContent = "Loading\u2026"; qfOpenModal("qf-ref-modal");
        let j; try { j = await (await fetch("/api/ref?" + qfAuthQ())).json(); } catch (_) { body.textContent = "NETWORK_ERROR"; return; }
        if (!j.ok) { body.textContent = j.msg || "ERROR"; return; }
        const link = location.origin + "/?ref=" + j.code;
        body.innerHTML = (EN ? "Share your link. Every friend who activates a key with it gives you <b>+1 day</b> of access." : "Bagikan link kamu. Setiap teman yang mengaktifkan key lewat link ini memberi kamu <b>+1 hari</b> akses.")
          + '<div class="qf-ref-link"><input id="qf-ref-in" readonly value="' + link + '"><button class="mini-btn gold" id="qf-ref-copy">COPY</button></div>'
          + '<div class="qf-hs" style="grid-template-columns:repeat(2,1fr)"><div><b>' + j.count + '</b><small>' + (EN ? "FRIENDS JOINED" : "TEMAN BERGABUNG") + '</small></div><div><b style="color:#22C55E">+' + j.bonusDays + 'd</b><small>' + (EN ? "BONUS EARNED" : "BONUS DIDAPAT") + "</small></div></div>";
        document.getElementById("qf-ref-copy").onclick = async () => { try { await navigator.clipboard.writeText(link); qfToast(EN ? "Link copied" : "Link disalin"); } catch (_) {} };
      };
      /* ---- 1.9.0 user dashboard ---- */
      const QD_TIPS = EN ? ["Take profit at TP1 on most trades \u2014 our backtest wins about 3 in 4 that way.", "Never risk more than 1\u20132% of your capital per trade.", "Keep leverage at 5x or lower so liquidation stays beyond the stop-loss.", "A signal that is not filled within 24 hours is cancelled \u2014 do not chase price.", "Grade = chance to reach TP1 once filled (A ~84%, B ~77%, C ~67% in our backtest). Not a guarantee."]
        : ["Ambil profit di TP1 di sebagian besar trade \u2014 di backtest kami, cara ini menang sekitar 3 dari 4.", "Jangan pertaruhkan lebih dari 1\u20132% modal per trade.", "Pakai leverage \u2264 5x supaya likuidasi tetap di luar stop-loss.", "Sinyal yang tidak ter-entry dalam 24 jam dianggap batal \u2014 jangan kejar harga.", "Grade = peluang kena TP1 setelah ter-entry (A ~84%, B ~77%, C ~67% di backtest). Bukan jaminan."];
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
        const recent = items.slice(0, 4).map(h => '<div class="qd-row"><b>' + h.s + '</b><span style="color:' + (h.side === "SHORT" ? "#EF4444" : "#22C55E") + '">' + (h.side || "LONG") + '</span><span style="font-size:9px;color:var(--qf-dim)">' + new Date(h.t).toLocaleString(EN ? "en-GB" : "id-ID", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) + '</span><span style="color:' + col(h.out) + ';font-weight:900;font-size:9.5px">' + h.out + '</span></div>').join("");
        el.innerHTML = '<div class="qd-c"><div class="qd-hi"><svg class="qd-ring" viewBox="0 0 84 84"><circle cx="42" cy="42" r="34" fill="none" stroke="rgba(255,255,255,.07)" stroke-width="7"/><circle cx="42" cy="42" r="34" fill="none" stroke="' + ringCol + '" stroke-width="7" stroke-linecap="round" stroke-dasharray="' + (C * frac).toFixed(1) + ' ' + C.toFixed(1) + '" transform="rotate(-90 42 42)" style="transition:stroke-dasharray 1s"/><text x="42" y="44" text-anchor="middle" font-size="17" font-weight="900" fill="#fff">' + leftTxt + '</text><text x="42" y="57" text-anchor="middle" font-size="7" fill="rgba(232,232,232,.6)">' + (EN ? "LEFT" : "SISA") + '</text></svg>'
          + '<div><h3>' + greet + ', ' + (me.user || "Trader") + '</h3><p>' + (life ? (EN ? "Lifetime access" : "Akses seumur hidup") : (EN ? "Access until " : "Akses sampai ") + (me.expiry ? new Date(me.expiry).toLocaleDateString(EN ? "en-GB" : "id-ID", { day: "numeric", month: "long", year: "numeric" }) : "\u2014")) + '</p><span class="qd-pl">' + me.plan + '</span></div></div>'
          + '<div class="qd-t"><div><b>' + me.scans + '</b><small>SCAN</small></div><div><b>' + sm.signals + '</b><small>' + (EN ? "SIGNALS" : "SINYAL") + '</small></div><div><b style="color:#22C55E">' + (sm.tp1Rate == null ? "\u2014" : Math.round(sm.tp1Rate * 100) + "%") + '</b><small>TP1 HIT</small></div><div><b style="color:#D4AF37">+' + me.refBonusDays + (EN ? "d" : "h") + '</b><small>BONUS REF</small></div></div>'
          + '<div class="qd-act"><button onclick="qfOpenHistory()">\u{1f4ca} HISTORY</button><button onclick="qfOpenMe()">\u{1f464} ' + (EN ? "ACCOUNT" : "AKUN") + '</button><button onclick="qfOpenRef()">\u{1f381} REFERRAL</button><button onclick="openFAQ()">\u2753 FAQ</button></div></div>'
          + '<div class="qd-c"><div class="qd-h"><span>' + (EN ? "YOUR LAST SIGNALS" : "HASIL SINYAL TERAKHIR") + '</span><span>' + sm.filled + (EN ? " filled \u00b7 30d" : " ter-entry \u00b7 30h") + '</span></div>'
          + '<div class="qd-dots">' + (items.length ? items.slice(0, 24).reverse().map((h, i) => '<i title="' + h.s + ' ' + h.out + '" style="background:' + col(h.out) + ';animation-delay:' + i * 25 + 'ms"></i>').join("") : '<span style="font-size:10px;color:var(--qf-dim)">' + (EN ? "No signals yet \u2014 run your first scan." : "Belum ada sinyal \u2014 lakukan scan pertama kamu.") + '</span>') + '</div>'
          + recent + '<div class="qd-tip">\u{1f4a1} ' + tip + '</div></div>';
        el.style.display = "";
      };

      /* ---- 1.8.0 my account ---- */
      window.qfOpenMe = async function(){
        const body = document.getElementById("qf-me-body"); body.textContent = "Loading\u2026"; qfOpenModal("qf-me-modal");
        let j; try { j = await (await fetch("/api/me?" + qfAuthQ())).json(); } catch (_) { body.textContent = "NETWORK_ERROR"; return; }
        if (!j.ok) { body.textContent = j.msg || "ERROR"; return; }
        const dt = v => v ? new Date(v).toLocaleString(EN ? "en-GB" : "id-ID", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "\u2014";
        const left = j.expiry ? j.expiry - Date.now() : 0, life = left > 3650 * 86400000;
        const total = j.expiry && j.activatedAt ? j.expiry - j.activatedAt : 0, used = total ? Math.min(100, Math.max(0, (Date.now() - j.activatedAt) / total * 100)) : 0;
        const leftTxt = !j.expiry ? "\u2014" : life ? "LIFETIME" : Math.floor(left / 86400000) + (EN ? "d " : " hari ") + Math.floor(left % 86400000 / 3600000) + (EN ? "h" : " jam");
        const wr = j.closed ? Math.round(j.wins / j.closed * 100) + "%" : "\u2014";
        const row = (a, b) => '<div class="qf-hrow"><span>' + a + '</span><b>' + b + '</b></div>';
        body.innerHTML = '<div style="text-align:center;margin-bottom:10px"><div style="font-size:18px;font-weight:900;color:#D4AF37">' + (j.user || j.key) + '</div><div style="font-size:10px;color:var(--qf-dim)">' + j.plan + " \u00b7 " + j.key + "</div></div>"
          + '<div style="font-size:10px;color:var(--qf-dim)">' + (EN ? "Time left" : "Sisa waktu") + ' <b style="color:#22C55E">' + leftTxt + '</b></div>'
          + '<div style="height:6px;background:rgba(255,255,255,.07);border-radius:9px;margin:5px 0 12px;overflow:hidden"><div style="height:100%;width:' + (life ? 2 : used).toFixed(1) + '%;background:linear-gradient(90deg,#22C55E,#D4AF37)"></div></div>'
          + '<div class="qf-hs"><div><b>' + j.scans + '</b><small>SCAN</small></div><div><b>' + j.signals + '</b><small>' + (EN ? "SIGNALS" : "SINYAL") + '</small></div><div><b style="color:#22C55E">' + wr + '</b><small>' + (EN ? "TP HIT (CLOSED)" : "KENA TP (SELESAI)") + '</small></div><div><b>' + j.refCount + '</b><small>REFERRAL</small></div></div>'
          + row(EN ? "Activated" : "Aktif sejak", dt(j.activatedAt)) + row(EN ? "Expires" : "Berakhir", life ? "LIFETIME" : dt(j.expiry)) + row(EN ? "Last scan" : "Scan terakhir", dt(j.lastScan)) + row(EN ? "Logins" : "Jumlah login", j.logins) + row(EN ? "Referral bonus" : "Bonus referral", "+" + j.refBonusDays + (EN ? " days" : " hari"))
          + '<div style="font-size:9.5px;color:var(--qf-dim);margin-top:8px">' + (EN ? "This key is locked to this device. Need to move devices? Contact admin." : "Key ini terkunci ke perangkat ini. Mau pindah perangkat? Hubungi admin.") + "</div>";
      };
      // remember an incoming referral code until the visitor activates a key
      try { const rf = new URLSearchParams(location.search).get("ref"); if (rf) localStorage.setItem("QF_REF", rf.toUpperCase().slice(0, 12)); } catch (_) {}

      if (__QF_LANG === "EN") { const ep = document.getElementById("qf-empty-p"); if (ep) ep.textContent = "Press START QUANTUM SCAN to scan the live Bybit market."; }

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
                el.innerText = "LIFETIME ACCESS";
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
        lbl("NOW $" + fmt(now) + "<small>prediction starts here \u2198</small>", "now", np.clone().add(new THREE.Vector3(-2.2, 2.2, 0)));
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
              + kv("Plan " + S.plan.side, oc) + '<div class="nt">1 of ' + (S.rp.N + S.ai.N) + " simulated futures \u00b7 not a prediction</div>"; }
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
        mode(m){ if (!R || !R.S || R.mode === m) return; R.mode = m; recolor(); if (m !== "candles") R.revealAt = performance.now(); }
      };
    </script>
  </body></html>`;
}
