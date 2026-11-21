// Merge reels/dec.mjs into specs.json, vo.json and captions-30.md (idempotent).
import fs from "node:fs";
import { TOPICS, DISC } from "../reels/dec.mjs";
const S = JSON.parse(fs.readFileSync("reels/specs.json", "utf8")), V = JSON.parse(fs.readFileSync("reels/vo.json", "utf8"));
const T = { home: "01-scan-ai-30", scan: "02-grade-a-30", fv: "04-forge-vision-30", arena: "05-arena-25-ai-30", lb: "06-arena-leaderboard-30", scout: "07-scout-tower-30", acad: "08-academy-30" };
let md = fs.readFileSync("reels/captions-30.md", "utf8");
for (const [id, tpl, sc, [hook, body, cta, disc, tags]] of TOPICS) {
  const base = S.find(x => x.id === T[tpl]), old = S.find(x => x.id === id);
  const spec = { ...JSON.parse(JSON.stringify(base)), id, dur: 33, flow: true,
    scenes: sc.map(([h, sub], i) => ({ at: old?.scenes[i]?.at ?? i * 5, h, sub, ...(base.scenes[i]?.js ? { js: base.scenes[i].js } : {}) })) };
  if (old) spec.dur = old.dur;
  if (old) S[S.indexOf(old)] = spec; else S.push(spec);
  V.lines[id] = sc.map(x => x[2]);
  const tg = tags.split(" ").slice(0, 4).join(" ");   // Threads cross-post needs <= 500 chars
  let cap = `${hook}\n\n${body}\n\n${cta}\n\n${DISC[disc]}\n\n${tg}`; if ([...cap].length > 490) cap = `${hook}\n\n${body}\n\n${cta}\n\n${DISC[disc]}\n\n#quantumforge`;
  if ([...cap].length > 490) cap = `${hook}\n\n${cta}\n\n${DISC[disc]}\n\n${tg}`;
  md = md.replace(new RegExp(`\\n---\\n\\n## ${id}\\.mp4\\n[\\s\\S]*?(?=\\n---\\n|$)`), "");
  md += `\n---\n\n## ${id}.mp4\n${cap}\n`;
}
fs.writeFileSync("reels/specs.json", JSON.stringify(S, null, 1) + "\n"); fs.writeFileSync("reels/vo.json", JSON.stringify(V, null, 2) + "\n"); fs.writeFileSync("reels/captions-30.md", md);
console.log(TOPICS.length, "merged");
