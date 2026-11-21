// Turns LAB results into a DRAFT of worker.js for the user to approve. Never edits ../worker.js itself.
// Output: sim/proposals/worker-draft-YYYY-MM-DD.js  +  worker-draft-YYYY-MM-DD.md (what changed, evidence, diff)
// Only evidence-backed items become code:
//   - suggestions with an id from the 1-year backtest (no-long-btc-up, min-rr)
//   - daily QF proposals with status LOLOS of the form "Skip LONG|SHORT saat BTC <regime>"
// Rule filters from the agent journal are listed in the report but need a human to write them.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const SIM = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const WORKER = path.join(SIM, "..", "worker.js"), OUT = path.join(SIM, "proposals");
const day = t => new Date(t + 7 * 3600000).toISOString().slice(0, 10);

const ANCHOR_REG = "  return { name, chg4h, chg24h };";
const ANCHOR_SHORT = "      out.push({\n        ...gS,";
const ANCHOR_LONG = "    const gL = gradeSignal({";

function patches(sugs, props) {
  const P = [];
  const ids = new Set((sugs || []).map(s => s.id).filter(Boolean));
  const ev = id => ((sugs || []).find(s => s.id === id) || {}).evidence || "";
  const skips = ((props && props.proposals) || []).filter(p => p.status === "LOLOS").map(p => [p, /^Skip (LONG|SHORT) saat BTC (UP|DOWN|RANGE|CRASH)$/.exec(p.title)]).filter(x => x[1]);
  if (ids.has("no-long-btc-up")) P.push({ id: "no-long-btc-up", title: "Jangan kirim LONG saat tren BTC 1H naik (EMA25 > EMA99)", evidence: ev("no-long-btc-up"),
    long: "    if (reg && reg.up) continue;   // LAB " + day(Date.now()) + ": no LONG while BTC 1H trends up (backtest)\n" });
  if (ids.has("min-rr")) P.push({ id: "min-rr", title: "Buang kartu dengan R:R ke TP1 < 0.15", evidence: ev("min-rr"),
    short: "      if (Math.abs(st1 - sAvg) / Math.max(1e-12, sAvg * r) < 0.15) continue;   // LAB: R:R TP1 < 0.15 almost always loses\n",
    long: "    if (Math.abs(tp1 - avg) / Math.max(1e-12, Math.abs(avg - sl)) < 0.15) continue;   // LAB: R:R TP1 < 0.15 almost always loses\n" });
  for (const [p, m] of skips) {
    const line = `if (reg && reg.name === "${m[2]}") continue;   // LAB: ${p.title} (n=${p.n}, lolos in- & out-of-sample)\n`;
    P.push({ id: "skip-" + m[1].toLowerCase() + "-" + m[2].toLowerCase(), title: p.title, evidence: `n=${p.n} · in-sample ${pc(p.wrIS)} vs ${pc(p.baseIS)} · out-of-sample ${pc(p.wrOOS)} vs ${pc(p.baseOOS)}`,
      [m[1] === "LONG" ? "long" : "short"]: (m[1] === "LONG" ? "    " : "      ") + line });
  }
  return P;
}
const pc = x => x == null ? "—" : Math.round(x * 100) + "%";

/** build today's draft; returns { day, items, manual, file, md } or null when nothing qualifies */
export function buildDraft(sugs, props, now = Date.now()) {
  const P = patches(sugs, props);
  const manual = ((props && props.proposals) || []).filter(p => p.status === "LOLOS" && p.rule).map(p => p.title);
  if (!P.length && !manual.length) return null;
  let src = fs.readFileSync(WORKER, "utf8");
  const REG_UP = "  return { name, chg4h, chg24h, up };";   // worker 1.5+ already exposes BTC trend `up`
  for (const a of [ANCHOR_SHORT, ANCHOR_LONG]) if (!src.includes(a)) throw new Error("worker.js changed: anchor not found → " + a.trim().slice(0, 40));
  if (!src.includes(REG_UP) && !src.includes(ANCHOR_REG)) throw new Error("worker.js changed: anchor not found → " + ANCHOR_REG.trim().slice(0, 40));
  if (P.some(p => p.long && p.long.includes("reg.up")) && !src.includes(REG_UP)) src = src.replace(ANCHOR_REG, REG_UP);
  const sh = P.map(p => p.short).filter(Boolean).join(""), lg = P.map(p => p.long).filter(Boolean).join("");
  if (sh) src = src.replace(ANCHOR_SHORT, sh + ANCHOR_SHORT);
  if (lg) src = src.replace(ANCHOR_LONG, lg + ANCHOR_LONG);
  fs.mkdirSync(OUT, { recursive: true });
  const d = day(now), file = path.join(OUT, `worker-draft-${d}.js`), mdf = path.join(OUT, `worker-draft-${d}.md`);
  fs.writeFileSync(file, src);
  let diff = ""; try { execFileSync("diff", ["-u", WORKER, file]); } catch (e) { diff = String(e.stdout || ""); }
  const md = [`# Draft worker.js — ${d}`, "", "Status: **MENUNGGU PERSETUJUAN** — worker.js asli belum diubah.", "",
    "## Perubahan", ...P.map(p => `- **${p.title}** — ${p.evidence}`), ...(P.length ? [] : ["- (tidak ada perubahan kode otomatis)"]), "",
    ...(manual.length ? ["## Lolos uji, perlu ditulis manual", ...manual.map(t => "- " + t), ""] : []),
    "## Catatan", "- Kartu yang terfilter tidak diganti coin lain, jadi satu scan bisa menampilkan kurang dari 6 kartu.", "",
    "## Diff", "```diff", diff.trim(), "```", ""].join("\n");
  fs.writeFileSync(mdf, md);
  return { day: d, items: P.map(p => ({ id: p.id, title: p.title, evidence: p.evidence })), manual, file: path.relative(SIM, file), md: path.relative(SIM, mdf), at: now };
}

export function listDrafts() {
  let f = []; try { f = fs.readdirSync(OUT).filter(x => /^worker-draft-\d{4}-\d{2}-\d{2}\.md$/.test(x)).sort().reverse(); } catch (_) {}
  return f.slice(0, 10).map(x => {
    const t = fs.readFileSync(path.join(OUT, x), "utf8");
    return { day: x.slice(13, 23), md: "proposals/" + x, js: "proposals/" + x.replace(".md", ".js"), items: [...t.matchAll(/^- \*\*(.+?)\*\* — (.*)$/gm)].map(m => ({ title: m[1], evidence: m[2] })), approved: /Status: \*\*DISETUJUI/.test(t) };
  });
}
