// Ready-to-upload folders: reels/upload/<id>/{video.mp4, cover.jpg, caption-instagram.txt, caption-threads.txt}
//   node tools/reel-pack.mjs <id,id|all-30>     voice: env POST_VOICE (default Charon)   captions: reels/captions-30.md
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const voice = process.env.POST_VOICE || "Charon", want = process.argv[2] || "all-30";
const md = fs.readFileSync(path.join(ROOT, "reels", "captions-30.md"), "utf8");
const ids = [...md.matchAll(/^## (\S+)\.mp4$/gm)].map(m => m[1]).filter(id => want === "all-30" || want.split(",").includes(id));
for (const id of ids) {
  const video = path.join(ROOT, "reels", "vo", `${id}-${voice}.mp4`);
  if (!fs.existsSync(video)) { console.log(`${id}: no video yet`); continue; }
  const caption = md.split(/\n---\n/).find(s => s.includes(`## ${id}.mp4`)).split("\n").filter(l => !l.startsWith("## ")).join("\n").trim();
  const paras = caption.split(/\n\n+/).filter(p => !/^#/.test(p)), keep = [...paras];   // Threads: 500 chars, disclaimer kept
  while (keep.join("\n\n").length + 9 > 500 && keep.length > 2) keep.splice(keep.length - 3, 1);
  const d = path.join(ROOT, "reels", "upload", id); fs.mkdirSync(d, { recursive: true });
  // browser upload limit is 10 MB per file: 2-pass encode to ~8.6 MB, still 1080x1920 (IG re-encodes to ~3.5 Mbps anyway)
  const dur = +execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", video], { encoding: "utf8" });
  const vk = Math.floor(8.6 * 8192 / dur - 160), out = path.join(d, "video.mp4"), log = path.join(d, "pass");
  for (const pass of [1, 2]) execFileSync("ffmpeg", ["-v", "error", "-y", "-i", video, "-c:v", "libx264", "-preset", "slow", "-b:v", vk + "k", "-pass", String(pass), "-passlogfile", log,
    ...(pass === 1 ? ["-an", "-f", "null", "/dev/null"] : ["-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", out])]);
  for (const f of fs.readdirSync(d)) if (f.startsWith("pass")) fs.rmSync(path.join(d, f));
  const cover = path.join(ROOT, "reels", "vo", `${id}-cover.jpg`);
  if (fs.existsSync(cover)) fs.copyFileSync(cover, path.join(d, "cover.jpg"));
  else execFileSync("ffmpeg", ["-v", "error", "-y", "-ss", "0.8", "-i", video, "-frames:v", "1", "-q:v", "1", path.join(d, "cover.jpg")]);
  fs.writeFileSync(path.join(d, "caption-instagram.txt"), caption + "\n");
  fs.writeFileSync(path.join(d, "caption-threads.txt"), keep.join("\n\n") + "\n\n#crypto\n");
  console.log(`${id}: packed (IG ${caption.length} chars, Threads ${keep.join("\n\n").length + 9})`);
}
