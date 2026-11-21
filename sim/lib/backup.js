// Hourly backup of performance data + agent playbooks -> data/backups/YYYY-MM-DDTHH/ (WIB), keeps the last 72.
import fs from "node:fs";
import path from "node:path";
const FILES = ["state.json", "journal.json", "shadow.json", "skips.json", "winrate-hourly.jsonl", "evolution-log.jsonl"], KEEP = 72;
export function hourlyBackup(dataDir, now = Date.now()) {
  const root = path.join(dataDir, "backups"), tag = new Date(now + 7 * 3600000).toISOString().slice(0, 13);
  const dir = path.join(root, tag);
  if (fs.existsSync(dir)) return null;
  fs.mkdirSync(dir, { recursive: true });
  for (const f of FILES) { const src = path.join(dataDir, f); if (fs.existsSync(src)) fs.copyFileSync(src, path.join(dir, f)); }
  const all = fs.readdirSync(root).filter(x => /^\d{4}-\d\d-\d\dT\d\d$/.test(x)).sort();
  for (const old of all.slice(0, Math.max(0, all.length - KEEP))) fs.rmSync(path.join(root, old), { recursive: true, force: true });
  return tag;
}
export function lastBackup(dataDir) {
  try { const a = fs.readdirSync(path.join(dataDir, "backups")).filter(x => /^\d{4}-\d\d-\d\dT\d\d$/.test(x)).sort(); return { last: a.at(-1) || null, count: a.length }; } catch (_) { return { last: null, count: 0 }; }
}
