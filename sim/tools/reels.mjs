// Timelapse Reels of the arena in phone mode (headless Chrome, no screen needed).
//   node tools/reels.mjs [--start 23:00] [--hours 6] [--every 12] [--fps 30]
// 6 h / 12 s = 1800 frames -> 60 s at 30 fps, 1080x1920. Output: reels/arena-<date>.mp4 (frames deleted after a good encode).
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const HOURS = +arg("hours", 6), EVERY = +arg("every", 12), FPS = +arg("fps", 30), START = arg("start", "");
const PORT = process.env.PORT || 8787;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = m => console.log(new Date().toLocaleString("en-GB", { timeZone: "Asia/Jakarta" }), m);

// session cookie = same token server.js issues after login (read from sim/.env at runtime, never printed)
let pwd = process.env.ADMIN_PWD || "";
if (!pwd) for (const l of fs.readFileSync(path.join(ROOT, ".env"), "utf8").split("\n")) { const m = l.match(/^\s*ADMIN_PWD\s*=\s*(.*)$/); if (m) pwd = m[1].replace(/^["']|["']$/g, ""); }
const TOKEN = crypto.createHash("sha256").update("qf-arena:" + pwd.trim()).digest("hex");

if (START) {                                            // wait until HH:MM WIB
  const [h, m] = START.split(":").map(Number);
  const wib = new Date(Date.now() + 7 * 3600000); const t = Date.UTC(wib.getUTCFullYear(), wib.getUTCMonth(), wib.getUTCDate(), h, m) - 7 * 3600000;
  const wait = t > Date.now() ? t - Date.now() : t + 86400000 - Date.now();
  log(`waiting ${Math.round(wait / 60000)} min until ${START} WIB`); await sleep(wait);
}

const day = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
const DIR = path.join(ROOT, "reels", "frames-" + day); fs.mkdirSync(DIR, { recursive: true });
const OUT = path.join(ROOT, "reels", `arena-${day}.mp4`);

const CHROME = path.join(os.homedir(), "Library/Caches/ms-playwright/chromium_headless_shell-1223/chrome-headless-shell-mac-arm64/chrome-headless-shell");
const bin = fs.existsSync(CHROME) ? CHROME : execFileSync("sh", ["-c", "ls -d ~/Library/Caches/ms-playwright/chromium_headless_shell-*/*/chrome-headless-shell | tail -1"], { encoding: "utf8" }).trim();
const DBG = 9333;
const chrome = spawn(bin, ["--headless", `--remote-debugging-port=${DBG}`, "--user-data-dir=" + path.join(os.tmpdir(), "qf-reels-chrome"), "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "about:blank"], { stdio: "ignore" });
process.on("exit", () => chrome.kill());

let ws, id = 0; const pending = new Map();
const cdp = (method, params = {}) => new Promise((ok, no) => { const i = ++id; pending.set(i, { ok, no }); ws.send(JSON.stringify({ id: i, method, params })); });
async function open() {
  for (let i = 0; i < 30; i++) { try { const t = await (await fetch(`http://127.0.0.1:${DBG}/json/list`)).json(); const pg = t.find(x => x.type === "page"); if (pg) { ws = new WebSocket(pg.webSocketDebuggerUrl); break; } } catch (_) {} await sleep(500); }
  if (!ws) throw new Error("chrome did not start");
  await new Promise(r => ws.onopen = r);
  ws.onmessage = e => { const m = JSON.parse(e.data); const p = pending.get(m.id); if (p) { pending.delete(m.id); m.error ? p.no(new Error(m.error.message)) : p.ok(m.result); } };
  await cdp("Network.enable");
  await cdp("Network.setCookie", { name: "qf_arena", value: TOKEN, domain: "127.0.0.1", path: "/" });
  await cdp("Emulation.setDeviceMetricsOverride", { width: 360, height: 640, deviceScaleFactor: 3, mobile: true });   // 1080x1920
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  await cdp("Emulation.setUserAgentOverride", { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148" });
  await cdp("Page.enable");
  await cdp("Page.navigate", { url: `http://127.0.0.1:${PORT}/` });
  await sleep(10000);                                  // let the 3D scene build
  if (!process.argv.includes("--plain")) await cdp("Runtime.evaluate", { expression: "document.getElementById('btn-present').click()" });   // cinematic orbit + rotating panels
  await sleep(3000);
}
await open();

const N = Math.round(HOURS * 3600 / EVERY);
log(`recording ${N} frames every ${EVERY}s -> ${(N / FPS).toFixed(0)}s video`);
let n = 0, t0 = Date.now(), reloads = 0;
for (let k = 0; k < N; k++) {
  const due = t0 + k * EVERY * 1000; if (due > Date.now()) await sleep(due - Date.now());
  try {
    const { data } = await cdp("Page.captureScreenshot", { format: "jpeg", quality: 85 });
    fs.writeFileSync(path.join(DIR, `f${String(n++).padStart(5, "0")}.jpg`), Buffer.from(data, "base64"));
  } catch (e) { log("shot failed: " + e.message); }
}
log(`${n} frames, encoding`);
execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", path.join(DIR, "f%05d.jpg"), "-vf", "scale=1080:1920:flags=lanczos,format=yuv420p", "-c:v", "libx264", "-preset", "slow", "-crf", "20", "-movflags", "+faststart", OUT]);
if (fs.statSync(OUT).size > 100000) fs.rmSync(DIR, { recursive: true });
log("done: " + OUT);
process.exit(0);
