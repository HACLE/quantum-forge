// INVESTMENT COMMITTEE (lab only, free): a local LLM on the Mac mini (Ollama, llama3 by default) plays three roles —
// Bull analyst, Bear analyst, Risk manager — and votes take/skip on every QF signal the shadow ledger records.
// Idea borrowed from TradingAgents / ai-hedge-fund (those repos are built for stocks); this version reads only what QF
// already has: levels, indicators, BTC regime and headlines. Votes are stored on the shadow row and judged later
// against the row's real paper result, exactly like the Kronos test. It never blocks or changes a signal.
const URL = process.env.OLLAMA_URL || "http://127.0.0.1:11434";
const MODEL = process.env.COMMITTEE_MODEL || "llama3";
const ROLES = ["bull", "bear", "risk"];

function prompt(sig, ctx) {
  const c = sig.ctx || {}, side = sig.side || "LONG", lv = side === "SHORT" && sig.short ? sig.short : sig;
  const f = (x, d = 4) => x == null || !isFinite(x) ? "n/a" : (+x).toPrecision(d);
  const pct = x => x == null || !isFinite(x) ? "n/a" : (x * 100).toFixed(2) + "%";
  return `You are the investment committee of a crypto signal desk. A QF signal is proposed:
coin ${sig.base}/USDT perpetual, side ${side}, price ${f(sig.price, 6)}
entries ${lv.entries.map(x => f(x, 6)).join(" / ")}, stop ${f(lv.sl, 6)}, targets ${lv.targets.map(x => f(x, 6)).join(" / ")}
1H RSI ${f(c.rsi, 3)}, EMA25 ${f(c.ema25, 6)} vs EMA99 ${f(c.ema99, 6)}, 4H trend ${c.trend4h == null ? "n/a" : c.trend4h ? "up" : "down"},
24h change ${pct(c.chg24)}, ATR ${pct(c.atrPct)}, funding ${c.funding == null ? "n/a" : (c.funding * 100).toFixed(4) + "%"}, liquidity rank ${c.volRank || "n/a"}
BTC regime ${ctx.regime || "n/a"} (24h ${pct(ctx.btc24)}), market mood ${ctx.mood == null ? "n/a" : ctx.mood}
headlines: ${(ctx.headlines || []).slice(0, 3).join(" | ") || "none"}
Each member answers independently in one short sentence. bull looks for reasons it works, bear for reasons it fails,
risk judges the stop distance, liquidity and market regime. Reply ONLY with JSON:
{"bull":{"vote":"take|skip","why":"..."},"bear":{"vote":"take|skip","why":"..."},"risk":{"vote":"take|skip","why":"..."}}`;
}

export async function committeeVote(sig, ctx = {}) {
  const t0 = Date.now();
  const r = await fetch(URL + "/api/chat", {
    method: "POST", signal: AbortSignal.timeout(90000),
    body: JSON.stringify({ model: MODEL, stream: false, format: "json", options: { temperature: 0.2, num_predict: 220 }, messages: [{ role: "user", content: prompt(sig, ctx) }] }),
  });
  if (!r.ok) throw new Error("ollama " + r.status);
  const j = await r.json();
  let v; try { v = JSON.parse(j.message.content); } catch (_) { throw new Error("bad json"); }
  const votes = {};
  for (const k of ROLES) { const x = v[k] || {}; votes[k] = { vote: String(x.vote || "").toLowerCase().startsWith("take") ? "take" : "skip", why: String(x.why || "").slice(0, 140) }; }
  const takes = ROLES.filter(k => votes[k].vote === "take").length;
  return { model: MODEL, votes, takes, take: takes >= 2, secs: Math.round((Date.now() - t0) / 100) / 10 };
}

/** small serial queue so the Mac mini never runs two LLM calls at once */
export function committeeQueue(onDone, log = () => {}) {
  const q = []; let busy = false, fails = 0;
  const run = async () => {
    if (busy || !q.length) return; busy = true;
    const job = q.shift();
    try { onDone(job.row, await committeeVote(job.sig, job.ctx)); fails = 0; }
    catch (e) { if (fails++ % 20 === 0) log("[committee] " + e.message); }
    finally { busy = false; setTimeout(run, 500); }
  };
  return { push: (row, sig, ctx) => { if (q.length < 30) { q.push({ row, sig, ctx }); run(); } }, size: () => q.length };
}
