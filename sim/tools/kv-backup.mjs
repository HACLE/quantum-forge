// Daily backup of the live QF Cloudflare KV (VAULT: keys, users, history) to sim/data/kv-backups/kv-YYYY-MM-DD.json.gz.
// Read-only on Cloudflare: 1 list call per 1,000 keys + bulk reads (free plan: 100k reads/day, no writes used).
// Auth = the wrangler OAuth login on this Mac (`npx wrangler login`); `wrangler whoami` refreshes the token first.
// Keeps the last 30 days. Files contain password hashes + user data -> folder is chmod 700, files 600.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ACCOUNT = "c67baba419981787079b6ceb8cb540b7";
const NS = "b968079472ad4c7e8af60b967a1a00ab";   // VAULT
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "data", "kv-backups");
const API = `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/storage/kv/namespaces/${NS}`;

function token() {
  try { execFileSync("npx", ["-y", "wrangler", "whoami"], { cwd: path.dirname(ROOT), stdio: "ignore", timeout: 120000 }); } catch (_) {}
  const cfg = fs.readFileSync(path.join(os.homedir(), "Library/Preferences/.wrangler/config/default.toml"), "utf8");
  const m = /^oauth_token\s*=\s*"([^"]+)"/m.exec(cfg);
  if (!m) throw new Error("no wrangler login — run: npx wrangler login");
  return m[1];
}

async function main() {
  const H = { Authorization: "Bearer " + token(), "content-type": "application/json" };
  const names = []; let cursor = "";
  do {
    const r = await (await fetch(`${API}/keys?limit=1000${cursor ? "&cursor=" + cursor : ""}`, { headers: H })).json();
    if (!r.success) throw new Error("list failed: " + JSON.stringify(r.errors));
    for (const k of r.result) names.push({ name: k.name, expiration: k.expiration || null });
    cursor = r.result_info && r.result_info.cursor;
  } while (cursor);

  const data = {};
  for (let i = 0; i < names.length; i += 100) {
    const chunk = names.slice(i, i + 100).map(k => k.name);
    const r = await (await fetch(`${API}/bulk/get`, { method: "POST", headers: H, body: JSON.stringify({ keys: chunk }) })).json();
    if (!r.success) throw new Error("bulk get failed: " + JSON.stringify(r.errors));
    Object.assign(data, r.result.values);
  }
  const missing = names.filter(k => data[k.name] === undefined).length;
  if (missing) throw new Error(missing + " keys could not be read — backup not written");

  fs.mkdirSync(OUT, { recursive: true, mode: 0o700 }); fs.chmodSync(OUT, 0o700);
  const day = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
  const file = path.join(OUT, `kv-${day}.json.gz`);
  const body = JSON.stringify({ t: Date.now(), namespace: NS, count: names.length, expirations: Object.fromEntries(names.filter(k => k.expiration).map(k => [k.name, k.expiration])), data });
  fs.writeFileSync(file + ".tmp", zlib.gzipSync(body), { mode: 0o600 });
  fs.renameSync(file + ".tmp", file);
  const old = fs.readdirSync(OUT).filter(f => /^kv-\d{4}-\d{2}-\d{2}\.json\.gz$/.test(f)).sort().slice(0, -30);
  for (const f of old) fs.unlinkSync(path.join(OUT, f));
  const keys = names.filter(k => k.name.startsWith("key:")).length, users = names.filter(k => k.name.startsWith("USER:")).length;
  console.log(`${new Date().toISOString()} kv backup ok -> ${file} (${names.length} entries: ${keys} keys, ${users} accounts, ${(fs.statSync(file).size / 1024).toFixed(0)} KB)`);
}
main().catch(e => { console.error(new Date().toISOString() + " kv backup FAILED: " + e.message); process.exit(1); });
