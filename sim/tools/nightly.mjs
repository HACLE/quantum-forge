// Nightly lab job (runs on the Mac mini via launchd, no Claude needed):
//   1) update the local candle archive   2) 1-year backtest of QF v1.5.0   3) compact report
// Output: sim/reports/YYYY-MM-DD.md + sim/reports/latest.md (short enough to hand to Claude in one read)
// Usage: node --no-warnings tools/nightly.mjs
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { openDb, sync, stats } from "../lib/candles.js";
import { Journal } from "../lib/journal.js";
import { Shadow } from "../lib/shadow.js";
import { DatabaseSync } from "node:sqlite";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DATA = path.join(ROOT, "data"), REP = path.join(ROOT, "reports");
fs.mkdirSync(REP, { recursive: true });
const t0 = Date.now();
const day = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);   // WIB date
const P = (x, d = 0) => x == null || !isFinite(x) ? "—" : (x * 100).toFixed(d) + "%";
const S = (x, d = 2) => x == null || !isFinite(x) ? "—" : (x >= 0 ? "+" : "") + (x * 100).toFixed(d) + "%";
const F = (x, d = 2) => x == null || !isFinite(x) ? "—" : x.toFixed(d);
const errors = [];

// 1) candles
let cs = null;
try { const db = openDb(); const r = await sync(db, { days: 365 }); cs = { ...r, ...stats(db) }; db.close(); }
catch (e) { errors.push("candle sync: " + e.message); }

// 2) backtest (separate process so a crash cannot kill the report)
let bt = null;
const btFile = path.join(DATA, "backtest-1y.json");
try {
  execFileSync(process.execPath, ["--no-warnings", path.join(ROOT, "tools", "qf-backtest-1y.mjs"), "365", btFile], { stdio: "ignore", timeout: 15 * 60000 });
  bt = JSON.parse(fs.readFileSync(btFile, "utf8"));
} catch (e) { errors.push("backtest: " + e.message.split("\n")[0]); }

// weekly parameter sweep (Sundays, or when the last one is older than 7 days) — ~5 s on the M4
let sw = null;
const swFile = path.join(DATA, "sweep.json");
try {
  let old = null; try { old = JSON.parse(fs.readFileSync(swFile, "utf8")); } catch (_) {}
  const sunday = new Date(Date.now() + 7 * 3600000).getUTCDay() === 0;
  if (!old || sunday || Date.now() - old.at > 7 * 86400000) execFileSync(process.execPath, ["--no-warnings", path.join(ROOT, "tools", "qf-sweep.mjs"), swFile], { stdio: "ignore", timeout: 30 * 60000 });
  sw = JSON.parse(fs.readFileSync(swFile, "utf8"));
} catch (e) { errors.push("sweep: " + e.message.split("\n")[0]); }

// win-rate lab: 7 ideas vs the live formula (~2 s) -> data/winrate-lab.json (LAB card)
try { execFileSync(process.execPath, ["--no-warnings", path.join(ROOT, "tools", "qf-winrate-lab.mjs")], { stdio: "ignore", timeout: 10 * 60000 }); }
catch (e) { errors.push("winrate lab: " + e.message.split("\n")[0]); }

// weekly LAB report (Sundays, or when the last one is older than 7 days) -> data/reports/weekly-*.json/.md (shown on /lab)
//   + SHORT-in-uptrend backtest refresh (data/short-uptrend.json, reports/short-uptrend.md)
try {
  const { weeklyReport, latestWeekly } = await import("../lib/recap.js");
  const last = latestWeekly(DATA), sunday = new Date(Date.now() + 7 * 3600000).getUTCDay() === 0;
  if (!last || sunday || Date.now() - last.at > 7 * 86400000) {
    const J = new Journal(DATA), S = new Shadow(DATA);
    let props = null; try { props = JSON.parse(fs.readFileSync(path.join(DATA, "proposals", "latest.json"), "utf8")); } catch (_) {}
    weeklyReport(DATA, { lab: J.lab(), shadowRows: S.rows, journalRows: J.rows, proposals: props });
    execFileSync(process.execPath, ["--no-warnings", path.join(ROOT, "tools", "qf-short-uptrend.mjs")], { stdio: "ignore", timeout: 10 * 60000 });
  }
} catch (e) { errors.push("weekly report: " + e.message.split("\n")[0]); }

// WR filter study (~2 s) -> data/wr-filters.json (LAB card "Fokus WR")
try { execFileSync(process.execPath, ["--no-warnings", path.join(ROOT, "tools", "qf-wr-filters.mjs")], { stdio: "ignore", timeout: 10 * 60000 }); }
catch (e) { errors.push("wr filters: " + e.message.split("\n")[0]); }

// weekly grade validation (Sundays or >7 days old) -> data/grade-compare.json; live grade = "g3" (1.9.6, v1.5.1 levels), must keep A > B > C out-of-sample
try {
  const gf = path.join(DATA, "grade-compare.json"); let old = null; try { old = JSON.parse(fs.readFileSync(gf, "utf8")); } catch (_) {}
  const sunday = new Date(Date.now() + 7 * 3600000).getUTCDay() === 0;
  if (!old || sunday || Date.now() - old.at > 7 * 86400000) {
    const out = JSON.parse(execFileSync(process.execPath, ["--no-warnings", path.join(ROOT, "tools", "qf-grade-recal.mjs"), "eval"], { timeout: 20 * 60000, maxBuffer: 1 << 24 }).toString());
    const o = out.g3, ok = o.A.oos.wr != null && o.B.oos.wr != null && o.C.oos.wr != null && o.A.oos.wr > o.B.oos.wr && o.B.oos.wr > o.C.oos.wr;
    fs.writeFileSync(gf, JSON.stringify({ at: Date.now(), ok, live: o, all: out }));
    if (!ok) errors.push("grade validation: live grade no longer A > B > C out-of-sample");
  }
} catch (e) { errors.push("grade validation: " + e.message.split("\n")[0]); }

// weekly exit-rule + SL/entry-depth studies (Sundays or >7 days old) -> data/exit-compare.json, data/param-check.json
for (const [tool, file] of [["qf-exit-compare.mjs", "exit-compare.json"], ["qf-param-check.mjs", "param-check.json"]]) {
  try {
    const f = path.join(DATA, file); let old = null; try { old = JSON.parse(fs.readFileSync(f, "utf8")); } catch (_) {}
    const sunday = new Date(Date.now() + 7 * 3600000).getUTCDay() === 0;
    if (!old || sunday || Date.now() - old.at > 7 * 86400000) execFileSync(process.execPath, ["--no-warnings", path.join(ROOT, "tools", tool), f], { stdio: "ignore", timeout: 20 * 60000 });
  } catch (e) { errors.push(tool + ": " + e.message.split("\n")[0]); }
}

// morning summary by the LOCAL AI (Ollama, no Claude credits) -> reports/summary-latest.md (shown on /lab)
try { execFileSync(process.execPath, ["--no-warnings", path.join(ROOT, "tools", "daily-summary.mjs")], { stdio: "ignore", timeout: 6 * 60000 }); }
catch (e) { errors.push("local summary: " + e.message.split("\n")[0]); }

// history of the headline number, to show the trend night over night
const histFile = path.join(REP, "history.json");
let hist = []; try { hist = JSON.parse(fs.readFileSync(histFile, "utf8")); } catch (_) {}
const pub = bt && bt.variants["v1.5.0 as published (ladder)"];
const prev = hist.filter(h => h.day !== day).slice(-1)[0];
if (pub) { hist = hist.filter(h => h.day !== day); hist.push({ day, pf: pub.pf, wr: pub.wr, n: pub.trades, avg: pub.avg }); fs.writeFileSync(histFile, JSON.stringify(hist.slice(-400))); }

// 3) live lab
let lab = null, sh = null, arena = null;
try { lab = new Journal(DATA).lab(); } catch (e) { errors.push("journal: " + e.message); }
try { sh = new Shadow(DATA).stats(); } catch (e) { errors.push("shadow: " + e.message); }
try {
  const st = JSON.parse(fs.readFileSync(path.join(DATA, "state.json"), "utf8"));
  const ag = Object.entries(st.agents).map(([id, s]) => ({ id, bal: s.balance, w: s.stats.wins, l: s.stats.losses, open: s.trades.length }));
  arena = { n: ag.length, bal: ag.reduce((a, x) => a + x.bal, 0), start: ag.length * (st.startEquity || 1000), w: ag.reduce((a, x) => a + x.w, 0), l: ag.reduce((a, x) => a + x.l, 0), open: ag.reduce((a, x) => a + x.open, 0),
    best: ag.sort((a, b) => b.bal - a.bal).slice(0, 3), worst: ag.slice(-3) };
} catch (e) { errors.push("state: " + e.message); }

// freqtrade paper desk (QFStrategy dry-run on 20 majors) + risk desk
let ft = null;
try {
  const db = new DatabaseSync(path.join(ROOT, "freqtrade", "user_data", "qf-paper.sqlite"), { readOnly: true });
  const c = db.prepare("SELECT COUNT(*) n, SUM(close_profit_abs) pnl, SUM(CASE WHEN close_profit_abs >= 0 THEN 1 ELSE 0 END) w, SUM(CASE WHEN close_profit_abs > 0 THEN close_profit_abs ELSE 0 END) gw, -SUM(CASE WHEN close_profit_abs < 0 THEN close_profit_abs ELSE 0 END) gl, MIN(open_date) since FROM trades WHERE is_open = 0").get();
  const o = db.prepare("SELECT COUNT(*) n FROM trades WHERE is_open = 1").get();
  ft = { closed: c.n, pnl: c.pnl || 0, wr: c.n ? c.w / c.n : null, pf: c.gl > 0 ? c.gw / c.gl : null, open: o.n, since: c.since };
  db.close();
} catch (e) { if (!/no such table|unable to open/.test(e.message)) errors.push("freqtrade: " + e.message); }
let risk = null;
try { const st = JSON.parse(fs.readFileSync(path.join(DATA, "state.json"), "utf8")); risk = { kill: st.kill && st.kill.on, halted: Object.entries(st.agents).filter(([, s]) => s.risk && s.risk.halted).map(([id]) => id), days: Math.floor((Date.now() - st.startedAt) / 86400000) }; } catch (_) {}

// verdicts: simple, rule-based, so the report says what matters without an LLM
const notes = [];
if (bt) {
  const v = bt.variants, base = v["v1.5.0 as published (ladder)"];
  const better = Object.entries(v).filter(([k, s]) => k !== "v1.5.0 as published (ladder)" && s.trades >= 300 && s.pf > base.pf * 1.08)
    .sort((a, b) => b[1].pf - a[1].pf);
  for (const [k, s] of better.slice(0, 3)) notes.push(`Candidate: **${k}** — PF ${F(s.pf)} vs ${F(base.pf)} (n=${s.trades}, win ${P(s.wr)}).`);
  const oos = bt.outOfSample;
  if (oos.lastQuarter.trades >= 100 && oos.lastQuarter.pf < 1) notes.push(`⚠️ Last quarter PF ${F(oos.lastQuarter.pf)} < 1 — the edge is fading recently.`);
  const months = Object.entries(bt.pubByMonth).filter(([, s]) => s.trades >= 50);
  const bad = months.filter(([, s]) => s.pf < 1).map(([m]) => m);
  notes.push(`${months.length - bad.length}/${months.length} months profitable${bad.length ? " (losing: " + bad.join(", ") + ")" : ""}.`);
  if (prev && prev.pf && base.pf) notes.push(`Headline PF ${F(prev.pf)} → ${F(base.pf)} since ${prev.day}.`);
}
if (sw && sw.pickRisk) notes.push(`Sweep pick (risk-adjusted, holds on unseen last 3 months): **${descP(sw.pickRisk.P)}** — test PF ${F(sw.pickRisk.test.pf)} vs live ${F(sw.base.test.pf)}, max DD ${P(sw.pickRisk.test.mdd10)} vs ${P(sw.base.test.mdd10)}.`);
else if (sw) notes.push("Sweep: no setting beat the live v1.5.0 settings on the unseen test window.");
const g = sh && sh.groups && sh.groups.all;
const vv = g && g.v151Tp1, vp = g && g.pubSame;
if (vv && vv.trades) notes.push(`Live v1.5.1 test: ${vv.trades} trades, win ${P(vv.wr)}, PF ${F(vv.pf)} vs v1.5.0 on the same signals PF ${F(vp && vp.pf)} (${vp ? vp.trades : 0} trades)${vv.trades < 100 ? " — too early to judge" : ""}.`);
const cm = g && g.committee;
if (cm && cm.voted) notes.push(`Committee (local llama3, bull/bear/risk): ${cm.voted} signals voted · TAKE ${cm.take.trades} trades PF ${F(cm.take.pf)} win ${P(cm.take.wr)} vs SKIP ${cm.skip.trades} trades PF ${F(cm.skip.pf)}${cm.take.trades + cm.skip.trades < 100 ? " — too early to judge" : ""}.`);
const mt = g && g.meta;
if (mt && mt.scored) notes.push(`Meta-label (frozen HistGB, skip lowest 30%): ${mt.scored} signals scored · TAKE ${mt.take.trades} trades win ${P(mt.take.wr)} PF ${F(mt.take.pf)} vs SKIP ${mt.skip.trades} trades win ${P(mt.skip.wr)} PF ${F(mt.skip.pf)}${mt.take.trades + mt.skip.trades < 100 ? " — too early to judge" : ""}.`);
if (g && g.pubLadder && g.pubLadder.trades < 100) notes.push(`Live shadow has ${g.pubLadder.trades} finished v1.5.0 trades — not enough to judge yet (target 100+).`);

function descP(p) { return `layer gap ${(p.gap * 100).toFixed(2)}% · SL ${(p.sl * 100).toFixed(0)}% · ${p.legs} entries · pullback ×${p.pb} · exit ${p.exit} · ${p.side === "pub" ? "v1.5.0 sides" : "no LONG while BTC up"}`; }
const tbl = (rows) => ["| Variant | Trades | Fill | Win | Avg/trade | PF | SL | Max DD* |", "|---|---:|---:|---:|---:|---:|---:|---:|",
  ...rows.map(([k, s]) => `| ${k} | ${s.trades} | ${P(s.fill)} | ${P(s.wr)} | ${S(s.avg)} | ${F(s.pf)} | ${P(s.sl)} | ${P(s.mdd10)} |`)].join("\n");

const md = [
  `# QF lab report · ${day}`,
  `_Generated by the Mac mini at ${new Date().toLocaleString("en-GB", { timeZone: "Asia/Jakarta" })} WIB in ${Math.round((Date.now() - t0) / 1000)}s. Paper/backtest numbers, 1x, fees included — not financial advice._`,
  "",
  "## Summary", ...notes.map(n => "- " + n), ...(errors.length ? ["", "**Errors:** " + errors.join(" · ")] : []),
  "",
  bt ? `## 1-year backtest · v1.5.0\n${bt.coins} coins · ${bt.samples} signals · ${new Date(bt.from).toISOString().slice(0, 10)} → ${new Date(bt.to).toISOString().slice(0, 10)} · BTC uptrend ${P(bt.btcUpShare)} of the time\n\n${tbl(Object.entries(bt.variants))}\n\n**By side × BTC trend** (published, ladder)\n\n${tbl(Object.entries(bt.pubByBtc))}\n\n**By month**\n\n${tbl(Object.entries(bt.pubByMonth))}\n\n**Out-of-sample:** first 75% PF ${F(bt.outOfSample.inSample.pf)} · last 25% PF ${F(bt.outOfSample.lastQuarter.pf)}\n\n_*Max DD = drawdown if every trade risks 10% of equity at 1x, taken one after another._` : "## Backtest\nnot available",
  "",
  sw ? `## Weekly parameter sweep\n${sw.combos} settings × ${sw.samples} signals in ${sw.secs}s · chosen on the first 9 months, checked on the last 3 (from ${new Date(sw.cutoff).toISOString().slice(0, 10)}) · run ${new Date(sw.at).toISOString().slice(0, 10)}\n\n| Settings | Train PF | Test PF | Test win | Test ret/signal | Test max DD |\n|---|---:|---:|---:|---:|---:|\n| **LIVE** ${descP(sw.base.P)} | ${F(sw.base.train.pf)} | ${F(sw.base.test.pf)} | ${P(sw.base.test.wr)} | ${S(sw.base.test.perSignal)} | ${P(sw.base.test.mdd10)} |\n${(sw.riskAdj || []).slice(0, 6).map(r => `| ${r === sw.pickRisk || (sw.pickRisk && JSON.stringify(r.P) === JSON.stringify(sw.pickRisk.P)) ? "**PICK** " : ""}${descP(r.P)} | ${F(r.train.pf)} | ${F(r.test.pf)} | ${P(r.test.wr)} | ${S(r.test.perSignal)} | ${P(r.test.mdd10)} |`).join("\n")}\n\n_Ranked by return per signal ÷ max drawdown on the training months._` : "",
  "",
  g ? `## Live shadow ledger (every QF signal, as published)\n${tbl([["v1.5.0 live · ladder (same signals as v1.5.1)", g.pubSame], [`v1.5.1 candidate · TP1 (${g.v151Tp1 ? g.v151Tp1.skipped : 0} LONGs skipped, BTC up)`, g.v151Tp1], ["v1.5.0 published · ladder", g.pubLadder], ["v1.5.0 published · TP1", g.pubTp1], ["LONG everything · ladder", g.ladder], ["SHORT everything · ladder", g.shortLadder]].filter(([, s]) => s))}` : "",
  "",
  lab ? `## Agent journal\n${lab.placed} setups · ${lab.filled} filled · win ${P(lab.wr)} · PF ${F(lab.pf)}${lab.bySide ? " · " + Object.entries(lab.bySide).map(([k, s]) => `${k} ${s.n} trades win ${P(s.wr)}`).join(" · ") : ""}\n${(lab.insights || []).map(t => "- " + t).join("\n")}` : "",
  "",
  arena ? `## Arena (paper)\n${arena.n} agents · balance ${arena.bal.toFixed(0)} / ${arena.start} start (${S(arena.bal / arena.start - 1)}) · ${arena.w}W/${arena.l}L · ${arena.open} open/pending\nTop: ${arena.best.map(x => `${x.id} ${x.bal.toFixed(0)}`).join(", ")} · Bottom: ${arena.worst.map(x => `${x.id} ${x.bal.toFixed(0)}`).join(", ")}` : "",
  "",
  ft ? `## freqtrade paper desk (QFStrategy v1.5.0 · 20 Bybit majors · dry-run, 1% risk/trade)\n${ft.closed} closed · ${ft.open} open · win ${P(ft.wr)} · PF ${F(ft.pf)} · P&L ${ft.pnl >= 0 ? "+" : ""}${ft.pnl.toFixed(2)} USDT on a 1,000 USDT paper wallet` : "",
  "",
  risk ? `## Risk desk\nPaper day ${risk.days}/30 · kill switch ${risk.kill ? "**ON**" : "off"} · halted at -10% DD: ${risk.halted.length ? risk.halted.join(", ") : "none"}` : "",
  "",
  cs ? `_Candle archive: ${cs.syms} coins · ${cs.bars.toLocaleString("en-US")} bars · +${cs.added} new · last bar ${new Date(cs.last).toISOString().slice(0, 16)}Z_` : "",
].join("\n");

fs.writeFileSync(path.join(REP, `${day}.md`), md);
fs.writeFileSync(path.join(REP, "latest.md"), md);
console.log(`report ${day}: ${md.length} chars, ${errors.length} errors`);
