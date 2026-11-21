// Weekly digest for /lab (no Telegram, no AI wording): every line is built from a number in the lab files.
// Reads data/lab/{accuracy,gap,short-search,optuna,ab,funding}.json + academy files. Output: data/lab/digest.json
// Usage: node --no-warnings tools/qf-digest.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url))), DATA = path.join(ROOT, "data"), LAB = path.join(DATA, "lab"), WEEK = 7 * 86400000;
const rd = f => { try { return JSON.parse(fs.readFileSync(path.join(DATA, f), "utf8")); } catch (_) { return null; } };
const pc = x => x == null ? "—" : (x * 100).toFixed(1) + "%", now = Date.now(), S = [];
const sec = (title, lines) => { if (lines.length) S.push({ title, lines }); };

const acc = rd("lab/accuracy.json");
if (acc) sec("📡 Akurasi 7 hari (live)", [
  `Semua sinyal: TP1 ${pc(acc.all.tp1)} (n ${acc.all.n}) vs baseline backtest ${pc(acc.baseline.ALL.tp1)} — ${acc.all.status}.`,
  ...["LONG", "SHORT"].map(s => `${s}: TP1 ${pc(acc.side[s].tp1)} (n ${acc.side[s].n}) vs ${pc(acc.baseline[s].tp1)} — ${acc.side[s].status}.`),
  ...(acc.alerts.length ? [`⚠️ ${acc.alerts.length} alert aktif.`] : ["Tidak ada alert."])]);

const gap = rd("lab/gap.json");
if (gap) sec(`🔍 Kenapa live beda dari backtest (${gap.days} hari)`, gap.findings);

const ab = rd("lab/ab.json");
if (ab) sec("🧪 Uji maju usulan (shadow A/B)", ab.rows.length ? ab.rows.map(a => `${a.label}: usulan TP1 ${pc(a.prop.tp1)} (n ${a.prop.n}) vs live ${pc(a.live.tp1)} — ${a.verdict}.`) : [`Belum ada trade selesai; ${ab.pending} leg usulan sedang berjalan.`]);

const fu = rd("lab/funding.json");
if (fu) sec("💸 Funding rate × SHORT", fu.signals ? [...fu.buckets.map(b => `Funding ${b.name}: TP1 ${pc(b.tp1)} (n ${b.n}).`), fu.ready ? "Semua kelompok n ≥ 30." : "Data belum cukup (perlu n ≥ 30 per kelompok)."] : ["Belum ada sinyal SHORT selesai dengan data funding (mulai dicatat 15 Nov 2026)."]);

const ss = rd("lab/short-search.json"), op = rd("lab/optuna.json"), props = [];
if (ss) for (const [r, R] of Object.entries(ss.regimes)) if (R.proposal) props.push(`SHORT ${r}: ${R.proposal.name} — test TP1 ${pc(R.proposal.test.tp1)} (n ${R.proposal.test.n}) vs live ${pc(R.live.test.tp1)}.`);
if (op) for (const r of op.results) if (r.better) props.push(`Optuna ${r.side}: ${r.name} — test TP1 ${pc(r.best.tp1)} (n ${r.best.n}) vs live ${pc(r.live.tp1)}, fill ${pc(r.live.fill)} → ${pc(r.best.fill)}.`);
sec("📐 Usulan backtest aktif (bukan jaminan)", props.length ? props : ["Tidak ada usulan."]);

const st = rd("scout/state.json"), grads = rd("academy/graduates.json") || [], rec = rd("academy/recruits.json") || [];
if (st) { const A = st.agents, n = a => a.w + a.l, best = [...A].filter(a => n(a) >= 30).sort((a, b) => b.balance - a.balance)[0];
  sec("🏢 Scout Tower & Academy", [
    `${A.length} agent · tertua ${((now - Math.min(...A.map(a => a.born))) / 86400000).toFixed(1)} hari · ${A.filter(a => n(a) >= 30).length} sudah ≥ 30 trade.`,
    `Saldo rata-rata $${(A.reduce((s, a) => s + a.balance, 0) / A.length).toFixed(2)} (modal awal $1000)` + (best ? ` · tertinggi ${best.name} $${best.balance.toFixed(2)}.` : "."),
    `Kandidat Academy minggu ini: ${rec.filter(r => now - r.queuedAt < WEEK).length} · wisudawan minggu ini: ${grads.filter(g => now - g.bornAt < WEEK).length} · total alumni ${grads.length}.`,
    ...(grads.some(g => g.ipk != null) ? [`IPK tertinggi: ${[...grads].filter(g => g.ipk != null).sort((a, b) => b.ipk - a.ipk)[0].id} ${[...grads].filter(g => g.ipk != null).sort((a, b) => b.ipk - a.ipk)[0].ipk.toFixed(2)}.`] : [])]); }

fs.mkdirSync(LAB, { recursive: true });
fs.writeFileSync(path.join(LAB, "digest.json"), JSON.stringify({ at: now, from: now - WEEK, sections: S, note: "Semua angka diambil dari file lab; tidak ada yang dikarang. Backtest bukan jaminan." }));
for (const s of S) { console.log(s.title); for (const l of s.lines) console.log("  " + l); }
