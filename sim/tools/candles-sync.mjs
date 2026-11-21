// Usage: node --no-warnings tools/candles-sync.mjs [days=365]
// Backfills + updates the local 1H candle archive (sim/data/candles.db).
import { openDb, sync, stats } from "../lib/candles.js";
const days = +(process.argv[2] || 365);
const db = openDb();
const t0 = Date.now();
const r = await sync(db, { days, log: m => process.stderr.write(m + "  ") });
const s = stats(db);
console.log(JSON.stringify({ ...r, ...s, first: new Date(s.first).toISOString(), last: new Date(s.last).toISOString(), sec: Math.round((Date.now() - t0) / 1000) }));
