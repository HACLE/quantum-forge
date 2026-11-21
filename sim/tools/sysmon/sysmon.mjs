// Monitor beban Mac mini (CPU per core, suhu, RAM, swap, GPU, disk). Hanya localhost.
// Jalankan: node sim/tools/sysmon/sysmon.mjs  → http://127.0.0.1:8795
import http from "node:http";
import os from "node:os";
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const PORT = parseInt(process.env.SYSMON_PORT || "8795", 10);
const run = (cmd, args) => new Promise(r => execFile(cmd, args, { timeout: 3000 }, (e, out) => r(e ? "" : out)));
const sysctl = async k => (await run("/usr/sbin/sysctl", ["-n", k])).trim();

const P_CORES = parseInt(await sysctl("hw.perflevel0.logicalcpu"), 10) || 0;
const E_CORES = parseInt(await sysctl("hw.perflevel1.logicalcpu"), 10) || 0;
const CHIP = await sysctl("machdep.cpu.brand_string");
const PAGE = parseInt(await sysctl("hw.pagesize"), 10) || 16384;

let prev = os.cpus().map(c => c.times);
function coreUsage() {
  const now = os.cpus().map(c => c.times);
  const res = now.map((t, i) => {
    const p = prev[i] || t;
    const busy = (t.user - p.user) + (t.nice - p.nice) + (t.sys - p.sys) + (t.irq - p.irq);
    const total = busy + (t.idle - p.idle);
    return total > 0 ? Math.round((busy / total) * 100) : 0;
  });
  prev = now;
  // Apple Silicon: cluster E dulu (cpu0..E-1), lalu P
  return res.map((pct, i) => ({ id: i, type: E_CORES && P_CORES ? (i < E_CORES ? "E" : "P") : "", pct }));
}

async function temps() {
  try {
    const t = JSON.parse(await run(path.join(DIR, "temps"), []) || "{}");
    const die = Object.entries(t).filter(([k]) => /tdie/.test(k)).map(([, v]) => v);
    const ssd = Object.entries(t).filter(([k]) => /NAND/i.test(k)).map(([, v]) => v);
    if (!die.length) return null;
    return {
      cpuMax: Math.max(...die),
      cpuAvg: Math.round(die.reduce((a, b) => a + b, 0) / die.length * 10) / 10,
      ssd: ssd.length ? Math.max(...ssd) : null,
    };
  } catch { return null; }
}

async function memory() {
  const vm = await run("/usr/bin/vm_stat", []);
  const pg = k => parseInt((vm.match(new RegExp(k + ":\\s+(\\d+)")) || [])[1] || 0, 10) * PAGE;
  const used = pg("Pages active") + pg("Pages wired down") + pg("Pages occupied by compressor");
  const sw = await sysctl("vm.swapusage");
  const mb = k => parseFloat((sw.match(new RegExp(k + " = ([\\d.]+)M")) || [])[1] || 0) * 1048576;
  const pressure = parseInt(((await run("/usr/bin/memory_pressure", ["-Q"])).match(/(\d+)%/) || [])[1] || "0", 10);
  return { total: os.totalmem(), used, swapUsed: mb("used"), swapTotal: mb("total"), freePct: pressure };
}

async function gpu() {
  const m = (await run("/usr/sbin/ioreg", ["-r", "-c", "IOAccelerator", "-d", "1"])).match(/"Device Utilization %"=(\d+)/);
  return m ? parseInt(m[1], 10) : null;
}

async function disk() {
  const l = (await run("/bin/df", ["-k", "/System/Volumes/Data"])).trim().split("\n")[1]?.split(/\s+/);
  return l ? { total: +l[1] * 1024, used: (+l[1] - +l[3]) * 1024 } : null;
}

async function topProcs() {
  const out = await run("/bin/ps", ["-Aceo", "pcpu=,rss=,comm=", "-r"]);
  return out.trim().split("\n").slice(0, 6).map(l => {
    const m = l.trim().match(/^([\d.]+)\s+(\d+)\s+(.+)$/);
    return m ? { cpu: +m[1], rss: +m[2] * 1024, name: m[3] } : null;
  }).filter(Boolean);
}

async function snapshot() {
  const [t, mem, g, d, procs] = await Promise.all([temps(), memory(), gpu(), disk(), topProcs()]);
  const cores = coreUsage();
  return {
    chip: CHIP, host: os.hostname(), uptime: os.uptime(), load: os.loadavg(),
    cpu: Math.round(cores.reduce((a, c) => a + c.pct, 0) / cores.length), cores,
    temp: t, mem, gpu: g, disk: d, procs, ts: Date.now(),
  };
}

http.createServer(async (req, res) => {
  if (req.url === "/api/stats") {
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
    return res.end(JSON.stringify(await snapshot()));
  }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(readFileSync(path.join(DIR, "index.html")));
}).on("error", e => {
  if (e.code === "EADDRINUSE") { console.log(`Monitor sudah jalan → buka http://127.0.0.1:${PORT}`); process.exit(0); }
  throw e;
}).listen(PORT, "127.0.0.1", () => console.log(`Mac mini monitor: http://127.0.0.1:${PORT}`));
