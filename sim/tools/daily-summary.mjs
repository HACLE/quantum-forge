// Daily summary written by a LOCAL AI on the Mac mini (Ollama, no Claude credits).
// Facts are collected by code from real files (never by the model); the model only turns them into 5 short points.
// Every number in the summary also appears in the FACTS block underneath, so it can be checked.
// Output: reports/summary-latest.md + reports/summary-YYYY-MM-DD.md + data/summary-latest.json (shown on /lab)
// Usage: node --no-warnings tools/daily-summary.mjs    (env OLLAMA_MODEL, default llama3)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url))), DATA = path.join(ROOT, "data"), REP = path.join(ROOT, "reports");
const MODEL = process.env.OLLAMA_MODEL || "llama3", day = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
const J = f => { try { return JSON.parse(fs.readFileSync(path.join(DATA, f), "utf8")); } catch (_) { return null; } };
const P = x => x == null ? "—" : (x * 100).toFixed(1) + "%", A = x => x == null ? "—" : (x >= 0 ? "+" : "") + (x * 100).toFixed(2) + "%";

const facts = [];
// arena
try { const st = J("state.json"), ag = Object.values(st.agents), w = ag.reduce((a, s) => a + s.stats.wins, 0), l = ag.reduce((a, s) => a + s.stats.losses, 0);
  facts.push(`Arena 25 agent: win rate ${P(w / Math.max(1, w + l))} dari ${w + l} trade selesai.`); } catch (_) {}
// shadow ledger (real published signals)
try { const { recap } = await import("../lib/recap.js"); const s = J("shadow.json"), r = recap(Array.isArray(s) ? s : s.rows);
  facts.push(`Sinyal QF asli (1x): ${r.total.n} selesai, win rate ${P(r.total.wr)}, rata-rata ${A(r.total.avg)} per trade${r.total.n < 30 ? " (n kecil)" : ""}.`);
  for (const x of r.bySide) facts.push(`Sinyal QF ${x.k}: n ${x.n}, win rate ${P(x.wr)}${x.n < 30 ? " (n kecil)" : ""}.`);
  if (r.byKronos && r.byKronos.length) for (const x of r.byKronos) facts.push(`${x.k}: n ${x.n}, win rate ${P(x.wr)}${x.n < 30 ? " (n kecil)" : ""}.`);
  facts.push(`Sinyal yang sudah dinilai Kronos: ${r.kronosScored || 0}.`); } catch (_) {}
// hourly self-learning
try { const f = fs.readdirSync(path.join(DATA, "hourly-learning")).sort().at(-1), e = fs.readFileSync(path.join(DATA, "hourly-learning", f), "utf8").trim().split("\n").at(-1), h = JSON.parse(e);
  facts.push(`Review per jam terakhir (${h.hour}): skill agent ${h.agents.verdict} (${P(h.agents.wrPrev)} → ${P(h.agents.wrNow)}), rumus QF ${h.qf.verdict}.`); } catch (_) {}
// WR filter study
try { const w = J("wr-filters.json"), pass = w.singles.concat(w.pairs).filter(s => s.verdict === "LOLOS");
  facts.push(`Uji filter WR (backtest, 3 bulan terakhir): dasar ${P(w.base.test.wr)} (n ${w.base.test.n}). Filter LOLOS: ${pass.length ? pass.map(s => `${s.name} ${P(s.test.wr)} n ${s.test.n}`).join("; ") : "belum ada"}.`);
  const best = w.singles[0]; if (best) facts.push(`Filter terbaik: ${best.name}, WR ${P(best.test.wr)} (n ${best.test.n}), status ${best.verdict}.`); } catch (_) {}
// winrate lab 7 ideas
try { const w = J("winrate-lab.json"), ok = w.ideas.filter(i => /LOLOS/.test(i.verdict)); facts.push(`Uji 7 ide: ${ok.length ? ok.map(i => i.title + " (" + i.verdict + ")").join("; ") : "tidak ada yang lolos"}.`); } catch (_) {}
// weekly report
try { const w = J("reports/weekly-latest.json"); if (w) facts.push(`Laporan mingguan ${w.day}: ${w.helpful.length} rule membantu, ${w.harmful.length} rule merugikan (n ≥ 30).`); } catch (_) {}
// health
try { const log = fs.readFileSync(path.join(ROOT, "logs", "watchdog.log"), "utf8").trim().split("\n").filter(l => l.includes(new Date(Date.now()).toLocaleDateString("en-GB", { timeZone: "Asia/Jakarta" }))); const p = log.filter(l => /PROBLEM/.test(l)).length; facts.push(`Watchdog hari ini: ${p} masalah tercatat.`); } catch (_) {}
try { const d = path.join(ROOT, "backups-daily"), f = fs.readdirSync(d).filter(x => x.endsWith(".tar.gz")).map(x => ({ x, m: fs.statSync(path.join(d, x)).mtimeMs })).sort((a, b) => b.m - a.m)[0];
  facts.push(f ? `Backup lokal terakhir: ${f.x} (${Math.round((Date.now() - f.m) / 3600000)} jam lalu).` : "Backup lokal: belum ada."); } catch (_) { facts.push("Backup lokal: belum ada."); }

const prompt = `Kamu analis trading. Tulis ringkasan pagi dalam Bahasa Indonesia, tepat 5 poin bullet singkat (maks 25 kata per poin).
ATURAN KERAS: hanya pakai angka yang ada di FAKTA. Jangan menambah angka, jangan menebak, jangan menjanjikan profit atau win rate.
Bila ada "(n kecil)", sebut bahwa datanya belum cukup. Poin terakhir: satu hal yang perlu diputuskan/dicek pemilik (atau "tidak ada yang perlu diputuskan").

FAKTA:
${facts.map(f => "- " + f).join("\n")}`;

let text = null, err = null;
try {
  const r = await fetch("http://127.0.0.1:11434/api/generate", { method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(240000),
    body: JSON.stringify({ model: MODEL, prompt, stream: false, options: { temperature: 0.2, num_predict: 400 } }) });
  const d = await r.json(); text = (d.response || "").trim() || null; if (!text) err = d.error || "empty";
} catch (e) { err = e.message; }

// guard: every number the model wrote must exist in the facts, otherwise flag it
const nums = s => (s.match(/\d+(?:[.,]\d+)?/g) || []).map(x => x.replace(",", "."));
const factNums = new Set(nums(facts.join(" ")));
const unknown = text ? [...new Set(nums(text))].filter(n => !factNums.has(n) && !/^[1-5]$/.test(n)) : [];
const md = `# Ringkasan pagi — ${day}\n\n_Ditulis AI lokal (${MODEL}) di Mac mini, tanpa kredit Claude._${unknown.length ? `\n\n⚠️ Angka tidak ditemukan di fakta: ${unknown.join(", ")} — abaikan angka itu.` : ""}\n\n${text || "(AI lokal tidak tersedia: " + err + ")"}\n\n## Fakta (dihitung kode dari data asli)\n${facts.map(f => "- " + f).join("\n")}\n`;
fs.mkdirSync(REP, { recursive: true });
fs.writeFileSync(path.join(REP, `summary-${day}.md`), md); fs.writeFileSync(path.join(REP, "summary-latest.md"), md);
fs.writeFileSync(path.join(DATA, "summary-latest.json"), JSON.stringify({ at: Date.now(), day, model: MODEL, text, error: err, unknown, facts }));
console.log(md);
