// Quantum Forge Agent Arena — server. Zero dependencies (Node 20+).
//   ADMIN_PWD=... node server.js        (or put ADMIN_PWD in sim/.env)
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { Engine } from "./lib/engine.js";
import { AGENTS, describeAgent } from "./lib/agents.js";
import { getKlines } from "./lib/market.js";
import { spawn } from "node:child_process";
import { startAgentKeys } from "./lib/agentkeys.js";
import { suggestions } from "./lib/suggest.js";

/* ---------- backtest runner (historical replay of the QF signal, both versions) ---------- */
const BT = { running: false, startedAt: 0, finishedAt: 0, step: "", error: null };
const BT_JOBS = [["majors", "1.4.3"], ["majors", "1.4.4"], ["hot", "1.4.3"], ["hot", "1.4.4"]];
function runBacktests() {
  if (BT.running) return false;
  Object.assign(BT, { running: true, startedAt: Date.now(), error: null, step: "" });
  const jobs = [...BT_JOBS];
  const next = () => {
    const job = jobs.shift();
    if (!job) { BT.running = false; BT.finishedAt = Date.now(); BT.step = ""; return; }
    const [u, v] = job; BT.step = `${u} · v${v}`;
    const out = path.join(ROOT, "data", `backtest-${u}-${v}.json`);
    const p = spawn(process.execPath, [path.join(ROOT, "tools", "qf-backtest.mjs"), path.dirname(ROOT), u, out], { env: { ...process.env, QF_VERSION: v }, stdio: "ignore" });
    p.on("exit", code => { if (code) BT.error = `${u} v${v} exited ${code}`; next(); });
    p.on("error", e => { BT.error = String(e); next(); });
  };
  next();
  return true;
}

const ROOT = path.dirname(fileURLToPath(import.meta.url));

// minimal .env loader
try {
  for (const line of fs.readFileSync(path.join(ROOT, ".env"), "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
} catch (_) {}

const PORT = parseInt(process.env.PORT || "8787", 10);
const HOST = process.env.HOST || "0.0.0.0";
const ADMIN_PWD = (process.env.ADMIN_PWD || "").trim();
if (!ADMIN_PWD) { console.error("ADMIN_PWD is not set (env or sim/.env). Refusing to start."); process.exit(1); }
const TOKEN = crypto.createHash("sha256").update("qf-arena:" + ADMIN_PWD).digest("hex");

let VISION_KEY = ""; try { VISION_KEY = fs.readFileSync(path.join(ROOT, "data", "vision.key"), "utf8").trim(); } catch (_) {}
const engine = new Engine(process.env.DATA_DIR || path.join(ROOT, "data"));

// each arena agent holds a real QF BETA key and scans through the live worker (shows as an active user in the admin panel).
// Off for test instances that use their own DATA_DIR, so a local test never creates keys in production.
// 2026-11-10: OFF by default — 25 agents scanning through the worker used up Cloudflare KV's free daily write quota
// (1,000/day) and real users got INTERNAL_ERROR. Agents now appear in the admin panel via the heartbeat below (Cache API, no KV writes).
const agentKeys = process.env.AGENT_KEYS === "1"
  ? startAgentKeys({ agents: AGENTS, dataDir: path.join(ROOT, "data") }) : null;

// Agent heartbeat -> worker.js admin panel (agents are counted there in their own "agent" column, never as users).
// Needs QF_WORKER_ADMIN_PWD in sim/.env (= the Cloudflare ADMIN_PWD). Stops on a rejected password so it never trips the 5-fail lock.
{
  const pwd = (process.env.QF_WORKER_ADMIN_PWD || "").trim(), url = process.env.QF_WORKER_URL || "https://api.quantumforge.app/api/admin/agents";
  let beat = null;
  const send = async () => {
    const d = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10), sd = engine.scanDay && engine.scanDay.d === d ? engine.scanDay.n : 0;
    try {
      // recent agent scans (QF signal + decision) for the admin activity feed
      const since = Date.now() - 5 * 60000, events = [];
      for (const a of AGENTS) { const th = engine.state.agents[a.id] && engine.state.agents[a.id].lastThought; if (th && th.t >= since) { const c = (th.coins || []).find(x => x.take) || (th.coins || [])[0]; events.push({ t: th.t, name: a.name, s: c ? `${c.base} ${String(c.side).toUpperCase()}${c.grade ? " " + c.grade : ""} · ${c.take ? "diambil" : "skip"}` : th.verdict }); } }
      const r = await fetch(url + "?online=" + Object.keys(engine.state.agents).length + "&scans=" + sd + "&day=" + d, { method: "POST", headers: { Authorization: pwd, "content-type": "application/json" }, body: JSON.stringify({ events }) });
      if (r.status === 401 || r.status === 403) { clearInterval(beat); console.error("[agent-beat] worker rejected QF_WORKER_ADMIN_PWD — heartbeat stopped"); }
    } catch (_) {}
  };
  if (pwd) { beat = setInterval(send, 5 * 60000); setTimeout(send, 15000); }
}

// Agent keys: one QF key per line in data/agent-keys.txt (generated in the worker admin panel).
// Each agent "logs in" with its own key every 14 min so it shows as an active VIP user in the worker admin panel.
// Device id is fixed per agent, so each key binds to that agent only.
{
  const file = path.join(process.env.DATA_DIR || path.join(ROOT, "data"), "agent-keys.txt");
  const base = (process.env.QF_WORKER_URL || "https://api.quantumforge.app/api/admin/agents").replace(/\/api\/admin\/agents$/, "").replace("//api.", "//");
  const ping = async () => {
    let keys = []; try { keys = fs.readFileSync(file, "utf8").split(/\s+/).filter(Boolean); } catch (_) { return; }
    const ids = Object.keys(engine.state.agents);
    for (let i = 0; i < Math.min(keys.length, ids.length); i++) {
      try { await fetch(base + "/api/verify?k=" + encodeURIComponent(keys[i]) + "&di=arena-agent-" + encodeURIComponent(ids[i])); } catch (_) {}
      await new Promise(r => setTimeout(r, 1500));
    }
  };
  if (process.env.AGENT_PING === "1") { setTimeout(ping, 20000); setInterval(ping, 14 * 60000); }   // off: each verify can cost a KV write
}
engine.start();
const META = AGENTS.map(describeAgent);

const MIME = { ".glb": "model/gltf-binary", ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg" };

function cookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function authed(req) {
  const c = cookies(req).qf_arena || "";
  return c.length === TOKEN.length && crypto.timingSafeEqual(Buffer.from(c), Buffer.from(TOKEN));
}
function send(res, status, body, type = "application/json; charset=utf-8", extra = {}) {
  res.writeHead(status, { "content-type": type, "cache-control": "no-store", ...extra });
  res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
function serveFile(res, rel) {
  const file = path.join(ROOT, "public", rel);
  if (!file.startsWith(path.join(ROOT, "public"))) return send(res, 404, "NF", "text/plain");
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, "NF", "text/plain");
    send(res, 200, buf, MIME[path.extname(file)] || "application/octet-stream");
  });
}

// basic brute-force guard: 5 wrong passwords per IP -> 15 min lock
const fails = new Map();
function ipOf(req) { return (req.headers["cf-connecting-ip"] || req.socket.remoteAddress || "?").toString(); }

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  const p = url.pathname;
  const isLabHost = (req.headers.host || "").startsWith("lab.");

  if (p === "/login" && req.method === "POST") {
    const ip = ipOf(req);
    const f = fails.get(ip);
    if (f && f.n >= 5 && Date.now() - f.at < 15 * 60000) return send(res, 302, "", "text/plain", { location: "/login?e=locked" });
    let body = "";
    req.on("data", d => { body += d; if (body.length > 4096) req.destroy(); });
    req.on("end", () => {
      const pwd = new URLSearchParams(body).get("password") || "";
      if (pwd.trim() === ADMIN_PWD) {
        fails.delete(ip);
        const secure = (req.headers["x-forwarded-proto"] === "https" || req.headers["cf-visitor"]) ? "; Secure" : "";
        return send(res, 302, "", "text/plain", { location: url.searchParams.get("next") === "lab" && !isLabHost ? "/lab" : "/", "set-cookie": `qf_arena=${TOKEN}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000${secure}` });
      }
      fails.set(ip, { n: (f ? f.n : 0) + 1, at: Date.now() });
      send(res, 302, "", "text/plain", { location: "/login?e=1" });
    });
    return;
  }
  // FORGE VISION: called only by the QF worker (it checks the user's key), guarded by a shared secret header
  if (p === "/api/vision" || p === "/api/vision/health") {
    if (!VISION_KEY || req.headers["x-vision-key"] !== VISION_KEY) return send(res, 403, { ok: false });
    const target = "http://127.0.0.1:" + (process.env.VISION_PORT || 8792) + (p.endsWith("health") ? "/health" : "/vision") + url.search;
    fetch(target, { signal: AbortSignal.timeout(15000) }).then(async r => send(res, r.status, await r.text(), "application/json"))
      .catch(() => send(res, 503, { ok: false, msg: "VISION_OFFLINE" }));
    return;
  }
  if (/^\/img\/[\w.-]+\.(png|jpg)$/.test(p)) return serveFile(res, p.slice(1));   // brand images are public (login page + favicon)
  if (p === "/login") return serveFile(res, "login.html");
  if (p === "/logout") return send(res, 302, "", "text/plain", { location: "/login", "set-cookie": "qf_arena=; Path=/; Max-Age=0" });

  if (!authed(req)) {
    if (p.startsWith("/api/")) return send(res, 401, { ok: false, msg: "UNAUTHORIZED" });
    return send(res, 302, "", "text/plain", { location: p === "/lab" ? "/login?next=lab" : "/login" });
  }

  // Signal Lab: separate page (/lab, or the root of lab.quantumforge.app)
  if (p === "/lab" || (isLabHost && (p === "/" || p === "/index.html"))) return serveFile(res, "lab.html");
  if (p === "/api/backtest/run" && req.method === "POST") return send(res, runBacktests() ? 202 : 409, { ...BT });
  if (p === "/api/backtest") {
    const results = {};
    for (const [u, v] of BT_JOBS) {
      try { results[`${u}-${v}`] = JSON.parse(fs.readFileSync(path.join(ROOT, "data", `backtest-${u}-${v}.json`), "utf8")); }
      catch (_) { if (v === "1.4.4") { try { results[`${u}-${v}`] = JSON.parse(fs.readFileSync(path.join(ROOT, "data", `backtest-${u}.json`), "utf8")); } catch (_) {} } }
    }
    return send(res, 200, { status: { ...BT }, results });
  }
  if (p === "/" || p === "/index.html") return serveFile(res, "index.html");
  if (p === "/api/meta") {
    const agents = META.map(m => ({ ...m, spark: engine.state.agents[m.id].hist.slice(-120).map(h => h[1]) }));
    return send(res, 200, { agents, ...engine.totals(), startedAt: engine.state.startedAt });
  }
  if (p === "/api/kline") {
    const sym = (url.searchParams.get("sym") || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    const tf = ["5", "15", "60", "240", "D"].includes(url.searchParams.get("tf")) ? url.searchParams.get("tf") : "60";
    getKlines(sym, tf, 120).then(rows => send(res, rows ? 200 : 502, rows ? rows.slice(0, 90).reverse().map(r => [+r[0], +r[1], +r[2], +r[3], +r[4]]) : { ok: false }));
    return;
  }
  if (p === "/api/lab") { const L = engine.lab(); return send(res, 200, { ...L, suggest: suggestions(L) }); }
  if (p === "/api/risk") return send(res, 200, engine.riskView());
  if (p === "/api/risk/kill" && req.method === "POST") return send(res, 200, engine.setKill(url.searchParams.get("on") === "1", "admin"));
  if (p === "/api/news") return send(res, 200, engine.newsView());
  if (p === "/api/agent") {
    const d = engine.detail(url.searchParams.get("id") || "");
    return d ? send(res, 200, d) : send(res, 404, { ok: false });
  }
  // KRONOS 3D desk (lab only): page + live QF setups + proxy to the local FORGE VISION engine
  if (p === "/forge-vision" || p === "/kronos") return serveFile(res, "kronos.html");
  if (p === "/forge-vision.js" || p === "/kronos.js") return serveFile(res, "kronos.js");
  if (p === "/api/kronos/signals") {
    const rows = (engine.shadow.rows || []).filter(r => !r.done).slice(-16).reverse().map(r => {
      const lv = r.side === "SHORT" && r.short ? r.short : r;
      return { base: r.base, side: r.side, price: r.price, t: r.t, e1: lv.entries[0], sl: lv.sl, tp1: lv.tps ? lv.tps[0] : null };
    });
    return send(res, 200, { ok: true, rows });
  }
  if (p === "/api/kronos") {
    fetch("http://127.0.0.1:" + (process.env.VISION_PORT || 8792) + "/vision" + url.search, { signal: AbortSignal.timeout(15000) })
      .then(async r => send(res, r.status, await r.text(), "application/json"))
      .catch(() => send(res, 503, { ok: false, msg: "VISION_OFFLINE" }));
    return;
  }
  if (p === "/api/stream") {
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive", "x-accel-buffering": "no" });
    let last = Math.max(0, engine.evSeq - 25);
    const push = () => {
      const events = engine.eventsSince(last);
      if (events.length) last = events[events.length - 1].id;
      res.write(`data: ${JSON.stringify({ ...engine.live(), events })}\n\n`);
    };
    push();
    const iv = setInterval(push, 1000);
    req.on("close", () => clearInterval(iv));
    return;
  }
  if (/^\/[\w.-]+\.(js|css|svg)$/.test(p)) return serveFile(res, p.slice(1));
  if (/^\/models\/[\w.-]+\.glb$/.test(p)) return serveFile(res, p.slice(1));
  send(res, 404, "NF", "text/plain");
});

server.listen(PORT, HOST, () => console.log(`Agent Arena running on http://${HOST === "0.0.0.0" ? "localhost" : HOST}:${PORT}`));

const shutdown = () => { engine.stop(); process.exit(0); };
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
