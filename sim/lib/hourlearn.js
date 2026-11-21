// Hourly self-learning (paper arena only — worker.js is never touched).
// Every new hour (WIB) on the Mac mini:
//   1) saves the full hourly win-rate table  -> data/winrate/winrate-hourly.csv + data/winrate/YYYY-MM-DD.csv
//   2) compares the last 24h with the 24h before, for the 25 agents and for the published QF signal
//        NAIK   (>= +3 pt)  = skill / formula improving -> keep what is active, note it
//        TURUN  (<= -3 pt)  = something to fix -> diagnose (regime, side, rule) and correct the agents' thinking
//        STABIL otherwise (>= 8 closed trades per window; thin data falls back to 3d / 7d / history halves, else "N KECIL")
//   3) corrections are small and reversible: a losing agent gets more selective (+2), a rule that kept losing
//      today loses 10% of its weight in every brain, the worst regime+side is flagged for the daily proposals.
//   4) writes one line per hour -> data/hourly-learning/YYYY-MM-DD.jsonl (shown in the LAB)
import fs from "node:fs";
import path from "node:path";
import { hourly, toCsv } from "./winhist.js";

const H = 3600000, MIN_N = 8, STEP = 0.03;
const wibDay = t => new Date(t + 7 * H).toISOString().slice(0, 10);
const wr = xs => xs.length ? xs.filter(x => x.win).length / xs.length : null;
const RN = { bull: "UP", bear: "DOWN", range: "RANGE", crash: "CRASH" };

function verdict(a, b) {
  if (a.length < MIN_N || b.length < MIN_N) return "DATA KURANG";
  const d = wr(a) - wr(b);
  return d >= STEP ? "NAIK" : d <= -STEP ? "TURUN" : "STABIL";
}
// Trend with fallback on REAL data only: 24h vs 24h -> 3d vs 3d -> 7d vs 7d -> whole history split in two halves.
// If even that is too thin, report "N KECIL" with the real overall win rate and n (never invented numbers).
function trend(xs, now) {
  for (const [W, label] of [[24, "24 jam"], [72, "3 hari"], [168, "7 hari"]]) {
    const A1 = xs.filter(r => r.t >= now - W * H && r.t < now), A0 = xs.filter(r => r.t >= now - 2 * W * H && r.t < now - W * H);
    if (A1.length >= MIN_N && A0.length >= MIN_N) return { verdict: verdict(A1, A0), wrNow: wr(A1), wrPrev: wr(A0), n: A1.length, nPrev: A0.length, window: label, A1 };
  }
  const all = xs.filter(r => r.t < now).sort((a, b) => a.t - b.t), half = Math.floor(all.length / 2);
  if (half >= MIN_N) { const A0 = all.slice(0, half), A1 = all.slice(half);
    return { verdict: verdict(A1, A0), wrNow: wr(A1), wrPrev: wr(A0), n: A1.length, nPrev: A0.length, window: "seluruh riwayat (paruh baru vs lama)", A1 }; }
  return { verdict: "N KECIL", wrNow: wr(all), wrPrev: null, n: all.length, nPrev: 0, window: "seluruh riwayat", small: true, A1: all };
}
const pctS = v => v == null ? "—" : Math.round(v * 100) + "%";
// What actually happened in the last hour (real journal + skip ledger), so the log is not just "data kurang".
function hourInsights(E, h) {
  const t0 = h - H, inH = r => r.t >= t0 && r.t < h, out = [];
  const J = E.journal.rows.filter(inH), closed = J.filter(r => r.filled), wins = closed.filter(r => r.win);
  const cnt = k => closed.filter(r => r.reason === k).length, net = closed.reduce((a, r) => a + (r.net || 0), 0);
  if (closed.length) {
    out.push(`Jam ini ${closed.length} posisi ditutup, ${wins.length} menang (${pctS(wins.length / closed.length)}), net ${net >= 0 ? "+" : "-"}$${Math.abs(net).toFixed(2)}`);
    const tp = closed.filter(r => /TP/.test(r.reason)).length, be = cnt("TP1+BREAKEVEN"), tr = closed.filter(r => /TRAIL/.test(r.reason)).length, sl = cnt("SL") + cnt("TP1+SL") + cnt("LIQ");
    const parts = [tp && `${tp} kena TP`, be && `${be} diamankan SL-ke-entry setelah TP1`, tr && `${tr} ditutup trailing stop`, sl && `${sl} kena SL`].filter(Boolean);
    if (parts.length) out.push("Eksekusi: " + parts.join(", "));
  }
  const nf = J.filter(r => !r.filled).length; if (nf) out.push(`${nf} order limit tidak terisi / kedaluwarsa (harga tidak sampai ke entry)`);
  const S = E.skips.rows.filter(inH);
  if (S.length) {
    const sc = S.filter(r => /^score/.test(r.why || "")).length, hard = S.filter(r => r.why === "hard rule failed").length, slot = S.filter(r => r.why === "no free slot").length, pol = S.length - sc - hard - slot;
    out.push(`Filter: ${S.length} sinyal dilewati — ${[sc && sc + " skor di bawah ambang", hard && hard + " gagal rule wajib (R:R/volatilitas/likuiditas)", pol && pol + " aturan kebijakan (R:R minimum / rezim BTC)", slot && slot + " slot penuh"].filter(Boolean).join(", ")}`);
  }
  const R = E.skips.rows.filter(r => r.end >= t0 && r.end < h && r.win != null);
  if (R.length) out.push(`Skip yang selesai jam ini: ${R.filter(r => !r.win).length} dari ${R.length} ternyata kena SL (modal terjaga), ${R.filter(r => r.win).length} sebenarnya akan kena TP1`);
  if (!out.length) out.push("Jam tenang: tidak ada posisi ditutup dan tidak ada sinyal baru yang dievaluasi.");
  return out;
}

export class HourLearn {
  constructor(dataDir, engine) {
    this.dir = path.join(dataDir, "hourly-learning"); this.wdir = path.join(dataDir, "winrate");
    fs.mkdirSync(this.dir, { recursive: true }); fs.mkdirSync(this.wdir, { recursive: true });
    this.e = engine; this.liveFile = path.join(dataDir, "winrate-hourly.jsonl");
    this.lastH = engine.state.hourLearnH || 0;
  }

  tick(now = Date.now()) {
    const h = Math.floor(now / H) * H;
    if (h === this.lastH || now - h < 2 * 60000) return null;   // once per hour, 2 min after the hour
    this.lastH = this.e.state.hourLearnH = h;
    try { return this.run(now, h); } catch (e) { console.error("hourlearn", e); return null; }
  }

  run(now, h) {
    const E = this.e, J = E.journal.rows.filter(r => r.filled);
    // 1) store the table
    const rows = hourly(E.journal.rows, E.shadow.rows, this.liveFile, E.state.totalHist || []), csv = toCsv(rows);
    fs.writeFileSync(path.join(this.wdir, "winrate-hourly.csv"), csv);
    const today = wibDay(now), todays = rows.filter(r => r.hour.startsWith(today));
    fs.writeFileSync(path.join(this.wdir, today + ".csv"), toCsv(todays));

    // 2) trend (24h vs 24h, falls back to longer real windows when thin)
    const pubOf = r => r.side === "SHORT" ? r.short : r;
    const qf = E.shadow.rows.map(r => ({ t: r.t, side: r.side, reg: r.regime, x: pubOf(r) && pubOf(r).ladder })).filter(o => o.x && o.x.done && o.x.legs > 0).map(o => ({ ...o, win: o.x.net >= 0 }));
    const TA = trend(J, now), TQ = trend(qf, now), A1 = TA.A1, Q1 = TQ.A1;
    const strip = ({ A1, ...o }) => o, ag = strip(TA), q = strip(TQ);
    const cum = rows.length ? rows[rows.length - 1] : null;

    // 3) diagnosis + corrections
    const actions = [], notes = [], insights = hourInsights(E, h);
    if (ag.small) notes.push(`Agent: n kecil (${ag.n} trade selesai) — tren belum bisa dinilai`);
    else if (ag.window !== "24 jam") notes.push(`Agent: data 24 jam tipis, dibandingkan per ${ag.window}`);
    if (q.small) notes.push(`QF: n kecil (${q.n} sinyal selesai, WR ${pctS(q.wrNow)}) — tren belum bisa dinilai`);
    else if (q.window !== "24 jam") notes.push(`QF: data 24 jam tipis, dibandingkan per ${q.window}`);
    if (ag.verdict === "TURUN") {
      // a) by regime + side
      const grp = {}; for (const r of A1) { const k = (r.side || "long").toUpperCase() + " saat BTC " + (RN[r.regime] || "RANGE"); (grp[k] = grp[k] || []).push(r); }
      const worst = Object.entries(grp).filter(([, v]) => v.length >= 5).map(([k, v]) => ({ k, n: v.length, wr: wr(v) })).sort((a, b) => a.wr - b.wr)[0];
      if (worst && worst.wr <= 0.25) { notes.push(`Paling sering kalah: ${worst.k} (${Math.round(worst.wr * 100)}% dari ${worst.n} trade)`); actions.push({ type: "flag", what: worst.k }); }
      // b) rule that was TRUE on today's losers far more than on winners
      const base = wr(A1), keys = new Set(A1.flatMap(r => Object.keys(r.rules || {})));
      const bad = [...keys].map(k => { const t = A1.filter(r => r.rules && r.rules[k] === true); return { k, n: t.length, edge: t.length ? wr(t) - base : 0 }; })
        .filter(x => x.n >= 6 && x.edge <= -0.15).sort((a, b) => a.edge - b.edge)[0];
      if (bad) {
        for (const id of Object.keys(E.state.agents)) { const b = E.state.agents[id].brain; if (b && b.weights) b.weights[bad.k] = +((b.weights[bad.k] ?? 1) * 0.9).toFixed(3); }
        notes.push(`Rule "${bad.k}" sering salah 24 jam terakhir (${Math.round(bad.edge * 100)} poin di bawah rata-rata, n=${bad.n}) → bobot -10% di semua agent`);
        actions.push({ type: "rule-weight", rule: bad.k, factor: 0.9 });
      }
      // c) agents losing most today get more selective
      const byA = {}; for (const r of A1) (byA[r.agent] = byA[r.agent] || []).push(r);
      for (const [id, v] of Object.entries(byA)) {
        if (v.length < 3 || wr(v) >= 0.3) continue;
        const s = E.state.agents[id]; if (!s || !s.brain) continue;
        s.brain.minAdj = Math.min(40, (s.brain.minAdj || 0) + 2);
        s.brain.memory.unshift({ t: now, text: `Review per jam: win rate 24 jam ${Math.round(wr(v) * 100)}% (${v.length} trade) → lebih selektif (+${s.brain.minAdj})` }); if (s.brain.memory.length > 25) s.brain.memory.length = 25;
        actions.push({ type: "selective", agent: id, minAdj: s.brain.minAdj });
      }
      if (!actions.length) notes.push("Win rate turun tapi tidak ada satu penyebab yang jelas — dipantau jam berikutnya.");
    } else if (ag.verdict === "NAIK") {
      const P = E.state.policy || {};
      notes.push("Skill agent naik — pengaturan yang sedang aktif dipertahankan: " + ([P.exitTp1 && "exit TP1", P.noLongBtcUp && "no LONG saat BTC naik", P.minRR && "min R:R " + P.minRR, "SL ke entry setelah TP1"].filter(Boolean).join(", ")));
    }
    if (q.verdict === "TURUN") {
      const grp = {}; for (const o of Q1) { const k = (o.side || "LONG") + " saat BTC " + (o.reg ? String(o.reg).toUpperCase() : "?"); (grp[k] = grp[k] || []).push(o); }
      const worst = Object.entries(grp).map(([k, v]) => ({ k, n: v.length, wr: wr(v) })).sort((a, b) => a.wr - b.wr)[0];
      notes.push("Rumus sinyal QF turun" + (worst ? ` — terlemah: ${worst.k} (${Math.round(worst.wr * 100)}%, n=${worst.n}${worst.n < 5 ? ", n kecil" : ""})` : "") + ". Masuk bahan usulan harian; rumus QF tetap menunggu persetujuan.");
    } else if (q.verdict === "NAIK") notes.push("Rumus sinyal QF membaik dibanding 24 jam sebelumnya.");

    const entry = { t: now, hour: new Date(h + 7 * H).toISOString().slice(0, 13) + ":00 WIB", agents: ag, qf: q, insights,
      cum: cum && { agentsCumWr: cum.agentsCumWr, agentsCumTrades: cum.agentsCumTrades, qfCumWr: cum.qfCumWr, qfCumTrades: cum.qfCumTrades }, notes, actions };
    fs.appendFileSync(path.join(this.dir, today + ".jsonl"), JSON.stringify(entry) + "\n");
    return entry;
  }

  /** last 24 hourly reviews for the LAB */
  view() {
    const out = [];
    try { for (const f of fs.readdirSync(this.dir).filter(x => x.endsWith(".jsonl")).sort().reverse().slice(0, 3))
      for (const l of fs.readFileSync(path.join(this.dir, f), "utf8").trim().split("\n").reverse()) { if (l) out.push(JSON.parse(l)); if (out.length >= 24) return out; } } catch (_) {}
    return out;
  }
}
