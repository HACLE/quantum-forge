// Indonesian voiceover + background beat for the reels, synced per scene.
//   node tools/reel-vo.mjs <id,id|all> <Voice>     script: reels/vo.json (one line per scene of reels/specs.json)
//   output: reels/vo/<id>-<Voice>.mp4   segment cache: reels/vo/seg/   music: reels/music/beat.wav (tools/beat.mjs)
// Each line is spoken from its scene's start second, so voice and on-screen text change together.
// GEMINI_API_KEY is read from sim/.env at runtime and never printed.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const [want = "all", voice = "Puck"] = process.argv.slice(2);
// free tier = 10 TTS requests/day per model: on a quota error move to the next model
const MODELS = (process.env.VO_MODEL || "gemini-3.8-flash-tts,gemini-2.5-flash-preview-tts,gemini-3.1-flash-tts-preview,gemini-2.5-pro-preview-tts").split(","), SR = 24000;
let MODEL = MODELS[0];
const key = (fs.readFileSync(path.join(ROOT, ".env"), "utf8").match(/^\s*GEMINI_API_KEY\s*=\s*(.*)$/m) || [])[1]?.replace(/^["']|["']$/g, "").trim();
if (!key) { console.log("GEMINI_API_KEY missing in sim/.env"); process.exit(1); }
const VO = JSON.parse(fs.readFileSync(path.join(ROOT, "reels", "vo.json"), "utf8"));
const SPECS = JSON.parse(fs.readFileSync(path.join(ROOT, "reels", "specs.json"), "utf8"));
const MUSIC = process.env.VO_MUSIC || path.join(ROOT, "reels", "music", "beat.wav");
const OUT = path.join(ROOT, "reels", "vo"), SEG = path.join(OUT, "seg"); fs.mkdirSync(SEG, { recursive: true });

async function tts(text) {
  for (let i = 0; i < 5; i++) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
      method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({ contents: [{ parts: [{ text: VO.style + ":\n\n" + text }] }],
        generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } } }) });
    const j = await r.json();
    if (r.ok) { console.log(`  tts: ${MODEL}`); return Buffer.from(j.candidates[0].content.parts.find(p => p.inlineData).inlineData.data, "base64"); }   // 24 kHz s16le mono
    console.log(`  ${r.status} ${j.error?.status}: ${j.error?.message?.slice(0, 160)}`);
    if (r.status === 429 && MODELS.indexOf(MODEL) < MODELS.length - 1) { MODEL = MODELS[MODELS.indexOf(MODEL) + 1]; i--; continue; }
    if (r.status !== 429 && r.status < 500) throw new Error("TTS failed");
    await new Promise(s => setTimeout(s, 30000 * (i + 1)));
  }
  throw new Error("TTS retries exhausted");
}

// Gemini TTS often ends with a loud ~150 ms noise burst after a short silence (the "kresek").
// Cut at the last real silence near the end, drop leading/trailing silence, 10 ms fades.
function clean(pcm) {
  const n = pcm.length / 2, w = 240, s = i => pcm.readInt16LE(i * 2) / 32768;
  const db = []; for (let a = 0; a + w <= n; a += w) { let r = 0; for (let i = a; i < a + w; i++) r += s(i) ** 2; db.push(10 * Math.log10(r / w + 1e-12)); }
  let end = db.length;   // a burst = at most 200 ms of sound at the very end, after >= 100 ms of silence (a real last word is longer)
  for (let k = db.length - 1, quiet = 0; k >= db.length - 40 && k >= 0; k--) {
    if (db[k] < -45) { if (++quiet >= 10) { if (db.length - (k + quiet) <= 20) end = k + quiet; break; } } else quiet = 0;
  }
  while (end > 0 && db[end - 1] < -45) end--;
  let start = 0; while (start < end && db[start] < -45) start++;
  const a = start * w, b = end * w, f = 240, out = Buffer.alloc((b - a) * 2);
  for (let i = a; i < b; i++) out.writeInt16LE(Math.round(s(i) * Math.min(1, (i - a) / f, (b - 1 - i) / f) * 32767), (i - a) * 2);
  return out;
}

// cut a whole-reel VO into n lines at the n-1 longest pauses (the "(jeda satu detik)" gaps)
function split(pcm, lines) {
  const n = lines.length;
  const w = 240, N = Math.floor(pcm.length / 2 / w), db = [];
  for (let k = 0; k < N; k++) { let r = 0; for (let i = k * w; i < (k + 1) * w; i++) r += (pcm.readInt16LE(i * 2) / 32768) ** 2; db.push(10 * Math.log10(r / w + 1e-12)); }
  let a = 0; while (a < N && db[a] < -45) a++;
  let b = N; while (b > a && db[b - 1] < -45) b--;
  const gaps = []; for (let k = a, g = -1; k < b; k++) { if (db[k] < -45) { if (g < 0) g = k; } else if (g >= 0) { gaps.push([g, k]); g = -1; } }
  // TTS does not always pause between lines: pick, for each line boundary, the gap nearest to where the text
  // proportion says it should be (gap length breaks near-ties)
  const len = lines.map(l => l.length), tot = len.reduce((x, y) => x + y, 0), cuts = [];
  for (let i = 1, acc = 0; i < n; i++) {
    acc += len[i - 1]; const target = a + (b - a) * acc / tot, prev = cuts.at(-1)?.[1] ?? a;
    const best = gaps.filter(([g]) => g > prev).sort((x, y) => (Math.abs((x[0] + x[1]) / 2 - target) - 0.5 * (x[1] - x[0])) - (Math.abs((y[0] + y[1]) / 2 - target) - 0.5 * (y[1] - y[0])))[0];
    if (best) cuts.push(best);
  }
  if (cuts.length < n - 1) return null;
  const edges = [a, ...cuts.flatMap(([g, k]) => [g, k]), b], out = [];
  for (let i = 0; i < n; i++) out.push(pcm.subarray(edges[2 * i] * w * 2, edges[2 * i + 1] * w * 2));
  console.log("  cuts at (s):", cuts.map(([g, k]) => (g * w / SR).toFixed(1) + "/" + ((k - g) * w / SR).toFixed(2)).join(" "));
  return out;
}

for (const spec of SPECS.filter(s => (want === "all" || want.split(",").includes(s.id)) && VO.lines[s.id])) {
  const lines = VO.lines[spec.id], sc = spec.scenes, DUR = spec.dur || 60;
  if (lines.length !== sc.length) { console.log(`${spec.id}: ${lines.length} lines vs ${sc.length} scenes, skipped`); continue; }
  if (spec.flow) {   // continuous read: one take, no forced pauses; on-screen scenes are re-timed to the voice
    const raw = path.join(SEG, `${spec.id}-${voice}-flow.pcm`);
    if (!fs.existsSync(raw) || process.env.VO_REDO) fs.writeFileSync(raw, await tts(lines.join(" ")));
    const full = clean(fs.readFileSync(raw)), segs = split(full, lines), vd = full.length / 2 / SR;
    if (!segs) { console.log(`${spec.id}: could not place lines, skipped`); continue; }
    const times = segs.map((g, i) => i ? +(0.3 + (g.byteOffset - full.byteOffset) / 2 / SR - 0.1).toFixed(2) : 0);
    const dur = Math.ceil(0.3 + vd + 1.8);
    if (times.some((t, i) => Math.abs(t - sc[i].at) > 0.05) || spec.dur !== dur) {   // write timings back; re-record the video
      const all = JSON.parse(fs.readFileSync(path.join(ROOT, "reels", "specs.json"), "utf8")), me = all.find(x => x.id === spec.id);
      me.dur = dur; times.forEach((t, i) => me.scenes[i].at = t);
      fs.writeFileSync(path.join(ROOT, "reels", "specs.json"), JSON.stringify(all, null, 1) + "\n");
      console.log(`${spec.id}: VO ${vd.toFixed(1)}s, scenes re-timed to ${times.join(" ")} (dur ${dur}) -> re-record: node tools/reel-rec.mjs ${spec.id}, then run this again`);
      continue;
    }
    const f = path.join(SEG, `${spec.id}-${voice}-flow.clean.pcm`); fs.writeFileSync(f, full);
    mux(spec, dur, ["-f", "s16le", "-ar", String(SR), "-ac", "1", "-i", f], `[1:a]aresample=48000,highpass=f=80,adelay=300[s0]`, 1, voice);
    console.log(`${spec.id}: flow VO ${vd.toFixed(1)}s in ${dur}s`); continue;
  }
  // one TTS call per reel (free tier: 10 requests/day per model), lines separated by long pauses, then split at them
  const raw = path.join(SEG, `${spec.id}-${voice}-${MODEL}.pcm`);
  if (!fs.existsSync(raw) || process.env.VO_REDO) fs.writeFileSync(raw, await tts(lines.join("\n\n(jeda satu detik)\n\n")));
  const segs = split(fs.readFileSync(raw), lines);
  if (!segs) { console.log(`${spec.id}: could not find ${lines.length - 1} pauses, skipped`); continue; }
  const inputs = [], parts = [], log = [];
  for (let i = 0; i < lines.length; i++) {
    const f = path.join(SEG, `${spec.id}-${voice}-${i}.pcm`); fs.writeFileSync(f, clean(segs[i]));
    const d = fs.statSync(f).size / 2 / SR, at = sc[i].at + (i ? 0.15 : 0.3), slot = (sc[i + 1]?.at ?? DUR - 0.8) - at - 0.2;
    const fit = Math.min(+(process.env.VO_MAXFIT || 1.05), Math.max(1, d / slot));   // no rushing: shorten the text instead of speeding up
    inputs.push("-f", "s16le", "-ar", String(SR), "-ac", "1", "-i", f);
    parts.push(`[${i + 1}:a]aresample=48000,highpass=f=80,atempo=${fit.toFixed(3)},adelay=${Math.round(at * 1000)}[s${i}]`);
    log.push(`${sc[i].at}s:${d.toFixed(1)}/${slot.toFixed(1)}${fit > 1 ? "x" + fit.toFixed(2) : ""}${d / fit > slot + 0.05 ? "!" : ""}`);
  }
  mux(spec, DUR, inputs, parts.join(";"), lines.length, voice);
  console.log(`${spec.id}: ${log.join(" ")} -> ${mp4}`);
}

function mux(spec, DUR, inputs, parts, n, voice) {
  const m = n + 1, hasMusic = fs.existsSync(MUSIC);
  const filter = parts + `;${Array.from({ length: n }, (_, i) => `[s${i}]`).join("")}amix=inputs=${n}:normalize=0,` +
    `acompressor=threshold=0.1:ratio=3:attack=5:release=120:makeup=2,apad,asplit[v][sc]` +
    (hasMusic ? `;[${m}:a]aresample=48000,pan=mono|c0=0.5*c0+0.5*c1,volume=0.6[mu];[mu][sc]sidechaincompress=threshold=0.03:ratio=3:attack=20:release=300[md];[v][md]amix=inputs=2:normalize=0`
              : `;[sc]anullsink;[v]anull`) +
    `,volume=5dB,alimiter=limit=0.89:level=false,afade=t=out:st=${DUR - 1.2}:d=1.2[a]`;
  const mp4 = path.join(OUT, `${spec.id}-${voice}.mp4`);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", path.join(ROOT, "reels", spec.id + ".mp4"), ...inputs, ...(hasMusic ? ["-i", MUSIC] : []),
    "-filter_complex", filter, "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-t", String(DUR), "-movflags", "+faststart", mp4]);
}
