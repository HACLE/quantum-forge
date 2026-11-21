// Agent "brain": XP / unlimited levels, five skills, and real self-learning that
// changes how the agent trades:
//  - rule weights move with trade outcomes (rules that were true on winners gain weight)
//  - selectivity (minScore offset) adapts to the recent win rate
//  - reading news can teach news-based rules
//  - lounge chats: a stronger trader teaches a weaker one (rules + weight blending)
import { RULES } from "./agents.js";

const SKILL_KEYS = ["analysis", "risk", "timing", "news", "social"];
const clamp = (a, b, v) => Math.max(a, Math.min(b, v));

export function freshBrain() {
  return {
    xp: 0, level: 1,
    skills: Object.fromEntries(SKILL_KEYS.map(k => [k, 1])),
    weights: {}, learned: [], minAdj: 0,
    recent: [],            // last trade results (1 win / 0 loss)
    memory: [],            // learning log (newest first)
    fatigue: 0, taught: 0, wasTaught: 0, headlines: 0,
    riskMul: 1,            // adaptive position size multiplier
    rw: { bull: {}, range: {}, bear: {}, crash: {} },   // regime-specific rule weights
    rejected: 0,
  };
}
export const levelFor = xp => 1 + Math.floor(Math.sqrt(xp / 40));
export const xpForLevel = lv => 40 * (lv - 1) * (lv - 1);

function remember(b, text) {
  b.memory.unshift({ t: Date.now(), text });
  if (b.memory.length > 25) b.memory.length = 25;
}
// skills grow without a cap, slower as they get higher
function grow(b, skill, amt) { b.skills[skill] = +(b.skills[skill] + amt / Math.sqrt(b.skills[skill])).toFixed(3); }

/** add XP; returns the new level when the agent levels up */
export function gainXp(b, amt) {
  b.xp = Math.round(b.xp + amt);
  const lv = levelFor(b.xp);
  if (lv > b.level) { b.level = lv; remember(b, `Reached level ${lv}`); return lv; }
  return 0;
}

export function onScan(b) { grow(b, "analysis", 0.15); return gainXp(b, 4); }

/** learn from a closed trade: notes = analysis notes captured at entry */
export function migrateBrain(b) {
  if (b.riskMul == null) b.riskMul = 1;
  if (!b.rw) b.rw = { bull: {}, range: {}, bear: {}, crash: {} };
  if (b.rejected == null) b.rejected = 0;
  if (!b.rs) b.rs = {};        // own per-rule counters: { n, w } (trades where the rule was true)
  if (!b.cand) b.cand = {};    // candidate rules waiting in the shadow gate: { t0, src }
  if (!b.gate) b.gate = [];    // gate decisions log
  return b;
}

export const MIN_N = 30;       // a rule weight only moves once it has this many trades behind it
const wTarget = edge => clamp(0.4, 2.5, 1 + edge * 4);

/** propose a new rule: it is NOT used for trading until it passes the shadow gate (engine.gateCheck) */
export function propose(b, key, src) {
  migrateBrain(b);
  if (b.learned.includes(key) || b.cand[key] || !RULES.has(key)) return false;
  b.cand[key] = { t0: Date.now(), src };
  remember(b, `Candidate rule "${label(key)}" from ${src} → testing in shadow (needs ${MIN_N} trades out-of-sample)`);
  return true;
}

/** snapshot weights once per WIB day so the UI can show today's ↑/↓ */
export function daySnapshot(b) {
  const d = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
  if (!b.wDay || b.wDay.d !== d) b.wDay = { d, w: { ...b.weights } };
}

export function learnFromTrade(b, notes, roe, reason, regimeName, evidence) {
  migrateBrain(b); daySnapshot(b);
  const win = roe >= 0;
  // statistically gated weights: nothing moves until a rule has MIN_N trades (pooled journal, all agents),
  // then the weight tracks the rule's measured edge; the agent's own record joins once it also has MIN_N.
  const ownBase = b.rs.__all ? b.rs.__all.w / Math.max(1, b.rs.__all.n) : null;
  b.rs.__all = { n: ((b.rs.__all || {}).n || 0) + 1, w: ((b.rs.__all || {}).w || 0) + (win ? 1 : 0) };
  for (const n of notes || []) {
    if (!n.ok || n.key === "anything") continue;
    const c = b.rs[n.key] || (b.rs[n.key] = { n: 0, w: 0 }); c.n++; if (win) c.w++;
    const ev = evidence ? evidence(n.key) : null;
    if (ev && ev.n >= MIN_N) {
      let t = wTarget(ev.edge);
      if (c.n >= MIN_N && ownBase != null) t = (t + wTarget(c.w / c.n - ownBase)) / 2;
      const w = b.weights[n.key] == null ? 1 : b.weights[n.key];
      b.weights[n.key] = +(w + (t - w) * 0.25).toFixed(3);                // move 25% toward the measured target
    }
    const rg = regimeName || "range", er = evidence ? evidence(n.key, rg) : null;
    if (er && er.n >= MIN_N) {
      const rw = b.rw[rg] || (b.rw[rg] = {}), v = rw[n.key] == null ? 1 : rw[n.key];
      rw[n.key] = +(v + (wTarget(er.edge) - v) * 0.25).toFixed(3);
    }
  }
  // adaptive sizing: shrink after losses, grow slowly after wins
  b.riskMul = +clamp(0.35, 1.25, b.riskMul * (win ? 1.12 : 0.75)).toFixed(3);
  b.recent.push(win ? 1 : 0); if (b.recent.length > 12) b.recent.shift();
  if (b.recent.length >= 5) {
    const wr = b.recent.reduce((s, x) => s + x, 0) / b.recent.length;
    if (wr < 0.4) b.minAdj = clamp(-30, 40, b.minAdj + 3);
    else if (wr > 0.6) b.minAdj = clamp(-30, 40, b.minAdj - 1);
  }
  if (win) grow(b, "timing", 0.6); else grow(b, "risk", reason === "LIQ" ? 1.2 : 0.5);
  const best = (notes || []).filter(n => n.ok && n.key !== "anything").map(n => n.key)[0];
  remember(b, win ? `Win confirmed "${label(best)}" (+weight)` : `Loss lesson: trust "${label(best)}" less${b.minAdj > 0 ? `, now more selective (+${b.minAdj})` : ""}`);
  return gainXp(b, win ? 30 : 14);
}

/** reading headlines in the news corner */
export function readNews(b, news) {
  grow(b, "news", 0.8);
  b.headlines++;
  const it = news.items[Math.floor(Math.random() * Math.min(12, news.items.length))];
  // the more news skill, the more likely to turn reading into a trading rule
  const candidates = ["noBadNews", "moodOk", "newsBull"].filter(k => !b.learned.includes(k));
  if (candidates.length && Math.random() < 0.15 + b.skills.news * 0.04) {
    propose(b, candidates[0], "news");
  } else if (it) remember(b, `Read: ${it.title.slice(0, 70)}`);
  return { level: gainXp(b, 10), headline: it ? it.title : null };
}

/** a lounge conversation. teacher shares knowledge, both gain */
export function teach(t, l, tName, lName, evidence) {
  grow(t.brain, "social", 0.7); grow(l.brain, "social", 0.5);
  t.brain.taught++; l.brain.wasTaught++;
  // strongest rule the teacher believes in
  const tops = Object.entries(t.brain.weights).filter(([k, w]) => w > 1.05 && RULES.has(k)).sort((a, b) => b[1] - a[1]);
  let msg;
  const pick = tops.find(([k]) => !l.brain.learned.includes(k) && !l.baseKeys.has(k)) || tops[0];
  if (pick) {
    const [k, w] = pick;
    const ev = evidence ? evidence(k) : null;       // checked against the shared trade journal first
    if (!l.brain.learned.includes(k) && !l.baseKeys.has(k) && ev && ev.n >= 8 && ev.edge < 0) {
      l.brain.rejected++;
      msg = `"${label(k)}" works for me`;
      remember(l.brain, `Rejected "${label(k)}" from ${tName}: journal says ${(ev.wrTrue * 100).toFixed(0)}% win when true vs ${(ev.wrBase * 100).toFixed(0)}% overall (n=${ev.n})`);
    } else if (!l.brain.learned.includes(k) && !l.baseKeys.has(k) && Math.random() < 0.35 + l.brain.skills.social * 0.03) {
      propose(l.brain, k, tName);
      msg = `"${label(k)}" has worked for me — try it`;
    } else {
      const lw = l.brain.weights[k] == null ? 1 : l.brain.weights[k];
      l.brain.weights[k] = +(lw * 0.8 + w * 0.2).toFixed(3);
      msg = `I lean on "${label(k)}" more now`;
      remember(l.brain, `${tName} convinced me to value "${label(k)}"`);
    }
    remember(t.brain, `Taught ${lName} about "${label(k)}"`);
  } else {
    const tips = ["Always respect the stop", "Size down when unsure", "Patience pays — wait for the ladder", "Don't chase pumps", "Cut losers, let winners run"];
    msg = tips[Math.floor(Math.random() * tips.length)];
    remember(l.brain, `${tName}: "${msg}"`);
  }
  const lvT = gainXp(t.brain, 15), lvL = gainXp(l.brain, 22);
  return { msg, lvT, lvL };
}

export function label(key) {
  if (!key) return "—";
  const r = RULES.get(key); if (!r) return key;
  // labels are functions of the market snapshot; render with neutral values
  return r.label({ rsi: null, chg24: 0, volRank: "", rr: 0, atrPct: 0, tp1Room: 0, pullback: 0, bbPos: 0, news: null, mood: 0 })
    .replace(/RSI — /, "RSI ").replace(/24h 0\.0% /, "24h ").replace(/ \(0%\)| #| —/g, "").replace(/R:R 0\.00 /, "R:R ").replace(/ATR 0\.00% /, "ATR ").replace(/TP1 room 0\.0% /, "TP1 room ").replace(/Pullback 0\.0% /, "Pullback ").replace(/News on coin none /, "News on coin ").replace(/4H trend n\/a \(MTF\)/, "4H trend up (MTF)").replace(/BTC regime \? /, "BTC regime ").replace(/Funding n\/a /, "Funding ").replace(/Market mood 0\.00 /, "Market mood ").trim();
}

export function brainView(b) {
  return {
    xp: b.xp, level: b.level, next: xpForLevel(b.level + 1), cur: xpForLevel(b.level),
    skills: b.skills, minAdj: b.minAdj, riskMul: b.riskMul, rejected: b.rejected,
    learned: b.learned.map(k => label(k)),
    candidates: Object.entries(b.cand || {}).map(([k, c]) => ({ rule: label(k), since: c.t0, src: c.src })),
    gate: (b.gate || []).slice(0, 6),
    top: Object.entries(b.weights).sort((a, c) => c[1] - a[1]).slice(0, 5).map(([k, w]) => ({ rule: label(k), w })),
    books: (b.books || []).length,
    memory: b.memory.slice(0, 8), taught: b.taught, wasTaught: b.wasTaught, headlines: b.headlines,
  };
}
