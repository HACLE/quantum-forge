// Real-time 60 s Reels (1080x1920) of a QF / arena page in phone mode, with big on-screen text.
//   node tools/reel-rec.mjs <id|all>      specs: reels/specs.json   output: reels/<id>.mp4
// QF pages come from a LOCAL test worker (http://localhost:8799, test key) — never a real user key.
// Arena pages use the local arena (session token made from sim/.env at runtime, never printed).
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SPECS = JSON.parse(fs.readFileSync(process.env.REEL_SPECS || path.join(ROOT, "reels", "specs.json"), "utf8"));
const want = process.argv[2] || "all";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const FPS = 10; let DUR = +(process.env.REEL_DUR || 60);   // REEL_DUR=5 for short clips

let pwd = process.env.ADMIN_PWD || "";
if (!pwd) for (const l of fs.readFileSync(path.join(ROOT, ".env"), "utf8").split("\n")) { const m = l.match(/^\s*ADMIN_PWD\s*=\s*(.*)$/); if (m) pwd = m[1].replace(/^["']|["']$/g, ""); }
const ARENA_TOKEN = crypto.createHash("sha256").update("qf-arena:" + pwd.trim()).digest("hex");

const bin = process.env.REEL_CHROME || execFileSync("sh", ["-c", "ls -d ~/Library/Caches/ms-playwright/chromium_headless_shell-*/*/chrome-headless-shell | tail -1"], { encoding: "utf8" }).trim();
const DBG = 9334;
const chrome = spawn(bin, [process.env.REEL_CHROME ? "--headless=new" : "--headless", `--remote-debugging-port=${DBG}`, "--user-data-dir=" + path.join(os.tmpdir(), "qf-reel-rec"), "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "about:blank"], { stdio: "ignore" });
process.on("exit", () => chrome.kill());

let ws, id = 0; const pending = new Map();
const cdp = (method, params = {}) => new Promise((ok, no) => { const i = ++id; pending.set(i, { ok, no }); ws.send(JSON.stringify({ id: i, method, params })); });
const js = async expr => { const r = await cdp("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }); return r.result && r.result.value; };
for (let i = 0; i < 30 && !ws; i++) { try { const t = await (await fetch(`http://127.0.0.1:${DBG}/json/list`)).json(); const pg = t.find(x => x.type === "page"); if (pg) ws = new WebSocket(pg.webSocketDebuggerUrl); } catch (_) {} if (!ws) await sleep(500); }
await new Promise(r => ws.onopen = r);
let lastFrame = null;
ws.onmessage = e => { const m = JSON.parse(e.data);
  if (m.method === "Page.screencastFrame") { lastFrame = m.params.data; ws.send(JSON.stringify({ id: ++id, method: "Page.screencastFrameAck", params: { sessionId: m.params.sessionId } })); return; }
  const p = pending.get(m.id); if (p) { pending.delete(m.id); m.error ? p.no(new Error(m.error.message)) : p.ok(m.result); } };
await cdp("Page.enable"); await cdp("Network.enable");
console.log("gpu:", await js("(()=>{const g=document.createElement('canvas').getContext('webgl');const e=g&&g.getExtension('WEBGL_debug_renderer_info');return e?g.getParameter(e.UNMASKED_RENDERER_WEBGL):'none'})()"));
await cdp("Network.setCookie", { name: "qf_arena", value: ARENA_TOKEN, domain: "127.0.0.1", path: "/" });
await cdp("Emulation.setDeviceMetricsOverride", { width: 360, height: 640, deviceScaleFactor: 3, mobile: true });
const setDsf = (f, d) => d   // spec.desktop = {w,h}: plain desktop browser view, no phone emulation
  ? cdp("Emulation.setDeviceMetricsOverride", { width: d.w, height: d.h, deviceScaleFactor: f, mobile: false })
  : cdp("Emulation.setDeviceMetricsOverride", { width: 360, height: 640, deviceScaleFactor: f, mobile: true });
await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
await cdp("Emulation.setUserAgentOverride", { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148" });

// overlay: big headline + sub line + fixed honesty strip; text is set with textContent (no HTML from specs)
const OVERLAY = `(()=>{if(document.getElementById('rl'))return;const s=document.createElement('style');s.textContent=
'#rl{position:fixed;left:14px;right:14px;top:96px;z-index:2147483647;pointer-events:none;text-align:center;font-family:Inter,system-ui,sans-serif;transition:opacity .35s}'+
'#rl b{display:inline;background:#0b0f14ee;color:#fff;font-size:25px;line-height:1.38;font-weight:900;padding:4px 10px;border-radius:10px;-webkit-box-decoration-break:clone;box-decoration-break:clone;box-shadow:0 0 0 2px #e8c35a}'+
'#rl i{display:block;margin-top:12px;font-style:normal;color:#ffe58a;font-size:16px;font-weight:800;text-shadow:0 2px 8px #000,0 0 3px #000}'+
'#rlx{position:fixed;left:0;right:0;bottom:0;z-index:2147483647;pointer-events:none;background:#000c;color:#cfd6df;font:600 10.5px Inter,system-ui,sans-serif;text-align:center;padding:5px 8px}';
document.head.appendChild(s);const d=document.createElement('div');d.id='rl';d.innerHTML='<b></b><i></i>';document.body.appendChild(d);
})()`;
const setText = async (h, sub) => { await js(OVERLAY); return js(`(()=>{const d=document.getElementById('rl');d.querySelector('b').textContent=${JSON.stringify(h || "")};d.querySelector('i').textContent=${JSON.stringify(sub || "")};d.style.opacity=${h ? 1 : 0};})()`); };

async function record(spec) {
  DUR = spec.dur || +(process.env.REEL_DUR || 60);   // 30 s cuts set "dur" in specs.json
  const out = process.env.REEL_OUT || path.join(ROOT, "reels", spec.id + ".mp4"), dir = path.join(ROOT, "reels", "frames-" + spec.id);
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  if (spec.qf) {   // fresh local test key: no device lock, no scan cooldown (local KV of the test worker only)
    execFileSync("npx", ["wrangler", "kv", "key", "put", "--local", "--binding", "VAULT", "key:QF-REELS-TEST", JSON.stringify({ plan: "VIP", devices: [], user: "trader", durationMs: 31536000000 })], { cwd: process.env.QF_WTEST, stdio: "ignore" });
    spec.pre = `(()=>{const L=localStorage;L.setItem('FORGE_KEY','QF-REELS-TEST');L.setItem('QF_LANG_PREF','ID');L.setItem('QF_LEGAL_ACCEPTED_V1','1');L.setItem('QF_LEGAL_TS',String(Date.now()));L.setItem('QF_ONBOARD_V1','1');L.removeItem('QF_LAST_DATA');L.removeItem('QF_LAST_SCAN');})()`;
  }
  const D = spec.desktop;
  if (D) { await cdp("Emulation.setTouchEmulationEnabled", { enabled: false }); await cdp("Emulation.setUserAgentOverride", { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36" }); }
  await setDsf(spec.dsf || (D ? 1 : 3), D);   // 3D pages: 720x1280 capture (faster frames), upscaled by ffmpeg
  if (spec.pre) { await cdp("Page.navigate", { url: new URL(spec.url).origin + "/" }); await sleep(2500); await js(spec.pre); }
  await cdp("Page.navigate", { url: spec.url }); await sleep((spec.wait || 8) * 1000);
  if (spec.setup) { await js(spec.setup); await sleep((spec.setupWait || 3) * 1000); }
  const dsf = spec.dsf || (D ? 1 : 3); const VW = D ? D.w : 360, VH = D ? D.h : 640, OW = D ? D.w : 1080, OH = D ? D.h : 1920; lastFrame = null;
  await cdp("Page.startScreencast", { format: "jpeg", quality: 95, maxWidth: VW * dsf, maxHeight: VH * dsf, everyNthFrame: 1 });
  const scenes = spec.scenes; let si = -1, n = 0;
  const t0 = Date.now();
  while (Date.now() - t0 < DUR * 1000) {
    const t = (Date.now() - t0) / 1000;
    const k = scenes.findLastIndex(s => s.at <= t);
    if (k !== si) { si = k; const s = scenes[k]; if (!spec.noOverlay) await setText(s.h, s.sub); if (s.js) js(s.js).catch(() => {}); }
    const data = lastFrame || (await cdp("Page.captureScreenshot", { format: "jpeg", quality: 95 })).data;   // screencast keeps up with 3D pages
    fs.writeFileSync(path.join(dir, `f${String(n++).padStart(5, "0")}.jpg`), Buffer.from(data, "base64"));
    const due = t0 + n * 1000 / FPS; if (due > Date.now()) await sleep(due - Date.now());
  }
  await cdp("Page.stopScreencast");
  const rate = (n / DUR).toFixed(3);   // real capture rate -> exactly DUR s
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", rate, "-i", path.join(dir, "f%05d.jpg"), "-vf", `scale=${OW}:${OH}:flags=lanczos,fps=30,format=yuv420p`, "-t", String(DUR), "-c:v", "libx264", "-preset", "medium", "-crf", "16", "-movflags", "+faststart", out]);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`${spec.id}: ${n} frames (${rate} fps) -> ${out}`);
}

for (const s of SPECS.filter(s => want === "all" || want.split(",").includes(s.id))) {
  try { await record(s); } catch (e) { console.log(s.id + " FAILED: " + e.message); }
}
process.exit(0);
