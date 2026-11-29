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

4. Deploy:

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
- AI Skill Tools berupa prompt playbook yang bisa diedit dan disalin ke ChatGPT, Claude, Gemini, atau AI lain.
- AI Prompt Builder.
- Fake Strava Studio: kartu aktivitas ilustratif yang bisa diekspor menjadi PNG dan selalu diberi penanda simulasi.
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
