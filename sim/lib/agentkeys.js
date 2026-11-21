// Arena agents as real QF key holders: each agent gets its own BETA key (labelled "Agent <name> · paper")
// and runs a QF scan through the live worker every 20–40 min, so the admin panel shows them as active users.
// Keys are created once with the admin password from sim/.env (QF_WORKER_ADMIN_PWD) and kept in data/agent-keys.json.
// Scans go through the normal /api/scan (same cooldown and logging as a person). Paper trading only, nothing is executed.
import fs from "node:fs";
import path from "node:path";

const BASE = (process.env.QF_WORKER_BASE || "https://api.quantumforge.app").replace(/\/$/, "");
const MIN_GAP = 20 * 60000, JITTER = 20 * 60000;

export function startAgentKeys({ agents, dataDir, log = console.log }) {
  const pwd = (process.env.QF_WORKER_ADMIN_PWD || "").trim();
  if (!pwd) { log("[agent-keys] QF_WORKER_ADMIN_PWD not set — agent keys disabled"); return null; }
  const file = path.join(dataDir, "agent-keys.json");
  let keys = {}; try { keys = JSON.parse(fs.readFileSync(file, "utf8")); } catch (_) {}
  const save = () => { const tmp = file + ".tmp"; fs.writeFileSync(tmp, JSON.stringify(keys, null, 1)); fs.renameSync(tmp, file); };
  const admin = async (p) => {
    const r = await fetch(BASE + p, { method: "POST", headers: { Authorization: pwd }, signal: AbortSignal.timeout(15000) });
    if (r.status === 401 || r.status === 403) throw new Error("ADMIN_REJECTED");
    return r.json().catch(() => ({}));
  };
  const get = async (p) => { const r = await fetch(BASE + p, { signal: AbortSignal.timeout(30000) }); return { status: r.status, j: await r.json().catch(() => ({})) }; };
  let stopped = false;

  async function ensure(a) {
    let k = keys[a.id];
    if (!k) {
      const r = await admin("/api/admin/add?code=BETA&min=" + 10 * 365 * 24 * 60);
      if (!r.ok || !r.key) throw new Error("add failed");
      k = keys[a.id] = { key: r.key, di: "arena-agent-" + a.id, name: a.name, next: Date.now() + Math.random() * JITTER };
      save();
      await admin("/api/admin/meta?name=" + encodeURIComponent("key:" + k.key) + "&user=" + encodeURIComponent("Agent " + a.name + " · paper") + "&phone=");
      log(`[agent-keys] ${a.name} -> ${k.key}`);
    }
    if (!k.bound) {
      const v = await get(`/api/verify?k=${encodeURIComponent(k.key)}&di=${encodeURIComponent(k.di)}&login=1`);
      if (v.j && v.j.ok) { k.bound = Date.now(); save(); } else throw new Error("verify " + (v.j && v.j.msg));
    }
    return k;
  }

  async function scanOne(a, k) {
    const r = await get(`/api/scan?k=${encodeURIComponent(k.key)}&di=${encodeURIComponent(k.di)}`);
    k.last = Date.now(); k.lastStatus = r.status; k.lastN = (r.j && r.j.data && r.j.data.length) || 0;
    k.next = Date.now() + MIN_GAP + Math.random() * JITTER;
    if (r.status === 429 && r.j && r.j.scan_delay) k.next = Date.now() + r.j.scan_delay * 1000 + 30000;
    if (r.j && /INVALID_KEY|DEVICE_MISMATCH/.test(r.j.msg || "")) { delete keys[a.id]; }   // re-create next round
    save();
  }

  // one agent per tick so the worker sees a natural trickle, never a burst
  let busy = false, fails = 0;
  const tick = async () => {
    if (busy || stopped) return; busy = true;
    try {
      for (const a of agents) {
        const k = keys[a.id];
        if (!k || !k.bound) { await ensure(a); break; }
        if (Date.now() >= (k.next || 0)) { await scanOne(a, k); break; }
      }
      fails = 0;
    } catch (e) {
      fails++;
      if (e.message === "ADMIN_REJECTED") { stopped = true; log("[agent-keys] worker rejected QF_WORKER_ADMIN_PWD — stopped"); }
      else if (fails % 10 === 1) log("[agent-keys] " + e.message);
    } finally { busy = false; }
  };
  const iv = setInterval(tick, 20000); setTimeout(tick, 5000);
  return { stop: () => { stopped = true; clearInterval(iv); }, status: () => Object.fromEntries(Object.entries(keys).map(([id, k]) => [id, { key: k.key, last: k.last || 0, lastStatus: k.lastStatus || null, signals: k.lastN || 0 }])) };
}
