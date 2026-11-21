// Bahasa Indonesia / English switch for Arena, Scout Tower and Quantum Academy.
// Pages are written in Indonesian; in English mode every text node and tooltip attribute is translated
// from the dictionary below (a "*" stands for a live value such as a number, name or date).
// A MutationObserver keeps live-updating panels translated. Choice is saved per browser (localStorage "qf-lang").
(function () {
  const D = [
    // ---------- shared ----------
    ["Simulasi paper trading, bukan uang asli", "Paper-trading simulation, not real money"],
    ["Fullscreen untuk presentasi di TV", "Fullscreen for TV presentations"],
    ["⛶ LAYAR PENUH", "⛶ FULLSCREEN"], ["⛶ KELUAR", "⛶ EXIT"],
    ["Layar penuh untuk presentasi di TV (F)", "Fullscreen for TV presentations (F)"],
    ["win rate teruji", "proven win rate"], ["Win rate teruji", "Proven win rate"], ["· win rate teruji", "· proven win rate"],
    ["Win rate teruji (live)", "Proven win rate (live)"],
    ["n kecil", "small n"], ["tutup", "close"], ["hari", "days"], ["kelas", "class"], ["naik", "up"], ["turun", "down"], ["NAIK", "UP"], ["TURUN", "DOWN"],
    ["dan", "and"], ["hanya", "only"], ["berasal dari", "come from"], ["LULUS", "PASSED"], ["BELUM LULUS", "NOT PASSED"], ["24 jam", "24h"],
    ["Diperingkat pakai batas bawah statistik (95% keyakinan): perkiraan win rate paling konservatif berdasarkan jumlah trade yang ada, supaya hoki di sampel kecil tidak menang.",
     "Ranked by the statistical lower bound (95% confidence): the most conservative win-rate estimate for the number of trades so far, so luck on a small sample cannot win."],
    // ---------- Scout Tower ----------
    ["Peringkat 1–25", "Rank 1–25"], ["Peringkat 26–50", "Rank 26–50"], ["51–75 · zona rawan dicoret", "51–75 · cut-risk zone"], ["76–100 · masa percobaan", "76–100 · probation"],
    ["mutasi", "mutation"], ["acak", "random"], ["acak · mg *", "random · wk $1"], ["mutasi · mg *", "mutation · wk $1"], ["* ← * · mg *", "$1 ← $2 · wk $3"], ["SEMUA LANTAI", "ALL FLOORS"], ["Lihat gedung penuh", "View the whole tower"],
    ["🗓 Minggu", "🗓 Week"], ["⏱ Draft berikut", "⏱ Next draft"], ["✅ Dinilai (n≥30)", "✅ Judged (n≥30)"], ["📊 Trade selesai", "📊 Closed trades"],
    ["🏆 Top 10", "🏆 Top 10"], ["📋 Draft terakhir", "📋 Latest draft"], ["⭐ Hall of Fame", "⭐ Hall of Fame"],
    ["Belum ada draft.", "No draft yet."], ["Belum ada — butuh 3 draft berturut-turut di lantai Elite.", "None yet — needs 3 consecutive drafts on the Elite floor."],
    ["Belum ada agent dengan n ≥ *: urutan sementara berdasar jumlah trade (n kecil).", "No agent with n ≥ $1 yet: temporary order by trade count (small n)."],
    ["Minggu * · * WIB", "Week $1 · $2 WIB"], ["Dinilai: * · dicoret * · masuk *", "Judged: $1 · cut $2 · added $3"],
    ["Tidak ada yang dicoret (belum cukup data).", "Nobody was cut (not enough data yet)."], ["(acak)", "(random)"],
    ["WR * · n * · win rate teruji *", "WR $1 · n $2 · proven win rate $3"],
    ["Tiap draft mencoret maks * agent yang sudah dinilai dan ada di separuh bawah; 70% pengganti mutasi agent terbaik, 30% acak.", "Each draft cuts at most $1 judged agents from the bottom half; 70% of replacements are mutations of the best agents, 30% random."],
    ["Simulasi lab di harga live Bybit. Dinilai hanya bila n ≥ 30 trade selesai, pakai batas bawah Wilson 95% (hoki di n kecil tidak bisa menang). Bukan janji hasil. *", "Lab simulation on live Bybit prices. Judged only once n ≥ 30 closed trades, using the Wilson 95% lower bound (luck on small n cannot win). No promise of results. $1"],
    ["Trade selesai", "Closed trades"], ["Profit factor", "Profit factor"], ["Equity (mulai 1000)", "Equity (start 1000)"], ["Posisi / order", "Positions / orders"],
    ["Skill · lev", "Skill · lev"], ["Entry · exit · SL", "Entry · exit · SL"], ["Skor min · scan", "Min score · scan"], ["Asal", "Origin"], ["sinyal", "signal"],
    ["Belum ada trade selesai.", "No closed trades yet."], ["Agent", "Agent"], ["WR", "WR"],
    ["📺 Posisi terbuka (live)", "📺 Open positions (live)"], ["Tidak ada posisi terbuka.", "No open positions."], ["order menunggu", "pending order"],
    ["← Arena", "← Arena"], ["🎓 Quantum Academy →", "🎓 Quantum Academy →"],
    ["Arahkan kursor ke nama skill untuk penjelasan", "Hover a skill name for an explanation"],
    // ---------- Quantum Academy ----------
    ["Status terbaru", "Latest status"], ["Agent di Tower", "Agents in Tower"], ["Agent tertua di Tower", "Oldest agent in Tower"],
    ["Sudah ≥ 30 trade", "Already ≥ 30 trades"], ["Sudah ≥ 50 trade", "Already ≥ 50 trades"], ["Kandidat Academy", "Academy candidates"], ["Lulus Academy", "Academy graduates"],
    ["Agent dinilai", "Agents judged"], ["Jumlah trade", "Trades"], ["Jadi kandidat", "Became candidate"], ["PF uji", "Test PF"], ["Tanggal lulus", "Graduation date"],
    ["Di Scout Tower", "In Scout Tower"], ["Jadi kandidat", "Became candidate"],
    ["* agent", "$1 agents"],
    ["🧠 Ujian Academy: */5 syarat terpenuhi", "🧠 Academy exam: $1/5 requirements met"], ["saldo Tower", "Tower balance"], ["saldo Academy", "Academy balance"], ["Transkrip nilai (* SKS)", "Transcript ($1 credits)"], ["📖 * · * hari di Tower", "📖 $1 · $2 days in Tower"],
    ["Diperbarui * WIB (tiap jam). Uji Academy memakai histori * – *.", "Updated $1 WIB (hourly). The Academy exam uses history $2 – $3."],
    ["Belum ada kandidat: agent tertua di Scout Tower baru * hari dari syarat * hari. Paling cepat kandidat pertama muncul *, kalau ia juga sudah lolos semua syarat Tower.", "No candidates yet: the oldest Scout Tower agent is only $1 days old of the required $2 days. The first candidate can appear on $3 at the earliest, if it also passes every Tower requirement."],
    ["Belum ada kandidat: belum ada agent yang lolos semua 9 syarat Tower.", "No candidates yet: no agent passes all 9 Tower requirements."],
    ["Pusat pelatihan simulasi/backtest (PAPER), bukan sinyal live. Kandidat Academy", "Simulation/backtest training centre (PAPER), not live signals. Academy candidates"],
    ["Klik kandidat untuk lihat kartunya di bawah", "Click a candidate to see their card below"], ["🏫 Belum ada kandidat", "🏫 No candidates yet"],
    ["Menunggu agent Scout Tower genap 5 hari.", "Waiting for a Scout Tower agent to reach 5 days."],
    ["📚 Modul keahlian", "📚 Skill modules"], ["— skill agent yang sedang ditempa di Scout Tower", "— agent skills being forged in the Scout Tower"],
    ["🧑‍🎓 Kandidat Academy", "🧑‍🎓 Academy candidates"], ["🏅 Alumni (lulus Scout Tower + Academy)", "🏅 Alumni (passed Scout Tower + Academy)"],
    ["⚖️ Perbandingan asal agent di Scout Tower", "⚖️ Scout Tower agents by origin"],
    ["Agent yang sudah dinilai (minimal 30 trade selesai) di Scout Tower, menurut asalnya.", "Judged agents (at least 30 closed trades) in the Scout Tower, by origin."],
    ["✅ Usulan ke /lab (lulus Scout Tower DAN Academy)", "✅ Proposals for /lab (passed Scout Tower AND Academy)"],
    ["Baris ini tidak pernah mengubah worker.js secara otomatis — hanya usulan untuk ditinjau manusia di", "These rows never change worker.js automatically — they are only proposals for a human to review in"],
    ["Belum ada kandidat.", "No candidates yet."], ["Belum ada alumni.", "No alumni yet."], ["Belum ada usulan.", "No proposals yet."],
    ["GERBANG · dari Scout Tower (≥ 5 hari)", "GATE · from Scout Tower (≥ 5 days)"], ["RUANG KELAS", "CLASSROOM"], ["PERPUSTAKAAN SKILL", "SKILL LIBRARY"], ["RUANG UJIAN", "EXAM HALL"], ["PANGGUNG WISUDA", "GRADUATION STAGE"],
    ["Belum ada data — job Academy belum jalan dengan alur baru.", "No data yet — the Academy job has not run with the new flow."],
    ["📜 Syarat masuk & lulus (seleksi ketat)", "📜 Entry & graduation requirements (strict selection)"],
    ["Tahap 1 — Scout Tower (semua 9 wajib, data live uang simulasi)", "Stage 1 — Scout Tower (all 9 required, live data, simulated money)"],
    ["Tahap 2 — Ujian Academy (semua 5 wajib, data historis yang belum pernah dilihat)", "Stage 2 — Academy exam (all 5 required, unseen historical data)"],
    ["IPK minimal 3.85 dari 4.00", "GPA at least 3.85 of 4.00"], ["— 6 mata kuliah (15 SKS): akurasi TP1, profit factor, drawdown, jumlah trade, pertumbuhan saldo, rekam jejak Tower; A=4, A-=3.7, B+=3.3, B=3", "— 6 courses (15 credits): TP1 accuracy, profit factor, drawdown, trade count, balance growth, Tower track record; A=4, A-=3.7, B+=3.3, B=3"],
    ["Saldo paper dari Tower ikut dibawa ke Academy dan dipakai sebagai modal ujian (10% saldo per trade).", "The Tower paper balance carries over to the Academy and is used as exam capital (10% of balance per trade)."], ["Saldo", "Balance"], ["🎥 TUR OTOMATIS", "🎥 AUTO TOUR"], ["⏹ STOP TUR", "⏹ STOP TOUR"], ["📈 Saldo Tower → Academy", "📈 Balance Tower → Academy"], ["Saldo (modal $1000)", "Balance ($1000 start)"], ["Equity + posisi", "Equity + open"], ["belum masuk", "not yet"], ["Academy", "Academy"], ["🏆 IPK tertinggi sepanjang masa", "🏆 Highest GPA of all time"], ["Belum ada wisudawan. Syarat lulus: IPK ≥ 3.85.", "No graduates yet. Graduation needs GPA ≥ 3.85."], ["IPK", "GPA"], ["Tanggal lulus", "Graduation date"],
    ["Akurasi TP1 (Wilson bawah − baseline, poin %)", "TP1 accuracy (Wilson low − baseline, % pts)"], ["Profit factor ujian", "Exam profit factor"], ["Drawdown maksimum ujian", "Exam max drawdown"], ["Jumlah trade ujian (konsistensi)", "Exam trade count (consistency)"], ["Pertumbuhan saldo di Academy (%)", "Balance growth in Academy (%)"], ["Rekam jejak Tower (win rate Wilson bawah, %)", "Tower track record (Wilson-low win rate, %)"],
    ["Minimal * hari di Tower", "At least $1 days in Tower"], ["— cukup lama melewati beberapa kondisi pasar", "— long enough to live through several market conditions"],
    ["Minimal * trade selesai", "At least $1 closed trades"], ["— sampel cukup besar; 30 hanya syarat “dinilai”", "— a large enough sample; 30 is only the “judged” threshold"],
    ["Lantai Elite (peringkat 1–*)", "Elite floor (rank 1–$1)"], ["— unggul dibanding 99 agent lain", "— beats the other 99 agents"],
    ["Win rate teruji ≥ *", "Proven win rate ≥ $1"], ["— lebih baik dari lempar koin dengan keyakinan 95%", "— better than a coin flip with 95% confidence"],
    ["Profit factor ≥ *", "Profit factor ≥ $1"], ["— total untung minimal *x total rugi, sesudah fee", "— total profit at least $1x total loss, after fees"],
    ["Saldo di atas modal awal 1000", "Balance above the 1000 starting capital"], ["— benar-benar profit bersih", "— truly net profitable"],
    ["Max drawdown ≤ *", "Max drawdown ≤ $1"], ["— tidak pernah jatuh dalam dari puncak saldo", "— never fell deep from its balance peak"],
    ["0 likuidasi", "0 liquidations"], ["— manajemen risiko tidak pernah jebol", "— risk management never broke"],
    ["Trade untung terbesar ≤ * dari total untung", "Largest win ≤ $1 of total profit"], ["— bukan hasil satu trade hoki", "— not the result of one lucky trade"],
    ["TP1 di atas baseline (Wilson 95%)", "TP1 above baseline (Wilson 95%)"], ["— lebih sering kena target daripada sinyal tanpa filter", "— hits target more often than unfiltered signals"],
    ["Minimal * trade uji", "At least $1 test trades"], ["— diuji di banyak kejadian, bukan beberapa saja", "— tested on many events, not a handful"],
    ["Profit factor uji > *", "Test profit factor > $1"], ["— tetap untung di data yang belum pernah dilihat", "— still profitable on unseen data"],
    ["Drawdown uji ≤ *", "Test drawdown ≤ $1"], ["— tetap aman saat pasar berbalik", "— stays safe when the market turns"],
    ["Paling dekat lolos sekarang", "Closest to qualifying now"], ["* dari 9 syarat", "$1 of 9 requirements"], ["Belum terpenuhi:", "Not met yet:"],
    ["Academy menampung sampai", "The Academy holds up to"], ["25 kandidat", "25 candidates"],
    ["sekaligus (seluruh lantai Elite); tidak ada batas satu agent per 5 hari.", "at once (the whole Elite floor); there is no limit of one agent per 5 days."],
    ["yang sedang senggang (tidak ada posisi terbuka) terlihat membaca di perpustakaan. Ini tampilan saja: tidak mengubah cara mereka trading. Academy menampung sampai", "who are free (no open positions) are shown reading in the library. Display only: it does not change how they trade. The Academy holds up to"],
    ["Top 10 Tower", "Tower top 10"],
    ["— dari Scout Tower (lolos 9 syarat) → ujian Academy → lulus", "— from Scout Tower (passed 9 requirements) → Academy exam → graduate"],
    ["(lantai Elite, lolos 9 syarat ketat di bawah). Baru setelah itu ia diuji Academy di data historis yang belum pernah dilihat. Tidak ada kandidat buatan.", "(Elite floor, passing the 9 strict requirements below). Only then is it examined by the Academy on unseen historical data. No generated candidates."],
    [": agent harus lolos", ": an agent must pass"], ["semua syarat Tower", "every Tower requirement"],
    ["hari", "days"], ["lama di Tower", "time in Tower"], ["trade", "trades"], ["Elite", "Elite"], ["untung bersih", "net profit"], ["likuidasi", "liquidations"], ["bukan hoki", "not luck"],
    ["* / * hari", "$1 / $2 days"], ["Lolos 9 syarat Tower", "Passed 9 Tower requirements"], ["Terpenuhi", "Met"], ["Belum terpenuhi", "Not met yet"], ["Nama", "Name"], ["Skill", "Skill"],
    ["Agent di Scout Tower", "Agents in Scout Tower"], ["· * hari di Tower", "· $1 days in Tower"], ["🎯 Paling dekat lolos sekarang", "🎯 Closest to qualifying now"], ["📊 Status terbaru", "📊 Latest status"],
    ["PAPER · PUSAT PELATIHAN", "PAPER · TRAINING CENTRE"], ["Scout Tower →", "Scout Tower →"], ["Gagal memuat (login dulu di /lab).", "Failed to load (log in at /lab first)."], ["trade live", "live trades"],
    ["Di kampus 3D,", "In the 3D campus, the"], ["10 besar Scout Tower", "Scout Tower top 10"], ["Belum ada data.", "No data yet."], ["Status", "Status"], ["Trade live", "Live trades"], ["Win rate live", "Live win rate"], ["Win rate", "Win rate"],
    ["Drawdown, likuidasi dan trade untung terbesar mulai dicatat 14 Nov 2026; sebelum itu tidak ada datanya. Lulus Tahap 1 = jadi kandidat; lulus Tahap 2 = alumni dan usulan /lab (tetap ditinjau manusia).",
     "Drawdown, liquidations and largest win are recorded from 14 Nov 2026; there is no data before that. Passing Stage 1 = candidate; passing Stage 2 = alumni and a /lab proposal (still reviewed by a human)."],
    ["Belum ada kandidat: agent tertua di Scout Tower baru * hari dari syarat * hari. Paling cepat kandidat pertama muncul *, kalau ia juga sudah lolos semua syarat Tower.", "No candidates yet: the oldest Scout Tower agent is only $1 days old of the required $2 days. The first candidate can appear on $3 at the earliest, if it also passes every Tower requirement."],
    ["Memindai pasar…", "Scanning market…"], ["Tidak ada posisi", "No position"], ["drawdown", "drawdown"], ["profit factor", "profit factor"],
    ["* pos", "$1 pos"], ["Agent arena", "Arena agents"],
    // ---------- Arena ----------
    ["n kecil · * sinyal · WR *", "small n · $1 signals · WR $2"], ["sejak * WIB", "since $1 WIB"], ["▸ *", "▸ $1"],
    ["Jam tenang: tidak ada posisi ditutup dan tidak ada sinyal baru yang dievaluasi.", "Quiet hour: no positions closed and no new signals evaluated."],
    ["Agent: n kecil (* trade selesai) — tren belum bisa dinilai · QF: n kecil (* sinyal selesai, WR *) — tren belum bisa dinilai", "Agents: small n ($1 closed trades) — trend can't be judged yet · QF: small n ($2 signals closed, WR $3) — trend can't be judged yet"],
    ["Agent: n kecil (* trade selesai) — tren belum bisa dinilai", "Agents: small n ($1 closed trades) — trend can't be judged yet"],
    ["QF: n kecil (* sinyal selesai, WR *) — tren belum bisa dinilai", "QF: small n ($1 signals closed, WR $2) — trend can't be judged yet"],
    ["Jam ini * posisi ditutup, * menang (*), net *", "This hour $1 positions closed, $2 won ($3), net $4"],
    ["* order limit tidak terisi / kedaluwarsa (harga tidak sampai ke entry)", "$1 limit orders unfilled / expired (price never reached entry)"],
    ["Filter: * sinyal dilewati — *", "Filter: $1 signals skipped — $2"],
    ["Skip yang selesai jam ini: * dari * ternyata kena SL (modal terjaga), * sebenarnya akan kena TP1", "Skips resolved this hour: $1 of $2 would have hit SL (capital protected), $3 would actually have hit TP1"],
    ["* skor di bawah ambang", "$1 below score threshold"], ["* gagal rule wajib (R:R/volatilitas/likuiditas)", "$1 failed hard rules (R:R/volatility/liquidity)"],
    ["* aturan kebijakan (R:R minimum / rezim BTC)", "$1 policy rules (minimum R:R / BTC regime)"], ["* slot penuh", "$1 slots full"],
    ["* skor di bawah ambang, *", "$1 below score threshold, $2"], ["* gagal rule wajib (R:R/volatilitas/likuiditas), *", "$1 failed hard rules (R:R/volatility/liquidity), $2"],
    ["* aturan kebijakan (R:R minimum / rezim BTC), *", "$1 policy rules (minimum R:R / BTC regime), $2"],
    ["Eksekusi: *", "Execution: $1"],
    ["Skip → menang", "Skip → win"], ["🧬 Evolusi harian:", "🧬 Daily evolution:"], ["tiap * WIB", "every $1 WIB"],
    ["Evolusi harian: belum ada perubahan (butuh ≥ * trade per rule)", "Daily evolution: no changes yet (needs ≥ $1 trades per rule)"],
    ["Evolusi harian: belum ada perubahan (butuh ≥ * trade per rule) · memori rezim: *", "Daily evolution: no changes yet (needs ≥ $1 trades per rule) · regime memory: $2"],
    ["Evolusi harian: * · memori rezim: *", "Daily evolution: $1 · regime memory: $2"], ["Evolusi harian: *", "Daily evolution: $1"],
    ["Review 12/11: bobot ATR dinaikkan, RSI 30-50 diturunkan (bukti jurnal n≥30, belum aturan wajib)", "Review 12/11: ATR weight raised, RSI 30-50 lowered (journal evidence n≥30, not a mandatory rule yet)"],
    ["Review per jam: win rate 24 jam *% (* trade) → lebih selektif (*)", "Hourly review: 24h win rate $1% ($2 trades) → more selective ($3)"],
    ["Auto-learning 13:00: * item dari saran *", "Auto-learning 13:00: $1 items from the $2 suggestions"],
    ["Zoom presentasi: Leaderboard, Spotlight & Live activity lebih besar untuk proyektor (Z)", "Presentation zoom: bigger Leaderboard, Spotlight & Live activity for projectors (Z)"],
    ["LIVE PAPER TRADING — harga pasar live dari Bybit, uang simulasi (bukan uang asli)", "LIVE PAPER TRADING — live Bybit market prices, simulated money (not real money)"],
    ["Layar penuh panel ini (Esc untuk keluar)", "Fullscreen this panel (Esc to exit)"],
    ["*t = * trade sudah selesai. * = rentang win rate yang wajar (95%) — makin lebar, makin belum bisa dibedakan dari keberuntungan. DD = max drawdown, penurunan terbesar dari puncak saldo (hijau ≤ 5% sehat, merah > 5%). ? = baru < 30 trade, hasil masih bisa kebetulan.",
     "$1t = $2 closed trades. $3 = plausible win-rate range (95%) — the wider, the less distinguishable from luck. DD = max drawdown, the biggest fall from the balance peak (green ≤ 5% healthy, red > 5%). ? = fewer than 30 trades, results may still be chance."],
    ["SCAN TERAKHIR", "LAST SCAN"], ["baru saja", "just now"], ["* mnt lalu", "$1 min ago"], ["mnt lalu", "min ago"], ["Menunggu scan pertama…", "Waiting for the first scan…"],
    ["Belum ada bobot (butuh 30 trade/rule)", "No weights yet (needs 30 trades/rule)"], ["? = baru < 30 trade, hasil masih bisa kebetulan.", "? = fewer than 30 trades, results may still be chance."],
    ["? = agent ini baru * trade (< 30). Hasilnya masih bisa kebetulan, belum bisa dinilai skill.", "? = this agent has only $1 trades (< 30). Results may still be chance; skill can't be judged yet."],
    ["Kondisi pasar yang tercatat tepat saat agent masuk posisi, misalnya 'RSI < 30' atau 'BTC sedang naik'.", "Market condition recorded at the moment the agent entered, e.g. 'RSI < 30' or 'BTC rising'."],
    ["Jumlah trade yang sudah selesai saat kondisi ini BENAR. Makin besar, makin bisa dipercaya (idealnya 30+).", "Closed trades where this condition was TRUE. The bigger, the more trustworthy (ideally 30+)."],
    ["Persentase trade yang berakhir profit ketika kondisi ini BENAR saat entry.", "Share of trades that ended in profit when this condition was TRUE at entry."],
    ["Persentase trade yang berakhir profit ketika kondisi ini TIDAK terpenuhi saat entry — sebagai pembanding.", "Share of trades that ended in profit when this condition was NOT met at entry — for comparison."],
    ["Selisih win rate (benar − tidak). Positif/hijau = kondisi ini membantu menang; negatif/merah = sebaiknya dihindari.", "Win-rate difference (true − not). Positive/green = the condition helps win; negative/red = better avoided."],
    ["Skill learning: kemampuan agent yang tumbuh sendiri dari pengalaman (LIVE, uang simulasi). Angka naik saat agent memindai pasar, membaca berita, mengobrol, dan dari hasil trade — bukan janji profit.", "Skill learning: abilities that grow from experience (LIVE, simulated money). Numbers rise as the agent scans the market, reads news, chats, and from trade results — not a promise of profit."],
    ["ANALYSIS: ketelitian membaca grafik & indikator. Naik setiap kali agent memindai pasar.", "ANALYSIS: precision reading charts & indicators. Rises every time the agent scans the market."],
    ["RISK: kemampuan mengelola risiko. Naik terutama setelah rugi/kena SL, supaya agent lebih hati-hati (ukuran posisi & leverage).", "RISK: risk management. Rises mainly after a loss/SL so the agent becomes more careful (position size & leverage)."],
    ["TIMING: ketepatan waktu masuk/keluar. Naik saat trade berhasil kena target.", "TIMING: entry/exit timing. Rises when a trade hits its target."],
    ["NEWS: pemahaman berita pasar. Naik saat agent membaca berita di news wall atau perpustakaan.", "NEWS: market-news understanding. Rises when the agent reads the news wall or library."],
    ["SOCIAL: belajar dari agent lain. Naik saat mengobrol di lounge; makin tinggi, makin mudah mengadopsi rule dari teman (tetap lewat uji 30 trade).", "SOCIAL: learning from other agents. Rises when chatting in the lounge; higher means adopting friends' rules more easily (still via a 30-trade test)."],
    ["4H Trend Up (MTF): sebelum masuk, agent cek grafik 4 jam. Hanya ambil posisi bila tren 4 jam searah (naik untuk LONG). MTF = multi-timeframe.", "4H Trend Up (MTF): before entering, the agent checks the 4h chart and only trades when the 4h trend agrees (up for LONG). MTF = multi-timeframe."],
    ["R:R: perbandingan potensi untung (ke TP1) vs potensi rugi (ke SL). Rule ini hanya ambil setup dengan R:R minimal sebesar angka itu.", "R:R: potential profit (to TP1) vs potential loss (to SL). This rule only takes setups with at least that R:R."],
    ["RSI: indikator kekuatan harga 0–100. Rendah = sudah banyak dijual (oversold), tinggi = sudah naik banyak (overbought).", "RSI: price-strength indicator 0–100. Low = heavily sold (oversold), high = run up a lot (overbought)."],
    ["Likuiditas: hanya koin dengan volume transaksi terbesar (peringkat di bawah angka itu), supaya mudah masuk/keluar.", "Liquidity: only coins with the largest trading volume (ranked under that number), so entries/exits are easy."],
    ["Ruang ke TP1: jarak harga sekarang ke target pertama harus cukup lebar supaya layak diambil.", "Room to TP1: the distance from price to the first target must be wide enough to be worth it."],
    ["Pullback: harga harus sudah turun sedikit dari puncaknya dulu, supaya tidak membeli di pucuk.", "Pullback: price must dip a little from its high first, to avoid buying the top."],
    ["Momentum 24 jam: perubahan harga koin dalam 24 jam terakhir harus memenuhi batas ini.", "24h momentum: the coin's 24h price change must meet this threshold."],
    ["Berita: rule berbasis sentimen berita koin (dari news wall). Positif = mendukung, negatif = dihindari.", "News: rule based on coin news sentiment (from the news wall). Positive = supportive, negative = avoided."],
    ["Funding: biaya antar trader futures. Bila terlalu besar di satu sisi, pasar terlalu ramai — rule ini menghindarinya.", "Funding: fee between futures traders. When very large on one side the trade is crowded — this rule avoids it."],
    ["Rezim BTC: hanya masuk saat BTC tidak sedang turun (bull/range).", "BTC regime: only enter when BTC is not falling (bull/range)."],
    ["Mood pasar: sentimen pasar secara umum dari berita tidak boleh terlalu negatif.", "Market mood: overall news sentiment must not be too negative."],
    ["EMA: garis rata-rata harga. Rule ini memastikan harga berada di tren yang benar sebelum masuk.", "EMA: moving-average line. This rule makes sure price is in the right trend before entering."],
    ["Bollinger Band: pita di sekitar harga rata-rata. Dekat pita bawah = harga relatif murah.", "Bollinger Band: a band around the average price. Near the lower band = relatively cheap."],
    ["Rule yang dipelajari agent: lolos uji bayangan minimal 30 trade sebelum dipakai trading (LIVE, uang simulasi).", "Rule learned by the agent: passed a shadow test of at least 30 trades before being used (LIVE, simulated money)."],
    ["Trend following: ikut arah tren yang sedang berjalan (beli saat harga naik terus).", "Trend following: go with the current trend (buy while price keeps rising)."],
    ["Mean reversion: beli saat harga turun terlalu jauh dari rata-ratanya, berharap kembali ke rata-rata.", "Mean reversion: buy when price falls too far from its average, expecting a return to the mean."],
    ["Momentum: masuk saat harga bergerak cepat ke satu arah, keluar cepat di target pertama.", "Momentum: enter when price moves fast in one direction, exit quickly at the first target."],
    ["Breakout: masuk saat harga menembus batas atas/bawah yang sebelumnya sulit ditembus.", "Breakout: enter when price breaks a level that was hard to break before."],
    ["Konservatif: sangat selektif, leverage kecil, utamakan modal aman.", "Conservative: very selective, low leverage, capital safety first."],
    ["Degen: agresif, leverage tinggi dan banyak posisi sekaligus. Untung/rugi besar.", "Degen: aggressive, high leverage and many positions at once. Big wins/losses."],
    ["Risk:Reward: hanya ambil setup yang potensi untungnya sepadan dengan risikonya.", "Risk:Reward: only take setups whose upside is worth the risk."],
    ["Oversold: beli saat koin sudah dijual berlebihan (RSI rendah), menunggu pantulan.", "Oversold: buy when a coin is oversold (low RSI), waiting for a bounce."],
    ["Blue-chip: hanya koin besar dan likuid (BTC, ETH, dll).", "Blue-chip: only large, liquid coins (BTC, ETH, etc.)."],
    ["Contrarian: melawan arus — masuk berlawanan dengan mayoritas pasar.", "Contrarian: against the crowd — enter opposite to the market majority."],
    ["Volatility: cari koin yang sedang bergerak liar untuk peluang cepat.", "Volatility: look for coins moving wildly for quick opportunities."],
    ["Seimbang: campuran beberapa gaya dengan risiko sedang.", "Balanced: a mix of styles with moderate risk."],
    ["Range trader: beli di bawah, jual di atas saat harga bergerak menyamping.", "Range trader: buy low, sell high while price moves sideways."],
    ["Liquidity: hanya koin dengan volume transaksi besar supaya mudah masuk/keluar.", "Liquidity: only high-volume coins so entries/exits are easy."],
    ["RSI turn: masuk saat indikator RSI berbalik arah dari zona ekstrem.", "RSI turn: enter when RSI turns from an extreme zone."],
    ["Hanya Entry 1 yang terisi — harga tidak turun jauh setelah masuk.", "Only Entry 1 filled — price did not drop far after entry."],
    ["Entry 2/3 ikut terisi — harga sempat turun lebih dalam (averaging), biasanya tanda posisi sempat tertekan.", "Entry 2/3 also filled — price dipped deeper (averaging), usually a sign the position was under pressure."],
    ["Saat entry, tren di grafik 4 jam sedang naik.", "At entry the 4h trend was up."], ["Saat entry, tren di grafik 4 jam sedang turun.", "At entry the 4h trend was down."],
    ["BTC sedang naik saat entry.", "BTC was rising at entry."], ["BTC sedang turun saat entry.", "BTC was falling at entry."],
    ["BTC bergerak menyamping (tidak jelas arah) saat entry.", "BTC was moving sideways (no clear direction) at entry."], ["BTC sedang jatuh tajam saat entry.", "BTC was crashing at entry."],
    ["Trade dengan leverage *x: untung dan rugi dikali sebesar itu dari pergerakan harga. Makin besar, makin berisiko.", "Trade with $1x leverage: profit and loss are multiplied by that much of the price move. Higher means riskier."],
    ["Harga dekat garis bawah Bollinger Band — area yang sering jadi titik pantul naik.", "Price near the lower Bollinger Band — an area that often bounces."],
    ["Harga dekat garis atas Bollinger Band — area yang sering jadi titik balik turun.", "Price near the upper Bollinger Band — an area that often turns down."],
    ["Harga di bawah garis tengah Bollinger (rata-rata 20 candle) — masih ada ruang naik ke rata-rata.", "Price below the Bollinger mid line (20-candle average) — room to rise to the mean."],
    ["RSI belum di zona jenuh beli (overbought), jadi harga belum terlalu mahal.", "RSI not in the overbought zone, so price is not too expensive yet."],
    ["Harga naik minimal *% dalam 24 jam terakhir.", "Price up at least $1% in the last 24h."],
    ["ATR = rata-rata besar gerakan harga per jam. Rentang ini berarti volatilitas wajar, tidak terlalu sepi atau liar.", "ATR = average hourly price move. This range means normal volatility, neither dead nor wild."],
    ["Kondisi BTC tidak sedang bearish (turun). Altcoin biasanya ikut BTC.", "BTC is not bearish (falling). Altcoins usually follow BTC."],
    ["Funding rate tidak ekstrem: pasar tidak terlalu ramai di satu sisi, risiko 'squeeze' lebih kecil.", "Funding rate not extreme: the market isn't crowded on one side, smaller 'squeeze' risk."],
    ["Tidak ada berita negatif tentang koin ini saat entry.", "No negative news about this coin at entry."], ["Ada berita positif tentang koin ini saat entry.", "Positive news about this coin at entry."],
    ["Tren naik: rata-rata harga jangka pendek (EMA25) di atas jangka panjang (EMA99).", "Uptrend: short-term average (EMA25) above long-term (EMA99)."],
    ["Tren turun: rata-rata jangka pendek (EMA25) di bawah jangka panjang (EMA99).", "Downtrend: short-term average (EMA25) below long-term (EMA99)."],
    ["Garis rata-rata EMA25 sedang menanjak — tren jangka pendek menguat.", "EMA25 is rising — the short-term trend is strengthening."],
    ["Harga di atas garis EMA25 — pembeli masih menguasai.", "Price above EMA25 — buyers still in control."], ["Harga menembus titik tertinggi 24 jam terakhir.", "Price broke the 24h high."],
    ["Konfirmasi dari grafik 4 jam (timeframe lebih besar) searah dengan posisi.", "Confirmation from the 4h chart (higher timeframe) in the trade's direction."],
    ["Sentimen berita pasar secara umum tidak negatif.", "Overall market news sentiment is not negative."], ["Harga sedang bergerak naik dalam 1 jam terakhir (momentum).", "Price rising over the last hour (momentum)."],
    ["Harga belum naik terlalu tinggi dalam waktu singkat (tidak 'kepanasan').", "Price hasn't run up too far too fast (not 'overheated')."],
    ["Harga sedang turun sementara (dip) — kesempatan beli lebih murah.", "Price is dipping — a chance to buy cheaper."], ["Kondisi yang dicatat saat agent masuk posisi.", "Conditions recorded when the agent entered."],
    ["Sinyal QF (seperti di kartu)", "QF signals (as on the cards)"], ["Equity − $25.000 (termasuk posisi terbuka)", "Equity − $25,000 (incl. open positions)"], ["Hanya posisi ditutup", "Closed positions only"],
    ["Saran untuk menaikkan akurasi & win rate", "Suggestions to raise accuracy & win rate"], ["Win rate sinyal QF", "QF signal win rate"], ["Jam berjalan", "Hours running"],
    ["Win rate kumulatif per jam", "Cumulative win rate per hour"], ["PnL total arena per jam", "Total arena PnL per hour"], ["Pelajaran self-learning terakhir", "Latest self-learning lessons"],
    ["Review pertama berjalan di awal jam berikutnya.", "The first review runs at the start of the next hour."], ["data asli dari Mac mini · diperbarui otomatis tiap menit", "real data from the Mac mini · auto-updated every minute"],
    ["Belum ada posisi yang ditutup.", "No closed positions yet."], ["Perkembangan self-learning per jam (G)", "Self-learning progress per hour (G)"],
    ["Forge Vision 3D — arena pertempuran sinyal", "Forge Vision 3D — the signal battle arena"], ["Perkembangan per jam sejak jam ke-0", "Hourly progress since hour 0"],
    ["Talent Scout Tower — 100 agent, 4 lantai", "Talent Scout Tower — 100 agents, 4 floors"], ["BTC sedang naik", "BTC rising"],
    ["* hari * jam * mnt lagi", "$1 d $2 h $3 min left"], ["· * hari * jam * mnt lagi", "· $1 d $2 h $3 min left"],
    ["— 3 agent terbawah (hingga 5 bila banyak yang rugi, skor return/drawdown) mewarisi salinan termutasi playbook agent teratas", "— the bottom 3 agents (up to 5 when many lose; return/drawdown score) inherit a mutated copy of the top agents' playbook"],
    ["· terakhir *: * agent", "· last $1: $2 agents"], ["· terakhir * agent berubah", "· last $1 agents changed"], ["· * terakhir", "· last $1"],
    ["🔁 Rotasi agent berikutnya:", "🔁 Next agent rotation:"],
    ["Skip = agent memilih TIDAK masuk karena pasar dinilai berisiko, jadi modal tetap aman — kemenangan defensif. Skip tidak dihitung ke win rate maupun P&L. Angka di sini = berapa % sinyal yang di-skip ternyata akan kena TP1 (tinggi = agent mungkin terlalu hati-hati).",
     "Skip = the agent chose NOT to enter because the market looked risky, so capital stayed safe — a defensive win. Skips don't count toward win rate or P&L. The number here = what % of skipped signals would have hit TP1 (high = the agent may be too careful)."],
    ["*t = * trade sudah selesai. * = rentang win rate yang wajar (95%) — makin lebar, makin belum bisa dibedakan dari keberuntungan. DD = max drawdown, penurunan terbesar dari puncak saldo (hijau ≤ 5% sehat, merah > 5%).",
     "$1t = $2 closed trades. $3 = plausible win-rate range (95%) — the wider, the less distinguishable from luck. DD = max drawdown, the biggest fall from the balance peak (green ≤ 5% healthy, red > 5%)."],
    ["DD = max drawdown: penurunan terbesar saldo dari titik puncaknya. Ini ukuran risiko — makin kecil makin aman (hijau ≤ 5%, merah > 5%).", "DD = max drawdown: the biggest fall of the balance from its peak. A risk measure — smaller is safer (green ≤ 5%, red > 5%)."],
    ["ATR *: ATR = rata-rata jarak gerak harga per candle. Rule ini hanya ambil koin yang geraknya cukup (tidak mati) tapi tidak terlalu liar.", "ATR $1: ATR = average price move per candle. This rule only takes coins that move enough (not dead) but not too wildly."],
    ["Agent arena (25 agent)", "Arena agents (25 agents)"],
  ];
  const norm = s => s.replace(/\s+/g, " ").trim();
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const exact = new Map(), pats = [];
  for (const [a, b] of D) {
    if (a.includes("*")) pats.push([new RegExp("^" + esc(a).replace(/\\\*/g, "(.+?)") + "$"), b]); else exact.set(norm(a), b);
  }
  function tr(s) {
    const n = norm(s); if (!n) return null;
    if (exact.has(n)) return exact.get(n);
    for (const [re, b] of pats) { const m = n.match(re); if (m) return b.replace(/\$(\d)/g, (_, i) => tr(m[i]) ?? m[i]); }
    return null;
  }
  let L = "id"; try { L = localStorage.getItem("qf-lang") === "en" ? "en" : "id"; } catch (_) {}
  const ORIG = new WeakMap(), ATTRS = ["title", "data-ftip", "placeholder", "aria-label"];
  let busy = false;
  function doText(n) {
    let o = ORIG.get(n);
    if (o === undefined || (n.nodeValue !== o.en)) { o = { id: n.nodeValue, en: null }; ORIG.set(n, o); }   // page changed the text: re-capture
    if (L === "en") { const t = tr(o.id); if (t != null) { const lead = o.id.match(/^\s*/)[0], tail = o.id.match(/\s*$/)[0]; o.en = lead + t + tail; if (n.nodeValue !== o.en) n.nodeValue = o.en; } }
    else if (o.en != null && n.nodeValue === o.en) { n.nodeValue = o.id; o.en = null; }
  }
  function doEl(el) {
    for (const a of ATTRS) { if (!el.hasAttribute || !el.hasAttribute(a)) continue;
      const k = "i18n" + a, v = el.getAttribute(a), saved = el[k];
      if (!saved || (v !== saved.en)) el[k] = { id: v, en: null };
      const s = el[k];
      if (L === "en") { const t = tr(s.id); if (t != null) { s.en = t; if (v !== t) el.setAttribute(a, t); } }
      else if (s.en != null && v === s.en) { el.setAttribute(a, s.id); s.en = null; } }
  }
  function walk(root) {
    if (!root) return;
    if (root.nodeType === 3) return doText(root);
    if (root.nodeType !== 1 || root.tagName === "SCRIPT" || root.tagName === "STYLE") return;
    doEl(root);
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    let n; while ((n = w.nextNode())) { if (n.nodeType === 3) { const p = n.parentNode; if (p && (p.tagName === "SCRIPT" || p.tagName === "STYLE")) continue; doText(n); } else doEl(n); }
  }
  function run(root) { busy = true; try { walk(root || document.body); } finally { busy = false; } }
  function btn() {
    const b = document.createElement("button"); b.id = "qf-lang"; b.type = "button";
    b.style.cssText = "position:fixed;left:12px;bottom:12px;z-index:9999;display:flex;gap:2px;padding:3px;border-radius:999px;border:1px solid rgba(201,162,75,.6);background:rgba(10,14,30,.82);backdrop-filter:blur(8px);cursor:pointer;font:700 11px Rajdhani,Inter,sans-serif;letter-spacing:1px";
    const paint = () => { b.innerHTML = ["id", "en"].map(k => `<span style="padding:3px 9px;border-radius:999px;${L === k ? "background:#C9A24B;color:#111" : "color:#e8eef7"}">${k === "id" ? "🇮🇩 ID" : "🇬🇧 EN"}</span>`).join(""); b.title = L === "en" ? "Language: English (click for Bahasa Indonesia)" : "Bahasa: Indonesia (klik untuk English)"; };
    paint(); b.onclick = () => { L = L === "en" ? "id" : "en"; try { localStorage.setItem("qf-lang", L); } catch (_) {} document.documentElement.lang = L; paint(); run(); window.dispatchEvent(new CustomEvent("qf-lang", { detail: L })); };
    const slot = document.querySelector(".st-row");   // Arena: sit in the header toolbar instead of over the bottom ticker
    if (slot) { b.style.position = "static"; b.style.padding = "2px"; slot.insertBefore(b, slot.querySelector(".badge-paper")); } else { document.body.appendChild(b); const pb = parseFloat(getComputedStyle(document.body).paddingBottom) || 0; if (pb < 52) document.body.style.paddingBottom = "52px"; }   // floating toggle: leave room so the last card can scroll clear of it
  }
  window.qfLang = () => L; window.qfT = (id, en) => (L === "en" ? en : id);
  function start() {
    btn(); document.documentElement.lang = L; run();
    new MutationObserver(ms => { if (busy || L !== "en") return; busy = true;
      try { for (const m of ms) { if (m.type === "characterData") doText(m.target); else if (m.type === "attributes") doEl(m.target); else for (const n of m.addedNodes) walk(n); } } finally { busy = false; } })
      .observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
