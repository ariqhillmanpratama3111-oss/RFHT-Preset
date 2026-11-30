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

### HD Enhancer & Object Studio

- Foto HD: pembesaran berbasis Canvas, interpolasi, dan sharpening ringan; keluaran PNG. Ini bukan AI super-resolution.
- Video HD: resize/re-encode, koreksi visual ringan, dan ekspor WebM. Recorder memperbarui canvas dari frame video sungguhan (requestVideoFrameCallback atau fallback timer), meneruskan audio bila browser mendukung, dan membatalkan ekspor yang hanya berisi satu frame. Pemrosesan berjalan di browser, maksimal 5 menit/80 MB, sehingga performa bergantung pada perangkat.
- Foto Object Studio: **AI SAM (Segment Anything / SlimSAM)** memilih objek dari titik yang diketuk atau bounding box yang digambar. Prompt kotak dikirim sebagai bounding box SAM yang sesungguhnya (bukan titik negatif di sudut), dengan margin tepi satu piksel untuk mengurangi risiko bagian tipis terpotong. Dapat memilih manusia, hewan, kendaraan, produk, atau benda lain. Tombol **AI Add Object** menggabungkan beberapa objek ke dalam satu mask.
- Mask bisa dirapikan dengan brush, eraser, lasso, ukuran kuas yang dapat diubah, undo, dan clear. Manual GrabCut dan Smart Fill tetap dipertahankan sebagai fallback.
- **AI Remove Object** memakai model **LaMa ONNX** untuk mengisi area terpilih. Model sekitar 37 MB dan dijalankan lokal di browser; perlu internet pada unduhan pertama. Lisensi model SlimSAM dan LaMa Apache-2.0.
- **Remove Background / isolate object** mengekspor objek terpilih sebagai PNG transparan dengan tepi diperhalus.
- Foto diproses pada kanvas sisi terpanjang maksimum 1.400 px dan sekitar 1,6 megapiksel untuk menjaga beban memori. Model SAM dan LaMa dimuat saat pertama kali digunakan dan kemudian dapat memanfaatkan cache browser.
- Video di RFHT tetap memiliki segmentasi manusia per frame; recorder kini memproses frame secara berurutan dan memeriksa agar hasil bukan foto diam. Untuk tracking objek bebas pada video, UI menyediakan tautan ke tracker SAM 2.1 gratis pihak ketiga yang berjalan di browser desktop Chrome/Edge. Model video sekitar 190 MB dan mobile dinonaktifkan oleh penyedia tool karena kebutuhan memori/komputasi. Jangan menganggap ini fitur native RFHT.

**Batas kualitas:** AI segmentation/inpainting membantu pada banyak objek, tetapi hasil tetap dipengaruhi pencahayaan, objek yang saling menumpuk, motion blur, ukuran mask, dan tekstur latar. LaMa bekerja pada patch 512×512; objek sangat besar atau latar rumit mungkin perlu seleksi beberapa bagian atau retouch lanjutan. SAM memberi mask dari prompt titik, bukan identifikasi semantik nama benda. Video object tracking universal belum berjalan langsung di Worker/RFHT; pilihan SAM 2 eksternal membutuhkan desktop. Proses model lokal bisa kehabisan memori pada perangkat dengan RAM kecil.

### TTS gratis

- Menggunakan Piper TTS neural secara lokal di browser, bukan suara bawaan Google atau browser.
- Memuat pasangan model ONNX Indonesia Q8 dan config secara langsung, agar tidak bergantung pada daftar voice wrapper lama yang tidak memetakan ID Indonesia.
- Model Q8 sekitar 15,75 MiB; engine juga memerlukan ONNX Runtime Web dan Piper/eSpeak phonemizer. Aset diunduh saat pertama kali dan dicache oleh browser bila Cache API tersedia.
- Pilihan **Pembawa berita**, **Narator**, dan **Promosi** adalah preset tempo, jeda, dan karakter pembawaan dari voice Indonesia News TTS yang sama; bukan tiga identitas suara berbeda.
- Teks dipotong per bagian, fonem dihasilkan dengan eSpeak, disintesis oleh ONNX Runtime Web, lalu digabung menjadi PCM WAV. Tidak membutuhkan API key atau biaya per karakter.
- Keberhasilan runtime tetap bergantung pada koneksi CDN/Hugging Face, WebAssembly, ruang cache, RAM, dan kompatibilitas browser. Hasil audio dapat diputar dan diunduh.

### AI Motion Studio

- Form cerita berisi judul, genre, mood, arah alur, dunia/karakter, gaya visual, rasio, durasi, dan video referensi.
- Membuat narrative dan storyboard dengan AI provider OpenAI-compatible milik pengguna (API key sendiri) atau membuat draft lokal sederhana bila belum mengatur AI.
- Video referensi dianalisis dari beberapa frame yang dipilih; tidak direkonstruksi otomatis menjadi video identik.
- Progres teks/storyboard disimpan di browser. File audio/video harus dipilih ulang setelah sesi browser dimuat ulang.
- Dapat membuat voice-over narrative memakai Piper TTS Indonesia gratis atau menggunakan audio upload sendiri.
- Renderer Three.js menghasilkan animasi 3D prosedural berdasarkan bentuk, warna, durasi, dan storyboard. Video bisa diekspor sebagai WebM; voice-over ikut dimasukkan bila browser mengizinkan capture audio.

**Batas kualitas:** Motion Studio adalah alur AI-assisted script/storyboard + procedural 3D, bukan model generatif text-to-video atau sistem pembuat karakter 3D photorealistic. Performa 3D dan ekspor WebM bergantung pada browser/GPU; tetap buka tab hingga ekspor selesai.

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
3. TTS Piper tidak membutuhkan API key. RFHT menyiapkan model dengan API download resmi library sebelum sintesis, memvalidasi WAV, dan menggabungkan bagian. Penggunaan pertama membutuhkan internet; cache model berada di browser.
4. Setelah mengubah `index.html`, jalankan `npm run build:worker` agar halaman yang di-embed dalam `worker.js` ikut disinkronkan.
5. Deploy melalui integrasi Cloudflare Workers yang sudah terhubung dengan repository atau jalankan `npm run deploy` dari lingkungan lokal.

## Fake Strava Studio — road-matched routes

The Summary Activity template has an editable profile name and profile photo. Both Summary Activity and Photo Poster use the same route geometry. To create a route, open Fake Strava Studio, choose **Tarik Rute di Peta**, then drag from the start point to the finish point. The Worker sends the sketched trace to Valhalla `trace_route` using pedestrian costing and `map_snap`, then draws the returned OpenStreetMap path in both templates.

Route matching is approximate and depends on the completeness of mapped pedestrian ways in the selected area. It does not create GPS data or prove that an activity happened. The map-matching proxy is available at `POST /api/route-match`; it validates 2–90 coordinates and applies a small per-IP request delay. It uses the public Valhalla demo service with an identifying `X-Client-Id`; the demo has a fair-use policy and may rate-limit requests. For a high-traffic public deployment, use a properly provisioned/self-hosted routing service rather than relying on the shared demo server.


## Video quality labels (v17)
The media quality selector is labeled **HD** and **Full HD (lebih berat)**. On low-memory Android, the app automatically uses the HD processing profile for stability. Output dimensions follow source resolution/aspect ratio; this is browser-based enhancement, not AI detail reconstruction.

If an AI model download still fails, RFHT now reports the proxy/upstream status and host failures when the server returns diagnostic JSON. A successful static build does not guarantee the user's carrier/DNS or upstream model host will be reachable; deploy the matching `index.html` and `worker.js` together before testing.
