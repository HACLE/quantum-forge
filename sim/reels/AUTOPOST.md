# Auto-post Reels ke Instagram + Threads

Script: `sim/tools/social-post.mjs`. Isi semua key di `sim/.env` sendiri (jangan tempel di chat).

## 1. Akun
- Instagram → Pengaturan → Akun → **Beralih ke akun profesional** (Creator/Business).
- Hubungkan IG ke sebuah **Facebook Page** (Meta Business Suite → Pengaturan → Akun Instagram).

## 2. App Meta (sekali saja)
1. Buka developers.facebook.com → **My Apps → Create App** → use case **"Manage messaging & content on Instagram"** dan tambahkan **"Access the Threads API"**.
2. Instagram: di **Graph API Explorer**, pilih app kamu, centang izin
   `instagram_basic`, `instagram_content_publish`, `pages_show_list`, `pages_read_engagement` → **Generate Access Token**.
   Tukar ke token 60 hari: Access Token Debugger → **Extend Access Token**.
   ID akun IG: di Explorer jalankan `me/accounts?fields=instagram_business_account` → angka `instagram_business_account.id`.
3. Threads: di app → Threads API → **Settings**, tambahkan akun Threads kamu sebagai **Threads Tester** (lalu terima undangannya di Threads → Pengaturan → Akun → Izin situs web).
   Generate token dengan izin `threads_basic`, `threads_content_publish` (User Token Generator) → tukar ke token 60 hari.
   ID Threads: `https://graph.threads.net/v1.0/me?fields=id` dengan token itu.

Mode development cukup untuk akun sendiri, tidak perlu App Review.

## 3. Tempat video publik (Cloudflare R2)
Meta mengambil video dari link publik.
1. Dashboard Cloudflare → **R2 → Create bucket** → nama `qf-reels`.
2. Bucket → Settings → **Public Development URL → Enable** → salin URL `https://pub-xxxx.r2.dev`.

## 4. Isi `sim/.env`
```
META_IG_TOKEN=...
META_IG_USER_ID=...
META_THREADS_TOKEN=...
META_THREADS_USER_ID=...
R2_BUCKET=qf-reels
R2_PUBLIC_BASE=https://pub-xxxx.r2.dev
```

## 5. Posting
```
cd "/Users/chandra/AI/Quantum Forge/sim"
node tools/social-post.mjs 01-scan-ai-30 --ig --threads        # cek dulu (tidak posting)
node tools/social-post.mjs 01-scan-ai-30 --ig --threads --go   # posting publik
```
Caption diambil dari `reels/captions.md` (disclaimer wajib ada, script menolak kalau hilang). Threads otomatis dipendekkan ke 500 karakter dengan disclaimer tetap utuh.
Token berlaku 60 hari; perpanjang sebelum habis.
