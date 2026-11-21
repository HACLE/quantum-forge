// Post a finished reel to Instagram (Reels) and Threads via Meta's official APIs.
//   node tools/social-post.mjs <reel-id> [--ig] [--threads] [--go]
//   e.g. node tools/social-post.mjs 01-scan-ai-30 --ig --threads          (dry run: shows what would be posted)
//        node tools/social-post.mjs 01-scan-ai-30 --ig --threads --go     (uploads + publishes: PUBLIC, cannot be undone by this script)
// Video:   reels/vo/<id>-<VOICE>.mp4 (VOICE from env POST_VOICE, default Charon); cover: reels/vo/<id>-cover.jpg (optional)
// Caption: reels/captions.md section "## <base-id>.mp4" (base id = id without "-30"), disclaimer included.
// Meta needs a public URL for the video: files are put in a Cloudflare R2 bucket (wrangler) served at R2_PUBLIC_BASE.
// sim/.env (added by the user, never printed): META_IG_TOKEN, META_IG_USER_ID, META_THREADS_TOKEN, META_THREADS_USER_ID,
//   R2_BUCKET (e.g. qf-reels), R2_PUBLIC_BASE (e.g. https://pub-xxxx.r2.dev)
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2), id = args.find(a => !a.startsWith("--")), go = args.includes("--go");
const doIg = args.includes("--ig"), doTh = args.includes("--threads");
if (!id || (!doIg && !doTh)) { console.log("usage: node tools/social-post.mjs <reel-id> [--ig] [--threads] [--go]"); process.exit(1); }
const env = {}; for (const l of fs.readFileSync(path.join(ROOT, ".env"), "utf8").split("\n")) { const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/); if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "").trim(); }
const need = [...(doIg ? ["META_IG_TOKEN", "META_IG_USER_ID"] : []), ...(doTh ? ["META_THREADS_TOKEN", "META_THREADS_USER_ID"] : []), "R2_BUCKET", "R2_PUBLIC_BASE"];
const missing = need.filter(k => !env[k]);

const voice = process.env.POST_VOICE || "Charon";
const video = path.join(ROOT, "reels", "vo", `${id}-${voice}.mp4`), cover = path.join(ROOT, "reels", "vo", `${id}-cover.jpg`);
if (!fs.existsSync(video)) { console.log("video not found:", video); process.exit(1); }
const c30 = path.join(ROOT, "reels", "captions-30.md");   // soft-selling captions for the 30 s reels
const base = fs.existsSync(c30) && fs.readFileSync(c30, "utf8").includes(`## ${id}.mp4`) ? id : id.replace(/-30$/, "");
const md = fs.readFileSync(base === id && fs.existsSync(c30) ? c30 : path.join(ROOT, "reels", "captions.md"), "utf8");
const sec = md.split(/\n---\n/).find(s => s.includes(`## ${base}.mp4`));
if (!sec) { console.log("no caption for", base, "in reels/captions.md"); process.exit(1); }
const caption = sec.split("\n").filter(l => !l.startsWith("## ")).join("\n").trim();
if (!/investasi/.test(caption) || !/⚠️/.test(caption)) { console.log("caption has no disclaimer, refusing"); process.exit(1); }
// Threads: 500 chars max. Keep the hook and the disclaimer whole; drop hashtags, then middle paragraphs; one topic tag.
const paras = caption.split(/\n\n+/).filter(p => !/^#/.test(p)), disc = paras.findIndex(p => p.startsWith("⚠️"));
let keep = [...paras]; while (keep.join("\n\n").length + 9 > 500 && keep.length > 2) keep.splice(keep.length - (disc >= 0 ? 3 : 2), 1);
const thText = (keep.join("\n\n") + "\n\n#crypto").slice(0, 500);

console.log(`reel:    ${path.relative(ROOT, video)}${fs.existsSync(cover) ? " + cover" : ""}`);
console.log(`targets: ${[doIg && "Instagram Reels", doTh && "Threads"].filter(Boolean).join(", ")}`);
console.log(`caption (${caption.length} chars${doTh && thText.length < caption.length ? `, Threads cut to ${thText.length}` : ""}):\n---\n${caption}\n---`);
if (missing.length) { console.log("missing in sim/.env:", missing.join(", ")); process.exit(go ? 1 : 0); }
if (!go) { console.log("dry run: nothing uploaded or posted. Add --go to publish."); process.exit(0); }

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function call(url, params, method = "POST") {   // tokens go in the POST body, never in a printed URL
  const r = await fetch(method === "GET" ? `${url}?${new URLSearchParams(params)}` : url, method === "GET" ? {} : { method, body: new URLSearchParams(params) });
  const j = await r.json();
  if (!r.ok || j.error) throw new Error(`${r.status} ${j.error?.message || JSON.stringify(j).slice(0, 200)}`);
  return j;
}
async function waitReady(url, token, field, ok, bad) {
  for (let i = 0; i < 60; i++) {
    const j = await call(url, { fields: field, access_token: token }, "GET");
    if (j[field] === ok) return; if (j[field] === bad) throw new Error(`processing failed: ${JSON.stringify(j)}`);
    await sleep(5000);
  }
  throw new Error("processing timed out");
}

// 1) public URLs via R2
const stamp = Date.now().toString(36), put = f => {
  const key = `${stamp}-${path.basename(f)}`;
  execFileSync("npx", ["wrangler", "r2", "object", "put", `${env.R2_BUCKET}/${key}`, "--file", f, "--remote"], { stdio: "ignore", cwd: ROOT });
  return `${env.R2_PUBLIC_BASE.replace(/\/$/, "")}/${key}`;
};
const vurl = put(video), curl = fs.existsSync(cover) ? put(cover) : null;
console.log("uploaded to R2:", vurl);

// 2) Instagram Reels: container -> wait FINISHED -> publish
if (doIg) {
  const G = "https://graph.facebook.com/v21.0", t = env.META_IG_TOKEN;
  const c = await call(`${G}/${env.META_IG_USER_ID}/media`, { media_type: "REELS", video_url: vurl, caption, share_to_feed: "true", ...(curl ? { cover_url: curl } : {}), access_token: t });
  await waitReady(`${G}/${c.id}`, t, "status_code", "FINISHED", "ERROR");
  const p = await call(`${G}/${env.META_IG_USER_ID}/media_publish`, { creation_id: c.id, access_token: t });
  const l = await call(`${G}/${p.id}`, { fields: "permalink", access_token: t }, "GET").catch(() => ({}));
  console.log("Instagram posted:", l.permalink || p.id);
}
// 3) Threads: container -> wait FINISHED -> publish
if (doTh) {
  const T = "https://graph.threads.net/v1.0", t = env.META_THREADS_TOKEN;
  const c = await call(`${T}/${env.META_THREADS_USER_ID}/threads`, { media_type: "VIDEO", video_url: vurl, text: thText, access_token: t });
  await waitReady(`${T}/${c.id}`, t, "status", "FINISHED", "ERROR");
  const p = await call(`${T}/${env.META_THREADS_USER_ID}/threads_publish`, { creation_id: c.id, access_token: t });
  const l = await call(`${T}/${p.id}`, { fields: "permalink", access_token: t }, "GET").catch(() => ({}));
  console.log("Threads posted:", l.permalink || p.id);
}
