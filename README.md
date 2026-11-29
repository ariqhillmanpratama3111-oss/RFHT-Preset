# RFHT — Solusi dari Segalanya

RFHT adalah toolbox digital dengan tampilan **Modern Manga UI**. Frontend dibuat tanpa framework atau library UI eksternal agar tetap ringan dan mudah diedit.

## Isi proyek

- `index.html` — sumber utama UI dan konfigurasi link komunitas/layanan.
- `worker.js` — Cloudflare Worker untuk API pencari preset, pencarian lagu, dan TikTok downloader; juga menyajikan UI yang di-embed.
- `server.js` — server Node.js sederhana untuk preview lokal dan endpoint `/api/find`.
- `scripts/embed-page.js` — menyinkronkan `index.html` ke dalam `worker.js` sebelum development/deploy.
- `wrangler.jsonc` — konfigurasi Cloudflare Workers.

## Jalankan lokal

Butuh Node.js 18 atau lebih baru.

```bash
npm install
npm start
```

Buka `http://localhost:3000`.

Mode `npm start` cocok untuk preview UI dan menguji pencarian preset `/api/find`. Untuk mencoba semua endpoint Worker (pencarian lagu, info/download TikTok, dan gate HD), gunakan Cloudflare Wrangler:

```bash
npm run dev
```

## Deploy ke Cloudflare Workers

1. Login ke akun Cloudflare:

   ```bash
   npx wrangler login
   ```

2. Tambahkan secret untuk tanda tangan gate unduhan HD:

   ```bash
   npx wrangler secret put SECRET
   ```

   Masukkan string acak yang panjang. Jangan letakkan secret ini di `index.html` atau repository.

3. Tambahkan API key Serper jika ingin mengaktifkan pencarian preset berdasarkan judul lagu / potongan lirik:

   ```bash
   npx wrangler secret put SERPER_API_KEY
   ```

   Pencarian lagu tidak akan aktif sebelum key ini dipasang.

4. Tambahkan API key Follch untuk WhatsApp Channel Claim:

   ```bash
   npx wrangler secret put FOLLCH_API_KEY
   ```

   Jangan masukkan nilai secret ke `index.html`, `.dev.vars.example`, atau GitHub. `wrangler.jsonc` sudah menandai `FOLLCH_API_KEY` dan `SERPER_API_KEY` sebagai secret wajib agar proses deploy memberikan error jelas jika keduanya belum tersedia.

5. Deploy ke Worker bernama `rfht-preset` (sesuai alamat `rfht-preset.<akun>.workers.dev`):

   ```bash
   npm run deploy
   ```

Script deploy otomatis menjalankan `scripts/embed-page.js`, sehingga UI yang di-host Worker selalu mengikuti `index.html` terbaru.

## Pasang link Discord, WhatsApp, dan layanan

Di bagian awal script pada `index.html`, cari objek `RFHT_CONFIG`:

```js
const RFHT_CONFIG = {
  community: { discord: "", whatsappChannel: "" },
  services: { follower: "", amPremium: "", viuPremium: "", waClaim: "", adminWhatsapp: "" },
  integrations: { imageToolsEndpoint: "", videoEnhancerEndpoint: "", animationEndpoint: "", ttsEndpoint: "" }
};
```

Isi URL yang sudah kamu siapkan. Contoh: `discord: "https://discord.gg/INVITE"`. Link yang masih kosong akan ditandai sebagai belum dikonfigurasi, bukan diarahkan ke URL palsu. Setelah mengedit `index.html`, jalankan `npm run build:worker` atau `npm run deploy` agar Worker ikut diperbarui.

## Status fitur pada versi ini

### Sudah bisa digunakan di browser

- Navigasi terpisah untuk semua 15 tools/layanan.
- Pencarian katalog tools di beranda.
- AM Preset Finder berbasis link TikTok melalui `/api/find`, termasuk ekstraksi URL `.xml` yang tertulis pada konten video.
- Pencarian judul lagu / potongan lirik melalui Serper, jika `SERPER_API_KEY` dipasang.
- TikTok Downloader MP4 standar, HD (jika tersedia dan `SECRET` sudah dipasang), serta MP3 melalui Worker.
- CV dan kerangka makalah; hasil dapat diunduh sebagai HTML atau dicetak / disimpan menjadi PDF dari browser.
- AI Skill Tools menyediakan paket Agent Skills mandiri dalam ZIP, masing-masing berisi `SKILL.md` dengan YAML frontmatter serta file referensi pendukung. Paket dapat diunggah ke aplikasi AI yang mendukung impor skill atau diekstrak ke direktori skills milik coding agent yang kompatibel.
- AI Prompt Builder.
- Fake Strava Studio: dua template PNG (activity summary dengan peta dan photo poster vertikal), rute dapat digambar dengan mengetuk peta OpenStreetMap. Jarak dihitung dari garis antar titik yang dipilih dan merupakan estimasi, bukan GPS atau pencocokan jalan otomatis. Semua hasil diberi penanda simulasi.
- File Converter gambar PNG/JPG/WEBP secara lokal di browser.
- Text-to-Speech preview memakai Speech Synthesis bawaan browser jika perangkat mendukungnya.
- Animasi panel masuk/keluar saat scroll, navigasi mobile, dan layout responsif.

### Masih memerlukan integrasi / informasi dari pemilik

- Background Remover dan HD Enhancer memerlukan provider pemrosesan gambar/video, batas ukuran upload, serta kontrak API yang jelas.
- AI Motion Studio saat ini membuat brief terstruktur dan preview dekoratif. Koneksi akun AI dan render final memerlukan OAuth/API resmi dari provider yang dipilih; jangan meminta password atau cookie akun pengguna.
- Ekspor MP3 TTS memerlukan provider TTS yang menyediakan file audio. Speech Synthesis bawaan browser hanya dipakai untuk preview.
- Jasa follower, Alight Motion Premium, dan Viu Premium memerlukan URL layanan/admin yang akan diberikan pemilik. WhatsApp Channel Claim sudah memiliki UI dan proxy API; fitur ini aktif setelah `FOLLCH_API_KEY` dipasang sebagai Worker secret.
- Link Discord dan WhatsApp Community belum diisi.
- Sistem iklan belum dipasang. Slot iklan jangan diisi sebelum jaringan iklan dan kebijakan penayangannya ditentukan.

Fitur yang memerlukan integrasi belum ditampilkan seolah-olah aktif. Isi `RFHT_CONFIG` dan sambungkan provider backend setelah detailnya tersedia.

## Catatan teknis

- Tidak menggunakan framework frontend atau library animasi eksternal.
- File pada File Converter diproses lokal di browser; file tidak dikirim ke server.
- Untuk keamanan, jangan menaruh API key, secret, password, atau cookie di `index.html`.
- TikTok dapat mengubah halaman/API atau membatasi akses sewaktu-waktu; pencarian dan unduhan video publik dapat sewaktu-waktu gagal meskipun endpoint RFHT berjalan normal.
- Hormati hak cipta, privasi kreator, syarat layanan provider, dan izin penggunaan setiap layanan yang diintegrasikan.
## Fake Strava Studio — road-matched routes

The Summary Activity template has an editable profile name and profile photo. Both Summary Activity and Photo Poster use the same route geometry. To create a route, open Fake Strava Studio, choose **Tarik Rute di Peta**, then drag from the start point to the finish point. The Worker sends the sketched trace to Valhalla `trace_route` using pedestrian costing and `map_snap`, then draws the returned OpenStreetMap path in both templates.

Route matching is approximate and depends on the completeness of mapped pedestrian ways in the selected area. It does not create GPS data or prove that an activity happened. The map-matching proxy is available at `POST /api/route-match`; it validates 2–90 coordinates and applies a small per-IP request delay. It uses the public Valhalla demo service with an identifying `X-Client-Id`; the demo has a fair-use policy and may rate-limit requests. For a high-traffic public deployment, use a properly provisioned/self-hosted routing service rather than relying on the shared demo server.

