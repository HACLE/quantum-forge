/* ===================== PART 1/4 =====================
 * PROJECT: QUANTUM FORGE™ (BETA)
 * VERSION: 1.4.4-BETA (Stable + Long-Only + Indicator-Anchored)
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
  const dec = (priceRef < 1) ? 5 : 2;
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
      "cache-control": "public, max-age=86400",
      ...withCors()
    }
  });
}
async function tryDirectImage(url) {
  const fx = await fetchBinTimeout(url, 9000, {
    "user-agent": "Mozilla/5.0",
    "accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8"
  });
  if (fx.ok && fx.buf && fx.buf.byteLength > 120) {
    const ct = fx.headers.get("content-type") || "image/png";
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
  const cached = await cache.match(request);
  if (cached) return cached;

  const url = new URL(request.url);
  const raw = url.searchParams.get("s") || url.searchParams.get("sym") || url.searchParams.get("symbol") || "";
  const sym = normalizeSym(raw);
  const lower = sym.toLowerCase();
  const upper = sym.toUpperCase();

  const candidates = [
    `https://bin.bnbstatic.com/static/assets/logos/${upper}.png`,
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
      try { await cache.put(request, resp.clone()); } catch (_) {}
      return resp;
    }
  }

  const cg = await resolveViaCoinGecko(lower);
  if (cg) {
    try { await cache.put(request, cg.clone()); } catch (_) {}
    return cg;
  }

  const fallback = svgFallback(sym);
  try { await cache.put(request, fallback.clone()); } catch (_) {}
  return fallback;
}

/* ===================== SCAN CACHE (Anti MARKET_DATA_UNAVAILABLE) ===================== */
function scanCacheKey(k, di) { return "SCAN_LASTGOOD:" + k + ":" + di; }
async function readLastGoodScan(env, k, di) {
  try {
    const raw = await env.VAULT.get(scanCacheKey(k, di));
    if (!raw) return null;
    const j = JSON.parse(raw);
    if (!Array.isArray(j)) return null;
    return j;
  } catch (_) { return null; }
}
async function writeLastGoodScan(env, k, di, data) {
  try {
    await env.VAULT.put(scanCacheKey(k, di), JSON.stringify(data), { expirationTtl: 24 * 60 * 60 }); // 24h
  } catch (_) {}
}

/* ===================== PART 2/4 ===================== */

/* ===================== WORKER ===================== */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const host = url.hostname;
    const path = (url.pathname.replace(/\/$/, "") || "/");
    const corsHeaders = withCors();

    // Preflight
    if (request.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

    // ✅ Effectively "delete" workers.dev: force to your real domain
    if (host.endsWith(".workers.dev")) {
      const isAdmin = (path === "/admin-portal" || path.startsWith("/api/admin"));
      const destHost = isAdmin ? ADMIN_HOST : PRIMARY_HOST;
      return redirect301(`https://${destHost}${url.pathname}${url.search}`);
    }

    // ✅ Kill legacy app. (if still exists)
    if (host === LEGACY_APP_HOST) {
      return redirect301(`https://${PRIMARY_HOST}${url.pathname}${url.search}`);
    }

    // ✅ Force admin to api subdomain (clean)
    const wantsAdmin = (path === "/admin-portal" || path.startsWith("/api/admin"));
    if (wantsAdmin && host !== ADMIN_HOST) {
      return redirect301(`https://${ADMIN_HOST}${url.pathname}${url.search}`);
    }

    // ✅ Logo endpoint (works on any host)
    if (path === "/logo") return handleLogo(request);

    // ✅ Admin host root -> admin portal (avoid confusion + cross-origin issues)
    if (host === ADMIN_HOST && path === "/") {
      return redirect301(`https://${ADMIN_HOST}/admin-portal`);
    }

    const authHeader = request.headers.get("Authorization");
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    const isAdmin = ((authHeader || "").trim() === (env.ADMIN_PWD || "").trim());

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
          let fails = parseInt(await env.VAULT.get(failKey) || "0") + 1;
          await env.VAULT.put(failKey, fails.toString(), { expirationTtl: 900 });
          if (fails >= 5) await env.VAULT.put(blockKey, "1", { expirationTtl: 900 });
          return new Response("UNAUTHORIZED", { status: 401, headers: dynamicHeaders });
        }
        await env.VAULT.delete(failKey); await env.VAULT.delete(blockKey);

        if (path === "/api/admin/list") return handleAdminList(request, env, dynamicHeaders);
        if (request.method !== "POST") return new Response("POST_ONLY", { status: 405, headers: dynamicHeaders });
        if (path === "/api/admin/add") return handleAdminAdd(request, env, dynamicHeaders);
        if (path === "/api/admin/modify") return handleAdminModify(request, env, dynamicHeaders);
        if (path === "/api/admin/meta") return handleAdminMeta(request, env, dynamicHeaders);
        if (path === "/api/admin/reset") return handleAdminReset(request, env, dynamicHeaders);
        if (path === "/api/admin/delete") return handleAdminDelete(request, env, dynamicHeaders);

        return new Response("NF", { status: 404, headers: dynamicHeaders });
      }

      /* -------- PUBLIC API -------- */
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
          keyData.activatedAt = nowMs();
          if (keyData.durationMs > 0) keyData.expiry = keyData.activatedAt + keyData.durationMs;
          else keyData.expiry = 0;
        }

        // Expiry check ONLY if expiry > 0
        if (keyData.expiry > 0 && keyData.expiry < nowMs()) {
          try { await env.VAULT.put(keyName, JSON.stringify(keyData)); } catch(_) {}
          return json({ ok:false, msg:"KEY_EXPIRED" }, 403);
        }

        // Persist updated fields (activation/device bind)
        try { await env.VAULT.put(keyName, JSON.stringify(keyData)); } catch(_) {}

        const lastKey = "LAST_SCAN:" + k + ":" + di;
        const lastScanTime = await env.VAULT.get(lastKey);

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

        const delayMs = planDelayMs(keyData.plan);

        const lastKey = "LAST_SCAN:" + k + ":" + di;
        const lastScanTime = await env.VAULT.get(lastKey);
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
          await env.VAULT.put(
            lastKey,
            nowMs().toString(),
            { expirationTtl: Math.ceil(delayMs / 1000) + 180 }
          );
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
      return json({ ok:false, msg:"INTERNAL_ERROR" }, 500);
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
    // ✅ fallback last good scan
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
    let low24 = null, high48 = null;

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

    const highAnchor = Math.max(
      (isFinite(x.h) ? x.h : 0),
      (high48 && isFinite(high48) ? high48 : 0),
      (tp2 ? tp2 : 0)
    );
    tp3 = Math.max(highAnchor, tp2 * (1 + clamp(0.045, 0.140, atrPct * 2.40)));

    const riskPct = (r * 100).toFixed(1);

    out.push({
      s: x.base,
      p: fmtByPrice(price, price),
      risk: riskPct,
      entries: [ fmtByPrice(e1, price), fmtByPrice(e2, price), fmtByPrice(e3, price) ],
      targets: [ fmtByPrice(tp1, price), fmtByPrice(tp2, price), fmtByPrice(tp3, price) ],
      sl: fmtByPrice(sl, price)
    });
  }

  // ✅ write last-good cache for resilience
  await writeLastGoodScan(env, k, di, out);

  return json({ ok:true, data: out });
}

/* ===================== PART 4/4 ===================== */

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
          phone:p.phone||""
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
  :root{--emerald:#22C55E;--bg:#080808;--card:#15171a;--border:rgba(255,255,255,0.06);--gold:#D4AF37;--text:rgba(232,237,243,0.9)}
  body{background:var(--bg);color:var(--text);font-family:'Inter',sans-serif;margin:0;padding:12px;display:flex;justify-content:center}
  .admin-panel{width:100%;max-width:500px;background:var(--card);border:1px solid var(--border);border-radius:24px;padding:20px}
  h2{color:var(--emerald);font-size:16px;text-transform:uppercase;text-align:center;font-weight:800}
  input,button{width:100%;padding:16px;border-radius:14px;margin-bottom:10px;box-sizing:border-box;font-weight:700}
  input{background:#000;border:1px solid var(--border);color:#fff}
  button{border:none;cursor:pointer;background:var(--gold);color:#000;text-transform:uppercase;font-size:12px}
  .btn-access{background:var(--emerald)}
  .btn-refresh{background:#111;color:var(--gold);border:1px solid rgba(212,175,55,0.35)}
  .btn-refresh.refreshing{opacity:0.85}
  .btn-meta{background:#111;color:var(--emerald);border:1px solid rgba(34,197,94,0.35)}
  .btn-log{background:#111;color:#fff;border:1px solid rgba(255,255,255,0.12)}
  .key-card{background:rgba(0,0,0,0.3);border:1px solid var(--border);border-radius:16px;padding:15px;margin-bottom:12px}
  .dev-info{color:var(--emerald);font-size:10px;display:block;margin-top:5px;word-break:break-all}
  .btn-group{display:flex;gap:8px;margin-top:12px}
  .btn-small{flex:1;padding:10px;font-size:10px;margin:0}
  .btn-del{background:#EF4444;color:#fff}
  .btn-reset{background:#0ea5e9;color:#fff}
  .spin{display:inline-block;animation:spin 0.85s linear infinite}
  @keyframes spin{from{transform:rotate(0)}to{transform:rotate(360deg)}}
  .sec-title{margin-top:16px;margin-bottom:8px;font-size:10px;letter-spacing:1px;text-transform:uppercase;color:rgba(232,232,232,0.7)}
  .pill{display:inline-block;padding:2px 7px;border-radius:999px;font-size:9px;font-weight:900;margin-left:6px}
  .pill-vip{background:rgba(212,175,55,0.12);color:var(--gold);border:1px solid rgba(212,175,55,0.25)}
  .pill-beta{background:rgba(34,197,94,0.10);color:var(--emerald);border:1px solid rgba(34,197,94,0.25)}
  .pill-daily{background:rgba(14,165,233,0.10);color:#0ea5e9;border:1px solid rgba(14,165,233,0.25)}
  .muted{color:rgba(232,232,232,0.55);font-size:10px}
  .logbox{display:none;background:rgba(0,0,0,0.35);border:1px solid rgba(255,255,255,0.08);border-radius:14px;padding:12px;margin-top:12px}
  .logbox pre{white-space:pre-wrap;word-break:break-word;font-size:10px;margin:0;color:rgba(232,232,232,0.75)}
  </style></head><body><div class="admin-panel"><h2>QUANTUM FORGE™ Admin</h2>
  <div id="login">
    <input type="password" id="pw" placeholder="Admin Password">
    <button class="btn-access" onclick="loadList()">ACCESS PANEL</button>
  </div>

  <div id="content" style="display:none">
    <input type="number" id="min" placeholder="Minutes">
    <input type="text" id="code" placeholder="(Optional) BETA123 / DAILY">
    <button onclick="addKey()">Generate Key</button>

    <button id="btnRefresh" class="btn-refresh" onclick="loadList()">
      <span id="rfIcon">⟳</span> REFRESH LIST
    </button>

    <button class="btn-log" onclick="toggleExpiredLog()">EXPIRED LOG</button>
    <div id="expiredBox" class="logbox">
      <div class="muted" style="margin-bottom:8px">Expired keys (derived from KV list — no extra writes)</div>
      <button class="btn-log" style="margin-bottom:10px" onclick="copyExpired()">COPY LOG</button>
      <pre id="expiredText">—</pre>
    </div>

    <div id="list-body" style="margin-top:16px"></div>
  </div></div>

  <script>
    let TOKEN="";
    let metaCache = {};
    let lastKeys = [];

    function setRefreshing(on){
      const b = document.getElementById("btnRefresh");
      const ic = document.getElementById("rfIcon");
      if(!b || !ic) return;
      if(on){
        b.classList.add("refreshing");
        ic.classList.add("spin");
        b.disabled = true;
      }else{
        b.classList.remove("refreshing");
        ic.classList.remove("spin");
        b.disabled = false;
      }
    }

    function pill(plan){
      const p = (plan||"VIP").toUpperCase();
      if(p==="BETA") return '<span class="pill pill-beta">BETA</span>';
      if(p==="DAILY") return '<span class="pill pill-daily">DAILY</span>';
      return '<span class="pill pill-vip">VIP</span>';
    }

    function fmtTime(ms){
      if(!ms || ms<=0) return "—";
      const d = new Date(ms);
      return d.toLocaleString('id-ID') + " GMT+7";
    }

    function remainingLabel(k){
      const now = Date.now();
      if(!k.activatedAt || k.activatedAt===0 || !k.expiry || k.expiry===0){
        return '<span class="muted">NOT ACTIVATED</span>';
      }
      const rem = Math.max(0, Math.floor((k.expiry - now)/60000));
      if(k.expiry < now) return '<span style="color:#EF4444;font-weight:900">EXPIRED</span>';
      return '<span style="color:rgba(232,232,232,0.85)"><b>'+rem+' M</b></span>';
    }

    function buildExpired(){
      const now = Date.now();
      const exp = (lastKeys||[]).filter(x => x.expiry && x.expiry>0 && x.expiry < now);
      if(!exp.length) return "—";
      exp.sort((a,b)=> (a.expiry||0) - (b.expiry||0));
      return exp.map(x => {
        const meta = ((x.user||"").trim() || (x.phone||"").trim()) ? ((x.user||"").trim() + ((x.phone||"").trim() ? " • " + (x.phone||"").trim() : "")) : "—";
        return [
          x.plan + " | " + x.name,
          "expired: " + fmtTime(x.expiry),
          "activated: " + (x.activatedAt ? fmtTime(x.activatedAt) : "—"),
          "meta: " + meta
        ].join(" | ");
      }).join("\\n");
    }

    function toggleExpiredLog(){
      const box = document.getElementById("expiredBox");
      if(!box) return;
      const on = (box.style.display === "block");
      if(on){ box.style.display="none"; return; }
      document.getElementById("expiredText").innerText = buildExpired();
      box.style.display="block";
    }

    async function copyExpired(){
      const t = document.getElementById("expiredText").innerText || "";
      try{ await navigator.clipboard.writeText(t); alert("Copied"); }catch(_){ alert("Copy failed"); }
    }

    async function loadList(){
      TOKEN=document.getElementById("pw") ? document.getElementById("pw").value : TOKEN;
      setRefreshing(true);

      try{
        const r=await fetch("/api/admin/list",{headers:{"Authorization":TOKEN}});
        if(!r.ok){alert("DENIED"); setRefreshing(false); return;}
        const d=await r.json();

        document.getElementById("login").style.display="none";
        document.getElementById("content").style.display="block";

        metaCache = {};
        lastKeys = (d.keys || []);
        (lastKeys || []).forEach(k => metaCache[k.rawName] = { user:k.user||"", phone:k.phone||"" });

        const now = Date.now();
        const active = (lastKeys||[]).filter(x => !(x.expiry && x.expiry>0 && x.expiry < now));
        const vip   = active.filter(x => (x.plan||"VIP").toUpperCase() === "VIP");
        const beta  = active.filter(x => (x.plan||"VIP").toUpperCase() === "BETA");
        const daily = active.filter(x => (x.plan||"VIP").toUpperCase() === "DAILY");

        function renderGroup(title, arr){
          if(!arr.length) return '<div class="sec-title">'+title+' <span class="muted">(0)</span></div>';
          let h = '<div class="sec-title">'+title+' <span class="muted">('+arr.length+')</span></div>';
          arr.sort((a,b)=>{
            const aAct = (a.activatedAt||0) > 0 ? 1 : 0;
            const bAct = (b.activatedAt||0) > 0 ? 1 : 0;
            if(aAct !== bAct) return bAct - aAct;
            return (b.createdAt||0) - (a.createdAt||0);
          }).forEach(k=>{
            const user = (k.user||"").trim();
            const phone = (k.phone||"").trim();
            const metaInline = (user || phone) ? (user + (phone ? " • " + phone : "")) : "—";

            h+='<div class="key-card"><div>'
              +'<strong>'+k.name+'</strong> '+pill(k.plan)+' — <b>'+metaInline+'</b> • '+remainingLabel(k)
              +'</div>'
              +'<div class="muted" style="margin-top:6px">created: '+(k.createdAt?fmtTime(k.createdAt):"—")+' • activated: '+(k.activatedAt?fmtTime(k.activatedAt):"—")+' • expiry: '+(k.expiry?fmtTime(k.expiry):"—")+'</div>'
              +'<span class="dev-info">'+(k.devices.join("<br>")||"No devices")+'</span>'
              +'<div class="btn-group">'
                +'<button class="btn-small" onclick="addTime(\\''+k.rawName+'\\')">+ TIME</button>'
                +'<button class="btn-small btn-meta" onclick="editMeta(\\''+k.rawName+'\\')">NAME/HP</button>'
                +'<button class="btn-small btn-reset" onclick="resetDev(\\''+k.rawName+'\\')">RESET</button>'
                +'<button class="btn-small btn-del" onclick="delKey(\\''+k.rawName+'\\')">REMOVE</button>'
              +'</div></div>';
          });
          return h;
        }

        let html="";
        html += renderGroup("VIP KEYS", vip);
        html += renderGroup("BETA KEYS", beta);
        html += renderGroup("DAILY KEYS", daily);

        document.getElementById("list-body").innerHTML = html;

        const box = document.getElementById("expiredBox");
        if(box && box.style.display==="block"){
          document.getElementById("expiredText").innerText = buildExpired();
        }

      } finally { setRefreshing(false); }
    }

    async function addKey(){
      const m = document.getElementById("min").value;
      const c = (document.getElementById("code").value || "").trim();
      if(!m)return;
      const r=await fetch("/api/admin/add?min="+encodeURIComponent(m)+"&code="+encodeURIComponent(c),{method:"POST",headers:{"Authorization":TOKEN}});
      const d=await r.json();
      if(d.ok){ navigator.clipboard.writeText(d.key); alert((d.plan||"")+" Key: "+d.key+" (Copied)"); loadList(); }
    }

    async function addTime(n){
      const m=prompt("Min?");
      if(m){ await fetch("/api/admin/modify?name="+encodeURIComponent(n)+"&min="+encodeURIComponent(m),{method:"POST",headers:{"Authorization":TOKEN}}); loadList(); }
    }

    async function editMeta(n){
      const cur = metaCache[n] || {user:"", phone:""};
      const user = prompt("Nama user?", cur.user || "");
      if(user === null) return;
      const phone = prompt("No HP user?", cur.phone || "");
      if(phone === null) return;

      await fetch("/api/admin/meta?name="+encodeURIComponent(n)+"&user="+encodeURIComponent(user.trim())+"&phone="+encodeURIComponent(phone.trim()),{
        method:"POST",
        headers:{"Authorization":TOKEN}
      });
      loadList();
    }

    async function resetDev(n){
      if(confirm("Reset?")){ await fetch("/api/admin/reset?name="+encodeURIComponent(n),{method:"POST",headers:{"Authorization":TOKEN}}); loadList(); }
    }

    async function delKey(n){
      if(confirm("Delete?")){ await fetch("/api/admin/delete?name="+encodeURIComponent(n),{method:"POST",headers:{"Authorization":TOKEN}}); loadList(); }
    }
  </script></body></html>`, {headers:{"content-type":"text/html"}});
}


/* ===================== USER UI ===================== */
function renderUI() {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=0"/>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap" rel="stylesheet">
  <title>QUANTUM FORGE™</title>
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
  .risk-note{padding:0 12px 18px 12px;text-align:center;font-size:9px;color:var(--text-dim)}
  .card-clock{font-size:8px;color:var(--gold);font-family:monospace;margin-bottom:3px}

  #loader{display:none;position:fixed;inset:0;background:#000;z-index:1000;text-align:center}
  #matrix-canvas{position:absolute;inset:0}
  #loader-content{position:relative;margin-top:20vh;z-index:1001}
  .pct-text{font-size:48px;font-weight:800;color:var(--emerald);margin-bottom:10px}
  .loading-label{font-size:12px;color:var(--gold);letter-spacing:2px;text-transform:uppercase;margin-bottom:18px;font-family:monospace;}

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

  /* ✅ TOAST (replaces alert()) */
  #qf-toast{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:999999;display:none;max-width:92vw;background:rgba(0,0,0,0.82);border:1px solid rgba(212,175,55,0.35);color:var(--text-main);padding:12px 14px;border-radius:14px;font-size:11px;font-weight:800;letter-spacing:0.2px;box-shadow:0 18px 60px rgba(0,0,0,0.55);backdrop-filter: blur(10px);pointer-events:none}
  #qf-toast b{color:var(--gold)}
  </style></head><body>

    <div id="qf-toast">—</div>

    <div id="lock" style="position:fixed;inset:0;background:#000;display:none;z-index:9999;flex-direction:column;justify-content:center;align-items:center;padding:16px">
      <div style="font-weight:800;margin-bottom:20px;color:var(--emerald);letter-spacing:0.8px">QUANTUM FORGE™ ACCESS</div>
      <input id="pass" type="password" placeholder="Terminal Key" style="padding:16px;background:#111;color:#fff;border:1px solid #222;text-align:center;border-radius:12px;margin-bottom:10px;width:240px">
      <button onclick="login()" style="width:240px;padding:16px;background:var(--emerald);border:none;border-radius:12px;font-weight:900;cursor:pointer">UNLOCK TERMINAL</button>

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
          <span style="color:rgba(232,232,232,0.55)">QUANTUM FORGE™ • Elite Market Intelligence Terminal</span><br><br>

          <strong>1) INFORMASI & EDUKASI (BUKAN NASIHAT KEUANGAN)</strong><br>
          QUANTUM FORGE™ adalah perangkat lunak analitik berbasis data pasar. Seluruh output (zona entry, TP, SL, skor risiko, “signal”, narasi, maupun simulasi) disediakan untuk tujuan informasi & edukasi dan bukan merupakan rekomendasi, ajakan, atau nasihat investasi/keuangan dalam bentuk apa pun.<br><br>

          <strong>2) BUKAN PIHAK BERIZIN / BUKAN PERANTARA TRANSAKSI</strong><br>
          QUANTUM FORGE™ bukan penasihat keuangan, broker/pialang, manajer investasi, pengelola dana, maupun pihak yang mengeksekusi transaksi atas nama pengguna. QUANTUM FORGE™ tidak menerima instruksi transaksi dan tidak mengelola dana pengguna.<br><br>

          <strong>3) KEPUTUSAN & EKSEKUSI 100% TANGGUNG JAWAB PENGGUNA</strong><br>
          Seluruh keputusan, leverage, ukuran posisi, timing entry/exit, dan eksekusi transaksi adalah tanggung jawab penuh pengguna. Pengguna wajib melakukan DYOR dan memastikan kesesuaian strategi dengan profil risikonya.<br><br>

          <strong>4) RISIKO TINGGI & POTENSI KEHILANGAN TOTAL</strong><br>
          Perdagangan aset kripto sangat volatil dan berisiko tinggi. Penggunaan leverage dapat memperbesar kerugian hingga <u>kehilangan seluruh modal</u>. Dengan menggunakan terminal ini, pengguna menyatakan memahami dan menerima seluruh risiko tersebut.<br><br>

          <strong>5) TANPA JAMINAN AKURASI / PROFIT / WINRATE</strong><br>
          Tidak ada jaminan atas akurasi, profitabilitas, winrate, ataupun hasil masa depan. Output dihasilkan dari data historis, indikator, dan model matematis yang dapat berubah mengikuti kondisi pasar.<br><br>

          <strong>6) DATA PIHAK KETIGA & KETERBATASAN SISTEM</strong><br>
          Data pasar berasal dari pihak ketiga dan dapat mengalami delay, gangguan, perubahan format, mismatch antar-exchange, atau ketidakakuratan di luar kendali kami. Layanan dapat berubah/berhenti sewaktu-waktu tanpa pemberitahuan (maintenance, force majeure, perubahan API, dan sejenisnya).<br><br>

          <strong>7) TIDAK ADA GARANSI LAYANAN (AS-IS / AS-AVAILABLE)</strong><br>
          Layanan disediakan “sebagaimana adanya” dan “sebagaimana tersedia”. Kami tidak menjamin layanan akan selalu tersedia tanpa gangguan, bebas bug, bebas error, atau selalu menampilkan data pasar setiap waktu.<br><br>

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
          <div class="qf-legal-brandline">QUANTUM FORGE™ • Elite Market Intelligence Terminal</div>
        </div>
      </div>
    </div>

    <div id="loader">
      <canvas id="matrix-canvas"></canvas>
      <div id="loader-content">
        <div class="pct-text" id="pct">0%</div>
        <div class="loading-label" id="load-text">SYNCING EXCHANGE MARKET DATA...</div>
        <div id="scan-box" style="margin:0 auto;font-family:monospace;font-size:9px;color:var(--emerald);width:240px;height:150px;overflow:hidden;text-align:left;background:rgba(0,0,0,0.5);padding:12px;border-radius:10px;border:1px solid rgba(0,255,136,0.2)"></div>
      </div>
    </div>

    <div id="app-view" class="container">
      <div class="header-brand">
        <div>
          <div class="brand-logo">QUANTUM FORGE™</div>
          <div class="brand-sub">Elite Market Intelligence Terminal</div>
        </div>
        <!-- ✅ THIS ONE = LIVE CLOCK ticking -->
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
          <button class="mini-btn" onclick="logout()">LOG OUT</button>
        </div>
      </div>

      <button id="btn-scan" class="btn-scan" onclick="showDisclaimerEverytime()">START QUANTUM SCAN</button>
      <div class="risk-note" id="risk-note">Catatan risiko: profit boleh diamankan kapan pun sesuai rencana—tidak wajib menunggu target. Selalu pasang stop-loss.</div>
      <div id="list" style="display:none"></div>
    </div>

    <script>
      // ✅ AUTO LANGUAGE (default ID; if not startsWith 'id' => EN)
      const __QF_LANG = ((navigator.language || "id").toLowerCase().startsWith("id")) ? "ID" : "EN";

      const QF_RISK_NOTE_ID = "Catatan risiko: profit boleh diamankan kapan pun sesuai rencana—tidak wajib menunggu target (TP1 paling sering tercapai). Stop-loss lebar (±9%), gunakan leverage rendah (≤5x). Selalu pasang stop-loss.";
      const QF_RISK_NOTE_EN = "Risk note: you may secure profits anytime according to your plan—no need to wait for targets (TP1 is hit most often). The stop-loss is wide (~9%), so use low leverage (≤5x). Always set a stop-loss.";
      const QF_RISK_NOTE = (__QF_LANG === "EN") ? QF_RISK_NOTE_EN : QF_RISK_NOTE_ID;
      const QF_CARD_TIP = (__QF_LANG === "EN") ? "Tip: secure most profit at TP1 · leverage ≤ 5x" : "Saran: amankan sebagian besar profit di TP1 · leverage ≤ 5x";

      const QF_PRICING_TEXT_ID =
\`QUANTUM FORGE™ — AKSES & HARGA

Market Intelligence Terminal
Private • Non-Broadcast • Risk-Aware

PILIHAN AKSES

1) DAILY ACCESS
• Rp 69.000 / $5 per hari
• Scan interval: 10 menit
Catatan: cocok buat coba singkat sebelum ambil akses penuh.

2) VIP ACCESS
• Rp 999.000 / $69 per 30 days
• Private access + prioritas interval scan
• Scan interval: 3 menit
Catatan: scan lebih rapat untuk pengalaman pemantauan yang lebih nyaman.

DELAY / SCAN INTERVAL NOTE
Interval scan beda di tiap akses untuk menjaga:
• stabilitas sistem
• pembagian resource yang adil
• kualitas data yang konsisten

Scan lebih cepat bukan berarti jaminan profit.
Semua output bersifat skenario dan probabilitas.

PENTING
Quantum Forge™ bukan ajakan, bukan nasihat keuangan.
Keputusan entry/exit dan manajemen risiko sepenuhnya tanggung jawab pengguna.

Akses terbatas. Tidak broadcast. Tidak ada janji performa.\`;

      const QF_PRICING_TEXT_EN =
\`QUANTUM FORGE™ — ACCESS & PRICING

Market Intelligence Terminal
Private • Non-Broadcast • Risk-Aware

ACCESS OPTIONS

1) DAILY ACCESS
• IDR 69,000 / $5 per day
• Scan interval: 10 minutes
Note: good for a quick trial before full access.

2) VIP ACCESS
• IDR 999,000 / $69 per 30 days
• Private access + priority scan interval
• Scan interval: 3 minutes
Note: tighter scans for a more comfortable monitoring experience.

DELAY / SCAN INTERVAL NOTE
Different scan intervals help maintain:
• system stability
• fair resource allocation
• consistent data quality

Faster scans do not mean guaranteed profit.
All outputs are scenarios and probabilities.

IMPORTANT
Quantum Forge™ is not a solicitation and not financial advice.
Entry/exit decisions and risk management are fully the user's responsibility.

Limited access. Non-broadcast. No performance promises.\`;

      const QF_PRICING_TEXT = (__QF_LANG === "EN") ? QF_PRICING_TEXT_EN : QF_PRICING_TEXT_ID;

      const QF_FAQ_TEXT_ID =
\`FAQ — Quantum Forge™️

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
\`FAQ — Quantum Forge™️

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
All trading decisions—including entries outside the displayed scenarios—remain fully the user’s responsibility.

7) Is Quantum Forge an education service or fund management?
No. Quantum Forge is a pure analysis tool and is not an education service, fund management, investment advisory, or trade execution service.\`;

      const __QF_LEGAL_SCROLL = document.getElementById("qf-legal-scroll");
      const QF_LEGAL_HTML_ID = (__QF_LEGAL_SCROLL ? __QF_LEGAL_SCROLL.innerHTML : "");

      const QF_LEGAL_HTML_EN =
\`<strong>LEGAL TERMS, RISK DISCLOSURE & TERMS OF USE (INDONESIA)</strong><br>
<span style="color:rgba(232,232,232,0.55)">QUANTUM FORGE™ • Elite Market Intelligence Terminal</span><br><br>

<strong>1) INFORMATION ONLY (NOT FINANCIAL ADVICE)</strong><br>
QUANTUM FORGE™ is a market-data analytics software. All outputs (entry zones, take-profit levels, stop-loss/invalidation, risk score, “signals”, narratives, or simulations) are provided for informational and educational purposes only and do not constitute investment, financial, or trading advice, recommendations, or solicitation of any kind.<br><br>

<strong>2) NOT A LICENSED PARTY / NOT A TRANSACTION INTERMEDIARY</strong><br>
QUANTUM FORGE™ is not a financial advisor, broker/dealer, investment manager, fund manager, or any party that executes trades on behalf of users. QUANTUM FORGE™ does not accept trade instructions and does not manage user funds.<br><br>

<strong>3) ALL DECISIONS & EXECUTION ARE 100% THE USER’S RESPONSIBILITY</strong><br>
All decisions regarding leverage, position sizing, timing of entry/exit, and trade execution are solely the user’s responsibility. Users must perform their own due diligence (DYOR) and ensure any strategy fits their risk profile.<br><br>

<strong>4) HIGH RISK & POTENTIAL TOTAL LOSS</strong><br>
Crypto asset trading is highly volatile and high-risk. The use of leverage may amplify losses up to <u>a total loss of capital</u>. By using this terminal, the user acknowledges and accepts these risks.<br><br>

<strong>5) NO GUARANTEE OF ACCURACY / PROFIT / WIN RATE</strong><br>
There is no guarantee of accuracy, profitability, win rate, or future results. Outputs are derived from historical data, indicators, and mathematical models that may behave differently under changing market conditions.<br><br>

<strong>6) THIRD-PARTY DATA & SYSTEM LIMITATIONS</strong><br>
Market data is sourced from third parties and may be delayed, disrupted, reformatted, mismatched across exchanges, or inaccurate beyond our control. The service may change or be unavailable at any time without notice (maintenance, force majeure, API changes, and similar events).<br><br>

<strong>7) NO SERVICE WARRANTY (AS-IS / AS-AVAILABLE)</strong><br>
The service is provided “as is” and “as available”. We do not warrant uninterrupted availability, absence of bugs, errors, or that market data will always be displayed at all times.<br><br>

<strong>8) LIMITATION OF LIABILITY</strong><br>
To the fullest extent permitted by applicable law, we are not liable for direct/indirect losses, lost profits, lost data, slippage, liquidations, exchange disruptions, or any consequences of the user’s trading decisions. If any liability arises, it is limited to the amount paid by the user for the service in the last 30 (thirty) days (or Rp 0 if the service was used for free).<br><br>

<strong>9) LEGAL COMPLIANCE & USER ELIGIBILITY</strong><br>
Users are responsible for complying with all laws/regulations applicable in their jurisdiction. This service is intended for users aged 18+ and/or those who otherwise meet the legal requirements in their jurisdiction.<br><br>

<strong>10) LICENSE, NON-TRANSFERABLE ACCESS, & PROHIBITED MISUSE</strong><br>
Access/keys are personal, non-transferable, and for the user’s own use only. Reselling, sharing, scraping, reverse engineering, system disruption, or use for illegal/fraudulent activities is prohibited.<br><br>

<strong>11) INDEMNITY</strong><br>
Users agree to indemnify and hold us harmless from any claims, losses, and expenses (including reasonable legal fees) arising from: (a) the user’s use of the service, (b) violation of these terms, or (c) violation of laws/regulations by the user.<br><br>

<strong>12) GOVERNING LAW & DISPUTE RESOLUTION (INDONESIA)</strong><br>
These terms are governed by the laws of the Republic of Indonesia. Disputes will first be resolved amicably for 30 days. If unresolved, the user agrees to the exclusive jurisdiction of the South Jakarta District Court (Pengadilan Negeri Jakarta Selatan).<br><br>

<div id="qf-legal-sentinel" style="height:1px"></div>\`;

      // ✅ Auto-language for LEGAL modal content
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

      /* ✅ TOAST (replaces alert()) */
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

      // ✅ HARD DISABLE native alert dialog in USER UI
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
          if(hit){ btn.disabled = false; if(hint) hint.innerText = (__QF_LANG === "EN") ? "OK — you may proceed." : "OK — kamu bisa lanjut."; }
          else { btn.disabled = true; if(hint) hint.innerText = (__QF_LANG === "EN") ? "Scroll to the bottom to continue" : "Scroll sampai bawah untuk lanjut"; }
        }, { root: scroll, threshold: 0.98 });

        io.observe(sentinel);
        scroll.dataset.qfBound = "1";

        setTimeout(()=>{
          const canScroll = scroll.scrollHeight > (scroll.clientHeight + 8);
          if(!canScroll){ btn.disabled = false; if(hint) hint.innerText = (__QF_LANG === "EN") ? "OK — you may proceed." : "OK — kamu bisa lanjut."; }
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

      /* ===================== ✅ GMT+7 TIME HELPERS ===================== */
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

      /* ===================== ✅ LIVE HEADER CLOCK (ONLY TOP-RIGHT) ===================== */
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

      const letters="0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ$#@%&*";
      const fontSize=14;

      const vCoins = ["btc","eth","bnb","sol","xrp","doge","ada","avax","trx","ton","pepe","link","sui","arb","op","sei","inj","tia","near","apt"];
      let particles = [];
      const logoCache = {};

      function preload(){
        vCoins.forEach(c => {
          const img = new Image();
          img.src = "/logo?s=" + encodeURIComponent(c);
          img.onload = () => { logoCache[c] = img; };
        });
      }
      preload();

      function spawnP(){
        const side = Math.floor(Math.random()*4);
        let x,y;
        if(side===0){x=Math.random()*cvs.width; y=-50;}
        else if(side===1){x=cvs.width+50; y=Math.random()*cvs.height;}
        else if(side===2){x=Math.random()*cvs.width; y=cvs.height+50;}
        else {x=-50; y=Math.random()*cvs.height;}
        const coin = vCoins[Math.floor(Math.random()*vCoins.length)];
        if(logoCache[coin]) particles.push({coin, x, y, s:0.012+Math.random()*0.015, rot:0});
      }

      function drawVortex(){
        for(let i=particles.length-1; i>=0; i--){
          const p = particles[i];
          const dx=p.x-cvs.width/2, dy=p.y-cvs.height/2;
          const dist=Math.sqrt(dx*dx+dy*dy);
          if(dist<30){ particles.splice(i,1); continue; }
          p.x -= dx*p.s; p.y -= dy*p.s; p.rot += 0.05;
          const size = Math.max(10, (dist/300)*35);
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.globalAlpha = Math.min(1, dist/150);
          if(logoCache[p.coin]) ctx.drawImage(logoCache[p.coin], -size/2, -size/2, size, size);
          ctx.restore();
        }
        if(Math.random()>0.75) spawnP();
      }

      function drawMatrix(){
        rafId = requestAnimationFrame(drawMatrix);
        ctx.fillStyle="rgba(0,0,0,0.15)";
        ctx.fillRect(0,0,cvs.width,cvs.height);
        drawVortex();
        ctx.fillStyle="rgba(0, 255, 136, 0.2)";
        ctx.font=fontSize+"px monospace";

        const columns = Math.floor(cvs.width / fontSize);
        if(!window.__drops || window.__drops.length !== columns) window.__drops = Array(columns).fill(1);

        for(let i=0;i<window.__drops.length;i++){
          const t = letters.charAt(Math.floor(Math.random()*letters.length));
          ctx.fillText(t, i*fontSize, window.__drops[i]*fontSize);
          if(window.__drops[i]*fontSize > cvs.height && Math.random() > 0.975) window.__drops[i] = 0;
          window.__drops[i]++;
        }
      }
      function stopMatrix(){ cancelAnimationFrame(rafId); }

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
        const r=await fetch("/api/verify?k=" + encodeURIComponent(k) + "&di=" + encodeURIComponent(getDI()));
        const j=await safeJson(r);
        if(j.ok){ localStorage.setItem("FORGE_KEY", k); location.reload(); }
        else qfToast(j.msg || "ACCESS_DENIED");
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
        box.innerHTML = "";
        document.getElementById("pct").innerText = "0%";

        showLoader();
        drawMatrix();

        let p = 0;
        scanTimer = setInterval(()=>{
          p++;
          document.getElementById("pct").innerText = p + "%";

          const coin = vCoins[Math.floor(Math.random()*vCoins.length)].toUpperCase();
          const line = document.createElement("div");
          line.innerText = "> SCANNING " + coin + "/USDT... OK";
          box.prepend(line);
          if(box.childNodes.length > 15) box.removeChild(box.lastChild);

          if(p >= 100){
            clearInterval(scanTimer);
            scanTimer = null;
            execute();
          }
        }, 90);
      }

      async function execute(){
        const k = localStorage.getItem("FORGE_KEY");
        try{
          const r = await fetch("/api/scan?k=" + encodeURIComponent(k) + "&di=" + encodeURIComponent(getDI()));
          const j = await safeJson(r);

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

          // ✅ Card scan stamp = STATIC (NOT ticking)
          const stamp = "SCAN " + fmtTimeDot(gmt7Now());
          window.__lastScanStamp = stamp;
          try { localStorage.setItem("QF_LAST_SCAN", stamp); } catch(_) {}

          hardStop();
          showApp();

          const list = document.getElementById("list");
          list.style.display="grid";
          list.style.gridTemplateColumns="repeat(2, 1fr)";
          list.style.gap="10px";
          list.style.padding="0 8px";

          let h="";
          j.data.forEach(c => {
            const sUC = (c.s || "").toUpperCase();
            h += '<div class="card">'
              + '<div class="card-clock">'+(window.__lastScanStamp || "SCAN --.--.---- --:-- -- GMT +7")+'</div>'
              + '<div style="display:flex;align-items:center;gap:6px;margin-bottom:8px">'
              + '<img src="/logo?s='+encodeURIComponent(sUC)+'" class="coin-icon" loading="lazy" decoding="async">'
              + '<div class="ticker"><span>'+sUC+'</span>/USDT</div>'
              + '</div>'
              + '<div class="price-live">$'+c.p+' <small style="color:var(--emerald);font-size:10px">SNAPSHOT</small></div>'
              + '<div class="section-label">Entry Zone (Long Only · Dip Buy)</div>'
              + '<div class="data-row"><span>ENTRY 1</span><span>$'+c.entries[0]+'</span></div>'
              + '<div class="data-row"><span>ENTRY 2</span><span>$'+c.entries[1]+'</span></div>'
              + '<div class="data-row"><span>ENTRY 3</span><span>$'+c.entries[2]+'</span></div>'
              + '<div style="height:8px"></div>'
              + '<div class="section-label">TakeProfit Targets</div>'
              + '<div class="data-row"><span>TAKEPROFIT 1</span><span class="tp-val">$'+c.targets[0]+'</span></div>'
              + '<div class="data-row"><span>TAKEPROFIT 2</span><span class="tp-val">$'+c.targets[1]+'</span></div>'
              + '<div class="data-row"><span>TAKEPROFIT 3</span><span class="tp-val">$'+c.targets[2]+'</span></div>'
              + '<div class="card-footer"><span class="sl-val">STOPLOSS $'+c.sl+'</span>'
              + '<span style="font-size:7px;background:rgba(239,68,68,0.1);color:var(--red);padding:1px 4px;border-radius:3px">RISK :'+c.risk+'%</span></div>'
              + '<div style="margin-top:6px;font-size:7.5px;color:var(--text-dim)">'+QF_CARD_TIP+'</div>'
              + '</div>';
          });
          list.innerHTML = h;

        } catch(_){
          hardStop();
          showApp();
          qfToast("NETWORK_ERROR");
        }
      }

      window.onload = async () => {
        // ✅ Start LIVE header clock (ticking)
        startLiveHeaderClock();

        // ✅ Restore last scan stamp for cards only
        try {
          const last = localStorage.getItem("QF_LAST_SCAN");
          window.__lastScanStamp = last || "SCAN --.--.---- --:-- -- GMT +7";
        } catch(_) {
          window.__lastScanStamp = "SCAN --.--.---- --:-- -- GMT +7";
        }

        // ✅ Risk note language
        try{ const rn = document.getElementById("risk-note"); if(rn) rn.innerText = QF_RISK_NOTE; }catch(_){}

        const s = localStorage.getItem("FORGE_KEY");
        if(s){
          const r = await fetch("/api/verify?k=" + encodeURIComponent(s) + "&di=" + encodeURIComponent(getDI()));
          const j = await safeJson(r);
          if(j.ok){
            document.getElementById("disp-key").innerText = "KEY: " + s;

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

              if(dd > 0){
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
  </body></html>`;
}
