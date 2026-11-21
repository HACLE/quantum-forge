// Feed carousel (IG 4:5, 1080x1350) per December topic: cover, 4 points, CTA+disclaimer.
//   node tools/feed-make.mjs <id,id|all>   -> reels/upload/<id>/feed-1..6.jpg + caption-feed.txt
import fs from "node:fs"; import path from "node:path"; import os from "node:os";
import { execFileSync } from "node:child_process";
import { TOPICS, DISC } from "../reels/dec.mjs";
const want = process.argv[2] || "all";
const bin = execFileSync("sh", ["-c", "ls -d ~/Library/Caches/ms-playwright/chromium_headless_shell-*/*/chrome-headless-shell | tail -1"], { encoding: "utf8" }).trim();
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const css = `*{margin:0;box-sizing:border-box}body{width:1080px;height:1350px;background:radial-gradient(circle at 80% 0%,#2a2410 0,#0b0f14 55%),#0b0f14;color:#fff;font-family:Inter,system-ui,-apple-system,sans-serif;display:flex;flex-direction:column;padding:90px 90px 70px;position:relative;overflow:hidden}
.brand{font:800 30px/1 Inter,system-ui;letter-spacing:6px;color:#e8c35a}.brand small{display:block;margin-top:10px;font-size:20px;letter-spacing:5px;color:#7fd6b0}
.main{flex:1;display:flex;flex-direction:column;justify-content:center}.n{font:900 150px/1 Inter,system-ui;color:#e8c35a;opacity:.9}
h1{font-size:92px;line-height:1.08;font-weight:900;margin-top:20px}h2{font-size:74px;line-height:1.12;font-weight:900;margin-top:24px}
p{font-size:42px;line-height:1.4;color:#ffe58a;font-weight:700;margin-top:34px}.d{font-size:27px;line-height:1.45;color:#aab3bf;font-weight:500;margin-top:40px}
.foot{display:flex;justify-content:space-between;font:700 26px Inter,system-ui;color:#8892a0}.bar{position:absolute;left:0;top:0;bottom:0;width:14px;background:#e8c35a}
.cta{display:inline-block;margin-top:40px;background:#e8c35a;color:#0b0f14;font:900 48px Inter,system-ui;padding:22px 40px;border-radius:20px}`;
for (const [id, , sc, [hook, body, cta, disc, tags]] of TOPICS.filter(t => want === "all" || want.split(",").includes(t[0]))) {
  const d = path.join("reels", "upload", id); fs.mkdirSync(d, { recursive: true });
  const pts = sc.slice(1, 5), N = 2 + pts.length;
  const slides = [
    `<div class="main"><h1>${esc(sc[0][0])}</h1>${sc[0][1] ? `<p>${esc(sc[0][1])}</p>` : ""}<p style="color:#8892a0;font-size:34px;margin-top:60px">geser →</p></div>`,
    ...pts.map(([h, sub], i) => `<div class="main"><div class="n">${i + 1}</div><h2>${esc(h)}</h2>${sub ? `<p>${esc(sub)}</p>` : ""}</div>`),
    `<div class="main"><h2>${esc(cta.replace(/\s*🔗$/, ""))}</h2><div><span class="cta">Link di bio →</span></div><div class="d">${esc(DISC[disc])}</div></div>`];
  slides.forEach((s, i) => {
    const html = path.join(os.tmpdir(), `qf-feed-${id}-${i}.html`), png = html.replace(/html$/, "png");
    fs.writeFileSync(html, `<!doctype html><meta charset=utf-8><style>${css}</style><div class="bar"></div><div class="brand">QUANTUM FORGE<small>AI TRADING TOOLS</small></div>${s}<div class="foot"><span>quantumforge.app</span><span>${i + 1}/${N}</span></div>`);
    execFileSync(bin, ["--headless", "--hide-scrollbars", "--force-device-scale-factor=1", "--window-size=1080,1350", `--screenshot=${png}`, "file://" + html], { stdio: "ignore" });
    execFileSync("ffmpeg", ["-v", "error", "-y", "-i", png, "-q:v", "2", path.join(d, `feed-${i + 1}.jpg`)]);
    fs.rmSync(html); fs.rmSync(png);
  });
  let cap = `${hook}\n\n${body}\n\n${cta}\n\n${DISC[disc]}\n\n${tags.split(" ").slice(0, 3).join(" ")}`;   // Threads: max 500 chars
  if ([...cap].length > 490) cap = `${hook}\n\n${cta}\n\n${DISC[disc]}\n\n${tags.split(" ").slice(0, 3).join(" ")}`;
  fs.writeFileSync(path.join(d, "caption-feed.txt"), cap + "\n");
  console.log(id, "feed", N, "slides");
}
