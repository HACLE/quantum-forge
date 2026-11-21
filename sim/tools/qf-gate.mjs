// QF DEPLOY GATE — WAJIB dijalankan sebelum setiap perubahan worker.js di-deploy (./deploy.sh).
//
//   node --no-warnings sim/tools/qf-gate.mjs                  → uji ../worker.js (kandidat) vs baseline versi live. Exit 1 = JANGAN deploy.
//   node --no-warnings sim/tools/qf-gate.mjs --claims         → + cek semua angka publik (tooltip grade, /track-record) dari data mentah.
//   node --no-warnings sim/tools/qf-gate.mjs --accept [file]  → setelah deploy: jadikan worker ini baseline baru (default ../worker.js).
//   QF_WORKER=<file> node --no-warnings sim/tools/qf-gate.mjs → uji file kandidat lain (mis. draft di sim/proposals/).
//   node --no-warnings sim/tools/qf-gate.mjs --seal           → sekali saja: bekukan set evaluasi (menolak kalau sudah ada).
//
// Set evaluasi tersegel (data/eval/sealed-*.json.gz + .sha256): 1 tahun sinyal replay (tiap 6 jam, 6 koin, seed tetap)
// dengan indikator saat itu + 72 bar 1H sesudahnya, jadi hasilnya pasti dan tidak ikut bergeser dengan arsip candle.
// Kandidat dibaca dari worker.js: CONFIG (LAYER_GAP, SL_PCT, PULLBACK_MUL) + gradeSignal() apa adanya + filter publish
// (LONG dilewati saat BTC naik, R:R TP1 < 0.15 dilewati). Rumus level = lib/qfsim.js levels(); kalau isi handleGlobalScan
// berubah (di luar komentar), gate GAGAL sampai rumusnya di-port ke qfsim.js dan di-review.
// GAGAL kalau: hash set berubah · TP1 win rate (TP1 ÷ (TP1+SL), menunggu & tidak terisi tidak dihitung) turun · profit/sinyal turun.
// Exit kartu = semua keluar di TP1 (1.9.5+), 1x, fee termasuk. Backtest, bukan jaminan.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { levels, simulate, summarize, DEFAULT } from "../lib/qfsim.js";
import { wilson } from "../lib/qflab.js";

const SIM = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), EVAL = path.join(SIM, "data", "eval");
const BASE = path.join(EVAL, "baseline.json"), arg = process.argv.slice(2), has = f => arg.includes(f);
const sha = b => crypto.createHash("sha256").update(b).digest("hex");
const pct = x => x == null ? "—" : (x * 100).toFixed(1) + "%", sp = x => x == null ? "—" : (x >= 0 ? "+" : "") + (x * 100).toFixed(2) + "%";

if (has("--seal")) {
  const { buildSamples } = await import("../lib/replay.js");
  if (fs.existsSync(EVAL) && fs.readdirSync(EVAL).some(f => f.startsWith("sealed-"))) { console.error("Set tersegel sudah ada. Tidak ditimpa."); process.exit(1); }
  const { K, samples } = buildSamples(365), r7 = x => +x.toPrecision(7);
  const set = samples.map(x => ({ s: x.s, T: x.T, btcUp: x.btcUp, I: x.I, bars: K[x.s].slice(x.i, x.i + 73).map(b => [r7(b[2]), r7(b[3]), r7(b[4])]) }));
  const gz = zlib.gzipSync(JSON.stringify({ sealedAt: Date.now(), seed: 20261109, days: 365, n: set.length, set })), name = `sealed-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}.json.gz`;
  fs.mkdirSync(EVAL, { recursive: true }); fs.writeFileSync(path.join(EVAL, name), gz); fs.writeFileSync(path.join(EVAL, name + ".sha256"), sha(gz) + "\n");
  console.log("Disegel:", name, set.length, "sinyal, sha256", sha(gz)); process.exit(0);
}

// ---------- load + verify the sealed set ----------
const sealName = fs.readdirSync(EVAL).filter(f => /^sealed-.*\.json\.gz$/.test(f)).sort().at(-1);
if (!sealName) { console.error("Belum ada set tersegel: jalankan --seal dulu."); process.exit(1); }
const gz = fs.readFileSync(path.join(EVAL, sealName)), want = fs.readFileSync(path.join(EVAL, sealName + ".sha256"), "utf8").trim();
const fails = [], note = [];
if (sha(gz) !== want) fails.push(`hash set evaluasi berubah (${sealName})`);
const SEAL = JSON.parse(zlib.gunzipSync(gz)), cut = SEAL.set[Math.floor(SEAL.set.length * 0.75)].T;

// ---------- read the candidate's logic out of worker.js ----------
const block = (src, head) => { const i = src.indexOf(head); if (i < 0) throw new Error("tidak ketemu: " + head); return src.slice(i, src.indexOf("\n}\n", i) + 2); };
function loadWorker(file) {
  const src = fs.readFileSync(file, "utf8"), num = k => { const m = new RegExp(`\\b${k}:\\s*([0-9.]+)`).exec(src); if (!m) throw new Error("CONFIG." + k + " tidak ketemu"); return +m[1]; };
  const scan = block(src, "async function handleGlobalScan(");
  return { file: path.basename(file), version: (/VERSION:\s*([0-9.]+)/.exec(src) || [])[1] || "?",
    P: { ...DEFAULT, legs: 3, gap: num("LAYER_GAP"), sl: num("SL_PCT"), pb: num("PULLBACK_MUL") },
    grade: new Function(block(src, "function gradeSignal(") + "\nreturn gradeSignal;")(),
    scanHash: sha(scan.replace(/\/\/[^\n]*/g, "").replace(/\s+/g, "")),
    longSkipBtcUp: /if \(reg && reg\.up\) continue;/.test(scan), rrMin: /<\s*0\.15\)\s*continue;/.test(scan) ? 0.15 : 0 };
}

/** run a worker on the sealed set → overall / per grade / out-of-sample (last 25%) per grade */
function evaluate(W) {
  const rows = [];
  for (const x of SEAL.set) {
    const L = levels(x.I, W.P), lv = L.pub, isS = L.side === "SHORT";
    if (!isS && W.longSkipBtcUp && x.btcUp) continue;
    if (Math.abs(lv.tps[0] - lv.avg) / Math.abs(lv.avg - lv.sl) < W.rrMin) continue;
    const g = W.grade({ side: L.side, price: x.I.p, e1: lv.entries[0], avg: lv.avg, sl: lv.sl, tp1: lv.tps[0], atrPct: x.I.atrPct, midBB: x.I.midBB, lowBB: x.I.lowBB, upBB: x.I.upBB, rank: 999, reg: { up: x.btcUp } });
    const bars = x.bars.map(b => [0, 0, b[0], b[1], b[2]]);
    rows.push({ T: x.T, side: L.side, grade: g.grade, r: simulate(bars, 0, lv, x.I.atr, { exit: "tp1", sl: "qf", ttl: 24, hold: 72 }) });
  }
  const S = rs => { const s = summarize(rs.map(r => r.r)), w = s.tp1N ? wilson(Math.round(s.tp1 * s.tp1N), s.tp1N) : { lo: null };
    return { signals: s.signals, fill: s.fill, tp1: s.tp1, tp1N: s.tp1N, lo: w.lo, waitN: s.waitN, perSig: s.perSignal, pf: s.pf }; };
  const by = rs => Object.fromEntries(["A", "B", "C"].map(g => [g, S(rs.filter(r => r.grade === g))]));
  return { all: S(rows), oos: S(rows.filter(r => r.T >= cut)), grade: by(rows), gradeOos: by(rows.filter(r => r.T >= cut)), side: { LONG: S(rows.filter(r => r.side === "LONG")), SHORT: S(rows.filter(r => r.side === "SHORT")) } };
}

const candFile = has("--accept") && arg[arg.indexOf("--accept") + 1] && !arg[arg.indexOf("--accept") + 1].startsWith("--") ? path.resolve(arg[arg.indexOf("--accept") + 1]) : path.resolve(process.env.QF_WORKER || path.join(SIM, "..", "worker.js"));   // QF_WORKER=<file> to test another candidate
const W = loadWorker(candFile), C = evaluate(W);

if (has("--accept")) {
  if (fails.length) { console.error("Tidak bisa jadi baseline:", fails.join("; ")); process.exit(1); }
  fs.writeFileSync(BASE, JSON.stringify({ at: Date.now(), version: W.version, file: W.file, sealed: sealName, sha: want, P: W.P, scanHash: W.scanHash, longSkipBtcUp: W.longSkipBtcUp, rrMin: W.rrMin, res: C }, null, 1));
  console.log(`Baseline = ${W.file} v${W.version} · TP1 ${pct(C.all.tp1)} (n ${C.all.tp1N}) · profit/sinyal ${sp(C.all.perSig)}`); process.exit(0);
}

// ---------- gate ----------
if (!fs.existsSync(BASE)) { console.error("Belum ada baseline: jalankan --accept <worker live>."); process.exit(1); }
const B = JSON.parse(fs.readFileSync(BASE, "utf8")), b = B.res;
if (B.sha !== want) fails.push("baseline dibuat dari set evaluasi lain");
if (W.scanHash !== B.scanHash) fails.push("isi handleGlobalScan berubah: port rumusnya ke lib/qfsim.js, review, lalu --accept setelah deploy");
const EPS = 1e-9;
if (C.all.tp1 < b.all.tp1 - EPS) fails.push(`TP1 win rate turun ${pct(b.all.tp1)} → ${pct(C.all.tp1)}`);
if (C.all.perSig < b.all.perSig - EPS) fails.push(`profit/sinyal turun ${sp(b.all.perSig)} → ${sp(C.all.perSig)}`);
if (C.oos.tp1 < b.oos.tp1 - EPS || C.oos.perSig < b.oos.perSig - EPS) note.push("3 bulan terakhir (out-of-sample) lebih buruk dari baseline — cek sebelum deploy");

const line = (k, s, r) => `  ${k.padEnd(16)} TP1 ${pct(s.tp1).padStart(6)} (n ${String(s.tp1N).padStart(4)}, Wilson bawah ${pct(s.lo)})  profit/sinyal ${sp(s.perSig).padStart(7)}  fill ${pct(s.fill)}${r ? `   | baseline ${pct(r.tp1)} · ${sp(r.perSig)}` : ""}`;
console.log(`QF GATE · kandidat ${W.file} v${W.version} vs baseline v${B.version} · set ${sealName} (${SEAL.n} sinyal replay, 1 tahun)`);
console.log(`  params: gap ${W.P.gap} · SL ${W.P.sl} · pullback ×${W.P.pb} · LONG skip saat BTC naik: ${W.longSkipBtcUp} · R:R min ${W.rrMin}`);
console.log(line("semua", C.all, b.all)); console.log(line("3 bln terakhir", C.oos, b.oos));
for (const g of ["A", "B", "C"]) console.log(line("grade " + g, C.grade[g], b.grade[g]));
for (const n of note) console.log("  ! " + n);

// ---------- claim check: every public number recomputed from raw data ----------
let claimBad = 0;
if (has("--claims")) {
  const src = fs.readFileSync(candFile, "utf8");
  // claim vs measured: within tol = OK · claim higher = TERLALU TINGGI (menyesatkan, wajib diperbaiki) · claim lower = konservatif (boleh dirapikan)
  const chk = (claim, meas, tol, txt) => { const d = meas == null ? null : claim - meas, k = d == null ? "?   " : Math.abs(d) <= tol ? "OK  " : d > 0 ? "TERLALU TINGGI" : "konservatif";
    if (d == null || Math.abs(d) > tol) claimBad++; console.log(`  ${k.padEnd(14)} ${txt}`); };
  const best = (c, ...m) => m.filter(x => x != null).sort((a, b) => Math.abs(a - c) - Math.abs(b - c))[0];
  console.log("\nCEK KLAIM (toleransi ±3pp; angka grade dibanding set evaluasi, sisi out-of-sample dan setahun penuh)");
  const tip = /A (\d+)%, B (\d+)%, C (\d+)%/.exec(src), fillA = /\(~(\d+)%\)/.exec(src) || /±(\d+)%\)/.exec(src);
  if (tip) for (const [k, i] of [["A", 1], ["B", 2], ["C", 3]]) { const c = +tip[i] / 100, o = C.gradeOos[k], a = C.grade[k];
    chk(c, best(c, o.tp1, a.tp1), 0.03, `tooltip grade ${k} ${tip[i]}% · terukur 3 bln ${pct(o.tp1)} (n ${o.tp1N}) / setahun ${pct(a.tp1)} (n ${a.tp1N})`); }
  if (fillA) chk(+fillA[1] / 100, best(+fillA[1] / 100, C.gradeOos.A.fill, C.grade.A.fill), 0.05, `grade A ter-entry ~${fillA[1]}% · terukur 3 bln ${pct(C.gradeOos.A.fill)} / setahun ${pct(C.grade.A.fill)}`);
  if (/3 in 4|3 dari 4/.test(src)) chk(0.75, C.all.tp1, 0.05, `tips "ambil TP1 → menang ~3 dari 4" · terukur setahun TP1 ${pct(C.all.tp1)} (n ${C.all.tp1N})`);
  // /track-record: what the site shows now vs the shadow ledger on this Mac mini
  try {
    const { recap } = await import("../lib/recap.js"), J = JSON.parse(fs.readFileSync(path.join(SIM, "data", "shadow.json"), "utf8")), R = recap(Array.isArray(J) ? J : J.rows || []).total;
    const T = (await (await fetch("https://quantumforge.app/api/track", { signal: AbortSignal.timeout(10000) })).json()).track;
    const age = Math.round((Date.now() - T.at) / 60000);
    chk(T.tp1, R.tp1, 0.03, `/track-record TP1 ${pct(T.tp1)} (n ${T.tp1N}) · ledger ${pct(R.tp1)} (n ${R.tp1N})`);
    chk(T.avgRet, R.avg, 0.005, `/track-record rata²/trade ${sp(T.avgRet)} · ledger ${sp(R.avg)}`);
    chk(T.pf, R.pf, 0.1, `/track-record PF ${T.pf ? T.pf.toFixed(2) : "—"} · ledger ${R.pf ? R.pf.toFixed(2) : "—"}`);
    console.log(`  (track dipublikasi ${age} menit lalu; selisih kecil wajar karena update tiap jam)`);
  } catch (e) { console.log("  ?   /track-record tidak bisa dicek:", e.message); }
}

console.log(fails.length ? `\nGAGAL — jangan deploy:\n  - ${fails.join("\n  - ")}` : `\nLULUS — boleh deploy${claimBad ? ` (tapi ${claimBad} klaim publik beda dari data)` : ""}. Backtest, bukan jaminan.`);
process.exit(fails.length ? 1 : 0);
