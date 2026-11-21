// Watchdog for the Mac mini lab (launchd, every 5 min). Checks, never touches lab data:
//   arena  — local web server answers + engine still writing state (lastHistAt, every 5 min)
//   tunnel — cloudflared running and arena.quantumforge.app reachable
//   nightly report fresh · disk space
// On an arena failure it restarts the arena the safe way (launchctl kickstart -k; state persists),
// at most once per 15 min. Notifies via macOS notification only when something breaks / recovers,
// with a reminder every 6 h while a problem lasts. Log: logs/watchdog.log
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const STATE = path.join(ROOT, "logs", "watchdog.state.json");
const LOG = path.join(ROOT, "logs", "watchdog.log");
const ARENA = "app.quantumforge.agent-arena";
const PORT = process.env.PORT || 8787;
const MIN = 60000, now = Date.now();
const DRY = process.argv.includes("--dry");      // check + print only: no restart, no notification

let st = { problems: {}, lastRestart: 0 };
try { st = { ...st, ...JSON.parse(fs.readFileSync(STATE, "utf8")) }; } catch (_) {}
const log = m => { const line = `${new Date().toLocaleString("en-GB", { timeZone: "Asia/Jakarta" })} ${m}`; console.log(line); if (!DRY) fs.appendFileSync(LOG, line + "\n"); };
const sh = (cmd, args) => { try { return execFileSync(cmd, args, { encoding: "utf8", timeout: 20000 }); } catch (e) { return null; } };
const notify = (title, msg) => { if (DRY) return; sh("osascript", ["-e", `display notification ${JSON.stringify(msg)} with title ${JSON.stringify(title)} sound name "Basso"`]); };
async function http(url, ms = 8000) {
  try { const c = new AbortController(); const t = setTimeout(() => c.abort(), ms); const r = await fetch(url, { redirect: "manual", signal: c.signal }); clearTimeout(t); return r.status; }
  catch (_) { return 0; }
}

// ---- checks: each returns null (ok) or a short problem text ----
const checks = {};
checks.arena = async () => {
  const code = await http(`http://127.0.0.1:${PORT}/login`);
  if (!code || code >= 500) return `local server not answering (HTTP ${code || "none"})`;
  try {
    const s = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "state.json"), "utf8"));
    const age = (now - (s.lastHistAt || 0)) / MIN;
    if (age > 15) return `engine stalled — no equity update for ${Math.round(age)} min`;
  } catch (e) { return "state.json unreadable"; }
  return null;
};
checks.tunnel = async () => {
  if (!sh("pgrep", ["-f", "cloudflared tunnel"])) return "cloudflared not running (arena.quantumforge.app offline) — run: sudo launchctl kickstart -k system/com.cloudflare.cloudflared";
  const code = await http("https://arena.quantumforge.app/login", 12000);
  if (!code || code >= 500) {   // which hop failed: Wi-Fi (router) or ISP (internet)?
    const gw = (sh("route", ["-n", "get", "default"]) || "").match(/gateway: (\S+)/)?.[1];
    const ok = h => !!h && sh("ping", ["-c", "3", "-t", "5", h]) !== null;
    const where = !gw || !ok(gw) ? "router unreachable → Wi-Fi" : !ok("1.1.1.1") ? "router ok, internet down → ISP" : "router+internet ok → tunnel/Cloudflare";
    return `arena.quantumforge.app unreachable (HTTP ${code || "none"}) · ${where}`;
  }
  return null;
};
checks.vision = async () => {                       // FORGE VISION engine (launchd keeps it alive; we only report)
  const code = await http("http://127.0.0.1:8792/health", 5000);
  return code === 200 ? null : "Forge Vision engine not answering on :8792 — see logs/vision.err.log";
};
// freqtrade paper desk archived 2026-11-16 (plist in archive/launchd/) — no check
checks.nightly = async () => {
  const wibHour = new Date(now + 7 * 3600000).getUTCHours();
  try {
    const age = (now - fs.statSync(path.join(ROOT, "reports", "latest.md")).mtimeMs) / 3600000;
    if (age > 26 && wibHour >= 4) return `nightly report is ${Math.round(age)} h old — check logs/nightly.err.log`;
  } catch (_) { return "no nightly report yet"; }
  return null;
};
checks.disk = async () => {
  const out = sh("df", ["-k", ROOT]); if (!out) return null;
  const freeGB = +out.trim().split("\n").pop().split(/\s+/)[3] / 1048576;
  return freeGB < 5 ? `only ${freeGB.toFixed(1)} GB disk free` : null;
};

// ---- run ----
const results = {};
for (const [k, fn] of Object.entries(checks)) results[k] = await fn();

// arena down -> safe restart (state persists), max once per 15 min, then re-check
if (results.arena && now - st.lastRestart > 15 * MIN) {
  log(`arena problem: ${results.arena} -> restarting`);
  if (!DRY) {
    sh("launchctl", ["kickstart", "-k", `gui/${process.getuid()}/${ARENA}`]);
    st.lastRestart = now;
    await new Promise(r => setTimeout(r, 15000));
    const code = await http(`http://127.0.0.1:${PORT}/login`);
    if (code && code < 500) { log("arena restarted OK"); results.arena = null; notify("QF Watchdog", "Arena was down and has been restarted automatically."); }
    else results.arena += " · restart failed";
  }
}

for (const [k, prob] of Object.entries(results)) {
  const was = st.problems[k];
  if (prob && !was) { log(`PROBLEM ${k}: ${prob}`); notify(`QF Watchdog · ${k}`, prob); st.problems[k] = { since: now, notified: now, msg: prob }; }
  else if (prob && was) { if (now - was.notified > 6 * 60 * MIN) { notify(`QF Watchdog · ${k} (still)`, prob); was.notified = now; log(`STILL ${k}: ${prob}`); } was.msg = prob; }
  else if (!prob && was) { log(`RECOVERED ${k} after ${Math.round((now - was.since) / MIN)} min`); notify(`QF Watchdog · ${k}`, "Recovered ✅"); delete st.problems[k]; }
}
// every 30 min: small arena summary to Cloudflare KV, shown by the worker if the Mac mini / tunnel is down
if (!DRY && !results.arena && now - (st.lastSnap || 0) > 29 * MIN) {
  try {
    const s = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "state.json"), "utf8"));
    const { AGENTS } = await import("../lib/agents.js");
    const name = Object.fromEntries(AGENTS.map(a => [a.id, a.name]));
    const list = Object.entries(s.agents).map(([id, a]) => ({ name: name[id] || id, balance: Math.round(a.balance * 100) / 100 }));   // shortcut: balance only (no open P&L)
    const equity = list.reduce((t, a) => t + a.balance, 0), start = (s.startEquity || 1000) * list.length;
    const body = JSON.stringify({ at: now, equity, pnl: equity - start, top: list.sort((a, b) => b.balance - a.balance).slice(0, 10) });
    const key = fs.readFileSync(path.join(ROOT, "data", "vision.key"), "utf8").trim();
    const r = await fetch("https://quantumforge.app/api/arena-snapshot", { method: "POST", headers: { "x-vision-key": key, "content-type": "application/json" }, body, signal: AbortSignal.timeout(15000) });
    if (r.ok) st.lastSnap = now; else log(`snapshot push HTTP ${r.status}`);
  } catch (e) { log("snapshot push failed: " + e.message); }
}
st.lastRun = now; st.last = results;
if (DRY) console.log(JSON.stringify(results, null, 1));
else fs.writeFileSync(STATE, JSON.stringify(st));
// keep the log small
try { const L = fs.readFileSync(LOG, "utf8").split("\n"); if (L.length > 3000) fs.writeFileSync(LOG, L.slice(-2000).join("\n")); } catch (_) {}
