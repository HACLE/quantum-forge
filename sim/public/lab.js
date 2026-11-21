const $ = id => document.getElementById(id);
const pct = (x, d = 0) => x == null ? "—" : (x * 100).toFixed(d) + "%";
const spct = (x, d = 1) => x == null ? "—" : (x >= 0 ? "+" : "") + (x * 100).toFixed(d) + "%";
const usd = x => x == null ? "—" : (x < 0 ? "-$" : "+$") + Math.abs(x).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const cls = x => x > 0.0001 ? "up" : x < -0.0001 ? "down" : "flat";
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const ago = t => { const s = (Date.now() - t) / 1000; return s < 60 ? Math.round(s) + "s" : s < 3600 ? Math.round(s / 60) + "m" : Math.round(s / 3600) + "h"; };

// on lab.quantumforge.app the arena lives on its own host
if (location.hostname.startsWith("lab.")) $("arena-link").href = "https://arena." + location.hostname.slice(4);

const TIP = {
  cond: "Kondisi pasar yang tercatat tepat saat agent masuk posisi, misalnya 'RSI < 30' atau 'BTC sedang naik'.",
  n: "Jumlah trade yang sudah selesai saat kondisi ini BENAR. Makin besar, makin bisa dipercaya (idealnya 30+).",
  wt: "Persentase trade yang berakhir profit ketika kondisi ini BENAR saat entry.",
  wf: "Persentase trade yang berakhir profit ketika kondisi ini TIDAK terpenuhi saat entry — sebagai pembanding.",
  edge: "Selisih win rate (benar − tidak). Positif/hijau = kondisi ini membantu menang; negatif/merah = sebaiknya dihindari.",
};
const SUGCOL = { exit: "#22C55E", filter: "#38BDF8", params: "#E8C35A", grade: "#F59E0B", risk: "#94A3B8", live: "#A78BFA", data: "#64748B" };
function renderSuggest(list) {
  return (list || []).map(s => `<li style="--sg:${SUGCOL[s.tag] || "#22C55E"}"><span class="tg">${s.tag}</span><b>${esc(s.title)}</b><div class="sev">${esc(s.evidence)}</div><div class="sac">→ ${esc(s.action)}</div></li>`).join("") || "<li>Mengumpulkan data…</li>";
}

function groupTable(obj, label) {
  const rows = Object.entries(obj || {}).sort((a, b) => b[1].n - a[1].n);
  if (!rows.length) return `<div class="empty">No finished trades yet.</div>`;
  return `<table><tr><th>${label}</th><th class="num">n</th><th class="num">Win</th><th class="num">Avg ROE</th><th class="num">P&amp;L</th></tr>` +
    rows.map(([k, s]) => `<tr><td>${esc(k)}</td><td class="num">${s.n}</td><td class="num ${s.wr >= 0.5 ? "up" : "down"}">${pct(s.wr)}</td><td class="num ${cls(s.avgRoe)}">${spct(s.avgRoe)}</td><td class="num ${cls(s.pnl)}">${usd(s.pnl)}</td></tr>`).join("") + "</table>";
}

function ruleTable(rules) {
  if (!rules || !rules.length) return `<div class="empty">Collecting data — rule statistics appear once rules have been true on at least 5 finished trades.</div>`;
  const max = Math.max(0.05, ...rules.map(r => Math.abs(r.edge || 0)));
  const show = rules.length > 16 ? [...rules.slice(0, 8), ...rules.slice(-8)] : rules;
  return `<table><tr><th data-tip="${TIP.cond}">Condition at entry</th><th class="num" data-tip="${TIP.n}">N</th><th class="num" data-tip="${TIP.wt}">Win when true</th><th class="num" data-tip="${TIP.wf}">Win when false</th><th data-tip="${TIP.edge}">Edge</th></tr>` +
    show.map(r => {
      const w = Math.abs(r.edge) / max * 50;
      return `<tr><td class="tw">${esc(r.rule)}</td><td class="num">${r.nTrue}</td><td class="num">${pct(r.wrTrue)}</td><td class="num">${pct(r.wrFalse)}</td>
        <td><div class="edge"><div class="bar c"><i style="${r.edge >= 0 ? `left:50%;width:${w}%;background:var(--em)` : `left:${50 - w}%;width:${w}%;background:var(--red)`}"></i></div><span class="${cls(r.edge)}" style="font:600 11px var(--mono);min-width:40px;text-align:right">${spct(r.edge, 0)}</span></div></td></tr>`;
    }).join("") + "</table>";
}

function outcomes(o) {
  const e = Object.entries(o || {}).sort((a, b) => b[1] - a[1]);
  if (!e.length) return `<div class="empty">No setups logged yet.</div>`;
  const tot = e.reduce((s, x) => s + x[1], 0);
  const col = k => k.startsWith("TP") && !k.includes("+") ? "var(--em)" : k.includes("TRAIL") || k.includes("BREAKEVEN") ? "var(--cyan)" : k === "SL" || k === "LIQ" || k.includes("+SL") ? "var(--red)" : "var(--gold)";
  return e.map(([k, n]) => `<div><b style="font:600 12px Inter">${esc(k)}</b><div class="bar"><i style="left:0;width:${n / tot * 100}%;background:${col(k)}"></i></div><span>${n} · ${pct(n / tot)}</span></div>`).join("");
}

function insightClass(t) {
  if (/^Only \d+ finished|Keep the lab/.test(t)) return "info";
  if (/Strong filter/.test(t)) return "good";
  if (/Weak signal|negative|drops|wide|rarely|too deep|win .* vs/.test(t)) return "bad";
  return "";
}

let BT = { results: {}, status: {} }, btU = "majors";
function renderBacktest() {
  const old = BT.results[`${btU}-1.4.3`], neu = BT.results[`${btU}-1.4.4`];
  const st = BT.status || {};
  const runBtn = $("bt-run");
  runBtn.disabled = !!st.running; runBtn.textContent = st.running ? "⏳ Running…" : "▶ Run backtest";
  const src = neu || old;
  $("bt-status").innerHTML = st.running
    ? `Running backtest on Bybit 1H history — now: <b>${esc(st.step)}</b> (started ${ago(st.startedAt)} ago, ~1–2 min per run, 4 runs).`
    : src ? `Last run ${ago(src.at)} ago · ${src.coins} coins · ${src.days} days of 1H data · leverage 1x, fees included, worst case when SL and TP are in the same candle.${st.error ? ` <span class="down">Error: ${esc(st.error)}</span>` : ""}`
    : "No backtest yet — press Run backtest.";
  if (!src) { $("backtest").innerHTML = ""; return; }
  const variants = (neu || old).out.map(o => o.variant);
  const pick = (r, name) => r && r.out.find(o => o.variant === name);
  const num = s => s == null ? null : parseFloat(s);
  const cell = (o, other, key, hiBetter = true) => {
    if (!o) return `<td class="num">—</td>`;
    const a = num(o[key]), b = other ? num(other[key]) : null;
    const better = b != null && (hiBetter ? a > b : a < b);
    const c = key === "profitFactor" ? (a >= 1 ? "up" : "down") : key === "avgRetPerTrade1x" ? (a >= 0 ? "up" : "down") : "";
    return `<td class="num ${c} ${better ? "better" : ""}">${o[key]}${better ? " ▲" : ""}</td>`;
  };
  $("backtest").innerHTML = `<table><tr><th>Variant</th><th class="v" colspan="4">v1.4.3 · old</th><th class="v" colspan="4">v1.4.4 · live site</th></tr>
    <tr><th></th>${["Fill", "Win", "Avg/trade", "PF"].map((h, i) => `<th class="num${i === 0 ? " v" : ""}">${h}</th>`).join("")}${["Fill", "Win", "Avg/trade", "PF"].map((h, i) => `<th class="num${i === 0 ? " v" : ""}">${h}</th>`).join("")}</tr>` +
    variants.map(name => {
      const o = pick(old, name), n = pick(neu, name);
      return `<tr><td class="tw">${esc(name)}</td>` +
        ["fillRate", "winRate", "avgRetPerTrade1x", "profitFactor"].map((k, i) => cell(o, n, k).replace("<td", i === 0 ? "<td class=\"vl\"" : "<td").replace('class="vl" class="', 'class="vl ')).join("") +
        ["fillRate", "winRate", "avgRetPerTrade1x", "profitFactor"].map((k, i) => cell(n, o, k).replace("<td", i === 0 ? "<td class=\"vl\"" : "<td").replace('class="vl" class="', 'class="vl ')).join("") + "</tr>";
    }).join("") + "</table>";
}
document.querySelectorAll(".tabs button[data-u]").forEach(b => b.onclick = () => {
  btU = b.dataset.u; document.querySelectorAll(".tabs button[data-u]").forEach(x => x.classList.toggle("on", x === b)); renderBacktest();
});
$("bt-run").onclick = async () => {
  $("bt-run").disabled = true;
  try { await fetch("/api/backtest/run", { method: "POST" }); } catch (_) {}
  loadBacktest();
};

function renderRisk(r) {
  if (!r) return;
  const days = Math.floor((Date.now() - (r.paperSince || Date.now())) / 86400000);
  const kill = r.kill && r.kill.on;
  const rules = `<div class="mini" style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px">
    <span class="chip">≤ ${r.rules.maxRiskPct}% risk per trade</span><span class="chip">halt at -${(r.rules.maxDD * 100).toFixed(0)}% drawdown · ${r.rules.coolHours}h cool-off</span>
    <span class="chip ${kill ? "crash" : ""}">kill switch <b>${kill ? "ON" : "off"}</b></span><span class="chip">paper day <b>${days}</b> / ${r.rules.paperDays}</span>
    <button id="kill-btn" style="margin-left:auto;font:700 11px Inter;padding:6px 12px;border-radius:8px;cursor:pointer;border:1px solid ${kill ? "rgba(34,197,94,.5)" : "rgba(239,68,68,.6)"};background:${kill ? "rgba(34,197,94,.1)" : "rgba(239,68,68,.12)"};color:${kill ? "#4ade80" : "#f87171"}">${kill ? "Turn kill switch OFF" : "KILL SWITCH · close all"}</button></div>`;
  const rows = [...r.agents].sort((a, b) => a.dd - b.dd).slice(0, 8).map(a => `<tr><td class="tw">${esc(a.name)}</td><td class="num">${a.riskPct.toFixed(2)}%</td><td class="num">$${a.equity.toFixed(0)}</td><td class="num ${a.dd < -0.05 ? "down" : ""}">${spct(a.dd, 1)}</td><td class="num">${a.halted ? '<span class="down">HALTED</span> until ' + new Date(a.haltedUntil).toLocaleString("en-GB", { timeZone: "Asia/Jakarta", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "trading"}</td><td class="num">${a.halts}</td></tr>`).join("");
  $("risk").innerHTML = rules + `<table><tr><th>Deepest drawdowns</th><th class="num">Risk/trade</th><th class="num">Equity</th><th class="num">From peak</th><th class="num">Status</th><th class="num">Halts</th></tr>${rows}</table><div class="mini" style="margin-top:6px">${r.halted} of ${r.agents.length} agents halted now.</div>`;
  $("kill-btn").onclick = async () => {
    if (!kill && !confirm("Kill switch: stop all new trades, cancel pending orders and close every open paper position at market?")) return;
    await fetch("/api/risk/kill?on=" + (kill ? 0 : 1), { method: "POST" }); load();
  };
}

function renderShadow(sh) {
  if (!sh) { $("sh-status").textContent = "Shadow ledger not running."; return; }
  const g = sh.groups || {}, a = g.all && g.all.ladder;
  $("sh-status").innerHTML = !a || !a.signals ? "Waiting for the first QF scan (every 10 min, once the BTC trend is known)…"
    : `${a.signals} signals since ${new Date(sh.since).toLocaleString("en-GB", { timeZone: "Asia/Jakarta" })} WIB · ${a.open} still open · BTC trend now <b class="${sh.btcUpNow ? "up" : "down"}">${sh.btcUpNow ? "UP" : "DOWN"}</b>` +
      (a.trades < 100 ? ` · <span class="down">only ${a.trades} finished trades — wait for ~100+ per row before deciding</span>` : "");
  const f = x => x == null ? "—" : x === Infinity ? "∞" : x.toFixed(2);
  const rows = [["All signals (QF today)", "all"], ["Only when BTC trend UP", "btcUp"], ["Only when BTC trend DOWN", "btcDown"]];
  const block = mode => rows.map(([name, k]) => { const s = g[k] && g[k][mode]; if (!s) return ""; return `<tr><td class="tw">${name}</td><td class="num">${s.signals}</td><td class="num">${s.trades}</td><td class="num">${pct(s.fillRate)}</td><td class="num ${s.wr >= 0.5 ? "up" : "down"}">${pct(s.wr)}</td><td class="num ${cls(s.avgRet || 0)}">${spct(s.avgRet, 2)}</td><td class="num ${s.pf >= 1 ? "up" : "down"}">${f(s.pf)}</td><td class="num">${pct(s.slRate)}</td></tr>`; }).join("");
  const head = t => `<tr><th>${t}</th><th class="num">Signals</th><th class="num">Trades</th><th class="num">Fill</th><th class="num">Win</th><th class="num">Avg/trade</th><th class="num">PF</th><th class="num">SL</th></tr>`;
  const v = g.all && g.all.v151Tp1, ps = g.all && g.all.pubSame;
  const ab = v && (v.signals || v.skipped) ? `<table>${head("A/B on the same signals since v1.5.1 tracking started")}` +
    [["v1.5.0 live · ladder", ps], [`v1.5.1 candidate · gap 2.5% · SL 5% · pullback ×0.7 · all-out TP1 · no LONG while BTC up (${v.skipped} skipped)`, v]]
      .map(([n, s]) => `<tr><td class="tw">${n}</td><td class="num">${s.signals}</td><td class="num">${s.trades}</td><td class="num">${pct(s.fillRate)}</td><td class="num ${s.wr >= 0.5 ? "up" : "down"}">${pct(s.wr)}</td><td class="num ${cls(s.avgRet || 0)}">${spct(s.avgRet, 2)}</td><td class="num ${s.pf >= 1 ? "up" : "down"}">${f(s.pf)}</td><td class="num">${pct(s.slRate)}</td></tr>`).join("") + `</table><br>` : "";
  const cm = g.all && g.all.committee;
  const cmt = cm && cm.voted ? `<table>${head("Investment committee · local llama3 (bull / bear / risk) · " + cm.voted + " signals voted")}` +
    [["Committee says TAKE (2 of 3 votes)", cm.take], ["Committee says SKIP", cm.skip]].map(([n, s]) => `<tr><td class="tw">${n}</td><td class="num">${s.signals}</td><td class="num">${s.trades}</td><td class="num">${pct(s.fillRate)}</td><td class="num ${s.wr >= 0.5 ? "up" : "down"}">${pct(s.wr)}</td><td class="num ${cls(s.avgRet || 0)}">${spct(s.avgRet, 2)}</td><td class="num ${s.pf >= 1 ? "up" : "down"}">${f(s.pf)}</td><td class="num">${pct(s.slRate)}</td></tr>`).join("") + `</table><br>` : "";
  const mt = g.all && g.all.meta;
  const met = mt && mt.scored ? `<table>${head("Meta-label filter · frozen HistGB model, skip lowest 30% P(win) · all-out TP1 · " + mt.scored + " signals scored")}` +
    [["Model says TAKE", mt.take], ["Model says SKIP", mt.skip]].map(([n, s]) => `<tr><td class="tw">${n}</td><td class="num">${s.signals}</td><td class="num">${s.trades}</td><td class="num">${pct(s.fillRate)}</td><td class="num ${s.wr >= 0.5 ? "up" : "down"}">${pct(s.wr)}</td><td class="num ${cls(s.avgRet || 0)}">${spct(s.avgRet, 2)}</td><td class="num ${s.pf >= 1 ? "up" : "down"}">${f(s.pf)}</td><td class="num">${pct(s.slRate)}</td></tr>`).join("") + `</table><br>` : "";
  $("shadow").innerHTML = met + cmt + ab + `<table>${head("QF v1.5.0 · published side · ladder")}${block("pubLadder")}${head("QF v1.5.0 · published side · all-out TP1")}${block("pubTp1")}` + `${head("LONG · ladder exit (TP1/TP2/TP3)")}${block("ladder")}${head("LONG · all-out at TP1")}${block("tp1")}` +
    `${head("SHORT (lab only) · ladder exit")}${block("shortLadder")}${head("SHORT (lab only) · all-out at TP1")}${block("shortTp1")}</table>`;
}

async function load() {
  const r = await fetch("/api/lab");
  if (r.status === 401) { location.href = "/login?next=lab"; return; }
  const d = await r.json();
  $("k-placed").textContent = d.placed;
  $("k-placed2").textContent = `${d.filled} filled · ${d.placed - d.filled} missed/expired`;
  $("k-fill").textContent = pct(d.fillRate);
  $("k-wr").textContent = pct(d.wr); $("k-wr").className = d.wr == null ? "" : d.wr >= 0.5 ? "up" : "down";
  $("k-wr2").textContent = `${d.filled} finished trades`;
  $("k-pf").textContent = d.pf == null ? "—" : d.pf.toFixed(2); $("k-pf").className = d.pf == null ? "" : d.pf >= 1 ? "up" : "down";
  $("k-roe").textContent = spct(d.avgRoe); $("k-roe").className = cls(d.avgRoe || 0);
  $("k-pnl").textContent = usd(d.pnl); $("k-pnl").className = cls(d.pnl || 0);
  const rg = d.regime || {};
  $("c-reg").className = "chip " + (rg.name || "");
  $("c-reg").innerHTML = `BTC regime <b>${esc((rg.name || "—").toUpperCase())}</b> · 4h ${spct(rg.chg4h)} · 24h ${spct(rg.chg24h)}`;
  const vs = Object.keys(d.byVersion || {}); $("c-ver").innerHTML = `QF <b>v${esc(vs.sort().slice(-1)[0] || "1.4.4")}</b>`;
  const days = d.nextEvolveAt ? Math.max(0, (d.nextEvolveAt - Date.now()) / 86400000) : null;
  $("c-evo").innerHTML = `Next evolution <b>${days == null ? "—" : days.toFixed(1) + "d"}</b>`;
  $("c-upd").textContent = "updated " + new Date().toLocaleTimeString("en-GB", { timeZone: "Asia/Jakarta" }) + " WIB";
  $("insights").innerHTML = (d.insights && d.insights.length ? d.insights : ["Collecting data — recommendations appear as agents finish trades."])
    .map(t => `<li class="${insightClass(t)}">${esc(t)} <span style="color:var(--faint,#888)">· agent arena</span></li>`).join("");
  $("rules").innerHTML = ruleTable(d.rules);
  $("suggest").innerHTML = renderSuggest(d.suggest);
  { const M = d.suggestMeta, f = t => t ? new Date(t).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) + " WIB" : "—";
    let el = document.getElementById("suggest-at"); if (!el) { el = document.createElement("div"); el.id = "suggest-at"; el.className = "empty"; el.style.cssText = "padding:0 0 8px;font-size:12px"; $("suggest").before(el); }
    if (M) el.innerHTML = `🕒 Saran dibuat <b>${f(M.at)}</b> · data backtest ${f(M.backtest)} · sweep ${f(M.sweep)} · validasi grade ${f(M.grade)} · jurnal live (real-time)`; }
  $("library").innerHTML = (d.library || []).map(b => `<div><em>${esc(b.cat)}</em><b>📚 ${esc(b.title)}</b>${esc(b.lesson)}<div class="rd">Dibaca ${b.readers}/25 agent${b.evidence.length ? " · " + b.evidence.map(e => `${esc(e.rule)} <span class="${cls(e.edge)}">${spct(e.edge, 0)}</span> (n=${e.n})`).join(", ") : ""}</div></div>`).join("");
  $("outcomes").innerHTML = outcomes(d.outcomes);
  $("byVersion").innerHTML = groupTable(d.byVersion, "Version");
  $("bySide").innerHTML = groupTable(d.bySide, "Side");
  const RN = { bull: "UP", bear: "DOWN", range: "RANGE", crash: "CRASH" };
  $("byRegime").innerHTML = groupTable(Object.fromEntries(Object.entries(d.byRegime || {}).map(([k, v]) => [RN[k] || k, v])), "BTC regime");
  const P = d.proposals;
  $("proposals").innerHTML = !P ? `<div class="empty">Laporan pertama dibuat hari ini.</div>` :
    `<div class="empty" style="padding-top:0">Laporan ${esc(P.day)} · ${P.rows} hasil sinyal (trade agent + sinyal di-skip yang ter-entry) · ${P.shadowRows} sinyal shadow · <b>${P.passed} lolos</b></div>` +
    `<table><tr><th>Proposal</th><th class="num">n</th><th class="num" data-tip="Win rate di hari 8–14 lalu vs semua sinyal di periode itu">In-sample</th><th class="num" data-tip="Win rate 7 hari terakhir (data yang tidak dipakai menilai) vs semua sinyal">Out-of-sample</th><th>Status</th></tr>` +
    (P.proposals || []).map(x => `<tr><td class="tw">${esc(x.title)}<div style="font-size:11px;opacity:.6">→ ${esc(x.what)}</div></td><td class="num">${x.n}</td>
      <td class="num">${x.metric === "ret" ? spct(x.edgeIS, 2) + "/trade" : pct(x.wrIS) + " vs " + pct(x.baseIS)}</td><td class="num">${x.metric === "ret" ? spct(x.edgeOOS, 2) + "/trade" : pct(x.wrOOS) + " vs " + pct(x.baseOOS)}</td>
      <td class="st-${x.status.split(" ")[0]}">${esc(x.status)}</td></tr>`).join("") + "</table>";
  const HL = d.hourly || [];
  { const vc = v => v === "NAIK" ? "st-ADOPTED" : v === "TURUN" ? "st-REJECTED" : v === "STABIL" ? "st-TESTING" : "st-EXPIRED";
    const cell = x => `<span class="${vc(x.verdict)}">${esc(x.verdict)}</span><br><small style="opacity:.7">${pct(x.wrPrev)} → ${pct(x.wrNow)} · n ${x.nPrev}/${x.n}</small>`;
    $("hourly").innerHTML = HL.length ? `<table><tr><th>Jam</th><th>Agent (skill)</th><th>Rumus QF</th><th class="v">WR kumulatif agent / QF</th><th>Pelajaran & perbaikan</th></tr>${HL.slice(0, 12).map(e => `<tr><td>${esc(e.hour.slice(5))}</td><td>${cell(e.agents)}</td><td>${cell(e.qf)}</td><td class="v">${e.cum ? pct(e.cum.agentsCumWr) + " / " + pct(e.cum.qfCumWr) : "—"}</td><td style="white-space:normal">${e.notes.map(esc).join("<br>") || "—"}</td></tr>`).join("")}</table>`
      : `<div class="empty">Review pertama berjalan di awal jam berikutnya.</div>`; }
  const BE = d.beTest;
  if (BE) {
    const usd = x => (x >= 0 ? "+$" : "-$") + Math.abs(x).toFixed(2), row = (n, x) => `<tr><td>${n}</td><td class="v">${x.n}</td><td class="v">${pct(x.wr, 1)}</td><td class="v">${pct(x.tp1)}</td><td class="v">${x.pf ? x.pf.toFixed(2) : "—"}</td><td class="v">${x.avgRoe == null ? "—" : pct(x.avgRoe, 1)}</td><td class="v">${usd(x.pnl)}</td><td class="v">${x.be}</td></tr>`;
    const A = BE.after, B = BE.before, ready = A.n >= BE.target;
    const verdict = !ready ? `Mengumpulkan data: ${A.n} / ${BE.target} trade selesai.` : A.wr - B.wr >= 0.02 && A.pf >= (B.pf || 0) ? "<b class='st-ADOPTED'>LOLOS</b> — win rate naik dan profit factor tidak turun. Layak diusulkan ke rumus QF." : A.wr > B.wr ? "<b class='st-TESTING'>WR NAIK, PROFIT TURUN</b> — lebih sering menang, tapi untung total lebih kecil." : "<b class='st-REJECTED'>GAGAL</b> — tidak lebih baik dari sebelumnya.";
    $("betest").innerHTML = `<table><tr><th></th><th class="v">Trade</th><th class="v">Win rate</th><th class="v">Kena TP1</th><th class="v">Profit factor</th><th class="v">ROE rata-rata</th><th class="v">PnL</th><th class="v">Tutup di entry</th></tr>${row("Sebelum (SL tetap)", B)}${row("Sesudah (SL ke entry)", A)}</table><div class="empty" style="padding-top:8px">${verdict} Backtest 1 tahun memperkirakan win rate naik ±13 poin dengan profit sedikit turun.</div>`;
  }
  const W = d.winlab;
  if (W && W.ideas) {
    const B = W.base.test, sg = x => x == null ? "—" : (x >= 0 ? "+" : "") + (x * 100).toFixed(2) + "%";
    const cls = v => /^LOLOS/.test(v) ? "st-ADOPTED" : /NAIK/.test(v) ? "st-TESTING" : /KURANG/.test(v) ? "st-EXPIRED" : "st-REJECTED";
    const row = i => {
      let win = "—", ret = "—", n = "—";
      if (i.r) { win = `${pct(i.r.test.wr, 1)} <small style="opacity:.6">(${sg(i.r.test.wr - B.wr).replace("%", "")} pt)</small>`; ret = sg(i.r.test.perSignal); n = i.r.test.trades; }
      else if (i.kronos) { const k = i.kronos.best; win = k ? `${pct(k.wr, 1)} <small style="opacity:.6">vs ${pct(i.kronos.all, 1)} semua · skor ≥ ${k.th}</small>` : "—"; n = k ? k.n : i.kronos.n; }
      else if (i.live) { win = `ramai ${pct(i.live.crowded.wr)} · lainnya ${pct(i.live.rest.wr)}`; n = `${i.live.crowded.n} / ${i.live.rest.n}`; }
      return `<tr><td>${i.no}</td><td>${esc(i.title)}<br><small style="opacity:.6">${esc(i.src)}</small></td><td class="v">${win}</td><td class="v">${ret}</td><td class="v">${n}</td><td class="${cls(i.verdict)}">${esc(i.verdict)}</td></tr>`;
    };
    $("winlab").innerHTML = `<table><tr><th>#</th><th>Ide</th><th class="v">Win rate (test)</th><th class="v">Return / sinyal</th><th class="v">n</th><th>Hasil</th></tr>
      <tr><td></td><td><b>Formula live v1.5.0</b> (pembanding)</td><td class="v">${pct(B.wr, 1)}</td><td class="v">${sg(B.perSignal)}</td><td class="v">${B.trades}</td><td></td></tr>
      ${W.ideas.map(row).join("")}</table>
      <div class="empty" style="padding-top:8px">LOLOS = win rate naik ≥ 2 poin <b>dan</b> return per sinyal tidak turun, di data yang tidak dipakai untuk memilih. "WR naik, profit turun" = lebih sering menang tapi total untung lebih kecil. Diperbarui ${new Date(W.at).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB.</div>`;
  }
  const DR = d.drafts || [];
  $("drafts").innerHTML = DR.length ? DR.slice(0, 3).map((x, i) => `<div style="margin-bottom:12px"><b style="font-size:14px">${esc(x.day)}</b> <span class="${x.approved ? "st-ADOPTED" : "st-TESTING"}">${x.approved ? "DISETUJUI" : "MENUNGGU PERSETUJUAN"}</span>
      <ul class="ins" style="margin-top:6px">${x.items.map(it => `<li class="good"><b>${esc(it.title)}</b><br><span style="opacity:.8">${esc(it.evidence)}</span></li>`).join("") || "<li>Tidak ada perubahan kode.</li>"}</ul>
      ${i === 0 && !x.approved ? `<div class="empty" style="padding-top:6px">File: <code>sim/${esc(x.js)}</code> · rincian &amp; diff: <code>sim/${esc(x.md)}</code><br>Untuk memakai: bilang ke Claude <b>"setuju draft ${esc(x.day)}"</b> — draft dicek ulang, lalu disalin ke rumus QF untuk kamu deploy.</div>` : ""}</div>`).join("")
    : `<div class="empty">Belum ada usulan. Draft dibuat otomatis setiap hari begitu ada hasil yang lolos uji.</div>`;
  const AL = d.autolearn;
  if (AL) {
    const p = AL.policy || {}, on = [p.exitTp1 && "Exit penuh di TP1", p.noLongBtcUp && "Tidak LONG saat BTC naik", p.minRR && `Skip R:R < ${p.minRR}`, ...(p.skip || []).map(k => "Skip " + k.replace(":", " saat BTC ").replace("bull", "UP").replace("bear", "DOWN").replace("range", "RANGE").replace("crash", "CRASH").toUpperCase()), ...(p.rules || []).map(k => "Rule " + k)].filter(Boolean);
    const L = AL.last;
    $("autolearn").innerHTML = `<div class="sl3"><div><h4>Pemasangan berikutnya</h4><div class="empty" style="padding-top:0">${new Date(AL.nextInstall).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB — memasang saran tanggal ${new Date(AL.nextInstall - 86400000 + 7 * 3600000).toISOString().slice(0, 10)}</div>
      <h4 style="margin-top:12px">Terakhir dipasang</h4>${L ? `<div class="empty" style="padding-top:0">${esc(L.day)} 13:00 dari saran ${esc(L.from)}</div><ul class="ins">${L.installed.map(t => `<li class="good">✅ ${esc(t)}</li>`).join("")}${L.skipped.slice(0, 4).map(t => `<li class="info">• ${esc(t)}</li>`).join("")}</ul>` : `<div class="empty" style="padding-top:0">Belum ada.</div>`}</div>
      <div><h4>Aturan aktif di arena</h4>${on.length ? `<ul class="ins">${on.map(t => `<li class="good">${esc(t)}</li>`).join("")}</ul>` : `<div class="empty" style="padding-top:0">Belum ada.</div>`}
      <h4 style="margin-top:12px">Arsip saran (data/suggestions/)</h4><div class="empty" style="padding-top:0">${(AL.saved || []).map(esc).join(" · ") || "—"}</div></div></div>`;
  }
  const G = d.gate || [];
  $("gate").innerHTML = G.length ? `<table><tr><th>Agent</th><th>Rule</th><th class="num">n</th><th class="num" data-tip="Win rate sinyal saat rule ini benar (challenger) vs semua sinyal (champion), hanya data SETELAH rule diusulkan">Challenger vs champion</th><th>Status</th></tr>` +
    G.map(g => `<tr><td>${esc(g.agent)}</td><td class="tw">${esc(g.rule)}</td><td class="num">${g.n}/30</td><td class="num">${g.wrCh == null ? "—" : pct(g.wrCh) + " vs " + pct(g.wrAll)}</td><td class="st-${g.st}">${g.st}</td></tr>`).join("") + "</table>"
    : `<div class="empty">Belum ada rule kandidat. Agent mengusulkan rule dari berita, perpustakaan, atau obrolan lounge.</div>`;
  const K = d.skipsAll || {};
  $("skips").innerHTML = `<div class="empty" style="padding-top:0">${K.n || 0} sinyal di-skip dicatat · ${K.resolved || 0} sudah ter-entry &amp; selesai · <b>${pct(K.wr)}</b> di antaranya kena TP1 lebih dulu. Agent yang skip-nya ternyata lebih sering menang dari trade-nya sendiri otomatis jadi kurang selektif (min. 30 data).</div>`;
  const E = d.evolution;
  $("evo").innerHTML = E ? `<div class="empty" style="padding-top:0">Terakhir ${new Date(E.t).toLocaleString("id-ID")} · ${E.n} terbawah diganti salinan termutasi dari yang terbaik.</div>` + E.ranking.slice(0, 3).concat(E.ranking.slice(-E.n)).map(r => `<div>${esc(r.id)} · return ${spct(r.r)} · DD ${pct(r.dd, 1)} · skor ${r.score.toFixed(2)}</div>`).join("")
    : `<div class="empty" style="padding-top:0">Seleksi pertama dengan metode baru: ${d.nextEvolveAt ? new Date(d.nextEvolveAt).toLocaleString("id-ID") : "—"}.</div>`;
  { const LG = d.evoLog || [], B = d.backup || {};
    $("evo").innerHTML += `<div class="empty" style="padding-top:6px">Log hasil evolusi (${LG.length}):</div>` + (LG.map(l => `<div>${new Date(l.t).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB · ${l.n} agent: ${l.pairs.map(p => esc(p.to) + " ← " + esc(p.from)).join(", ")}</div>`).join("") || `<div class="empty" style="padding-top:0">Belum ada evolusi tercatat sejak log dibuat.</div>`)
      + (d.brainShift ? `<div class="empty" style="padding-top:6px">Pergeseran bobot review 12/11 (${d.brainShift.agents} agent: ATR naik, RSI 30-50 turun): WR sebelum ${pct(d.brainShift.before.wr)} (n ${d.brainShift.before.n}) → sesudah ${pct(d.brainShift.after.wr)} (n ${d.brainShift.after.n}${d.brainShift.after.n < 30 ? ", n kecil" : ""}), hanya trade terisi.</div>` : "")
      + `<div class="empty" style="padding-top:6px">Backup per jam (data performa + playbook): ${B.count || 0} tersimpan di data/backups · terakhir ${B.last ? esc(B.last) + ":00 WIB" : "—"} · disimpan 72 jam terakhir.</div>`; }
  $("byLev").innerHTML = groupTable(d.byLev, "Leverage");
  $("byLeg").innerHTML = groupTable(Object.fromEntries(Object.entries(d.byLeg || {}).map(([k, v]) => [k === "deep" ? "E2/E3 filled" : "E1 only", v])), "Fill depth");
  $("bySkill").innerHTML = groupTable(d.bySkill, "Skill");
  $("byMtf").innerHTML = groupTable(d.byMtf, "4H trend");
  renderShadow(d.shadow);
  renderRisk(d.risk);
}
let btTimer = null;
async function loadBacktest() {
  try { const r = await fetch("/api/backtest"); if (r.ok) { BT = await r.json(); renderBacktest(); } } catch (_) {}
  clearTimeout(btTimer); btTimer = setTimeout(loadBacktest, BT.status && BT.status.running ? 5000 : 120000);
}
async function loadWeekly() {
  try { const r = await fetch("/api/report-weekly"); if (!r.ok) return; const d = await r.json(), W = d.weekly, R = d.regime, SU = d.shortUptrend;
    const P = x => x == null ? "—" : (x * 100).toFixed(1) + "%", E = x => (x >= 0 ? "+" : "") + (x * 100).toFixed(1) + " pt", sm = n => n < 30 ? ' <span style="color:var(--gold)">n kecil</span>' : "";
    const rl = (xs, empty) => xs && xs.length ? xs.map(x => `<div>${esc(x.rule)} <b class="${x.edge >= 0 ? "up" : "down"}">${E(x.edge)}</b> · n=${x.nTrue} · WR ${P(x.wrTrue)} vs ${P(x.wrFalse)}</div>`).join("") : `<div class="empty" style="padding:0">${empty}</div>`;
    let h = W ? `<div class="empty" style="padding-top:0">Laporan ${esc(W.day)} · sinyal QF 7 hari: ${W.qfWeek.n} trade, WR ${P(W.qfWeek.wr)}${sm(W.qfWeek.n)} · agent 7 hari: ${W.agentsWeek.n} trade, WR ${P(W.agentsWeek.wr)}${sm(W.agentsWeek.n)}</div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:14px;margin:8px 0"><div><b>Membantu</b>${rl(W.helpful, "belum ada rule dengan n ≥ 30")}</div><div><b>Merugikan</b>${rl(W.harmful, "belum ada rule dengan n ≥ 30")}</div>
      <div><b>Usulan</b>${(W.proposals || []).slice(0, 6).map(p => `<div>[${esc(p.status)}] ${esc(p.title)}</div>`).join("") || '<div class="empty" style="padding:0">tidak ada</div>'}</div></div>` : `<div class="empty">Laporan pertama dibuat oleh job malam berikutnya.</div>`;
    if (R) h += `<table><tr><th>Baris (side × tren BTC)</th><th class="v">QF n</th><th class="v">QF WR</th><th class="v">Agent n</th><th class="v">Agent WR</th><th class="v">Kurang ke ~100</th></tr>` + R.rows.map(r => `<tr><td>${esc(r.row)}</td><td class="v">${r.qf.n}${sm(r.qf.n)}</td><td class="v">${P(r.qf.wr)}</td><td class="v">${r.agents.n}${sm(r.agents.n)}</td><td class="v">${P(r.agents.wr)}</td><td class="v">QF ${r.qfToGo} · agent ${r.agentsToGo}</td></tr>`).join("") + `</table><div class="empty" style="padding-top:4px">${esc(R.note)}</div>`;
    if (SU && SU.rows) h += `<div class="empty" style="padding-top:8px"><b>Backtest SHORT saat BTC naik</b> (arsip 1 tahun, 1x):</div><table>` + Object.entries(SU.rows).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="v">n ${v.trades}${sm(v.trades)}</td><td class="v">WR ${P(v.wr)}</td><td class="v">avg ${v.avg == null ? "—" : (v.avg * 100).toFixed(2) + "%"}</td><td class="v">PF ${v.pf == null ? "—" : v.pf.toFixed(2)}</td></tr>`).join("") + "</table>";
    $("weekly").innerHTML = h;
  } catch (_) {}
}
async function loadWrf() {
  try { const r = await fetch("/api/wr-filters"); if (!r.ok) return; const d = await r.json();
    const P = x => x == null ? "—" : (x * 100).toFixed(1) + "%", U = x => x == null ? "—" : (x >= 0 ? "+" : "") + (x * 100).toFixed(1) + " pt", A = x => x == null ? "—" : (x >= 0 ? "+" : "") + (x * 100).toFixed(2) + "%";
    const col = v => v === "LOLOS" ? "up" : v === "GAGAL" ? "down" : "";
    const row = s => `<tr><td class="tw">${esc(s.name)}</td><td class="v ${s.wrUpTest >= 0 ? "up" : "down"}">${U(s.wrUpTest)}</td><td class="v">${P(s.test.wr)}</td><td class="v">${s.test.n}${s.test.n < 100 ? ' <span style="color:var(--gold)">n kecil</span>' : ""}</td><td class="v">${A(s.test.avg)}</td><td class="v">${P(s.keep)}</td><td class="${col(s.verdict)}">${esc(s.verdict)}</td></tr>`;
    const head = `<tr><th>Filter</th><th class="v">WR vs dasar (test)</th><th class="v">WR test</th><th class="v">n terisi</th><th class="v">Rata-rata/trade</th><th class="v">Sinyal tersisa</th><th>Hasil</th></tr>`;
    let h = `<div class="empty" style="padding-top:0">Dasar (rumus live): WR test <b>${P(d.base.test.wr)}</b> dari ${d.base.test.n} trade terisi · rata-rata ${A(d.base.test.avg)} · train WR ${P(d.base.train.wr)} (n ${d.base.train.n})</div>`;
    h += `<table>${head}${d.singles.slice(0, 10).map(row).join("")}</table><div class="empty" style="padding-top:8px">Kombinasi 2 filter (dipilih dari data train saja):</div><table>${head}${d.pairs.slice(0, 6).map(row).join("")}</table>`;
    const L = d.live; if (L && L.rows) h += `<div class="empty" style="padding-top:8px">Cek live (shadow ledger, sinyal asli 1x): semua ${L.all.n} trade · WR ${P(L.all.wr)} — ` + Object.entries(L.rows).map(([k, v]) => `${esc(k)}: n ${v.n}${v.n < 30 ? " (n kecil)" : ""} · WR ${P(v.wr)}`).join(" · ") + `</div>`;
    h += `<div class="empty" style="padding-top:4px">${esc(d.note)}</div>`;
    $("wrf").innerHTML = h;
  } catch (_) {}
}
async function loadSumm() {
  try { const r = await fetch("/api/summary"); if (!r.ok) { $("summ").innerHTML = '<div class="empty">Belum ada ringkasan — dibuat oleh job malam.</div>'; return; } const d = await r.json();
    $("summ").innerHTML = `<div style="white-space:pre-wrap;line-height:1.6">${esc(d.text || "AI lokal tidak tersedia: " + (d.error || "?"))}</div>` + (d.unknown && d.unknown.length ? `<div class="empty" style="color:var(--gold)">⚠️ Angka tidak ada di fakta: ${esc(d.unknown.join(", "))} — abaikan.</div>` : "")
      + `<details style="margin-top:8px"><summary class="empty" style="cursor:pointer;padding:0">Fakta asli (${d.facts.length}) · ${esc(d.day)} · ${esc(d.model)}</summary><ul class="ins">${d.facts.map(f => `<li>${esc(f)}</li>`).join("")}</ul></details>`;
  } catch (_) {}
}
const PC = x => x == null ? "—" : (x * 100).toFixed(1) + "%";
async function loadAcc() {
  try { const r = await fetch("/api/accuracy"); if (!r.ok) { $("acc").innerHTML = '<div class="empty">Belum ada data — job monitor belum jalan.</div>'; return; } const d = await r.json();
    const st = v => `<span class="${v.status === "ALERT" ? "down" : v.status === "di atas baseline" ? "up" : ""}">${esc(v.status)}</span>`;
    const row = (k, v) => `<tr><td class="tw">${esc(k)}</td><td class="v">${PC(v.tp1)}</td><td class="v">${PC(v.lo)}–${PC(v.hi)}</td><td class="v">${v.n}</td><td class="v">${v.base == null ? "—" : PC(v.base)}</td><td>${st(v)}</td></tr>`;
    let h = d.alerts.length ? `<div class="empty down" style="padding-top:0">⚠️ ${d.alerts.map(esc).join("<br>⚠️ ")}</div>` : `<div class="empty up" style="padding-top:0">Tidak ada alert.</div>`;
    h += `<table><tr><th>Kelompok</th><th class="v">TP1 7 hari</th><th class="v">Wilson 95%</th><th class="v">n</th><th class="v">Baseline</th><th>Status</th></tr>${row("Semua", d.all)}${Object.entries(d.side).map(([k, v]) => row(k, v)).join("")}${Object.entries(d.grade).map(([k, v]) => row("Grade " + k, v)).join("")}</table>`;
    const H = (d.history || []).filter(x => x.all[0] != null);
    if (H.length > 1) { const W = 600, Hh = 90, t0 = H[0].t, t1 = H[H.length - 1].t || t0 + 1, X = t => (t - t0) / Math.max(1, t1 - t0) * W, Y = v => Hh - v * Hh;
      const pl = k => H.filter(x => x[k][0] != null).map(x => `${X(x.t).toFixed(1)},${Y(x[k][0]).toFixed(1)}`).join(" ");
      h += `<svg viewBox="0 0 ${W} ${Hh}" style="width:100%;height:90px;margin-top:8px"><line x1="0" x2="${W}" y1="${Y(H[H.length - 1].base)}" y2="${Y(H[H.length - 1].base)}" stroke="var(--gold)" stroke-dasharray="4 4"/><polyline fill="none" stroke="#8ab4ff" stroke-width="2" points="${pl("all")}"/><polyline fill="none" stroke="#5fd38d" stroke-width="1" points="${pl("LONG")}"/><polyline fill="none" stroke="#ff7a7a" stroke-width="1" points="${pl("SHORT")}"/></svg><div class="empty" style="padding-top:2px">Biru = semua · hijau = LONG · merah = SHORT · garis putus = baseline backtest</div>`; }
    h += `<div class="empty" style="padding-top:4px">Grade "?" = baris lama tanpa grade. Diperbarui ${new Date(d.at).toLocaleString("id-ID")}.</div>`;
    $("acc").innerHTML = h;
  } catch (_) {}
}
async function loadShs() {
  try { const r = await fetch("/api/short-search"); if (!r.ok) { $("shs").innerHTML = '<div class="empty">Belum ada hasil.</div>'; return; } const d = await r.json();
    let h = `<table><tr><th>Rezim</th><th>Setting</th><th class="v">TP1 test</th><th class="v">Wilson bawah</th><th class="v">n</th><th class="v">PF</th><th class="v">Fill</th></tr>`;
    for (const [k, R] of Object.entries(d.regimes)) { const L = R.live, P = R.proposal;
      h += `<tr><td class="tw">${esc(k)}</td><td>LIVE</td><td class="v">${PC(L.test.tp1)}</td><td class="v">${PC(L.test.tp1Lo)}</td><td class="v">${L.test.n}${L.test.n < 30 ? ' <span style="color:var(--gold)">n kecil</span>' : ""}</td><td class="v">${L.test.pf?.toFixed(2) ?? "—"}</td><td class="v">${PC(L.test.fill)}</td></tr>`;
      if (P) h += `<tr><td></td><td class="up">USULAN: ${esc(P.name)}</td><td class="v up">${PC(P.test.tp1)}</td><td class="v">${PC(P.test.tp1Lo)}</td><td class="v">${P.test.n}</td><td class="v">${P.test.pf?.toFixed(2) ?? "—"}</td><td class="v">${PC(P.test.fill)}</td></tr>`; }
    $("shs").innerHTML = h + `</table><div class="empty" style="padding-top:4px">${esc(d.note)} Test mulai ${new Date(d.cut).toLocaleDateString("id-ID")} · diperbarui ${new Date(d.at).toLocaleString("id-ID")}.</div>`;
  } catch (_) {}
}
async function loadOpt() {
  try { const r = await fetch("/api/optuna"); if (!r.ok) { $("opt").innerHTML = '<div class="empty">Belum jalan — dijadwalkan tiap malam.</div>'; return; } const d = await r.json();
    let h = `<table><tr><th>Sisi</th><th>Setting</th><th class="v">TP1 test</th><th class="v">Wilson bawah</th><th class="v">n</th><th class="v">PF</th><th class="v">Fill</th><th>Hasil</th></tr>`;
    for (const x of d.results) for (const [nm, s] of [["LIVE", x.live], ["Optuna " + x.name, x.best]]) h += `<tr><td class="tw">${esc(x.side)}</td><td>${esc(nm)}</td><td class="v">${PC(s.tp1)}</td><td class="v">${PC(s.tp1Lo)}</td><td class="v">${s.n}</td><td class="v">${s.pf?.toFixed(2) ?? "—"}</td><td class="v">${PC(s.fill)}</td><td class="${nm === "LIVE" ? "" : x.better ? "up" : "down"}">${nm === "LIVE" ? "" : x.better ? "USULAN" : "tidak lebih baik"}</td></tr>`;
    $("opt").innerHTML = h + `</table><div class="empty" style="padding-top:4px">${esc(d.note)} ${d.trials} percobaan · ${new Date(d.at).toLocaleString("id-ID")}.</div>`;
  } catch (_) {}
}
const J = async u => { try { const r = await fetch(u); return r.ok ? r.json() : null; } catch (_) { return null; } };
async function loadDig() { const d = await J("/api/digest"); if (!d) { $("dig").innerHTML = '<div class="empty">Belum ada ringkasan.</div>'; return; }
  $("dig").innerHTML = d.sections.map(s => `<div style="margin-bottom:10px"><b>${esc(s.title)}</b><ul class="ins">${s.lines.map(l => `<li>${esc(l)}</li>`).join("")}</ul></div>`).join("") + `<div class="empty" style="padding-top:0">${esc(d.note)} · ${new Date(d.at).toLocaleString("id-ID")}</div>`; }
async function loadGap() { const d = await J("/api/gap"); if (!d) { $("gap").innerHTML = '<div class="empty">Belum ada hasil.</div>'; return; }
  const tb = (title, g) => `<div class="empty" style="padding-top:8px">${esc(title)}</div><table><tr><th>Kelompok</th><th class="v">TP1 live</th><th class="v">Wilson 95%</th><th class="v">n</th><th class="v">tidak terisi</th></tr>${Object.entries(g).map(([k, v]) => `<tr><td class="tw">${esc(k)}</td><td class="v">${PC(v.tp1)}</td><td class="v">${PC(v.lo)}–${PC(v.hi)}</td><td class="v">${v.n}${v.n < 20 ? ' <span style="color:var(--gold)">n kecil</span>' : ""}</td><td class="v">${v.miss}</td></tr>`).join("")}</table>`;
  $("gap").innerHTML = `<ul class="ins">${d.findings.map(f => `<li>${esc(f)}</li>`).join("")}</ul>` + tb("Per jumlah entry terisi", d.by.legs) + tb("Per grade", d.by.grade) + tb("Per rezim BTC", d.by.regime) + tb("Per sisi", d.by.side) + `<div class="empty" style="padding-top:4px">${esc(d.note)}</div>`; }
async function loadAb() { const d = await J("/api/ab"); if (!d) { $("abt").innerHTML = '<div class="empty">Belum ada hasil.</div>'; return; }
  $("abt").innerHTML = (d.rows.length ? `<table><tr><th>Usulan</th><th class="v">TP1 usulan</th><th class="v">Wilson bawah</th><th class="v">n</th><th class="v">TP1 live (sinyal sama)</th><th class="v">Fill usulan/live</th><th>Hasil</th></tr>${d.rows.map(a => `<tr><td class="tw">${esc(a.label)}</td><td class="v">${PC(a.prop.tp1)}</td><td class="v">${PC(a.prop.lo)}</td><td class="v">${a.prop.n}</td><td class="v">${PC(a.live.tp1)}</td><td class="v">${PC(a.prop.fill)} / ${PC(a.live.fill)}</td><td class="${/LEBIH BAIK/.test(a.verdict) ? "up" : /BURUK/.test(a.verdict) ? "down" : ""}">${esc(a.verdict)}</td></tr>`).join("")}</table>` : `<div class="empty">Belum ada trade usulan yang selesai · ${d.pending} leg sedang berjalan.</div>`) + `<div class="empty" style="padding-top:4px">${esc(d.note)}</div>`; }
async function loadFund() { const d = await J("/api/funding"); if (!d) { $("fund").innerHTML = '<div class="empty">Belum ada hasil.</div>'; return; }
  $("fund").innerHTML = (d.signals ? `<table><tr><th>Funding</th><th class="v">TP1 SHORT</th><th class="v">Wilson 95%</th><th class="v">n</th></tr>${d.buckets.map(b => `<tr><td class="tw">${esc(b.name)}</td><td class="v">${PC(b.tp1)}</td><td class="v">${PC(b.lo)}–${PC(b.hi)}</td><td class="v">${b.n}${b.n < 30 ? ' <span style="color:var(--gold)">n kecil</span>' : ""}</td></tr>`).join("")}</table>` : '<div class="empty">Belum ada sinyal SHORT selesai dengan data funding.</div>') + `<div class="empty" style="padding-top:4px">${esc(d.note)}</div>`; }
const wLo = (p, n, z = 1.96) => { if (!n || p == null) return null; const d = 1 + z * z / n, c = p + z * z / (2 * n), m = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)); return (c - m) / d; };
async function loadQfRecs() { const d = await J("/api/qfrecs"); if (!d) { $("qfrecs").innerHTML = '<div class="empty">Belum ada hasil.</div>'; return; }
  const small = n => n < 100 ? ' <span style="color:var(--gold)">n kecil</span>' : "";
  const PF = x => x == null ? "—" : x.toFixed(2);
  const e = d.exitCompare, row = (k, s) => `<tr><td class="tw">${k}</td><td class="v">${s.n}</td><td class="v">${PC(s.tp1)} <span style="opacity:.6">(n ${s.tp1N})</span></td><td class="v">${PC(wLo(s.tp1, s.tp1N))}</td><td class="v ${cls(s.avg)}">${spct(s.avg, 2)}</td><td class="v">${PF(s.pf)}</td><td class="v ${cls(s.sum)}">${spct(s.sum, 1)}</td></tr>`;
  const better = e && e.n && e.card.avg != null && e.ladder.avg != null ? (e.card.avg > e.ladder.avg ? "Ikuti kartu lebih baik per trade" : "Tangga lebih baik per trade") : null;
  let h = `<div class="empty" style="padding-top:0"><b>1 · Cara keluar: tangga vs "ikuti kartu" (SL ke entry setelah TP1)</b></div>`;
  h += e && e.n ? `<table><tr><th>Exit</th><th class="v">trade</th><th class="v">TP1</th><th class="v">Wilson bawah</th><th class="v">rata²/trade</th><th class="v">PF</th><th class="v">total</th></tr>${row("Tangga (sekarang)", e.ladder)}${row("Ikuti kartu", e.card)}</table>
    <div class="empty" style="padding-top:4px">${e.n} sinyal sama${small(e.n)} · ${e.replayed} di-replay dari candle 1 jam, ${e.n - e.replayed} live${better ? ` · <b>${better}</b> (${spct(e.card.avg - e.ladder.avg, 2)})` : ""}. TP1 identik di kedua cara (beda hanya setelah TP1). ${esc(e.note)}</div>`
    : `<div class="empty">Belum ada sinyal selesai dengan dua cara keluar.</div>`;
  h += `<div class="empty" style="padding-top:12px"><b>2 · Tag A/B (hanya tanda, tidak memblok sinyal)</b></div><table><tr><th>Kelompok</th><th class="v">TP1</th><th class="v">Wilson bawah</th><th class="v">n</th><th class="v">rata²/trade</th><th class="v">sisanya TP1 / rata²</th><th>Hasil</th></tr>${(d.tags || []).map(t => `<tr><td class="tw">${esc(t.name)}</td><td class="v">${PC(t.group.tp1)}</td><td class="v">${t.group.tp1N ? PC(t.group.lo) : "—"}</td><td class="v">${t.group.tp1N}${small(t.group.tp1N)}</td><td class="v ${cls(t.group.avg)}">${spct(t.group.avg, 2)}</td><td class="v">${PC(t.rest.tp1)} / ${spct(t.rest.avg, 2)} <span style="opacity:.6">(n ${t.rest.tp1N})</span></td><td class="${/LEBIH BAIK/.test(t.verdict) ? "up" : ""}">${esc(t.verdict)}</td></tr>`).join("")}</table>
    <div class="empty" style="padding-top:4px">Lulus hanya jika n ≥ 100 di tiap kelompok, Wilson bawah kelompok &gt; TP1 sisanya, dan profit/sinyal tidak lebih rendah. Konteks ATR/RSI baru direkam sejak 15 Nov.</div>`;
  const bt = d.backtest;
  if (bt && bt.sides) {
    const td = s => `<td class="v">${PC(s.tp1)}</td><td class="v">${PC(s.lb)}</td><td class="v">${s.n}</td><td class="v ${cls(s.perSig)}">${spct(s.perSig, 2)}</td>`;
    h += `<div class="empty" style="padding-top:12px"><b>3 · Backtest aturan filter (data uji, di luar data latih)</b></div><table><tr><th>Sisi · aturan</th><th class="v">TP1</th><th class="v">Wilson bawah (z ${bt.z})</th><th class="v">n</th><th class="v">profit/sinyal</th><th>Hasil</th></tr>${Object.entries(bt.sides).map(([side, s]) => `<tr><td class="tw"><b>${esc(side)} · semua sinyal (dasar)</b></td>${td(s.base.test)}<td>—</td></tr>` + (s.res || []).map(r => `<tr><td class="tw">${esc(side)} · ${esc(r.name)}</td>${td(r.test)}<td class="${r.verdict === "LOLOS" ? "up" : r.verdict === "GAGAL" ? "down" : ""}">${esc(r.verdict)}${r.verdict === "LOLOS" ? " · belum terkonfirmasi" : ""}</td></tr>`).join("")).join("")}</table>
    <div class="empty" style="padding-top:4px">${d.tests} aturan diuji sekaligus → temuan tunggal belum terkonfirmasi sampai lolos lagi di data forward (z ${bt.z} sudah dikoreksi untuk banyak uji). Diperbarui ${new Date(bt.at).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB. Backtest, bukan jaminan.</div>`;
  }
  const g = d.digest; $("qfdigest").innerHTML = g && g.items.length ? g.items.map(x => `<li class="${x.ok ? "good" : "info"}"><b>${x.ok ? "✅ siap dipasang" : "⏳ tunggu data"}</b> · ${esc(x.title)}<br><span style="opacity:.8">n ${x.n}${small(x.n)} · Wilson bawah ${PC(x.lo)} (${esc(x.metric)}) · ${esc(x.why)}</span></li>`).join("") + `<li class="info">${esc(g.note)} · ${esc(g.day)}</li>` : '<li class="info">Belum ada usulan hari ini.</li>';
  $("qfrecs").innerHTML = h + `<div class="empty" style="padding-top:8px">${esc(d.note)} · ${d.resolved}/${d.total} sinyal selesai${d.overall ? ` · semua kartu selesai (tangga): TP1 ${PC(d.overall.tp1)} n ${d.overall.tp1N}, rata² ${spct(d.overall.avg, 2)}/trade, PF ${d.overall.pf == null ? "—" : d.overall.pf.toFixed(2)}` : ""}</div>`; }
async function loadNgate() { const d = await J("/api/newsgate"); if (!d) { $("ngate").innerHTML = '<div class="empty">Belum ada hasil (diisi tiap jam oleh monitor).</div>'; return; }
  const tr = (k, v) => `<tr><td class="tw">${k}</td><td class="v">${PC(v.tp1)}</td><td class="v">${PC(v.lo)}–${PC(v.hi)}</td><td class="v">${v.n}${v.n < 30 ? ' <span style="color:var(--gold)">n kecil</span>' : ""}</td></tr>`;
  $("ngate").innerHTML = `<table><tr><th>Sinyal publik</th><th class="v">TP1 (TP1 ÷ TP1+SL)</th><th class="v">Wilson 95%</th><th class="v">n</th></tr>${tr("Lolos gate", d.pass)}${tr("Diblok gate (semua)", d.blocked)}${tr("· berita negatif koin", d.coin)}${tr("· event makro ±30 mnt", d.macro)}</table>`
    + `<div class="empty" style="padding-top:6px">Hasil: <b>${esc(d.verdict)}</b> · ${d.signals} sinyal selesai</div>`
    + (d.recent.length ? `<ul class="ins">${d.recent.map(r => `<li>${esc(r.base)} ${esc(r.side)} · ${esc(r.why || "")} → ${esc(r.res || "berjalan")}</li>`).join("")}</ul>` : "")
    + `<div class="empty" style="padding-top:0">${esc(d.note)}</div>`; }
loadDig(); loadGap(); loadAb(); loadFund(); loadNgate(); loadQfRecs(); setInterval(loadQfRecs, 300000);
loadAcc(); loadShs(); loadOpt(); setInterval(loadAcc, 600000);
load(); loadBacktest(); loadWeekly(); loadWrf(); loadSumm(); setInterval(loadWrf, 600000); setInterval(loadWeekly, 300000);
setInterval(load, 30000);
