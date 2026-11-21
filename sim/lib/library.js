// Trading library: well-known, public-domain style trading principles, each tied to a concrete
// rule the agents can use. Agents study it in the news/library corner. A principle is only adopted
// when the shared trade journal does not contradict it (self-learning stays evidence-based).
import { propose } from "./brain.js";

export const BOOKS = [
  { id: "trend", title: "Trend is your friend", cat: "Trend", lesson: "Trade searah tren besar; harga di atas EMA lambat = sisi beli lebih kuat.", rules: ["trend", "mtf4h"] },
  { id: "pullback", title: "Buy the pullback, not the breakout", cat: "Entry", lesson: "Masuk saat harga kembali ke area murah (band bawah / dekat rata-rata), bukan saat sudah lari.", rules: ["nearLowBB", "dip2", "belowMid"] },
  { id: "overheat", title: "Don't chase pumps", cat: "Entry", lesson: "Coin yang sudah naik tajam 24 jam rawan koreksi — tunggu dingin dulu.", rules: ["notHot"] },
  { id: "rsi", title: "Oversold is opportunity", cat: "Momentum", lesson: "RSI rendah dalam tren sehat sering jadi titik pantul.", rules: ["rsiBelow45"] },
  { id: "rr", title: "Reward must beat risk", cat: "Risk", lesson: "Ambil trade hanya bila jarak ke target sepadan dengan jarak ke stop.", rules: ["rr1", "tp1Room1.5"] },
  { id: "liquidity", title: "Trade liquid markets", cat: "Execution", lesson: "Volume besar = slippage kecil dan level lebih dihormati.", rules: ["liquid30"] },
  { id: "btc", title: "Bitcoin leads the market", cat: "Macro", lesson: "Altcoin jarang melawan arah BTC; cek rezim BTC sebelum entry.", rules: ["btcOk"] },
  { id: "funding", title: "Crowded trades unwind", cat: "Derivatives", lesson: "Funding rate ekstrem = posisi terlalu ramai di satu sisi, rawan squeeze.", rules: ["fundingOk"] },
  { id: "news", title: "Sell the rumour, respect the news", cat: "Sentiment", lesson: "Hindari coin dengan berita buruk; mood pasar positif membantu long.", rules: ["noBadNews", "moodOk"] },
  { id: "momentum", title: "Momentum persists short-term", cat: "Momentum", lesson: "EMA cepat yang menanjak menandakan dorongan masih ada.", rules: ["slope", "momUp1"] },
  { id: "bands", title: "Mean reversion at the bands", cat: "Volatility", lesson: "Harga yang menyentuh band luar Bollinger cenderung kembali ke tengah.", rules: ["nearLowBB", "belowMid"] },
  { id: "volatility", title: "Respect volatility", cat: "Volatility", lesson: "Pilih coin dengan ATR wajar — terlalu liar memicu stop, terlalu sepi tidak sampai target.", rules: ["atr0.5_2.5"] },
  { id: "rsizone", title: "RSI as a zone, not a trigger", cat: "Momentum", lesson: "RSI 30–50 dalam tren naik = area beli yang sehat.", rules: ["rsi30_50"] },
  { id: "deepdip", title: "Buy fear, not falling knives", cat: "Entry", lesson: "Pullback sedang (1,5–2%) lebih aman daripada mengejar dasar yang belum terbentuk.", rules: ["dip1.5"] },
  { id: "room", title: "Leave room to profit", cat: "Risk", lesson: "Jarak ke TP1 minimal 1% supaya fee dan slippage tidak memakan profit.", rules: ["tp1Room1"] },
  { id: "rr2", title: "Asymmetric bets", cat: "Risk", lesson: "Utamakan setup dengan R:R di atas 1,2 — satu menang menutup lebih dari satu kalah.", rules: ["rr1.2"] },
  { id: "deepliquid", title: "Depth over hype", cat: "Execution", lesson: "Coin top-15 volume punya order book tebal — level lebih dihormati.", rules: ["liquid15"] },
  { id: "breakout", title: "Breakouts need confirmation", cat: "Trend", lesson: "Breakout yang didukung momentum lebih bisa dipercaya daripada yang sendirian.", rules: ["breakout", "momUp2"] },
  { id: "mtf", title: "Higher timeframe rules", cat: "Trend", lesson: "Arah 4H menentukan; sinyal 1H yang searah 4H lebih jarang gagal.", rules: ["mtf4h", "aboveE25"] },
  { id: "journal", title: "Keep a trading journal", cat: "Discipline", lesson: "Catat setiap trade; aturan yang tidak terbukti di jurnal dibuang.", risk: { minAdj: 2 } },
  { id: "drawdown", title: "Survive the drawdown", cat: "Risk", lesson: "Setelah rugi beruntun, kecilkan ukuran posisi sampai kembali konsisten.", risk: { riskCap: 0.8 } },
  { id: "size", title: "Position sizing beats prediction", cat: "Risk", lesson: "Kecilkan ukuran setelah rentetan rugi; risiko per trade tetap kecil.", risk: { riskCap: 1.0 } },
  { id: "patience", title: "The best trade is often no trade", cat: "Discipline", lesson: "Lebih selektif saat win rate turun — kurangi jumlah trade.", risk: { minAdj: 3 } },
];

/** study one book. evidence(k) -> { n, edge, wrTrue, wrBase } from the journal. returns text for the activity log */
export function studyBook(b, evidence) {
  b.books = b.books || [];
  const left = BOOKS.filter(x => !b.books.includes(x.id));
  const book = left.length ? left[Math.floor(Math.random() * left.length)] : BOOKS[Math.floor(Math.random() * BOOKS.length)];
  if (!b.books.includes(book.id)) b.books.push(book.id);
  const adopted = [], rejected = [];
  for (const k of book.rules || []) {
    const ev = evidence ? evidence(k) : null;
    if (ev && ev.n >= 8 && ev.edge < 0) { rejected.push(k); continue; }       // journal disagrees: don't adopt
    if (!b.learned.includes(k)) { if (propose(b, k, "library")) adopted.push(k); }   // goes through the shadow gate first
  }
  if (book.risk) {
    if (book.risk.riskCap) b.riskMul = Math.min(b.riskMul, book.risk.riskCap);
    if (book.risk.minAdj && b.recent.length >= 5 && b.recent.reduce((s, x) => s + x, 0) / b.recent.length < 0.5) b.minAdj = Math.min(40, b.minAdj + book.risk.minAdj);
  }
  return { book, adopted, rejected };
}

/** library overview for the LAB: how many agents studied each book + live journal evidence of its rules */
export function libraryView(brains, evidence) {
  return BOOKS.map(bk => {
    const readers = brains.filter(b => (b.books || []).includes(bk.id)).length;
    const ev = (bk.rules || []).map(k => ({ k, ...(evidence(k) || {}) })).filter(x => x.n);
    return { id: bk.id, title: bk.title, cat: bk.cat, lesson: bk.lesson, readers, evidence: ev.map(x => ({ rule: x.k, n: x.n, edge: x.edge })) };
  });
}
