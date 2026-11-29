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

   Jangan masukkan nilai secret ke `index.html`, `.dev.vars.example`, atau GitHub. Simpan secret melalui Cloudflare Workers Settings atau `npx wrangler secret put`; jangan pernah mengirim nilainya melalui chat atau memasukkannya ke GitHub.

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

## Fitur versi AI + Media Studio

### CV & Makalah

- Membuat dokumen CV dan makalah dari form.
- Mengunduh dokumen **DOCX** yang dapat diedit di Microsoft Word, WPS Office, dan editor kompatibel.
- Template kosong CV dan makalah juga tersedia dalam format DOCX.
- Cross-check mendukung DOCX, PDF, TXT, dan Markdown (maksimum 15 MB; PDF dibaca sampai 35 halaman pertama).
- Pemeriksaan struktur lokal berjalan tanpa API. Pemeriksaan bahasa dan saran yang lebih mendalam dapat memakai koneksi AI milik pengguna sendiri.

### HD Enhancer & Background Remover

- Foto: pembesaran berbasis Canvas dengan interpolasi dan sharpening ringan; keluaran PNG.
- Video: resize/re-encode dan penyesuaian gambar; keluaran WebM. Video dapat diproses sampai target sisi terpanjang 720p atau 1080p dengan batas pembesaran 1,5x.
- Foto: segmentasi subjek manusia dan ekspor PNG transparan.
- Video: segmentasi subjek manusia per frame, latar diganti warna pilihan, dan ekspor WebM.
- Semua pemrosesan media berjalan di browser perangkat pengguna. Proses video cukup berat; gunakan klip pendek dan resolusi lebih rendah di HP dengan RAM terbatas.

**Batas kualitas:** HD Enhancer versi ini bukan AI super-resolution dan tidak dapat memulihkan detail yang tidak ada pada file sumber. Background Remover memakai segmentasi manusia, bukan penghapus latar universal untuk benda, logo, atau produk. Akurasi tepi rambut dan gerakan cepat dapat bervariasi.

### TTS gratis

- Menggunakan Piper TTS di browser, bukan suara bawaan Google atau browser.
- **News TTS** (perempuan) tersedia langsung melalui engine RFHT dan menghasilkan WAV di browser.
- **Indo Goreng** (laki-laki, model komunitas) disediakan sebagai tautan percobaan gratis di PiperHub karena belum terdaftar pada katalog bawaan engine browser RFHT; sintesisnya dilakukan di halaman PiperHub, bukan dari tombol Generate RFHT.
- Audio hasil sintesis dapat diunduh sebagai WAV.
- Model perlu diunduh saat penggunaan awal dan membutuhkan ruang penyimpanan/performa perangkat. Hasil dan dukungan model bergantung pada browser, WebAssembly/WebGPU, serta ketersediaan model.
- Model News TTS resmi menggunakan lisensi MIT. Lisensi Indo Goreng belum disebutkan pada katalog, jadi jangan menganggapnya bebas untuk penggunaan komersial.

### AI Motion Studio

- Form cerita: judul, arah cerita, suasana, gaya visual, durasi, dan rasio.
- Menghasilkan draft narrative dan storyboard. Tanpa API AI, RFHT tetap menyediakan draft lokal sederhana.
- Koneksi provider AI kompatibel OpenAI melalui API key milik pengguna sendiri. Endpoint harus HTTPS dan mengizinkan CORS dari browser.
- Video referensi dapat dianalisis dengan mengambil beberapa frame contoh; file video utuh tidak diunggah ke endpoint AI oleh fitur analisis frame ini.
- Menyimpan draft dan storyboard ke penyimpanan lokal browser agar dapat dilanjutkan pada kunjungan berikutnya. File referensi dan audio harus dipilih ulang setelah halaman dimuat ulang.
- Renderer 3D prosedural berbasis Three.js dapat membuat preview dan mengekspor video WebM; audio pengguna dapat dimasukkan ke hasil render.

**Batas kualitas:** Motion Studio versi ini bukan generator AI video 3D penuh dan tidak merekonstruksi gerakan referensi secara identik. AI membantu menyusun cerita/storyboard dan membaca beberapa frame referensi; hasil 3D dirender dari bentuk dan animasi prosedural yang tersedia.

### Keamanan koneksi AI

- API key AI disimpan di `sessionStorage` tab browser, bukan di repository atau Worker. Menghapus tab/sesi akan menghapusnya.
- Permintaan AI dikirim langsung dari browser ke endpoint yang dikonfigurasi, bukan melalui server RFHT. Pilih provider tepercaya, cek aturan privasi/provider, dan jangan gunakan perangkat bersama.
- Gunakan API key dengan batas penggunaan/spending yang sesuai. RFHT tidak mengelola atau menanggung biaya dari provider yang kamu pilih.
- Fitur AI dokumen dan Motion membutuhkan endpoint/model/key yang kompatibel. Model vision diperlukan untuk analisis frame referensi video.

### Fitur lain yang tetap dipertahankan

- Navigasi untuk seluruh tools dan layanan RFHT.
- AM Preset Finder dan pencarian judul lagu / potongan lirik melalui Serper.
- TikTok Downloader MP4 standar, HD (jika tersedia), serta MP3 melalui Worker.
- AI Skill Tools dengan paket Agent Skills yang dapat diunduh.
- AI Prompt Builder.
- Fake Strava Studio dengan peta OpenStreetMap dan route matching melalui Valhalla; semua hasil simulasi diberi penanda simulasi.
- File Converter gambar PNG/JPG/WEBP secara lokal di browser.
- WhatsApp Channel Claim melalui proxy Worker dan secret `FOLLCH_API_KEY`.
- Link komunitas dan layanan RFHT yang telah dikonfigurasi pada sumber proyek.

## Setup dan pembaruan

1. Pertahankan secret Worker yang sudah tersimpan di Cloudflare. Jangan menaruh nilai secret di GitHub.
2. Untuk AI CV/Makalah dan Motion, buka bagian **AI Connection** di halaman fitur, masukkan HTTPS endpoint, model ID, dan API key milik provider yang mendukung format OpenAI Chat Completions serta CORS.
3. TTS Piper tidak membutuhkan API key.
4. Setelah mengubah `index.html`, jalankan `npm run build:worker` agar halaman yang di-embed dalam `worker.js` ikut disinkronkan.
5. Deploy melalui integrasi Cloudflare Workers yang sudah terhubung dengan repository atau jalankan `npm run deploy` dari lingkungan lokal.

## Fake Strava Studio — road-matched routes

The Summary Activity template has an editable profile name and profile photo. Both Summary Activity and Photo Poster use the same route geometry. To create a route, open Fake Strava Studio, choose **Tarik Rute di Peta**, then drag from the start point to the finish point. The Worker sends the sketched trace to Valhalla `trace_route` using pedestrian costing and `map_snap`, then draws the returned OpenStreetMap path in both templates.

Route matching is approximate and depends on the completeness of mapped pedestrian ways in the selected area. It does not create GPS data or prove that an activity happened. The map-matching proxy is available at `POST /api/route-match`; it validates 2–90 coordinates and applies a small per-IP request delay. It uses the public Valhalla demo service with an identifying `X-Client-Id`; the demo has a fair-use policy and may rate-limit requests. For a high-traffic public deployment, use a properly provisioned/self-hosted routing service rather than relying on the shared demo server.

