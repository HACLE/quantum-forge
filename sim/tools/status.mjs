// One-screen health summary of QF on the Mac mini — no Claude needed.  Usage: node tools/status.mjs
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const SIM = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), DATA = path.join(SIM, "data"), LOGS = path.join(SIM, "logs");
const G = s => `\x1b[32m${s}\x1b[0m`, R = s => `\x1b[31m${s}\x1b[0m`, Y = s => `\x1b[33m${s}\x1b[0m`, D = s => `\x1b[2m${s}\x1b[0m`;
const ago = ms => ms == null ? "—" : ms < 3600000 ? Math.round(ms / 60000) + " min" : ms < 172800000 ? (ms / 3600000).toFixed(1) + " h" : Math.round(ms / 86400000) + " d";
const mtime = f => { try { return Date.now() - fs.statSync(f).mtimeMs; } catch (_) { return null; } };
const read = f => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (_) { return null; } };
const tail = (f, n = 1) => { try { return fs.readFileSync(f, "utf8").trim().split("\n").slice(-n).join("\n"); } catch (_) { return ""; } };
const line = (ok, name, msg) => console.log(`${ok === true ? G("●") : ok === false ? R("●") : Y("●")} ${name.padEnd(22)} ${msg}`);

console.log(`\nQUANTUM FORGE · status ${new Date().toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB\n`);

// launchd jobs
let ll = ""; try { ll = execFileSync("launchctl", ["list"]).toString(); } catch (_) {}
const JOBS = [["agent-arena", "arena server (24/7)"], ["lab-watchdog", "watchdog (5 min)"], ["lab-nightly", "nightly LAB 02:30"], ["backup-hourly", "backup tiap jam :07"],
  ["qflab-monitor", "akurasi 7 hari (tiap jam)"], ["qflab-nightly", "QF lab malam 01:30"], ["backup", "backup GDrive 03:30"], ["forge-vision", "Forge Vision (24/7)"]];
console.log(D("— services"));
for (const [id, label] of JOBS) {
  const m = new RegExp("^(\\S+)\\s+(\\S+)\\s+app\\.quantumforge\\." + id.replace("-", "\\-") + "$", "m").exec(ll);
  if (!m) { line(id === "backup-hourly" ? null : false, label, id === "backup-hourly" ? "belum dipasang → bash sim/scripts/install-backup-hourly.sh" : "tidak terpasang"); continue; }
  const pid = m[1] !== "-" ? m[1] : null, code = +m[2];
  line(pid ? true : code === 0, label, pid ? "jalan (pid " + pid + ")" : "terakhir exit " + code);
}

// endpoints
console.log(D("\n— endpoints"));
for (const [name, url] of [["arena lokal", "http://127.0.0.1:8787/login"], ["tunnel arena", "https://arena.quantumforge.app/login"], ["quantumforge.app", "https://quantumforge.app/favicon.png"]]) {
  try { const r = await fetch(url, { signal: AbortSignal.timeout(8000), redirect: "manual" }); line(r.status < 400, name, "HTTP " + r.status); }
  catch (e) { line(false, name, "tidak bisa dihubungi (" + (e.cause && e.cause.code || e.name) + ")"); }
}

// data freshness
console.log(D("\n— data & laporan (umur file)"));
for (const [name, f, maxH] of [["state arena", "data/state.json", 1], ["journal", "data/journal.json", 2], ["shadow ledger", "data/shadow.json", 2],
  ["nightly report", "reports/latest.md", 26], ["backtest 1 tahun", "data/backtest-1y.json", 26], ["WR filters", "data/wr-filters.json", 26],
  ["grade validation", "data/grade-compare.json", 24 * 8], ["weekly report", "data/reports/weekly-latest.json", 24 * 8]]) {
  const a = mtime(path.join(SIM, f)); line(a == null ? false : a < maxH * 3600000 ? true : null, name, a == null ? "belum ada" : ago(a) + " lalu");
}
const gc = read(path.join(DATA, "grade-compare.json"));
if (gc) { const o = gc.live; line(gc.ok, "grade A>B>C (OOS)", `A ${o.A.oos.wr}% · B ${o.B.oos.wr}% · C ${o.C.oos.wr}% TP1 dari yg entry (n ${o.A.oos.trades ?? o.A.oos.n}/${o.B.oos.trades ?? o.B.oos.n}/${o.C.oos.trades ?? o.C.oos.n} ${o.A.oos.trades != null ? "entry" : "sinyal"})`); }

// backups
console.log(D("\n— backup"));
const bk = read(path.join(os.homedir(), "QF-Backups", "last.json"));
if (!bk) line(false, "~/QF-Backups", "belum ada backup");
else line(!bk.errors.length && Date.now() - bk.at < 2 * 3600000 ? true : bk.archive ? null : false, "~/QF-Backups", `terakhir ${ago(Date.now() - bk.at)} lalu · ${bk.archive ? bk.archive.mb + " MB" : "gagal"} · ${bk.count.hourly} per jam, ${bk.count.daily} harian${bk.errors.length ? " · " + bk.errors.join(" | ") : ""}`);
const kvA = (() => { try { return Math.min(...fs.readdirSync(path.join(DATA, "kv-backups")).map(f => mtime(path.join(DATA, "kv-backups", f)))); } catch (_) { return null; } })();
line(kvA != null && kvA < 26 * 3600000, "salinan KV Cloudflare", kvA == null ? "belum ada" : ago(kvA) + " lalu");

// QF accuracy lab
try { const a = JSON.parse(fs.readFileSync(path.join(DATA, "lab", "accuracy.json"), "utf8"));
  line(a.alerts.length ? false : true, "akurasi 7 hari", a.alerts.length ? "ALERT · " + a.alerts.join(" | ") : `normal · TP1 ${(a.all.tp1 * 100).toFixed(1)}% n ${a.all.n}`); } catch (_) { line(null, "akurasi 7 hari", "belum ada"); }

// LAB daily digest (max 3 proposals, same as /lab)
try { const { qfRecs } = await import("../lib/recap.js"), J = read(path.join(DATA, "shadow.json")) || [], g = qfRecs(Array.isArray(J) ? J : J.rows || [], DATA).digest;
  console.log(D(`\n— usulan LAB hari ini (${g.day}, maks 3)`));
  for (const x of g.items) line(x.ok ? true : null, x.ok ? "siap dipasang" : "tunggu data", `${x.title} · n ${x.n} · Wilson bawah ${x.lo == null ? "—" : (x.lo * 100).toFixed(1) + "%"}`);
  if (!g.items.length) line(null, "usulan LAB", "belum ada");
} catch (e) { line(null, "usulan LAB", "gagal: " + e.message); }

// disk + recent problems
console.log(D("\n— lain-lain"));
try { const df = execFileSync("df", ["-h", os.homedir()]).toString().trim().split("\n")[1].split(/\s+/); line(parseInt(df[4]) < 90, "disk", `${df[3]} kosong (${df[4]} terpakai)`); } catch (_) {}
const wd = tail(path.join(LOGS, "watchdog.log"), 1); if (wd) line(/RECOVERED|OK/i.test(wd) ? true : null, "watchdog terakhir", wd.slice(0, 110));
const ef = path.join(LOGS, "arena.err.log"), ea = mtime(ef), err = ea != null && ea < 6 * 3600000 ? tail(ef, 1) : "";   // only errors from the last 6 h
line(err ? null : true, "error arena (6 jam)", err ? D(err.slice(0, 110)) : "tidak ada");
console.log("");
