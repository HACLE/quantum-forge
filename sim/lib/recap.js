// Honest signal recap + weekly LAB report + regime sample counts.
// Recap uses ONLY the shadow ledger: every QF signal as published on the site, followed at 1x, no leverage, fees included.
// Never mixes in the arena agents' simulated P&L.
import fs from "node:fs";
import path from "node:path";
import { wilson } from "./qflab.js";

const H = 3600000, SMALL = 30, TARGET = 100;
const wibDay = t => new Date(t + 7 * H).toISOString().slice(0, 10);
const pubOf = r => r.side === "SHORT" ? r.short : r;

/** one row per published QF signal whose outcome is known (E1 filled + closed) */
export function shadowTrades(rows) {
  return (rows || []).map(r => { const p = pubOf(r), L = p && p.ladder; return L && L.done && L.legs > 0 ? {
    t: r.t, sym: r.base || r.sym, side: r.side || "LONG", btcUp: !!r.btcUp, regime: r.regime || "?", v: r.v,
    ret: L.ret ?? L.net, win: (L.net ?? 0) >= 0, reason: L.reason, tp1: (L.tpHit || 0) >= 1, grade: r.grade || null, k: r.kronos && r.kronos.tp1GivenFill != null ? r.kronos.tp1GivenFill : null,
    atr: r.ctx ? r.ctx.atrPct : null, rsi: r.ctx ? r.ctx.rsi : null,
    card: p.card && p.card.done && p.card.legs > 0 ? { ret: p.card.ret ?? p.card.net, win: (p.card.net ?? 0) >= 0, reason: p.card.reason, tp1: (p.card.tpHit || 0) >= 1, replayed: !!p.card.replayed,
      base: p.card.base && p.card.base.legs > 0 ? { ret: p.card.base.ret ?? p.card.base.net, win: (p.card.base.net ?? 0) >= 0, reason: p.card.base.reason, tp1: (p.card.base.tpHit || 0) >= 1 } : null } : null } : null; }).filter(Boolean);
}
export function stat(xs) {
  const n = xs.length, w = xs.filter(x => x.win).length, gw = xs.filter(x => x.ret > 0).reduce((a, x) => a + x.ret, 0), gl = -xs.filter(x => x.ret < 0).reduce((a, x) => a + x.ret, 0);
  // TP1 win rate = TP1 ÷ (TP1 + SL before TP1); time-outs and never-filled not counted (user rule 2026-11-13)
  const hit = xs.filter(x => x.tp1).length, slo = xs.filter(x => !x.tp1 && /^SL/.test(x.reason || "")).length;
  return { n, wr: n ? w / n : null, tp1: hit + slo ? hit / (hit + slo) : null, tp1N: hit + slo, waitN: n - hit - slo, avg: n ? xs.reduce((a, x) => a + x.ret, 0) / n : null,
    sum: xs.reduce((a, x) => a + x.ret, 0), pf: gl > 0 ? gw / gl : null, small: n < SMALL };
}
const group = (xs, f) => { const m = {}; for (const x of xs) (m[f(x)] = m[f(x)] || []).push(x); return Object.entries(m).sort().map(([k, v]) => ({ k, ...stat(v) })); };

export function recap(shadowRows) {
  const T = shadowTrades(shadowRows), all = shadowRows || [];
  return { at: Date.now(), source: "shadow ledger — sinyal QF yang benar-benar dipublikasi, 1x tanpa leverage, fee termasuk",
    published: all.length, resolved: T.length, pending: all.filter(r => { const p = pubOf(r); return !(p && p.ladder && p.ladder.done); }).length,
    noFill: all.filter(r => { const p = pubOf(r); return p && p.ladder && p.ladder.done && !(p.ladder.legs > 0); }).length,
    since: all.length ? Math.min(...all.map(r => r.t)) : null,
    total: stat(T), bySide: group(T, x => x.side), byGrade: group(T.filter(x => x.grade), x => "Grade " + x.grade), byBtc: group(T, x => "BTC " + (x.btcUp ? "naik" : "turun")),
    bySideBtc: group(T, x => x.side + " · BTC " + (x.btcUp ? "naik" : "turun")), byDay: group(T, x => wibDay(x.t)),
    exitCompare: exitCompare(T), tags: abTags(T),
    byReason: group(T, x => x.reason || "?"), byKronos: group(T.filter(x => x.k != null), x => x.k >= 0.6 ? "Kronos ≥ 60%" : x.k >= 0.4 ? "Kronos 40–60%" : "Kronos < 40%"), kronosScored: (all || []).filter(r => r.kronos && r.kronos.tp1GivenFill != null).length, smallN: SMALL };
}

/** same finished signals, two exits: ladder as recorded vs "follow the card" (after TP1 the SL moves to entry) */
export function exitCompare(T) {
  // replayed rows are compared with the ladder replayed on the same candles; live rows with the live ladder
  const both = T.filter(x => x.card && (!x.card.replayed || x.card.base)), card = both.map(x => ({ ...x.card })), lad = both.map(x => x.card.replayed ? { ...x.card.base } : x);
  return { n: both.length, replayed: both.filter(x => x.card.replayed).length, ladder: stat(lad), card: stat(card),
    byReason: { ladder: group(lad, x => x.reason || "?"), card: group(card, x => x.reason || "?") },
    note: "Sinyal yang sama, dua cara keluar. 'Ikuti kartu' = setelah TP1 kena, SL sisa posisi digeser ke harga entry rata-rata. Sebagian hasil awal di-replay dari candle 1 jam (ditandai), sisanya live." };
}
/** shadow A/B tags (no gating): each tagged group vs the rest of the published cards */
export const TAGS = [
  { id: "atr-long", name: "ATR 0,8–3%, hanya LONG", f: x => x.side === "LONG" && x.atr != null && x.atr >= 0.008 && x.atr <= 0.03 },
  { id: "short-bear-rsi", name: "SHORT saat BTC bear, RSI ≤ 45", f: x => x.side === "SHORT" && x.regime === "bear" && x.rsi != null && x.rsi <= 45 },
];
export function abTags(T) {
  const W = xs => { const h = xs.filter(x => x.tp1).length, sl = xs.filter(x => !x.tp1 && /^SL/.test(x.reason || "")).length; return wilson(h, h + sl); };
  const withCtx = T.filter(x => x.atr != null || x.rsi != null);
  return TAGS.map(tg => { const a = withCtx.filter(tg.f), b = withCtx.filter(x => !tg.f(x)), sa = stat(a), sb = stat(b), wa = W(a);
    const verdict = sa.tp1N < 100 || sb.tp1N < 100 ? "kumpulkan data (n < 100)" : wa.lo > sb.tp1 && sa.avg >= sb.avg ? "LEBIH BAIK (signifikan)" : "belum beda nyata";
    return { id: tg.id, name: tg.name, group: { ...sa, lo: wa.lo, hi: wa.hi }, rest: sb, verdict }; });
}
/** LAB panel "Rekomendasi untuk sinyal QF": published cards only (+ the backtest validation file), never the agent journal */
export function qfRecs(shadowRows, dataDir) {
  const R = recap(shadowRows); let bt = null; try { bt = JSON.parse(fs.readFileSync(path.join(dataDir, "lab-recs.json"), "utf8")); } catch (_) {}
  const tests = bt ? Object.values(bt.sides || {}).reduce((a, s) => a + (s.res || []).length, 0) : 0;
  const out = { at: Date.now(), total: shadowRows.length, overall: R.total, resolved: R.resolved, exitCompare: R.exitCompare, tags: R.tags, backtest: bt, tests,
    note: "Dari shadow ledger: kartu QF yang benar-benar dipublikasi, 1x, fee termasuk. TP1 = TP1 ÷ (TP1 + SL); menunggu/tidak terisi tidak dihitung. Backtest, bukan jaminan." };
  return { ...out, digest: dailyDigest(out, dataDir) };
}

/** max 3 LAB proposals per WIB day (which ones is frozen for the day, numbers refresh). "siap dipasang" only from forward data
    on published cards (n ≥ 100, Wilson lower bound and profit/signal both better); a backtest pass alone is "tunggu data". */
export function dailyDigest(q, dataDir) {
  const day = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10), f = path.join(dataDir, "lab", `digest-${day}.json`), cand = [];
  const e = q.exitCompare;
  if (e && e.n) { const c = e.card, l = e.ladder, w = wilson(Math.round((c.wr || 0) * c.n), c.n), ok = e.n >= 100 && c.avg > l.avg && (c.pf || 0) >= (l.pf || 0);
    cand.push({ id: "exit-card", title: "Exit: setelah TP1, SL sisa posisi ke entry (ikuti kartu)", n: e.n, lo: w.lo, metric: "win rate (net ≥ 0)", ok, score: 3,
      why: `rata² ${(c.avg * 100).toFixed(2)}% vs tangga ${(l.avg * 100).toFixed(2)}% per trade · ${e.replayed} dari ${e.n} replay candle` }); }
  for (const t of q.tags || []) cand.push({ id: "tag-" + t.id, title: "Tag: " + t.name, n: t.group.tp1N, lo: t.group.tp1N ? t.group.lo : null, metric: "TP1 vs SL", ok: /LEBIH BAIK/.test(t.verdict), score: 2,
    why: `kelompok TP1 ${t.group.tp1 == null ? "—" : (t.group.tp1 * 100).toFixed(1) + "%"} vs sisanya ${t.rest.tp1 == null ? "—" : (t.rest.tp1 * 100).toFixed(1) + "%"}` });
  for (const [side, s] of Object.entries((q.backtest || {}).sides || {})) for (const r of s.res || []) if (r.verdict !== "GAGAL" && r.verdict !== "N KECIL" && r.test.perSig >= s.base.test.perSig)
    cand.push({ id: "bt-" + side + "-" + r.name, title: `Filter ${side}: ${r.name}`, n: r.test.n, lo: r.test.lb, metric: "TP1 vs SL backtest (z 2.8)", ok: false, score: r.verdict === "LOLOS" ? 1.5 : 1,
      why: `backtest ${(r.test.tp1 * 100).toFixed(1)}% vs dasar ${(s.base.test.tp1 * 100).toFixed(1)}% · profit/sinyal ${(r.test.perSig * 100).toFixed(2)}% vs ${(s.base.test.perSig * 100).toFixed(2)}% · ${q.tests} aturan diuji` });
  let ids = null; try { ids = JSON.parse(fs.readFileSync(f, "utf8")).ids; } catch (_) {}
  if (!ids) { ids = cand.filter(c => c.n >= 20).sort((a, b) => (b.ok - a.ok) || (b.score - a.score) || (b.n - a.n)).slice(0, 3).map(c => c.id);
    try { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify({ day, ids })); } catch (_) {} }
  return { day, items: ids.map(id => cand.find(c => c.id === id)).filter(Boolean).map(({ score, ...c }) => ({ ...c, status: c.ok ? "siap dipasang" : "tunggu data" })),
    note: "Maks. 3 usulan per hari. 'Siap dipasang' hanya dari data forward kartu QF (n ≥ 100, Wilson bawah & profit/sinyal lebih baik); lolos backtest saja = tunggu data. Backtest, bukan jaminan." };
}

/** how far each side × BTC-trend row is from ~100 trades (QF shadow + arena agents, counted separately) */
export function regimeCounts(journalRows, shadowRows) {
  const T = shadowTrades(shadowRows), J = (journalRows || []).filter(r => r.filled);
  const rows = [];
  for (const side of ["LONG", "SHORT"]) for (const up of [true, false]) {
    const q = T.filter(x => x.side === side && x.btcUp === up);
    const a = J.filter(r => (r.side || "long").toUpperCase() === side && (up ? r.regime === "bull" : r.regime !== "bull"));
    rows.push({ row: `${side} · BTC ${up ? "naik" : "turun/range"}`, qf: { n: q.length, wr: stat(q).wr }, agents: { n: a.length, wr: a.length ? a.filter(r => r.win).length / a.length : null },
      target: TARGET, qfToGo: Math.max(0, TARGET - q.length), agentsToGo: Math.max(0, TARGET - a.length) });
  }
  return { at: Date.now(), target: TARGET, note: "QF = shadow ledger (BTC 1H EMA25>EMA99 saat sinyal). Agent = jurnal arena (rezim BTC 'bull' = naik). Tidak ada keputusan filter sampai tiap baris mendekati ~100 trade.", rows };
}

/** weekly LAB report -> data/reports/weekly-YYYY-MM-DD.json + .md (latest also as weekly-latest.json) */
export function weeklyReport(dataDir, { lab, shadowRows, journalRows, proposals }) {
  const dir = path.join(dataDir, "reports"); fs.mkdirSync(dir, { recursive: true });
  const since = Date.now() - 7 * 24 * H, rules = (lab && lab.rules) || [];
  const helpful = rules.filter(r => r.nTrue >= SMALL && r.edge >= 0.05).sort((a, b) => b.edge - a.edge).slice(0, 8);
  const harmful = rules.filter(r => r.nTrue >= SMALL && r.edge <= -0.05).sort((a, b) => a.edge - b.edge).slice(0, 8);
  const thin = rules.filter(r => r.nTrue < SMALL).length;
  const week = shadowTrades(shadowRows).filter(x => x.t >= since);
  const J = (journalRows || []).filter(r => r.filled && r.t >= since);
  const props = ((proposals && proposals.proposals) || []).map(p => ({ title: p.title, status: p.status, n: p.n, detail: p.detail || p.why || "" }));
  const rep = { at: Date.now(), day: wibDay(Date.now()), period: "7 hari terakhir",
    qfWeek: stat(week), agentsWeek: { n: J.length, wr: J.length ? J.filter(r => r.win).length / J.length : null },
    helpful, harmful, thinRules: thin, proposals: props, regime: regimeCounts(journalRows, shadowRows),
    note: `Rule dinilai hanya bila n ≥ ${SMALL} trade saat rule benar. Ini laporan lab (paper/live simulasi), bukan janji hasil; rumus QF di situs hanya berubah lewat persetujuan.` };
  const P = x => x == null ? "—" : (x * 100).toFixed(1) + "%", E = x => (x >= 0 ? "+" : "") + (x * 100).toFixed(1) + " pt";
  let md = `# Laporan mingguan LAB — ${rep.day}\n\n**Sinyal QF minggu ini (shadow, 1x):** ${rep.qfWeek.n} trade selesai · WR ${P(rep.qfWeek.wr)} · rata-rata ${rep.qfWeek.avg == null ? "—" : (rep.qfWeek.avg * 100).toFixed(2) + "%"}${rep.qfWeek.small ? " · n kecil" : ""}\n`;
  md += `**Agent arena minggu ini:** ${J.length} trade · WR ${P(rep.agentsWeek.wr)}${J.length < SMALL ? " · n kecil" : ""}\n\n## Rule yang membantu (n ≥ ${SMALL})\n` + (helpful.map(r => `- ${r.rule}: ${E(r.edge)} (n=${r.nTrue}, WR ${P(r.wrTrue)} vs ${P(r.wrFalse)})`).join("\n") || "- belum ada yang cukup data") + "\n";
  md += `\n## Rule yang merugikan (n ≥ ${SMALL})\n` + (harmful.map(r => `- ${r.rule}: ${E(r.edge)} (n=${r.nTrue}, WR ${P(r.wrTrue)} vs ${P(r.wrFalse)})`).join("\n") || "- belum ada yang cukup data") + `\n\n${thin} rule lain masih n < ${SMALL} (belum dinilai).\n`;
  md += `\n## Usulan harian terakhir\n` + (props.map(p => `- [${p.status}] ${p.title}${p.n ? " (n=" + p.n + ")" : ""}`).join("\n") || "- tidak ada") + "\n";
  md += `\n## Sampel per baris (side × tren BTC), target ~${TARGET}\n| Baris | QF n | Agent n |\n|---|---|---|\n` + rep.regime.rows.map(r => `| ${r.row} | ${r.qf.n} (kurang ${r.qfToGo}) | ${r.agents.n} (kurang ${r.agentsToGo}) |`).join("\n") + `\n\n_${rep.note}_\n`;
  fs.writeFileSync(path.join(dir, `weekly-${rep.day}.json`), JSON.stringify(rep));
  fs.writeFileSync(path.join(dir, `weekly-${rep.day}.md`), md);
  fs.writeFileSync(path.join(dir, "weekly-latest.json"), JSON.stringify(rep));
  return rep;
}
export function latestWeekly(dataDir) { try { return JSON.parse(fs.readFileSync(path.join(dataDir, "reports", "weekly-latest.json"), "utf8")); } catch (_) { return null; } }
