# Quantum Forge · Agent Arena

25 AI agents paper-trading Quantum Forge signals against **live Bybit prices**, shown in an animated 3D arena.
Each agent runs its own QF scan (same engine as `worker.js` v1.4.3), analyses every coin with its own skill,
and decides to open or skip — leverage 1x–10x, own risk %, entry style, exit style and stop.

Labelled on screen as **Paper Trading**: start balance $1,000 per agent, Bybit maker/taker fees included,
isolated-margin liquidation simulated. No real orders are placed.

## WAJIB sebelum mengubah worker.js: QF deploy gate

```bash
node --no-warnings sim/tools/qf-gate.mjs --claims   # exit 1 = JANGAN ./deploy.sh
node --no-warnings sim/tools/qf-gate.mjs --accept   # sesudah deploy: worker ini jadi baseline live
```

The gate runs the candidate `worker.js` (its CONFIG values, `gradeSignal()` and publish filters) on a sealed eval set, `data/eval/sealed-*.json.gz` (8,718 replayed signals over 1 year, checked with sha256). It fails if any of these happen:
- the set's hash changes;
- the TP1 win rate (TP1 ÷ (TP1+SL)) drops below the baseline;
- profit per signal drops below the baseline;
- `handleGlobalScan` changes before its formula is ported to `lib/qfsim.js`.

`--claims` recomputes the card's public numbers (grade tooltip, fill rate, tips, /track-record) from raw data. Backtest, not a guarantee.

## Run

```bash
cd sim
cp .env.example .env      # then set your own ADMIN_PWD
node server.js            # http://localhost:8787
```

No `npm install` needed (Node 20+, zero dependencies; Three.js loads from jsDelivr in the browser).

## Mac mini 24/7

1. **Keep it awake:** System Settings → Energy → turn on "Prevent automatic sleeping when the display is off"
   (and "Start up automatically after a power failure").
2. **Auto-start + auto-restart:**
   ```bash
   cd sim && chmod +x scripts/install-mac.sh && ./scripts/install-mac.sh
   ```
   Remove with `./scripts/install-mac.sh uninstall`. Logs are in `sim/logs/`.
3. **Open it from anywhere (Cloudflare Tunnel)** — e.g. `https://arena.quantumforge.app`:
   ```bash
   brew install cloudflared
   cloudflared tunnel login
   cloudflared tunnel create qf-arena
   cloudflared tunnel route dns qf-arena arena.quantumforge.app
   ```
   Create `~/.cloudflared/config.yml`:
   ```yaml
   tunnel: qf-arena
   credentials-file: /Users/<you>/.cloudflared/<tunnel-id>.json
   ingress:
     - hostname: arena.quantumforge.app
       service: http://localhost:8787
     - service: http_status:404
   ```
   Then `sudo cloudflared service install` so the tunnel also starts on boot.
   The page is protected by `ADMIN_PWD` (5 wrong attempts → 15 min lock per IP).

## Files

| Path | What |
|---|---|
| `lib/scan.js` | Port of `handleGlobalScan` (same picks/levels) + indicator context |
| `lib/agents.js` | The 25 agents: skill rules, leverage, risk, entry/exit/stop styles |
| `lib/engine.js` | Paper-trading engine: fills, TP ladder, SL, breakeven, liquidation, fees, history |
| `lib/market.js` | Bybit tickers (2s live price poll) + 1H kline cache |
| `server.js` | HTTP server, login, SSE live stream, JSON APIs |
| `public/` | 3D arena (Three.js), leaderboard, live feed, agent drawer |
| `data/state.json` | Persistent state (survives restarts). Delete it to reset all agents to $1,000 |

If `worker.js` scan logic changes, mirror the change in `lib/scan.js`.

## Mac mini lab automation
- `lib/candles.js` + `tools/candles-sync.mjs` — local SQLite archive of 1H Bybit candles (`data/candles.db`, 1 year, 30 majors + current top-volume coins). Universe = coins listed today, so dead/delisted coins are missing (mild survivorship bias).
- `lib/qfsim.js` + `tools/qf-backtest-1y.mjs` — 1-year replay of QF v1.5.0 (seeded, ~1 s): variants, side × BTC trend, per month, out-of-sample.
- `tools/nightly.mjs` — update candles → backtest → `reports/YYYY-MM-DD.md` + `reports/latest.md` (+ live shadow, journal, arena). Installed with `./scripts/install-nightly.sh` (daily 02:30, launchd).
- `lib/replay.js` + `tools/qf-sweep.mjs` — weekly parameter sweep (864 settings: layer gap, SL %, entries, pullback scale, exit, BTC side rule) chosen on the first 9 months, checked on the last 3. ~5 s. Runs from `nightly.mjs` on Sundays; result in `data/sweep.json` and the report.

### Watchdog (every 5 min)
`./scripts/install-watchdog.sh` installs `app.quantumforge.lab-watchdog` → `tools/watchdog.mjs`.
Checks: arena local server + engine heartbeat (`lastHistAt` < 15 min), cloudflared + arena.quantumforge.app, nightly report < 26 h, disk > 5 GB.
Arena down → `launchctl kickstart -k` (state persists), max once per 15 min. macOS notification on break / recover, reminder every 6 h.
Log: `logs/watchdog.log` · status: `logs/watchdog.state.json` · dry run: `node --no-warnings tools/watchdog.mjs --dry`.

### Kronos time machine (lab only)
Kronos-small (github.com/shiyu-coder/Kronos, MIT) in `vendor/Kronos`, Python env `kronos/.venv`.
`node --no-warnings tools/kronos-export.mjs 600` → `kronos/.venv/bin/python kronos/tm_backtest.py 12 48` (resumable) → `node --no-warnings tools/kronos-report.mjs`.
Scores each QF signal from N Kronos paths: P(fill), P(TP1 before SL), P(TP1 | fill), drift. Nothing feeds worker.js.

### Hedge-fund desks (free, paper only)
- **Risk desk** (lib/engine.js): ≤1% equity risk per trade, agent halts at -10% from its peak for 72h, global kill switch (`POST /api/risk/kill?on=1`, button on /lab). `GET /api/risk`.
- **Execution desk**: freqtrade 2026.10 (+ccxt) DRY-RUN, `freqtrade/user_data/strategies/QFStrategy.py` = QF v1.5.0 on 20 Bybit majors, 1% risk, MaxDrawdown 10% protection. `./scripts/install-freqtrade.sh` (launchd `app.quantumforge.freqtrade-paper`, API 127.0.0.1:8794). Never put exchange keys in its config.
- **Investment committee**: lib/committee.js, local Ollama llama3 votes bull/bear/risk on every shadow signal; results on /lab and in the nightly report.
- Skipped on purpose: OpenBB, RD-Agent, daily_stock_analysis, ai-hedge-fund, TradingAgents (stock-focused or paid APIs), NautilusTrader, hummingbot (live execution / market making).
