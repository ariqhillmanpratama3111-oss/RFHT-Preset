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

### AI Skill Tools

- Katalog berisi 10 paket Agent Skills yang dapat diunduh satu per satu atau sekaligus.
- Setiap paket memiliki `SKILL.md` dengan metadata `name` dan `description`, serta satu file referensi Markdown.
- File ZIP dibuat langsung di browser; tidak ada API key yang diperlukan.
- Dukungan import bergantung pada AI agent yang digunakan. Jika aplikasi hanya menerima instruksi chat biasa, ekstrak paket lalu pasang pada direktori skills yang memang didukung aplikasi tersebut.
- Pemeriksaan rilis memvalidasi deklarasi katalog, nama unik, frontmatter `SKILL.md`, file referensi, dan kontrol unduhan agar halaman tidak kembali kosong akibat katalog hilang.

### HD Enhancer & Object Studio

- Foto HD: pembesaran berbasis Canvas, interpolasi, dan sharpening ringan; keluaran PNG. Ini bukan AI super-resolution.
- Video HD: resampling resolusi, re-encode, dan ekspor WebM. Recorder memasang track audio sebelum playback dan memulai MediaRecorder sebelum video sumber diputar. HD memakai capture canvas berkala pada target 24/30 fps; pengambilan frame manual hanya dipakai untuk segmentasi AI yang harus selesai sebelum satu frame direkam. Ini menghindari capture otomatis dan requestFrame berjalan bersamaan. Pada HP Android dengan memori rendah, resolusi dibatasi ke HD dan bitrate diturunkan untuk meringankan encoder.
- Foto Object Studio: **AI SAM (Segment Anything / SlimSAM)** memilih objek dari titik yang diketuk atau bounding box yang digambar. Prompt kotak dikirim sebagai bounding box SAM yang sesungguhnya (bukan titik negatif di sudut), dengan margin tepi satu piksel untuk mengurangi risiko bagian tipis terpotong. Dapat memilih manusia, hewan, kendaraan, produk, atau benda lain. Tombol **AI Add Object** menggabungkan beberapa objek ke dalam satu mask.
- Mask bisa dirapikan dengan brush, eraser, lasso, ukuran kuas yang dapat diubah, undo, dan clear. Manual GrabCut dan Smart Fill tetap dipertahankan sebagai fallback.
- **AI Remove Object** memakai model **LaMa ONNX** untuk mengisi area terpilih. Model sekitar 37 MB dan dijalankan lokal di browser; perlu internet pada unduhan pertama. Lisensi model SlimSAM dan LaMa Apache-2.0.
- **Remove Background / isolate object** mengekspor objek terpilih sebagai PNG transparan dengan tepi diperhalus.
- Foto diproses pada kanvas sisi terpanjang maksimum 1.400 px dan sekitar 1,6 megapiksel untuk menjaga beban memori. Model SAM dan LaMa dimuat saat pertama kali digunakan dan kemudian dapat memanfaatkan cache browser.
- Video bawaan RFHT memakai segmentasi manusia per frame. Matte diproses pada resolusi kerja yang lebih kecil, tingkat keyakinan mask dirapikan, tepi foreground dipulihkan ringan, lalu mask distabilkan antarframe. Slider Kerapian Tepi mengatur kompromi antara sisa latar dan detail rambut. Recorder memproses frame secara berurutan dan memeriksa agar hasil bukan foto diam. Untuk tracking objek bebas pada video, UI menyediakan tautan ke tracker SAM 2.1 gratis pihak ketiga yang berjalan di browser desktop Chrome/Edge. Model video sekitar 190 MB dan mobile dinonaktifkan oleh penyedia tool karena kebutuhan memori/komputasi. Jangan menganggap ini fitur native RFHT.

**Batas kualitas:** AI segmentation/inpainting membantu pada banyak objek, tetapi hasil tetap dipengaruhi pencahayaan, objek yang saling menumpuk, motion blur, ukuran mask, dan tekstur latar. LaMa bekerja pada patch 512×512; objek sangat besar atau latar rumit mungkin perlu seleksi beberapa bagian atau retouch lanjutan. SAM memberi mask dari prompt titik, bukan identifikasi semantik nama benda. Video object tracking universal belum berjalan langsung di Worker/RFHT; pilihan SAM 2 eksternal membutuhkan desktop. Proses model lokal bisa kehabisan memori pada perangkat dengan RAM kecil.

### TTS gratis

- Menggunakan Piper TTS neural secara lokal di browser, bukan suara bawaan Google atau browser.
- Memuat pasangan model ONNX Indonesia Q8 dan config secara langsung, agar tidak bergantung pada daftar voice wrapper lama yang tidak memetakan ID Indonesia.
- Model Q8 sekitar 15,75 MiB; engine juga memerlukan ONNX Runtime Web dan Piper/eSpeak phonemizer. Config diambil melalui proxy Worker; ONNX Runtime meminta model langsung dari URL melalui WASM proxy worker, dan cache browser dapat membantu pemuatan berikutnya.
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
- AI Skill Tools dengan 10 paket Agent Skills mandiri: Frontend Engineering, JavaScript Debugging, Responsive Interface Design, Web Performance & Accessibility, CV & Academic Document Review, Authorized Network Troubleshooting, Software Engineering Study Mentor, Multimedia Production Planner, Anti-Slop Web Design, dan Motion Graphics Direction. Setiap ZIP berisi `SKILL.md` dan referensi pendukung; ini bukan prompt sekali pakai. Anti-Slop berisi audit untuk mencegah layout generik berulang; Motion Graphics berisi brief, timeline, layer, keyframe, audio, continuity, dan QA.
- AI Prompt Builder.
- Fake Strava Studio dengan peta OpenStreetMap dan route matching melalui Valhalla; semua hasil simulasi diberi penanda simulasi.
- File Converter gambar PNG/JPG/WEBP secara lokal di browser.
- WhatsApp Channel Claim melalui proxy Worker dan secret `FOLLCH_API_KEY`.
- Link komunitas dan layanan RFHT yang telah dikonfigurasi pada sumber proyek.

## Setup dan pembaruan

1. Pertahankan secret Worker yang sudah tersimpan di Cloudflare. Jangan menaruh nilai secret di GitHub.
2. Untuk AI CV/Makalah dan Motion, buka bagian **AI Connection** di halaman fitur, masukkan HTTPS endpoint, model ID, dan API key milik provider yang mendukung format OpenAI Chat Completions serta CORS.
3. TTS Piper tidak membutuhkan API key. RFHT mengambil konfigurasi kecil melalui proxy Worker dan meminta ONNX Runtime memuat URL model langsung pada WASM proxy worker. Runtime memakai WASM SIMD dengan satu thread, graph optimization basic, dan memory arena dinonaktifkan untuk mengurangi overhead. Tidak ada fallback non-SIMD palsu: bila alokasi model tetap gagal, browser/perangkat memang tidak memiliki memori yang cukup. Jika browser menolak Blob Worker karena CSP, RFHT mencoba jalur langsung satu kali dan menampilkan error jika memori tetap tidak cukup. Model tidak dimuat ulang berulang kali setelah kegagalan alokasi untuk menghindari lonjakan memori.
4. Setelah mengubah `index.html`, jalankan `npm run build:worker` agar halaman yang di-embed dalam `worker.js` ikut disinkronkan.
5. Deploy melalui integrasi Cloudflare Workers yang sudah terhubung dengan repository atau jalankan `npm run deploy` dari lingkungan lokal.

## Fake Strava Studio — road-matched routes

The Summary Activity template has an editable profile name and profile photo. Both Summary Activity and Photo Poster use the same route geometry. To create a route, open Fake Strava Studio, choose **Tarik Rute di Peta**, then drag from the start point to the finish point. The Worker sends the sketched trace to Valhalla `trace_route` using pedestrian costing and `map_snap`, then draws the returned OpenStreetMap path in both templates.

Route matching is approximate and depends on the completeness of mapped pedestrian ways in the selected area. It does not create GPS data or prove that an activity happened. The map-matching proxy is available at `POST /api/route-match`; it validates 2–90 coordinates and applies a small per-IP request delay. It uses the public Valhalla demo service with an identifying `X-Client-Id`; the demo has a fair-use policy and may rate-limit requests. For a high-traffic public deployment, use a properly provisioned/self-hosted routing service rather than relying on the shared demo server.


## Video quality labels
The media quality selector is labeled **HD** and **Full HD (lebih berat)**. On low-memory Android, the app automatically uses the HD processing profile for stability. Output dimensions follow source resolution/aspect ratio; this is browser-based enhancement, not AI detail reconstruction.

If an AI model download still fails, RFHT now reports the proxy/upstream status and host failures when the server returns diagnostic JSON. A successful static build does not guarantee the user's carrier/DNS or upstream model host will be reachable; deploy the matching `index.html` and `worker.js` together before testing.


## Stabilitas media
- Model TTS dan LaMa dimuat sebagai URL langsung ke ONNX Runtime, bukan diunduh ke array potongan lalu digabung menjadi ArrayBuffer di halaman utama.
- ONNX Runtime memakai WASM proxy worker dan jumlah thread satu; graph optimization disetel basic dan memory arena dinonaktifkan untuk mengurangi overhead. Proxy worker menjaga UI lebih responsif, tetapi bukan tambahan RAM perangkat.
- LaMa otomatis menawarkan Smart Fill saat pembuatan sesi atau inferensi gagal akibat alokasi memori. Smart Fill bukan AI inpainting, dan statusnya disebutkan secara eksplisit.
- MediaRecorder dimulai sebelum video sumber diputar dan audio track dipasang sebelumnya. Video HD memakai canvas capture berkala; penghapusan background memakai requestFrame manual secara berurutan saat matte selesai diproses.
- Saat hapus background video, sumber dijeda selama inferensi frame sehingga audio ikut berhenti sementara dan tidak mendahului gambar. Akibatnya waktu render bisa lebih panjang, terutama pada HP kelas entry-level.
- Jika TTS masih gagal membuat sesi karena memori fisik browser tidak cukup, perangkat memang tidak mampu menampung model ONNX tersebut; RFHT menampilkan diagnosa, bukan mengaku berhasil.
