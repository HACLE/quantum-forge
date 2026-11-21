// Promotion list for /lab: a Tower agent that passed in the live Scout Tower (>= 5 days, n >= 30, Elite) AND passed
// Academy's walk-forward backtest. Only writes a proposal file for a human to review. Never touches worker.js.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readGraduates, savePromotions, wilsonLo } from "../lib/academy.js";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, "data");
let scout = null; try { scout = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "scout", "state.json"), "utf8")); } catch (_) {}
const out = [];
for (const g of readGraduates(DATA_DIR).filter(x => x.fromTower)) {
  const a = scout && scout.agents.find(x => x.id === g.towerId); if (!a) continue;
  const n = a.w + a.l, lo = wilsonLo(a.w, n);
  out.push({ filterKey: g.filterKey, filterLabel: `${g.id} · ${g.filterLabel}`, liveN: n, liveWr: n ? a.w / n : null, liveWilsonLo: lo, academyTp1Lo: g.tp1Lo, academyTest: g.test,
    status: "LOLOS TOWER + ACADEMY", detail: `Lulus di Scout Tower (live) dan lulus uji historis Academy.` });
}
out.sort((a, b) => (b.liveWilsonLo || 0) - (a.liveWilsonLo || 0));
savePromotions(DATA_DIR, out);
console.log(`Usulan /lab: ${out.length} agent lulus Tower DAN Academy. Hanya usulan untuk ditinjau manusia; worker.js tidak pernah diubah otomatis.`);
