// 25 agents. Same Quantum Forge scan, different trader skills:
// each agent runs its own scan, analyses every candidate with its own rule set,
// and decides to open (or skip) with its own leverage, risk, entry and exit style.

const pct = (x, d = 1) => (x * 100).toFixed(d) + "%";
const num = (x, d = 0) => (x == null || !isFinite(x)) ? "—" : Number(x).toFixed(d);

/* ---------- reusable analysis rules ---------- */
export const RULES = new Map();           // key -> rule (the library agents can learn from)
const rule = (key, label, test) => { if (!RULES.has(key)) RULES.set(key, { key, label, test }); return RULES.get(key); };
const R = {
  trend:      rule("trend", f => "Trend up (EMA25 > EMA99)", f => f.ema25 != null && f.ema99 != null && f.ema25 > f.ema99 && f.price > f.ema99),
  slope:      rule("slope", f => "EMA25 rising", f => f.ema25 != null && f.ema25Prev != null && f.ema25 > f.ema25Prev),
  aboveE25:   rule("aboveE25", f => "Price above EMA25", f => f.ema25 != null && f.price > f.ema25),
  belowMid:   rule("belowMid", f => "Below mid Bollinger", f => f.midBB != null && f.price < f.midBB),
  nearLowBB:  rule("nearLowBB", f => `Near lower band (${num(f.bbPos * 100)}%)`, f => f.bbPos != null && f.bbPos < 0.30),
  rsiBelow:   x => rule("rsiBelow" + x, f => `RSI ${num(f.rsi)} < ${x}`, f => f.rsi != null && f.rsi < x),
  rsiBetween: (a, b) => rule(`rsi${a}_${b}`, f => `RSI ${num(f.rsi)} in ${a}-${b}`, f => f.rsi != null && f.rsi >= a && f.rsi <= b),
  notHot:     rule("notHot", f => `RSI ${num(f.rsi)} not overbought`, f => f.rsi != null && f.rsi < 70),
  momUp:      x => rule("momUp" + x, f => `24h ${pct(f.chg24)} ≥ +${x}%`, f => f.chg24 >= x / 100),
  momDown:    x => rule("momDown" + x, f => `24h ${pct(f.chg24)} ≤ -${x}%`, f => f.chg24 <= -x / 100),
  breakout:   rule("breakout", f => "Within 2% of 48h high", f => f.high48 != null && f.price >= f.high48 * 0.98),
  rr:         x => rule("rr" + x, f => `R:R ${num(f.rr, 2)} ≥ ${x}`, f => f.rr >= x),
  atrIn:      (a, b) => rule(`atr${a}_${b}`, f => `ATR ${pct(f.atrPct, 2)} in ${a}-${b}%`, f => f.atrPct >= a / 100 && f.atrPct <= b / 100),
  liquid:     n => rule("liquid" + n, f => `Volume rank #${f.volRank} ≤ ${n}`, f => f.volRank <= n),
  tp1Room:    x => rule("tp1Room" + x, f => `TP1 room ${pct(f.tp1Room)} ≥ ${x}%`, f => f.tp1Room >= x / 100),
  dip:        x => rule("dip" + x, f => `Pullback ${pct(f.pullback)} ≥ ${x}%`, f => f.pullback >= x / 100),
  anything:   rule("anything", f => "Signal accepted as-is", f => true),
  // knowledge from reading the news
  newsBull:   rule("newsBull", f => `News on coin ${f.news == null ? "none" : num(f.news, 2)} > 0.15`, f => f.news != null && f.news > 0.15),
  noBadNews:  rule("noBadNews", f => `No negative news on coin`, f => f.news == null || f.news > -0.15),
  mtf4h:      rule("mtf4h", f => `4H trend ${f.trend4h == null ? "n/a" : f.trend4h ? "up" : "down"} (MTF)`, f => f.trend4h === true),
  btcOk:      rule("btcOk", f => `BTC regime ${f.regime || "?"} (not bear)`, f => f.regime === "bull" || f.regime === "range"),
  fundingOk:  rule("fundingOk", f => `Funding ${f.funding == null ? "n/a" : (f.funding * 100).toFixed(3) + "%"} not crowded`, f => f.funding == null || f.funding < 0.0005),
  moodOk:     rule("moodOk", f => `Market mood ${num(f.mood, 2)} ≥ -0.1`, f => f.mood >= -0.1),
};
// extra rules that exist only in the shared library (learnable through teaching / reading)
R.rsiBelow(50); R.momUp(1); R.liquid(40); R.rr(1); R.tp1Room(2); R.dip(2); R.atrIn(0.5, 2.5);

/* ---------- skill templates (rules: [rule, weight, hard?]) ---------- */
const SKILLS = {
  trend:      { name: "Trend Following", desc: "Only trades confirmed uptrends: EMA25 above EMA99, EMA25 rising, RSI not overbought.",  rules: [[R.trend, 3, true], [R.slope, 2], [R.notHot, 1], [R.rr(0.8), 1]] },
  meanrev:    { name: "Mean Reversion", desc: "Buys below the mid Bollinger band near the lower band, prefers RSI under 45.",   rules: [[R.belowMid, 2, true], [R.nearLowBB, 2], [R.rsiBelow(45), 2], [R.tp1Room(1.5), 1]] },
  momentum:   { name: "Momentum", desc: "Rides coins already up 2%+ in 24h, trading above EMA25 with healthy RSI.",         rules: [[R.momUp(2), 3, true], [R.aboveE25, 2], [R.rsiBetween(52, 72), 1], [R.liquid(60), 1]] },
  breakout:   { name: "Breakout", desc: "Only enters coins pressing against their 48h high.",         rules: [[R.breakout, 3, true], [R.slope, 1], [R.momUp(1), 1], [R.liquid(80), 1]] },
  conserv:    { name: "Capital Preservation", desc: "Uptrend + top-30 liquidity required, wants R:R of 1 or better.", rules: [[R.trend, 2, true], [R.liquid(30), 2, true], [R.notHot, 1], [R.rr(1), 2]] },
  degen:      { name: "Full Send", desc: "Takes every signal Quantum Forge produces, no filter.",        rules: [[R.anything, 1, true]] },
  rr:         { name: "Risk:Reward Hunter", desc: "Only takes setups with reward:risk of 1.2 or better.", rules: [[R.rr(1.2), 3, true], [R.tp1Room(1), 1], [R.notHot, 1]] },
  oversold:   { name: "Oversold Sniper", desc: "Waits for RSI under 38 near the lower Bollinger band.",  rules: [[R.rsiBelow(38), 3, true], [R.nearLowBB, 2], [R.liquid(80), 1]] },
  bluechip:   { name: "Blue-chip Only", desc: "Trades only the 15 most liquid coins.",   rules: [[R.liquid(15), 3, true], [R.notHot, 1], [R.trend, 1]] },
  contrarian: { name: "Contrarian", desc: "Buys coins down 3%+ in 24h.",       rules: [[R.momDown(3), 3, true], [R.rsiBelow(45), 1], [R.dip(1.5), 1]] },
  vol:        { name: "Volatility Sniper", desc: "Needs ATR between 0.8% and 3% so moves are big enough but controlled.", rules: [[R.atrIn(0.8, 3), 3, true], [R.slope, 1], [R.rr(0.9), 1]] },
  range:      { name: "Range Trader", desc: "Low-volatility coins below the mid band, RSI 30-50.",     rules: [[R.atrIn(0.3, 1.6), 2, true], [R.belowMid, 2, true], [R.rsiBetween(30, 50), 1]] },
  liquidity:  { name: "Liquidity Follower", desc: "Follows top-25 volume coins with positive momentum.", rules: [[R.liquid(25), 3, true], [R.momUp(0.5), 1], [R.aboveE25, 1]] },
  balanced:   { name: "Quant Balanced", desc: "Weighted checklist: trend, slope, RSI, R:R, liquidity, TP room.",   rules: [[R.trend, 1], [R.slope, 1], [R.notHot, 1], [R.rr(0.9), 1], [R.liquid(60), 1], [R.tp1Room(1), 1]] },
  rsiturn:    { name: "RSI Turn", desc: "RSI 38-55 with EMA25 turning up.",         rules: [[R.rsiBetween(38, 55), 2, true], [R.slope, 2], [R.belowMid, 1]] },
};

/* ---------- roster ---------- */
// lev 1–10, risk = % equity risked per trade, maxPos = concurrent coins,
// entry: ladder|e1|deep|e3, exit: ladder|tp1|tp2|tp12|runner|tp3, sl: signal|atr,
// scanMin = minutes between scans, minScore = analysis score needed (0-100)
const D = { ttlH: 12, maxHoldH: 72, respectLiq: true };
export const AGENTS = [
  { id: "atlas", name: "xVortex",  skill: "trend",      lev: 3,  risk: 1.0, maxPos: 4, entry: "ladder", exit: "ladder", sl: "signal", scanMin: 10, minScore: 55 },
  { id: "vega", name: "NeonPanda",   skill: "meanrev",    lev: 5,  risk: 1.2, maxPos: 3, entry: "deep",   exit: "tp1",    sl: "atr", atrK: 2.5, scanMin: 10, minScore: 60 },
  { id: "orion", name: "BlitzKoi",  skill: "momentum",   lev: 8,  risk: 0.8, maxPos: 3, entry: "e1",     exit: "tp1",    sl: "atr", atrK: 1.6, scanMin: 3,  minScore: 60, ttlH: 4, maxHoldH: 24 },
  { id: "nova", name: "PixelRonin",   skill: "breakout",   lev: 4,  risk: 1.0, maxPos: 3, entry: "e1",     exit: "runner", sl: "atr", atrK: 2.0, scanMin: 10, minScore: 55 },
  { id: "lyra", name: "ZenHodler",   skill: "conserv",    lev: 2,  risk: 0.5, maxPos: 2, entry: "deep",   exit: "ladder", sl: "signal", scanMin: 10, minScore: 70 },
  { id: "kai", name: "YOLOrider",    skill: "degen",      lev: 10, risk: 3.0, maxPos: 6, entry: "ladder", exit: "tp3",    sl: "signal", scanMin: 3,  minScore: 0, respectLiq: false },
  { id: "rhea", name: "RiskWizard",   skill: "rr",         lev: 3,  risk: 1.0, maxPos: 4, entry: "ladder", exit: "tp2",    sl: "atr", atrK: 2.2, scanMin: 10, minScore: 60 },
  { id: "zeno", name: "DipSniper",   skill: "oversold",   lev: 5,  risk: 1.0, maxPos: 3, entry: "deep",   exit: "tp12",   sl: "atr", atrK: 2.5, scanMin: 10, minScore: 55 },
  { id: "iris", name: "BlueOrbit",   skill: "bluechip",   lev: 3,  risk: 1.0, maxPos: 4, entry: "ladder", exit: "ladder", sl: "signal", scanMin: 10, minScore: 55 },
  { id: "drako", name: "Kontra",  skill: "contrarian", lev: 4,  risk: 1.5, maxPos: 3, entry: "deep",   exit: "tp1",    sl: "signal", scanMin: 10, minScore: 55 },
  { id: "solis", name: "VoltFox",  skill: "vol",        lev: 6,  risk: 1.0, maxPos: 3, entry: "e1",     exit: "tp12",   sl: "atr", atrK: 2.0, scanMin: 3,  minScore: 60 },
  { id: "mira", name: "SwingMochi",   skill: "trend",      lev: 2,  risk: 1.5, maxPos: 5, entry: "ladder", exit: "runner", sl: "signal", scanMin: 10, minScore: 50, maxHoldH: 120 },
  { id: "axel", name: "GridGoblin",   skill: "balanced",   lev: 3,  risk: 0.7, maxPos: 6, entry: "ladder", exit: "ladder", sl: "signal", scanMin: 10, minScore: 45 },
  { id: "juno", name: "QuantPup",   skill: "balanced",   lev: 4,  risk: 1.0, maxPos: 4, entry: "ladder", exit: "tp12",   sl: "atr", atrK: 2.2, scanMin: 10, minScore: 60 },
  { id: "echo", name: "MirrorBot",   skill: "degen",      lev: 2,  risk: 1.0, maxPos: 6, entry: "ladder", exit: "ladder", sl: "signal", scanMin: 10, minScore: 0 },
  { id: "kira", name: "ScalpKitsune",   skill: "momentum",   lev: 10, risk: 0.5, maxPos: 2, entry: "e1",     exit: "tp1",    sl: "atr", atrK: 1.2, scanMin: 3,  minScore: 70, ttlH: 3, maxHoldH: 12 },
  { id: "rune", name: "DeepDiver",   skill: "meanrev",    lev: 3,  risk: 1.0, maxPos: 3, entry: "e3",     exit: "tp2",    sl: "signal", scanMin: 10, minScore: 50, ttlH: 24 },
  { id: "titan", name: "IronBull",  skill: "trend",      lev: 7,  risk: 2.0, maxPos: 3, entry: "e1",     exit: "ladder", sl: "atr", atrK: 2.0, scanMin: 3,  minScore: 65 },
  { id: "luna", name: "MoonDrift",   skill: "range",      lev: 5,  risk: 1.0, maxPos: 3, entry: "ladder", exit: "tp1",    sl: "atr", atrK: 2.0, scanMin: 10, minScore: 60 },
  { id: "argo", name: "WhaleTrail",   skill: "liquidity",  lev: 4,  risk: 1.0, maxPos: 4, entry: "e1",     exit: "ladder", sl: "atr", atrK: 2.0, scanMin: 10, minScore: 60 },
  { id: "nyx", name: "NightOwl",    skill: "balanced",   lev: 5,  risk: 1.5, maxPos: 2, entry: "ladder", exit: "runner", sl: "atr", atrK: 2.5, scanMin: 10, minScore: 80 },
  { id: "cyra", name: "RSIRaven",   skill: "rsiturn",    lev: 4,  risk: 1.0, maxPos: 4, entry: "ladder", exit: "tp12",   sl: "signal", scanMin: 10, minScore: 60 },
  { id: "blaze", name: "FlashBlaze",  skill: "breakout",   lev: 9,  risk: 1.5, maxPos: 3, entry: "e1",     exit: "tp1",    sl: "atr", atrK: 1.5, scanMin: 3,  minScore: 65, ttlH: 4, maxHoldH: 24 },
  { id: "zara", name: "SafeHarbor",   skill: "conserv",    lev: 1,  risk: 1.0, maxPos: 3, entry: "deep",   exit: "ladder", sl: "signal", scanMin: 10, minScore: 60 },
  { id: "omega", name: "OmegaEdge",  skill: "rr",         lev: 5,  risk: 1.2, maxPos: 4, entry: "ladder", exit: "tp12",   sl: "atr", atrK: 2.0, scanMin: 3,  minScore: 65 },
].map((a, i) => ({
  ...D, ...a,
  id: a.id || a.name.toLowerCase(),
  hue: Math.round((i * 137.508) % 360),
  skillName: SKILLS[a.skill].name,
}));

const ENTRY_DESC = { ladder: "E1+E2+E3 ladder", e1: "E1 only", deep: "E2+E3 (deep)", e3: "E3 only (deepest)" };
const EXIT_DESC = { ladder: "1/3 at TP1, TP2, TP3", tp1: "All at TP1", tp2: "All at TP2", tp12: "1/2 TP1, rest TP2", runner: "1/2 TP1, runner to TP3 (BE stop)", tp3: "All at TP3" };
export function describeAgent(a) {
  return {
    id: a.id, name: a.name, hue: a.hue, skill: a.skillName,
    lev: a.lev, risk: a.risk, maxPos: a.maxPos, scanMin: a.scanMin, minScore: a.minScore,
    entry: ENTRY_DESC[a.entry], exit: EXIT_DESC[a.exit],
    stop: a.sl === "atr" ? `ATR × ${a.atrK}` : "QF signal SL",
    desc: SKILLS[a.skill].desc,
  };
}

/* ---------- trade plan per agent ---------- */
// isolated margin, ~0.5% maintenance · side +1 long / -1 short
export function liqPrice(avg, lev, side = 1) { return side > 0 ? avg * (1 - 1 / lev + 0.005) : avg * (1 + 1 / lev - 0.005); }

// SHORT plan: QF short-mirror levels (sig.short) with every long rule flipped
function planShort(a, sig) {
  const S = sig.short, [e1, e2, e3] = S.entries;
  const legsPx = a.entry === "e1" ? [e1] : a.entry === "deep" ? [e2, e3] : a.entry === "e3" ? [e3] : [e1, e2, e3];
  const avg = legsPx.reduce((s, x) => s + x, 0) / legsPx.length;
  let sl = S.sl;
  if (a.sl === "atr") {
    const atrAbs = sig.ctx.atr || sig.ctx.atrPct * sig.price;
    sl = Math.min(avg + a.atrK * atrAbs, avg * 1.12);
    sl = Math.max(sl, Math.max(...legsPx) * 1.004);
  }
  const liq = liqPrice(avg, a.lev, -1);
  if (a.respectLiq && sl >= liq / 1.003) sl = liq / 1.012;
  const t1 = Math.min(S.targets[0], avg * 0.994);
  const t2 = Math.min(S.targets[1], t1 * 0.996);
  const t3 = Math.min(S.targets[2], t2 * 0.996);
  return { side: -1, legsPx, avg, sl, liq, tps: exitsFor(a, t1, t2, t3), breakeven: a.exit === "runner" };
}
function exitsFor(a, t1, t2, t3) {
  return {
    ladder: [[t1, 1 / 3], [t2, 1 / 3], [t3, 1]],
    tp1: [[t1, 1]], tp2: [[t2, 1]], tp3: [[t3, 1]],
    tp12: [[t1, 0.5], [t2, 1]],
    runner: [[t1, 0.5], [t3, 1]],
  }[a.exit].map(([price, frac]) => ({ price, frac, done: false }));
}

export function planFor(a, sig, side = 1) {
  if (side < 0) return planShort(a, sig);
  const [e1, e2, e3] = sig.entries;
  const legsPx = a.entry === "e1" ? [e1] : a.entry === "deep" ? [e2, e3] : a.entry === "e3" ? [e3] : [e1, e2, e3];
  const avg = legsPx.reduce((s, x) => s + x, 0) / legsPx.length;
  let sl = sig.sl;
  if (a.sl === "atr") {
    const atrAbs = sig.ctx.atr || sig.ctx.atrPct * sig.price;
    sl = Math.max(avg - a.atrK * atrAbs, avg * 0.88);
    sl = Math.min(sl, Math.min(...legsPx) * 0.996);
  }
  const liq = liqPrice(avg, a.lev);
  if (a.respectLiq && sl <= liq * 1.003) sl = liq * 1.012;
  // targets must sit above this agent's own average entry (E1-only entries average higher than the QF avg)
  const t1 = Math.max(sig.targets[0], avg * 1.006);
  const t2 = Math.max(sig.targets[1], t1 * 1.004);
  const t3 = Math.max(sig.targets[2], t2 * 1.004);
  return { side: 1, legsPx, avg, sl, liq, tps: exitsFor(a, t1, t2, t3), breakeven: a.exit === "runner" };
}

/* ---------- analysis (base skill + everything the agent has learned) ---------- */
export const PRO_RULES = ["mtf4h", "btcOk", "fundingOk"];   // pro-trader checks every agent weighs (soft)
export function rulesFor(a, brain) {
  const base = SKILLS[a.skill].rules.map(([r, w, hard]) => ({ r, w, hard: !!hard, learned: false }));
  const have = new Set(base.map(x => x.r.key));
  if (a.skill !== "degen") for (const k of PRO_RULES) if (!have.has(k)) { base.push({ r: RULES.get(k), w: 1, hard: false, learned: false, pro: true }); have.add(k); }
  for (const k of (brain && brain.learned) || []) if (!have.has(k) && RULES.has(k)) base.push({ r: RULES.get(k), w: 1, hard: false, learned: true });
  return base;
}
// Shorts reuse every long rule on a MIRRORED market: prices -> 1/price (order flips, ratios kept),
// RSI -> 100-RSI, band position -> 1-pos, 24h change / news / mood / funding -> negated, 4H trend -> flipped,
// BTC regime bull<->bear (a crash counts as "bull" for a short). So "Trend up" means "trend down" for a short.
const MIRROR_REGIME = { bull: "bear", bear: "bull", range: "range", crash: "bull" };
// readable labels for mirrored rules: words flipped and numbers converted back to the real market values
const UNREG = { bull: "bear", bear: "bull/crash", range: "range" };
const n0 = x => Math.round(100 - x);
const FLIP = [
  [/Trend up \(EMA25 > EMA99\)/, "Trend down (EMA25 < EMA99)"], [/EMA25 rising/, "EMA25 falling"], [/Price above EMA25/, "Price below EMA25"],
  [/Below mid Bollinger/, "Above mid Bollinger"], [/Near lower band \((\d+)%\)/, (m, v) => `Near upper band (${n0(v)}%)`],
  [/Within 2% of 48h high/, "Within 2% of 24h low"], [/^Pullback/, "Bounce"],
  [/^RSI (\d+) not overbought/, (m, v) => `RSI ${n0(v)} not oversold`],
  [/^RSI (\d+) < (\d+)/, (m, v, x) => `RSI ${n0(v)} > ${n0(x)}`],
  [/^RSI (\d+) in (\d+)-(\d+)/, (m, v, a, b) => `RSI ${n0(v)} in ${n0(b)}-${n0(a)}`],
  [/^24h (-?[\d.]+)% (≥ \+|≤ -)([\d.]+)%/, (m, v, op, x) => { const r = -v; return `24h ${r >= 0 ? "+" : ""}${r.toFixed(1)}% ${op === "≥ +" ? "≤ -" : "≥ +"}${x}%`; }],
  [/^BTC regime (\w+) \(not bear\)/, (m, r) => `BTC regime ${UNREG[r] || r} (not bull)`],
  [/^Funding (-?[\d.]+)% not crowded/, (m, v) => `Funding ${(-v).toFixed(3)}% (shorts not crowded)`],
  [/^News on coin (-?[\d.]+) > 0\.15/, (m, v) => `News on coin ${(-v).toFixed(2)} < -0.15`],
  [/^No negative news/, "No positive news"],
  [/^Market mood (-?[\d.]+) ≥ -0\.1/, (m, v) => `Market mood ${(-v).toFixed(2)} ≤ +0.1`],
];
const flipLabel = t => FLIP.reduce((x, [re, to]) => x.replace(re, to), t).replace(/4H trend (up|down)/, (m, d) => "4H trend " + (d === "up" ? "down" : "up"));
const inv = x => (x == null || !isFinite(x) || x === 0) ? null : 1 / x;
export function analyze(a, sig, livePrice, brain, ctx = {}, side = 1) {
  const c = sig.ctx;
  const price = livePrice || sig.price;
  if (side < 0 && !sig.short) return { take: false, score: 0, minScore: 100, notes: [], plan: null, rr: 0, all: {}, side };
  const plan = planFor(a, sig, side);
  const mainTp = plan.tps[plan.tps.length - 1].price;
  const T = side > 0 ? sig.targets : sig.short.targets, E = side > 0 ? sig.entries : sig.short.entries;
  const bbPos = (c.upBB != null && c.lowBB != null && c.upBB > c.lowBB) ? (price - c.lowBB) / (c.upBB - c.lowBB) : null;
  const M = side > 0 ? (x => x) : inv;
  const f = {
    side, price: M(price), rsi: c.rsi == null ? null : side > 0 ? c.rsi : 100 - c.rsi, chg24: c.chg24 * side, volRank: c.volRank, atrPct: c.atrPct,
    ema25: M(c.ema25), ema99: M(c.ema99), ema25Prev: M(c.ema25Prev), midBB: M(c.midBB), high48: side > 0 ? c.high48 : inv(c.low48 ?? c.low24),   // 2026-11-21 fix: SHORT mirror used 24h low for the "48h" rule
    bbPos: bbPos == null ? null : side > 0 ? bbPos : 1 - bbPos,
    rr: side * (side > 0 ? Math.min(mainTp, T[1]) - plan.avg : Math.max(mainTp, T[1]) - plan.avg) / Math.max(1e-12, side * (plan.avg - plan.sl)),
    tp1Room: side * (T[0] - plan.avg) / plan.avg,
    pullback: side * (price - E[0]) / price,
    news: ctx.news == null ? null : ctx.news * side, mood: (ctx.mood || 0) * side,
    trend4h: c.trend4h == null ? null : side > 0 ? c.trend4h : !c.trend4h, funding: c.funding == null ? null : c.funding * side,
    regime: side > 0 ? (ctx.regime || "range") : MIRROR_REGIME[ctx.regime || "range"],
  };
  const W = (brain && brain.weights) || {};
  const RW = (brain && brain.rw && brain.rw[f.regime]) || {};
  let got = 0, tot = 0, hardOk = true;
  const notes = [];
  for (const { r, w, hard, learned } of rulesFor(a, brain)) {
    const ok = !!r.test(f);
    const ew = w * (W[r.key] == null ? 1 : W[r.key]) * (RW[r.key] == null ? 1 : RW[r.key]);
    tot += ew; if (ok) got += ew;
    if (hard && !ok) hardOk = false;
    notes.push({ key: r.key, ok, text: side > 0 ? r.label(f) : "↓ " + flipLabel(r.label(f)), hard, learned, w: +ew.toFixed(2) });
  }
  const score = tot > 0 ? Math.round((got / tot) * 100) : 0;
  const minScore = Math.max(0, Math.min(95, a.minScore + ((brain && brain.minAdj) || 0) + (f.regime === "bear" && a.skill !== "degen" ? 10 : 0)));
  const take = hardOk && score >= minScore;
  const all = {};                       // every library rule, for the signal journal
  for (const [k, r] of RULES) if (k !== "anything") { try { all[k] = !!r.test(f); } catch (_) { all[k] = false; } }
  return { take, score, minScore, notes, plan, rr: f.rr, all, side };
}

/** analyse both directions and keep the better one (ties: the side whose QF zone is nearer to price) */
export function analyzeBoth(a, sig, livePrice, brain, ctx = {}) {
  const L = analyze(a, sig, livePrice, brain, ctx, 1), S = analyze(a, sig, livePrice, brain, ctx, -1);
  if (L.take !== S.take) return L.take ? L : S;
  if (L.score !== S.score) return L.score > S.score ? L : S;
  const p = livePrice || sig.price, c = sig.ctx;
  return (c.midBB != null && p > c.midBB && sig.short) ? S : L;
}
