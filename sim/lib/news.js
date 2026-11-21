// Real crypto headlines (RSS) -> simple keyword sentiment, per-coin mentions, market mood.
// global crypto + finance headlines (free RSS, no keys). cat "crypto" feeds drive the market mood; "finance" is context.
const FEEDS = [
  { url: "https://cointelegraph.com/rss", src: "Cointelegraph", cat: "crypto" },
  { url: "https://decrypt.co/feed", src: "Decrypt", cat: "crypto" },
  { url: "https://www.theblock.co/rss.xml", src: "The Block", cat: "crypto" },
  { url: "https://www.investing.com/rss/news_301.rss", src: "Investing.com", cat: "crypto" },
  { url: "https://www.cnbc.com/id/10000664/device/rss/rss.html", src: "CNBC", cat: "finance" },
  { url: "https://feeds.content.dowjones.io/public/rss/mw_topstories", src: "MarketWatch", cat: "finance" },
  { url: "https://feeds.bbci.co.uk/news/business/rss.xml", src: "BBC Business", cat: "finance" },
];
const POS = ["surge", "soar", "rally", "jump", "gain", "record", "high", "bull", "approve", "approval", "adopt", "launch", "partnership", "inflow", "upgrade", "breakout", "rebound", "recover", "buy", "accumulate", "etf", "win", "boost", "growth", "rise", "rises", "up "];
const NEG = ["crash", "plunge", "drop", "fall", "falls", "slump", "bear", "hack", "exploit", "lawsuit", "sue", "ban", "fraud", "outflow", "liquidat", "sell-off", "selloff", "dump", "risk", "warn", "probe", "fine", "closure", "close", "delist", "bubble", "fear", "loss", "down "];
const NAMES = { bitcoin: "BTC", ether: "ETH", ethereum: "ETH", solana: "SOL", ripple: "XRP", xrp: "XRP", dogecoin: "DOGE", cardano: "ADA", avalanche: "AVAX", chainlink: "LINK", polkadot: "DOT", tron: "TRX", toncoin: "TON", litecoin: "LTC", shiba: "SHIB", pepe: "PEPE", sui: "SUI", aptos: "APT", arbitrum: "ARB", optimism: "OP", near: "NEAR", binance: "BNB", bnb: "BNB", hyperliquid: "HYPE", uniswap: "UNI", aave: "AAVE", polygon: "POL" };

export const news = { items: [], coin: new Map(), mood: 0, updatedAt: 0, ok: false };

function decode(s) {
  return s.replace(/<!\[CDATA\[|\]\]>/g, "").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim();
}
export function sentiment(title) {
  const t = " " + title.toLowerCase() + " ";
  let s = 0;
  for (const w of POS) if (t.includes(w)) s += 1;
  for (const w of NEG) if (t.includes(w)) s -= 1;
  return Math.max(-1, Math.min(1, s / 2));
}
function coinsIn(title) {
  const out = new Set();
  for (const m of title.matchAll(/\b([A-Z]{2,6})\b/g)) out.add(m[1]);
  const low = title.toLowerCase();
  for (const [n, sym] of Object.entries(NAMES)) if (new RegExp("\\b" + n + "\\b").test(low)) out.add(sym);   // whole words: "lawsuit" is not SUI, "whether" is not ETH
  return [...out];
}

async function fetchFeed(f) {
  const url = f.url;
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 10000);
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers: { "user-agent": "Mozilla/5.0 QF-Arena", accept: "application/rss+xml,text/xml" } });
    if (!r.ok) return [];
    const xml = await r.text();
    const items = [];
    for (const m of xml.matchAll(/<item\b[\s\S]*?<\/item>/g)) {
      const title = decode(decode((m[0].match(/<title>([\s\S]*?)<\/title>/) || [])[1] || ""));
      const date = Date.parse((m[0].match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1] || "") || Date.now();
      const link = decode((m[0].match(/<link>([\s\S]*?)<\/link>/) || m[0].match(/<guid[^>]*>(https?:[\s\S]*?)<\/guid>/) || [])[1] || "");
      if (title) items.push({ title, t: date, src: f.src, cat: f.cat, url: /^https?:\/\//.test(link) ? link : null });
    }
    return items;
  } catch (_) { return []; } finally { clearTimeout(t); }
}

export async function refreshNews() {
  const all = (await Promise.all(FEEDS.map(fetchFeed))).flat();
  if (!all.length) { news.ok = false; return; }
  all.sort((a, b) => b.t - a.t);
  const seen = new Set();
  news.items = all.filter(i => !seen.has(i.title) && seen.add(i.title)).slice(0, 70).map(i => ({ ...i, s: sentiment(i.title), coins: coinsIn(i.title) }));
  const now = Date.now();
  const coin = new Map();
  let moodSum = 0, moodW = 0;
  for (const it of news.items) {
    if (it.cat !== "crypto") continue;
    const age = (now - it.t) / 3600000;
    const w = Math.exp(-age / 12);               // half-life ~8h
    moodSum += it.s * w; moodW += w;
    for (const c of it.coins) coin.set(c, (coin.get(c) || 0) + it.s * w);
  }
  for (const [k, v] of coin) coin.set(k, Math.max(-1, Math.min(1, v)));
  news.coin = coin;
  news.mood = moodW ? moodSum / moodW : 0;
  news.updatedAt = now; news.ok = true;
}

export function startNews(everyMs = 10 * 60 * 1000) {
  refreshNews();
  return setInterval(refreshNews, everyMs);
}
export const coinNews = base => news.coin.has(base) ? news.coin.get(base) : null;

/* ---------- risk gate (lab): news is used as a RISK filter, not a buy signal ----------
   /api/lab showed "no bad news" as the only news edge (n 179, WR 68%) while "bullish news" had none (n 7).
   Sources (free, no key):
     - Bybit announcements v5 (delistings)        api.bybit.com/v5/announcements/index
     - Binance announcements, Delisting catalog   www.binance.com/bapi/composite/v1/public/cms/article/list/query?catalogId=161
     - ForexFactory weekly calendar (USD, High)   nfs.faireconomy.media/ff_calendar_thisweek.json  (FOMC / CPI / NFP …)
   plus hard-risk words in the existing RSS headlines (hack, exploit, delist, lawsuit, unlock …). */
const HARD = /\b(hack(ed|s)?|exploit(ed|s)?|drain(ed)?|stolen|breach|delist(ing|ed|s)?|lawsuit|sued|sues|charges?|indict(ed|ment)?|unlock(s|ing)?|insolven|bankrupt|depeg)\b/i;
export const risk = { coin: new Map(), macro: [], delist: [], updatedAt: 0, ok: { bybit: false, binance: false, macro: false } };
const getJSON = async (url, ms = 12000) => { const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try { const r = await fetch(url, { signal: c.signal, headers: { "user-agent": "Mozilla/5.0 QF-Arena", accept: "application/json" } }); return r.ok ? await r.json() : null; }
  catch (_) { return null; } finally { clearTimeout(t); } };
const symsIn = title => { const o = new Set(coinsIn(title)); for (const m of title.matchAll(/\b([A-Z0-9]{2,12})USDT\b/g)) o.add(m[1]); return [...o]; };
let macroAt = 0;
export async function refreshRisk() {
  const now = Date.now(), DAY = 86400000, coin = new Map();
  const flag = (sym, t, why, win = DAY) => { if (now - t > win || t > now + DAY) return; const c = coin.get(sym); if (!c || c.t < t) coin.set(sym, { t, why }); };
  const by = await getJSON("https://api.bybit.com/v5/announcements/index?locale=en-US&type=delistings&limit=30");
  risk.ok.bybit = !!(by && by.result);
  const delist = [];
  for (const a of (by && by.result && by.result.list) || []) if (/delist/i.test(a.title)) { const t = a.publishTime || a.dateTimestamp;
    delist.push({ t, title: a.title, src: "Bybit", url: a.url || null, coins: symsIn(a.title) }); for (const s of symsIn(a.title)) flag(s, t, "Bybit: " + a.title, 3 * DAY); }
  const bn = await getJSON("https://www.binance.com/bapi/composite/v1/public/cms/article/list/query?type=1&catalogId=161&pageNo=1&pageSize=20");
  const arts = ((bn && bn.data && bn.data.catalogs) || []).flatMap(c => c.articles || []); risk.ok.binance = !!bn;
  for (const a of arts) { delist.push({ t: a.releaseDate, title: a.title, src: "Binance", url: a.code ? "https://www.binance.com/en/support/announcement/detail/" + a.code : null, coins: symsIn(a.title) });
    for (const s of symsIn(a.title)) flag(s, a.releaseDate, "Binance: " + a.title, 3 * DAY); }
  if (delist.length) risk.delist = delist;
  for (const it of news.items) if (HARD.test(it.title)) for (const s of it.coins) flag(s, it.t, it.src + ": " + it.title);
  risk.coin = coin;
  if (now - macroAt > 3 * 3600000 || !risk.macro.length) {        // ForexFactory asks for light polling
    const ff = await getJSON("https://nfs.faireconomy.media/ff_calendar_thisweek.json");
    if (Array.isArray(ff)) { macroAt = now; risk.ok.macro = true;
      risk.macro = ff.filter(e => e.impact === "High").map(e => ({ t: Date.parse(e.date), title: e.title, country: e.country, impact: e.impact })).filter(e => e.t); }
  }
  risk.updatedAt = now;
}
export function startRisk(everyMs = 10 * 60 * 1000) { setTimeout(refreshRisk, 20000); return setInterval(refreshRisk, everyMs); }
/** { block, coin: reason|null, macro: event|null } for a signal on `base` right now */
export function riskGate(base, now = Date.now()) {
  const c = risk.coin.get(base), m = risk.macro.find(e => e.country === "USD" && Math.abs(now - e.t) <= 30 * 60000);
  return { block: !!(c || m), coin: c ? c.why.slice(0, 140) : null, macro: m ? m.title : null };
}

/** public feed for news.quantumforge.app: headline + link only (never article text), newest first */
export function publicNews(now = Date.now()) {
  const items = [
    ...news.items.map(i => ({ t: i.t, title: i.title, src: i.src, url: i.url || null, coins: i.coins || [], neg: HARD.test(i.title) || i.s <= -0.5, delist: /\bdelist/i.test(i.title), macro: false })),
    ...risk.delist.filter(d => now - d.t < 7 * 86400000).map(d => ({ t: d.t, title: d.title, src: d.src, url: d.url, coins: d.coins, neg: true, delist: true, macro: false })),
  ].sort((a, b) => b.t - a.t).slice(0, 80);
  const macro = risk.macro.filter(e => e.t > now - 2 * 3600000).sort((a, b) => a.t - b.t).map(e => ({ t: e.t, title: e.title, country: e.country, impact: e.impact }));
  return { ok: news.ok || items.length > 0, at: Math.max(news.updatedAt || 0, risk.updatedAt || 0) || now, items, macro };
}
