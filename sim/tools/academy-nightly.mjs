// Academy job (hourly, 24/7). Candidates come ONLY from the Scout Tower: an agent must have lived there >= 5 days,
// be judged (n >= 30 closed trades) and sit on the Elite floor. No generated configs. Each new candidate's genome is
// then walk-forward tested once on unseen history (4 gates). PAPER / backtest only. Never touches worker.js.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runTowerAcademy, saveNight, MIN_TOWER_DAYS, TOWER_MIN_N } from "../lib/academy.js";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, "data");
const DAYS = +process.env.ACADEMY_DAYS || 180;

const t0 = Date.now();
const academy = runTowerAcademy(DATA_DIR, DAYS);
const T = academy.tower, grads = academy.candidates.filter(c => c.graduated);
saveNight(DATA_DIR, { n: academy.candidates.length, at: Date.now() }, academy);
console.log(`${new Date().toISOString()} Scout Tower: ${T.agents} agent, tertua ${T.oldestDays} hari (syarat masuk Academy: >= ${MIN_TOWER_DAYS} hari, n >= ${TOWER_MIN_N}, Elite, WR teruji >= 50%, PF >= 1.3, profit, DD <= 20%, 0 likuidasi, bukan 1 trade hoki). Memenuhi sekarang: ${T.eligibleNow}.`);
console.log(`Academy: ${academy.candidates.length} kandidat tercatat, ${grads.length} lulus (4 gate + IPK >= 3.85).`);
for (const g of grads) console.log(`  LULUS ${g.id} [${g.filterLabel}] win rate teruji ${(g.tp1Lo * 100).toFixed(1)}% n=${g.test.trades} PF=${g.test.pf?.toFixed(2)}`);
console.log(`Selesai dalam ${Math.round((Date.now() - t0) / 1000)}s.`);
