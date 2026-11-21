// Hourly backup on the Mac mini -> ~/QF-Backups (no Claude needed; run by launchd app.quantumforge.backup-hourly)
//   1) live Cloudflare KV (keys, users, stats, logs) via tools/kv-backup.mjs (read-only Cloudflare API, wrangler login on this Mac)
//   2) sim data (journal, shadow, state/brains, playbooks, reports, evolution, winrate, proposals) + worker.js
// Layout:  ~/QF-Backups/hourly/qf-YYYY-MM-DD_HH.tar.gz   (kept 48 h)
//          ~/QF-Backups/daily/qf-YYYY-MM-DD.tar.gz       (first good copy of each WIB day, kept 90 days)
//          ~/QF-Backups/last.json                        (status, read by tools/status.mjs)
// Secrets (sim/.env) and candles.db (re-downloadable, 70+ MB) are not included. Folder is chmod 700.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const SIM = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), ROOT = path.dirname(SIM);
const BASE = process.env.QF_BACKUP_DIR || path.join(os.homedir(), "QF-Backups");
const HOURLY = path.join(BASE, "hourly"), DAILY = path.join(BASE, "daily");
const H = 3600000, wib = new Date(Date.now() + 7 * H).toISOString(), day = wib.slice(0, 10), hour = wib.slice(11, 13);
for (const d of [BASE, HOURLY, DAILY]) { fs.mkdirSync(d, { recursive: true, mode: 0o700 }); fs.chmodSync(d, 0o700); }

const status = { at: Date.now(), kv: null, archive: null, errors: [] };
try {
  const out = execFileSync(process.execPath, ["--no-warnings", path.join(SIM, "tools", "kv-backup.mjs")], { timeout: 5 * 60000, stdio: ["ignore", "pipe", "pipe"] }).toString().trim();
  status.kv = out.split("\n").pop();
} catch (e) { status.errors.push("kv: " + String(e.stderr || e.message).trim().split("\n").pop()); }

const file = path.join(HOURLY, `qf-${day}_${hour}.tar.gz`);
try {
  execFileSync("tar", ["-czf", file + ".tmp", "-C", ROOT, "--exclude", "sim/data/candles.db*", "--exclude", "*.tmp", "--exclude", "sim/data/backups",
    ...["sim/data", "sim/reports", "sim/proposals", "worker.js"].filter(p => fs.existsSync(path.join(ROOT, p)))],
    { timeout: 10 * 60000, stdio: "ignore" });
  fs.renameSync(file + ".tmp", file); fs.chmodSync(file, 0o600);
  status.archive = { file, mb: +(fs.statSync(file).size / 1048576).toFixed(1) };
  const daily = path.join(DAILY, `qf-${day}.tar.gz`);
  if (!fs.existsSync(daily)) { fs.copyFileSync(file, daily); fs.chmodSync(daily, 0o600); status.daily = daily; }
} catch (e) { try { fs.unlinkSync(file + ".tmp"); } catch (_) {} status.errors.push("archive: " + e.message.split("\n")[0]); }

// rotation
const prune = (dir, maxAgeMs) => { for (const f of fs.readdirSync(dir)) { const p = path.join(dir, f); if (Date.now() - fs.statSync(p).mtimeMs > maxAgeMs) fs.unlinkSync(p); } };
try { prune(HOURLY, 48 * H); prune(DAILY, 90 * 24 * H); } catch (e) { status.errors.push("rotate: " + e.message); }
status.count = { hourly: fs.readdirSync(HOURLY).length, daily: fs.readdirSync(DAILY).length };
fs.writeFileSync(path.join(BASE, "last.json"), JSON.stringify(status, null, 1));
console.log(`${new Date().toISOString()} backup ${status.errors.length ? "WITH ERRORS " + status.errors.join(" | ") : "ok"} -> ${status.archive ? status.archive.file + " (" + status.archive.mb + " MB)" : "-"}`);
process.exit(status.archive ? 0 : 1);
