// SHORT backtest over windows that contain a REAL BTC uptrend (lab only, never touches worker.js).
// Uses the whole local 1H archive, finds BTC bull stretches (BTC EMA25 > EMA99 for >= 5 days in a row)
// and reports QF SHORT signals inside vs outside them: as-published SHORTs and "SHORT on every coin".
// Output: data/short-uptrend.json + reports/short-uptrend.md
// Usage: node --no-warnings tools/qf-short-uptrend.mjs [days=365]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildSamples } from "../lib/replay.js";
import { levels, simulate, summarize, DEFAULT } from "../lib/qfsim.js";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const days = +(process.argv[2] || 365), H = 3600000, D = 24 * H, MIN_D = 5;
const { K, samples: raw, btc } = buildSamples(days);
const samples = raw.map(x => ({ ...x, sig: { ...x.I, ...levels(x.I, DEFAULT) } }));
const V = { exit: "ladder", sl: "qf", ttl: 24, hold: 72 };

// bull stretches from the replay's own BTC flag (sampled every 6h)
const stretches = []; let cur = null;
for (const x of samples) {
  if (x.btcUp) { if (!cur) cur = { from: x.T, to: x.T }; else cur.to = x.T; }
  else if (cur) { stretches.push(cur); cur = null; }
}
if (cur) stretches.push(cur);
const bulls = [...new Map(stretches.map(s => [s.from, s])).values()].filter(s => s.to - s.from >= MIN_D * D);
const btcAt = T => { const r = btc.find(b => b[0] >= T); return r ? r[4] : null; };
const inBull = T => bulls.some(s => T >= s.from && T <= s.to);

const res = (pick, filt) => samples.filter(filt).map(x => ({ ...simulate(K[x.s], x.i, pick(x.sig), x.sig.atr, V), x }));
const pubShort = x => x.sig.side === "SHORT";
const rows = {
  "SHORT dipublikasi · dalam bull stretch": summarize(res(s => s.pub, x => pubShort(x) && inBull(x.T))),
  "SHORT dipublikasi · BTC up (semua)": summarize(res(s => s.pub, x => pubShort(x) && x.btcUp)),
  "SHORT dipublikasi · BTC down": summarize(res(s => s.pub, x => pubShort(x) && !x.btcUp)),
  "SHORT di semua koin · dalam bull stretch": summarize(res(s => s.short, x => inBull(x.T))),
  "SHORT di semua koin · di luar bull stretch": summarize(res(s => s.short, x => !inBull(x.T))),
  "LONG dipublikasi · dalam bull stretch (pembanding)": summarize(res(s => s.pub, x => !pubShort(x) && inBull(x.T))),
};
const per = bulls.map(s => {
  const a = btcAt(s.from), b = btcAt(s.to);
  return { from: s.from, to: s.to, days: +((s.to - s.from) / D).toFixed(1), btcChg: a && b ? b / a - 1 : null,
    pubShort: summarize(res(z => z.pub, x => pubShort(x) && x.T >= s.from && x.T <= s.to)),
    allShort: summarize(res(z => z.short, x => x.T >= s.from && x.T <= s.to)) };
});
// calendar months where BTC rose >= +5% (a second, independent definition of "real uptrend")
const months = {}; for (const b of btc) { const m = new Date(b[0] + 7 * H).toISOString().slice(0, 7); (months[m] = months[m] || [b[4], b[4]])[1] = b[4]; }
const upMonths = Object.entries(months).filter(([, [a, b]]) => b / a - 1 >= 0.05).map(([m, [a, b]]) => ({ m, chg: b / a - 1 }));
const inUpMonth = T => upMonths.some(u => new Date(T + 7 * H).toISOString().slice(0, 7) === u.m);
rows["SHORT dipublikasi · bulan BTC naik ≥ 5%"] = summarize(res(s => s.pub, x => pubShort(x) && inUpMonth(x.T)));
rows["SHORT dipublikasi · bulan lainnya"] = summarize(res(s => s.pub, x => pubShort(x) && !inUpMonth(x.T)));
rows["SHORT di semua koin · bulan BTC naik ≥ 5%"] = summarize(res(s => s.short, x => inUpMonth(x.T)));
const perMonth = upMonths.map(u => ({ ...u, pubShort: summarize(res(s => s.pub, x => pubShort(x) && new Date(x.T + 7 * H).toISOString().slice(0, 7) === u.m)) }));
const out = { at: Date.now(), days, samples: samples.length, from: btc[0][0], to: btc[btc.length - 1][0], bullStretches: per, upMonths: perMonth, rows };
fs.writeFileSync(path.join(ROOT, "data", "short-uptrend.json"), JSON.stringify(out));

const P = x => x == null || !isFinite(x) ? "—" : (x * 100).toFixed(1) + "%", S = x => x == null || !isFinite(x) ? "—" : (x >= 0 ? "+" : "") + (x * 100).toFixed(2) + "%";
const dt = t => new Date(t + 7 * H).toISOString().slice(0, 10);
const small = n => n < 30 ? " · n kecil" : "";
let md = `# SHORT saat BTC uptrend — backtest lab\n\nArsip ${dt(out.from)} → ${dt(out.to)} (${days} hari, ${samples.length} sampel replay 6 jam). 1x, fee termasuk, ladder seperti kartu. Bukan janji hasil.\n\n## Ringkasan\n| Kelompok | n terisi | Win rate | Rata-rata/trade | PF |\n|---|---|---|---|---|\n`;
for (const [k, v] of Object.entries(rows)) md += `| ${k} | ${v.trades}${small(v.trades)} | ${P(v.wr)} | ${S(v.avg)} | ${v.pf == null ? "—" : v.pf.toFixed(2)} |\n`;
md += `\n## Bull stretch BTC (EMA25 > EMA99 ≥ ${MIN_D} hari)\n| Periode | Hari | BTC | SHORT dipublikasi (n · WR · avg) | SHORT semua koin (n · WR · avg) |\n|---|---|---|---|---|\n`;
for (const s of per) md += `| ${dt(s.from)} → ${dt(s.to)} | ${s.days} | ${S(s.btcChg)} | ${s.pubShort.trades} · ${P(s.pubShort.wr)} · ${S(s.pubShort.avg)}${small(s.pubShort.trades)} | ${s.allShort.trades} · ${P(s.allShort.wr)} · ${S(s.allShort.avg)}${small(s.allShort.trades)} |\n`;
if (!per.length) md += `| — | — | — | tidak ada bull stretch ≥ ${MIN_D} hari di arsip | |\n`;
md += `\n## Bulan dengan BTC naik ≥ 5%\n| Bulan | BTC | SHORT dipublikasi (n · WR · avg) |\n|---|---|---|\n`;
for (const u of perMonth) md += `| ${u.m} | ${S(u.chg)} | ${u.pubShort.trades} · ${P(u.pubShort.wr)} · ${S(u.pubShort.avg)}${small(u.pubShort.trades)} |\n`;
fs.mkdirSync(path.join(ROOT, "reports"), { recursive: true });
fs.writeFileSync(path.join(ROOT, "reports", "short-uptrend.md"), md);
console.log(md);
