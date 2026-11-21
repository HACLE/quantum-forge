// DAILY QF proposal report (report only — nothing here changes worker.js).
// Window: last 14 days. In-sample = days 8–14 ago, out-of-sample = last 7 days.
// A proposal PASSES only with >= 30 trades (and >= 10 in each half) and an edge that holds in BOTH halves.
import fs from "node:fs";
import path from "node:path";
import { label } from "./brain.js";

const DAY = 86400000, MIN = 30;
const wr = a => a.length ? a.filter(r => r.win).length / a.length : null;
const wibDay = t => new Date(t + 7 * 3600000).toISOString().slice(0, 10);
const RN = { bull: "UP", bear: "DOWN", crash: "CRASH", range: "RANGE" };

export function buildProposals(journal, shadow, skips) {
  const now = Date.now(), from = now - 14 * DAY, mid = now - 7 * DAY;
  // outcome rows: agents' filled trades + skipped signals that filled (both = real QF signals with a result)
  const rows = [...journal.filled().filter(r => r.t >= from).map(r => ({ t: r.t, win: r.win, rules: r.rules || {}, regime: r.regime, side: r.side })),
    ...skips.resolved(null, from).map(r => ({ t: r.t, win: r.win, rules: r.rules, regime: r.regime, side: r.side }))];
  const IS = rows.filter(r => r.t < mid), OOS = rows.filter(r => r.t >= mid);
  const out = [];
  const judge = (title, what, sel, rule) => {
    const a = IS.filter(sel), b = OOS.filter(sel), n = a.length + b.length;
    const eIS = a.length && IS.length ? wr(a) - wr(IS) : null, eOOS = b.length && OOS.length ? wr(b) - wr(OOS) : null;
    const status = n < MIN || a.length < 10 || b.length < 10 ? "DATA KURANG" : eIS != null && eOOS != null && eIS > 0.02 && eOOS > 0 ? "LOLOS" : "GAGAL";
    out.push({ title, what, rule: rule || null, n, nIS: a.length, nOOS: b.length, wrIS: wr(a), wrOOS: wr(b), baseIS: wr(IS), baseOOS: wr(OOS), edgeIS: eIS, edgeOOS: eOOS, status });
  };
  const keys = new Set(); for (const r of rows) for (const k in r.rules) keys.add(k);
  for (const k of keys) judge(`Filter: hanya ambil sinyal bila "${label(k)}"`, "Tambah syarat ini di handleGlobalScan / skor grade", r => r.rules[k] === true, k);
  for (const reg of ["bull", "bear", "range", "crash"]) for (const side of ["long", "short"])
    judge(`Skip ${side.toUpperCase()} saat BTC ${RN[reg]}`, `Jangan kirim ${side.toUpperCase()} ketika rezim BTC ${RN[reg]}`, r => !(r.regime === reg && r.side === side));
  // exit style from the shadow ledger (QF signals exactly as published)
  const sh = shadow.rows.filter(r => r.t >= from && r.ladder && r.ladder.done && r.ladder.legs && r.tp1 && r.tp1.done);
  const cmp = (half) => { const h = sh.filter(half); return { n: h.length, lad: h.length ? h.filter(r => r.ladder.net >= 0).length / h.length : null, tp1: h.length ? h.filter(r => r.tp1.net >= 0).length / h.length : null,
    ladRet: h.reduce((s, r) => s + r.ladder.ret, 0), tp1Ret: h.reduce((s, r) => s + r.tp1.ret, 0) }; };
  const ci = cmp(r => r.t < mid), co = cmp(r => r.t >= mid);
  out.push({ title: "Exit: tutup semua di TP1 (bukan TP1→TP3)", what: "Ubah mode default kartu ke TP1", n: ci.n + co.n, nIS: ci.n, nOOS: co.n, wrIS: ci.tp1, wrOOS: co.tp1, baseIS: ci.lad, baseOOS: co.lad,
    edgeIS: ci.n ? (ci.tp1Ret - ci.ladRet) / ci.n : null, edgeOOS: co.n ? (co.tp1Ret - co.ladRet) / co.n : null, metric: "ret",
    status: ci.n + co.n < MIN || ci.n < 10 || co.n < 10 ? "DATA KURANG" : ci.tp1Ret > ci.ladRet && co.tp1Ret > co.ladRet ? "LOLOS" : "GAGAL" });
  const rank = { LOLOS: 0, GAGAL: 1, "DATA KURANG": 2 };
  out.sort((a, b) => rank[a.status] - rank[b.status] || (b.edgeOOS || -9) - (a.edgeOOS || -9));
  return { day: wibDay(now), at: now, window: { from, mid, to: now }, rows: rows.length, shadowRows: sh.length,
    passed: out.filter(x => x.status === "LOLOS").length, proposals: out.filter(x => x.status === "LOLOS").concat(out.filter(x => x.status !== "LOLOS").slice(0, 12)) };
}

export function writeDaily(dir, rep) {
  const d = path.join(dir, "proposals"); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, rep.day + ".json"), JSON.stringify(rep));
  fs.writeFileSync(path.join(d, "latest.json"), JSON.stringify(rep));
}
export function readLatest(dir) { try { return JSON.parse(fs.readFileSync(path.join(dir, "proposals", "latest.json"), "utf8")); } catch (_) { return null; } }
