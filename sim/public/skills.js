// Skill explanations (ID / EN), taken from the real entry rules in sim/lib/agents.js (SKILLS).
export const SKILLS = {
  trend:      { name: "Trend Following", id: "Hanya masuk saat tren naik terkonfirmasi: EMA25 di atas EMA99, EMA25 sedang menanjak, RSI belum kepanasan.", en: "Only trades confirmed uptrends: EMA25 above EMA99, EMA25 rising, RSI not overbought." },
  meanrev:    { name: "Mean Reversion", id: "Beli di bawah garis tengah Bollinger, dekat pita bawah, lebih suka RSI di bawah 45 — berharap harga kembali ke rata-rata.", en: "Buys below the mid Bollinger band near the lower band, prefers RSI under 45 — expects a return to the mean." },
  momentum:   { name: "Momentum", id: "Ikut koin yang sudah naik 2%+ dalam 24 jam, harga di atas EMA25 dan RSI sehat (52–72).", en: "Rides coins already up 2%+ in 24h, trading above EMA25 with healthy RSI (52–72)." },
  breakout:   { name: "Breakout", id: "Hanya masuk koin yang sedang menekan titik tertinggi 48 jam terakhir.", en: "Only enters coins pressing against their 48h high." },
  conserv:    { name: "Capital Preservation", id: "Wajib tren naik + koin 30 besar paling likuid, dan rasio untung:rugi minimal 1.", en: "Requires an uptrend + top-30 liquidity, and wants reward:risk of 1 or better." },
  degen:      { name: "Full Send", id: "Mengambil semua sinyal Quantum Forge tanpa filter — paling agresif.", en: "Takes every Quantum Forge signal with no filter — the most aggressive." },
  rr:         { name: "Risk:Reward Hunter", id: "Hanya ambil setup dengan potensi untung minimal 1.2x potensi rugi.", en: "Only takes setups with reward:risk of 1.2 or better." },
  oversold:   { name: "Oversold Sniper", id: "Menunggu RSI di bawah 38 dekat pita bawah Bollinger (koin sedang dijual berlebihan).", en: "Waits for RSI under 38 near the lower Bollinger band (coin oversold)." },
  bluechip:   { name: "Blue-chip Only", id: "Hanya trading 15 koin paling likuid.", en: "Trades only the 15 most liquid coins." },
  contrarian: { name: "Contrarian", id: "Beli koin yang sudah turun 3%+ dalam 24 jam (melawan arus).", en: "Buys coins down 3%+ in 24h (against the crowd)." },
  vol:        { name: "Volatility Sniper", id: "Butuh ATR 0.8%–3%: gerak cukup besar tapi masih terkendali.", en: "Needs ATR between 0.8% and 3% so moves are big enough but controlled." },
  range:      { name: "Range Trader", id: "Koin bervolatilitas rendah di bawah garis tengah Bollinger, RSI 30–50 (harga bergerak menyamping).", en: "Low-volatility coins below the mid band, RSI 30–50 (sideways markets)." },
  liquidity:  { name: "Liquidity Follower", id: "Ikut 25 koin dengan volume terbesar yang momentumnya positif.", en: "Follows the top-25 volume coins with positive momentum." },
  balanced:   { name: "Quant Balanced", id: "Checklist berbobot: tren, kemiringan EMA, RSI, untung:rugi, likuiditas, ruang ke TP.", en: "Weighted checklist: trend, EMA slope, RSI, reward:risk, liquidity, TP room." },
  rsiturn:    { name: "RSI Turn", id: "RSI 38–55 dengan EMA25 mulai berbalik naik.", en: "RSI 38–55 with EMA25 turning up." },
};
export const lang = () => { try { return localStorage.getItem("qf-lang") === "en" ? "en" : "id"; } catch (_) { return "id"; } };
export const skillTip = k => { const s = SKILLS[k]; return s ? `${s.name} — ${s[lang()]}` : k; };
