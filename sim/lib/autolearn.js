// Daily suggestion archive + auto-learning (paper arena only — never touches worker.js).
//  - every 30 min: today's suggestions + QF proposals are saved to data/suggestions/YYYY-MM-DD.json (WIB date)
//  - every day at 13:00 WIB: the PREVIOUS day's file is installed into the 25 agents
//    (e.g. saved 9 Nov → installed 10 Nov 13:00). Only evidence-backed items are installed:
//      exit-tp1 / no-long-btc-up / min-rr (from the 1-year backtest) and QF proposals with status LOLOS.
//    A log of what was installed is written to data/suggestions/installed-YYYY-MM-DD.json.
import fs from "node:fs";
import path from "node:path";
import { RULES } from "./agents.js";

const wib = t => new Date(t + 7 * 3600000);
const day = t => wib(t).toISOString().slice(0, 10);
const RN = { UP: "bull", DOWN: "bear", RANGE: "range", CRASH: "crash" };

export class AutoLearn {
  constructor(dataDir, engine) {
    this.dir = path.join(dataDir, "suggestions"); fs.mkdirSync(this.dir, { recursive: true });
    this.e = engine; this.lastSave = 0;
    const st = engine.state; if (!st.policy) st.policy = { exitTp1: false, noLongBtcUp: false, minRR: 0, skip: [], rules: [], since: {} };
  }
  firstDay() { try { return JSON.parse(fs.readFileSync(path.join(this.dir, "start.json"), "utf8")).firstInstall || null; } catch (_) { return null; } }
  file(d, pre = "") { return path.join(this.dir, pre + d + ".json"); }

  tick(now, suggest, proposals) {
    if (now - this.lastSave > 30 * 60000 && suggest) {
      this.lastSave = now;
      try { fs.writeFileSync(this.file(day(now)), JSON.stringify({ day: day(now), savedAt: now, suggestions: suggest, proposals: proposals || null })); } catch (_) {}
    }
    const st = this.e.state, today = day(now);
    const first = this.firstDay();
    if (first && today < first) return;                                  // auto-learning starts on the configured day
    if (wib(now).getUTCHours() >= 13 && st.lastInstallDay !== today) { st.lastInstallDay = today; this.install(now); }
  }

  install(now) {
    const y = day(now - 86400000), st = this.e.state, P = st.policy, log = { day: day(now), from: y, at: now, installed: [], skipped: [] };
    let src = null; try { src = JSON.parse(fs.readFileSync(this.file(y), "utf8")); } catch (_) {}
    if (!src) { log.skipped.push(`No suggestion file for ${y}`); this.writeLog(log); return log; }
    const mark = (k, txt) => { P.since[k] = now; log.installed.push(txt); };
    for (const s of src.suggestions || []) {
      if (s.id === "exit-tp1" && !P.exitTp1) { P.exitTp1 = true; mark("exitTp1", "Exit: semua posisi baru ditutup penuh di TP1"); }
      else if (s.id === "no-long-btc-up" && !P.noLongBtcUp) { P.noLongBtcUp = true; mark("noLongBtcUp", "Filter: tidak buka LONG saat BTC 1H naik kuat"); }
      else if (s.id === "min-rr" && P.minRR < 0.15) { P.minRR = 0.15; mark("minRR", "Filter: skip sinyal dengan R:R TP1 < 0.15"); }
      else if (s.id == null) log.skipped.push(`Bukan aksi otomatis (perlu keputusan manusia): ${s.title}`);
    }
    for (const p of ((src.proposals && src.proposals.proposals) || []).filter(p => p.status === "LOLOS")) {
      const m = /^Skip (LONG|SHORT) saat BTC (UP|DOWN|RANGE|CRASH)$/.exec(p.title);
      if (m) { const k = m[1].toLowerCase() + ":" + RN[m[2]]; if (!P.skip.includes(k)) { P.skip.push(k); mark("skip:" + k, `Filter: ${p.title} (proposal lolos, n=${p.n})`); } continue; }
      const key = p.rule;
      if (key && RULES.has(key) && !P.rules.includes(key)) {
        P.rules.push(key);
        for (const ag of Object.values(st.agents)) { const b = ag.brain; if (!b.learned.includes(key)) b.learned.push(key); b.weights[key] = Math.max(b.weights[key] || 1, 1.2); }
        mark("rule:" + key, `Rule dipasang ke 25 agent: ${p.title} (n=${p.n})`);
      }
    }
    if (!log.installed.length) log.skipped.push("Tidak ada item baru yang memenuhi syarat untuk dipasang.");
    this.writeLog(log);
    for (const ag of Object.values(st.agents)) { ag.brain.memory.unshift({ t: now, text: `Auto-learning 13:00: ${log.installed.length} item dari saran ${y}` }); if (ag.brain.memory.length > 25) ag.brain.memory.length = 25; }
    return log;
  }
  writeLog(log) { try { fs.writeFileSync(this.file(log.day, "installed-"), JSON.stringify(log)); } catch (_) {} this.last = log; }

  view() {
    let files = []; try { files = fs.readdirSync(this.dir).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().reverse(); } catch (_) {}
    let last = this.last; if (!last) { try { const f = fs.readdirSync(this.dir).filter(f => f.startsWith("installed-")).sort().pop(); if (f) last = JSON.parse(fs.readFileSync(path.join(this.dir, f), "utf8")); } catch (_) {} }
    const now = Date.now(), w = wib(now), next = Date.UTC(w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate(), 13) - 7 * 3600000;
    let nx = next > now ? next : next + 86400000; const first = this.firstDay();
    if (first) { const f = Date.parse(first + "T13:00:00+07:00"); if (f > nx) nx = f; }
    return { saved: files.slice(0, 14).map(f => f.slice(0, 10)), last, policy: this.e.state.policy, nextInstall: nx, firstInstall: first };
  }
}
