# RFHT — Solusi dari Segalanya

RFHT adalah toolbox digital dengan tampilan **Modern Manga UI**. Frontend dibuat tanpa framework atau library UI eksternal agar tetap ringan dan mudah diedit.

## Isi proyek

- `index.html` — sumber utama UI dan konfigurasi link komunitas/layanan.
- `worker.js` — Cloudflare Worker untuk API pencari preset, pencarian lagu, dan TikTok downloader; juga menyajikan UI yang di-embed.
- `server.js` — server Node.js sederhana untuk preview lokal dan endpoint `/api/find`.
- `scripts/embed-page.js` — menyinkronkan `index.html` ke dalam `worker.js` sebelum development/deploy.
- `wrangler.jsonc` — konfigurasi Cloudflare Workers.
- `media-server/` — adapter FastAPI dan Docker Compose untuk BackgroundRemover, Video2X, Voicebox, serta Remotion. Service berat berjalan di server terpisah, bukan di Worker.

## Jalankan lokal

Butuh Node.js 18 atau lebih baru.

```bash
npm install
npm start
```

Untuk memakai pencarian judul/lirik dalam mode lokal, atur `SERPER_API_KEY` sebagai environment variable pada terminal sebelum `npm start`. Jangan simpan key di `index.html` atau GitHub. Buka `http://localhost:3000`.

Mode `npm start` cocok untuk preview UI dan menguji `/api/find`. Pencarian judul/lirik lokal juga tersedia jika environment `SERPER_API_KEY` di-set sebelum menjalankan server. Untuk endpoint produksi (pencarian, info/download TikTok, gate HD, media engine), gunakan Cloudflare Wrangler:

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

5. Tambahkan API key TempMailBase untuk tool Email Generator:

   ```bash
   npx wrangler secret put TEMPMAIL_API_KEY
   ```

   Key hanya dipakai di Worker (`/api/mail/*`). Top Up Center mengirim pesanan ke WhatsApp admin (`RFHT_CONFIG.services.adminWhatsapp`).

   **Nokos (nomor virtual)** berjalan di Worker (`nokos.js`) dengan database D1 dan pembayaran QRIS Force Pay:

   ```bash
   npx wrangler d1 create rfht-nokos                       # salin database_id dari output
   # buka wrangler.jsonc, aktifkan blok d1_databases, isi database_id
   npx wrangler d1 execute rfht-nokos --remote --file=schema.sql
   npx wrangler secret put SECRET                          # string acak panjang
   npx wrangler secret put SMSV_API_KEY                    # key provider sms-virtuals
   npx wrangler secret put FORCEPAY_API_KEY                # key Force Pay (berawalan force-)
   npx wrangler secret put FORCEPAY_BASE                   # alamat panel Force Pay, mis. https://domain-forcepay-anda.com
   npx wrangler secret put FORCEPAY_WEBSITE_URL            # domain RFHT yang didaftarkan di Force Pay, mis. https://rfht.example.com
   ```

   Di panel member Force Pay, buka menu **API / IP**, isi kolom "URL / Domain website" dengan domain RFHT, biarkan IP VPS kosong, lalu Simpan. Pastikan akun Force Pay berada di **Mode Real** (Mode Sandbox ditolak oleh Nokos supaya tidak ada saldo palsu). Force Pay tidak punya webhook, jadi pelunasan dicek lewat polling dari halaman, dari pemuatan akun berikutnya, dan dari cron 5 menit. Harga jual diatur lewat variabel opsional `NOKOS_*` (lihat `.dev.vars.example`); periksa `NOKOS_COST_PER_UNIT_IDR` dan pajak sesuai akun provider kamu sebelum dibuka ke publik. Cron yang sama me-refund pesanan yang kedaluwarsa.

6. Untuk menghubungkan server media, atur Worker variable `RFHT_MEDIA_API_URL` ke hostname HTTPS dari Cloudflare Tunnel, lalu simpan token yang sama dengan `.env` media server sebagai Worker Secret:

   ```bash
   npx wrangler secret put RFHT_MEDIA_API_TOKEN
   ```

   Langkah setup server lengkap ada di [`media-server/README.md`](media-server/README.md). Jangan mengisi token di frontend atau `wrangler.jsonc`.

7. Deploy ke Worker bernama `rfht-preset` (sesuai alamat `rfht-preset.<akun>.workers.dev`):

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

## AM Preset Finder — pembaruan v24

- Pemeriksaan link video TikTok kini membaca metadata video, caption, bio kreator, komentar yang tersedia, dan beberapa halaman bio-link publik yang didukung (misalnya Linktree, Beacons, bio.site, lynk.id, dan sejenisnya).
- Komentar diparsing dari beberapa bentuk respons TikTok/TikWM, termasuk balasan komentar. Fallback komentar dibatasi maksimal tiga halaman agar pencarian tidak mengirim permintaan tanpa batas.
- Deteksi link mengenali Alight Motion share, XML, dan file/share URL umum hanya saat konteks di sekitarnya menyebut preset/XML/Alight Motion. URL video TikTok tidak ditampilkan sebagai link preset.
- Pencarian lagu memiliki mode terpisah untuk **judul lagu** dan **potongan lirik**, kolom artis opsional, dan beberapa variasi query agar pencarian lebih terarah.
- Hasil lagu dibagi menjadi tautan preset/XML yang ditemukan, video TikTok yang sudah diperiksa dan punya tautan, serta halaman publik terkait sebagai petunjuk. Halaman petunjuk tidak diklaim sebagai link preset langsung.
- Hasil tidak dapat menjamin bahwa setiap lagu memiliki link preset publik. RFHT tidak membuat URL fiktif apabila kreator tidak mempublikasikannya.
- Pencarian judul/lirik membutuhkan secret `SERPER_API_KEY` pada Cloudflare Worker. Jangan pernah menaruh API key pada frontend atau mengirimkannya lewat chat.

## Status kesiapan tools

Beranda menampilkan tiga status: **Siap dipakai** untuk alur lokal/browser yang memang tersedia, **Perlu koneksi** untuk fitur yang masih membutuhkan API/layanan, dan **Tahap pengembangan** untuk bagian yang belum siap penuh. Status ini merupakan keterangan kesiapan berdasarkan konfigurasi dan cakupan implementasi pada paket, bukan health check live terhadap akun atau server. Halaman masing-masing tool memberi keterangan prasyarat dan batasannya.

## AI Auto Clipping — roadmap, belum aktif

- Konsepnya mencakup analisis multimodal video, pemilihan momen otomatis, input timestamp manual, template editing utuh (subtitle/animasi, zoom, framing, transisi, efek), watermark, preview, revisi, dan ekspor MP4.
- Pengguna dapat memilih template RFHT atau memakai video referensi milik sendiri/yang diizinkan. Referensi dianalisis sementara; yang disimpan adalah konfigurasi gaya, bukan file referensi.
- Livestream hanya dapat diproses apabila platform menyediakan akses pemrosesan yang sah dan stabil. Video private/membership atau sumber yang melarang pengunduhan/pengeditan tidak diproses. Konten publik tidak otomatis berarti bebas untuk diunduh atau diedit.
- Kebijakan storage yang direncanakan: Supabase/PostgreSQL untuk metadata/job/template; Cloudflare R2 untuk video sementara dan hasil render; video referensi dihapus setelah analisis; hasil render dihapus setelah 7 hari; Custom Template bertahan sampai pengguna menghapusnya; disk rendering dibersihkan setelah job selesai.
- Rencana model bisnis: Free dengan kuota/iklan, Premium, dan paket kredit sekali beli. Harga belum ditetapkan.
- **Fitur ini belum mempunyai engine Auto Clipping aktif pada rilis v24.** Halamannya merupakan roadmap, bukan fungsi yang sudah dapat menerima atau merender pekerjaan.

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

- Foto HD: pembesaran Canvas lokal dengan interpolasi dan sharpening ringan; tersedia juga opsi server-side Pillow yang memindahkan proses foto ke media server. Keduanya mengikuti pendekatan resize bertahap dan bukan AI super-resolution.
- Video HD: pilihan HD, Full HD, 2K, dan 4K. Opsi 2K/4K diperiksa berdasarkan encoder browser, WebGL texture limit, memori dan jumlah core yang dilaporkan perangkat; pemeriksaan ini hanya indikator dasar, bukan jaminan render akan berhasil. Resolusi yang dipilih tidak diam-diam diturunkan ke 720p. 4K dibatasi durasi 75 detik dan file 220 MB; 2K sampai 120 detik/160 MB. Recorder memasang track audio sebelum playback dan memulai MediaRecorder sebelum video sumber diputar. HD memakai capture canvas mengikuti frame sumber; MP4/H.264 diprioritaskan jika tersedia, lalu WebM/VP8 menjadi cadangan. Kode 4K adalah Canvas upscale/resampling dan sharpening ringan, bukan AI super-resolution atau detail yang direkonstruksi.
- Foto Object Studio: **AI SAM (Segment Anything / SlimSAM)** memilih objek dari titik yang diketuk atau bounding box yang digambar. Prompt kotak dikirim sebagai bounding box SAM yang sesungguhnya (bukan titik negatif di sudut), dengan margin tepi satu piksel untuk mengurangi risiko bagian tipis terpotong. Dapat memilih manusia, hewan, kendaraan, produk, atau benda lain. Tombol **AI Add Object** menggabungkan beberapa objek ke dalam satu mask.
- Mask bisa dirapikan dengan brush, eraser, lasso, ukuran kuas yang dapat diubah, undo, dan clear. Manual GrabCut dan Smart Fill tetap dipertahankan sebagai fallback.
- **AI Remove Object** memakai model **LaMa ONNX** untuk mengisi area terpilih. Model sekitar 37 MB dan dijalankan lokal di browser; perlu internet pada unduhan pertama. Lisensi model SlimSAM dan LaMa Apache-2.0.
- **Remove Background / isolate object** mengekspor objek terpilih sebagai PNG transparan dengan tepi diperhalus. Editor mask bekerja pada kanvas maksimal sekitar 1,6 megapiksel; ekspor transparan menggambar ulang foto asli dengan batas keluaran sekitar 2,4 megapiksel pada Android bermemori rendah dan 8 megapiksel pada perangkat lain.
- Foto lokal diproses pada kanvas sisi terpanjang maksimum 1.400 px dan sekitar 1,6 megapiksel untuk menjaga beban memori. Model SAM dan LaMa dimuat saat pertama kali digunakan dan kemudian dapat memanfaatkan cache browser.
- Video bawaan RFHT memakai segmentasi manusia per frame. Matte diproses pada resolusi kerja yang lebih kecil, tingkat keyakinan mask dirapikan, tepi foreground dipulihkan ringan, lalu mask distabilkan antarframe. Slider Kerapian Tepi mengatur kompromi antara sisa latar dan detail rambut. Recorder memproses frame secara berurutan dan memeriksa agar hasil bukan foto diam. Untuk tracking objek bebas pada video, UI menyediakan tautan ke tracker SAM 2.1 gratis pihak ketiga yang berjalan di browser desktop Chrome/Edge. Model video sekitar 190 MB dan mobile dinonaktifkan oleh penyedia tool karena kebutuhan memori/komputasi. Jangan menganggap ini fitur native RFHT.

**Batas kualitas:** AI segmentation/inpainting membantu pada banyak objek, tetapi hasil tetap dipengaruhi pencahayaan, objek yang saling menumpuk, motion blur, ukuran mask, dan tekstur latar. LaMa bekerja pada patch 512×512; objek sangat besar atau latar rumit mungkin perlu seleksi beberapa bagian atau retouch lanjutan. SAM memberi mask dari prompt titik, bukan identifikasi semantik nama benda. Video object tracking universal belum berjalan langsung di Worker/RFHT; pilihan SAM 2 eksternal membutuhkan desktop. Proses model lokal bisa kehabisan memori pada perangkat dengan RAM kecil.

### Remote Media Engine (Video2X + BackgroundRemover + Voicebox + Remotion)

- RFHT Worker kini menjadi gateway yang meneruskan job ke media server melalui `RFHT_MEDIA_API_URL` dan secret `RFHT_MEDIA_API_TOKEN`. UI memeriksa status engine terlebih dahulu; tombol server hanya aktif bila engine terkait online. File tidak diunggah otomatis—pengguna harus menekan tombol proses server.
- **Foto background removal:** server menjalankan BackgroundRemover U²-Net dengan alpha matting dan mengembalikan PNG transparan. Pilihan model mencakup U²-Net general, human segmentation, dan U²-NetP.
- **Video background removal:** server menjalankan BackgroundRemover per frame dan membuat WebM VP9 alpha, termasuk audio sumber melalui pipeline upstream. Pilih Human atau General. Ini bukan object tracker universal; objek cepat, saling menutupi, atau berubah bentuk dapat menyebabkan mask bergeser.
- **Video AI upscale:** Video2X 6.4.0 + Real-ESRGAN berjalan di worker GPU Vulkan terpisah. Model dapat dipilih. Resolusi target diambil dari pilihan HD/Full HD/2K/4K, dan output disimpan MP4. **GPU/Vulkan wajib untuk service Video2X.** CPU-only server tidak akan mengaktifkan engine ini.
- **Foto HD:** opsi lokal memakai enhancer Canvas dari kode contoh pengguna, dengan pembesaran bertahap 1,5×, interpolasi berkualitas tinggi, dan sharpening lokal. Batas piksel adaptif menjaga penggunaan memori pada Android. Tombol remote **UPSCALE PHOTO · SERVER** menjalankan port Pillow dari metode yang sama di media server. Kedua jalur ini bukan AI super-resolution. Project Video2X dipakai untuk video.
- **Voicebox TTS:** service self-hosted terpisah menyediakan endpoint `/v1/audio/speech`. RFHT mengirim teks dan preset berita/narator/promosi ke Voicebox, lalu menerima MP3. Model dan voice perlu dikonfigurasi di Voicebox. Dukungan Bahasa Indonesia dan karakter suara bergantung pada engine/model yang dipilih; jangan menganggap semua model Voicebox mendukung ID Indonesia. Admin UI hanya dibuka ke loopback host (port 17600), bukan ke internet publik.
- Job disimpan sementara di volume server, dibatasi 80 MiB upload, maksimal 120 detik video untuk adapter ini, 40 megapiksel foto, 2 job aktif secara default, 5 job per IP per jam, dan 15 request Voicebox per IP per jam dan 60 request Voicebox global per jam secara default. BackgroundRemover dijalankan bergiliran untuk menekan lonjakan RAM. Job file dihapus otomatis setelah 24 jam. Batas dapat disesuaikan lewat environment server setelah mempertimbangkan RAM, storage, dan biaya.
- Lihat [`media-server/README.md`](media-server/README.md) untuk setup Docker Compose, Cloudflare Tunnel, GPU, Voicebox, Remotion, serta cara menambahkan Worker URL/token. Server dan GPU cloud tidak disediakan di ZIP ini; pengelola perlu menyediakan mesin yang sesuai.
- Tidak ada API key, model weights, atau binary upstream yang disertakan. Docker image Video2X diambil dari GHCR; Voicebox source di-clone pada saat setup; BackgroundRemover dan model weights diunduh oleh server saat dipasang/dijalankan. Periksa `THIRD_PARTY_NOTICES.md` untuk lisensi dan ketentuan model.

### TTS lokal + cloud

- Piper TTS neural tetap tersedia secara lokal di browser pada perangkat yang cukup kuat; tidak memakai suara sistem untuk jalur neural.
- Memuat pasangan model ONNX Indonesia Q8 dan config secara langsung, agar tidak bergantung pada daftar voice wrapper lama yang tidak memetakan ID Indonesia.
- Model Q8 sekitar 15,75 MiB; engine juga memerlukan ONNX Runtime Web dan Piper/eSpeak phonemizer. Config diambil melalui proxy Worker; ONNX Runtime meminta model langsung dari URL melalui WASM proxy worker, dan cache browser dapat membantu pemuatan berikutnya.
- Pilihan **Pembawa berita**, **Narator**, dan **Promosi** adalah preset tempo, jeda, dan karakter pembawaan dari voice Indonesia News TTS yang sama; bukan tiga identitas suara berbeda.
- Teks dipotong per bagian, fonem dihasilkan dengan eSpeak, disintesis oleh ONNX Runtime Web, lalu digabung menjadi PCM WAV. Tidak membutuhkan API key atau biaya per karakter.
- Pada Android yang melaporkan memori perangkat 4 GB atau kurang, jumlah inti CPU 4 atau kurang, atau tidak melaporkan kemampuan perangkat, jalur ONNX neural diblokir lebih awal untuk mengurangi risiko tab crash. Tombol **Listen with device voice** menjadi jalur kompatibilitas: memakai voice `id-ID` yang tersedia di sistem/browser, hanya untuk playback dan tidak membuat file WAV.
- Cloud TTS memakai `minimax/speech-2.8-turbo` melalui Cloudflare AI binding + AI Gateway. Profil berita/narator/promosi memakai voice Indonesia yang berbeda. Model mendukung 40+ bahasa; harga yang tercantum saat rilis adalah US$0,00006 per karakter. Batas RFHT adalah 1.200 karakter per permintaan. Cloud TTS OFF secara default; tidak ada request berbayar sampai pemilik Worker mengaktifkannya. Pemilik akun Cloudflare membayar pemakaian, bukan pengunjung situs.
- Voicebox self-hosted tersedia sebagai engine alternatif melalui tombol **Generate via Voicebox MP3**. Voicebox memakai model yang diunduh di media server; server harus mengatur default voice/profile dan memilih engine yang cocok. Voicebox tidak disediakan sebagai cloud-hosting gratis oleh RFHT. Model weights memiliki lisensi sendiri, terpisah dari lisensi MIT aplikasi Voicebox.

### AI Motion Studio — Remotion server rendering

- AI tetap membuat narrative dan storyboard terstruktur melalui endpoint OpenAI-compatible yang dikonfigurasi pengguna. Remotion kemudian mengubah data scene yang sudah divalidasi menjadi komposisi React dan merender MP4 di server melalui Chromium headless + FFmpeg.
- Resolusi server: HD 720p dan Full HD 1080p hingga 60 detik; 2K hingga 45 detik; 4K UHD sampai 30 detik pada 24 FPS. Output dibatasi sekitar 8,29 megapiksel per frame dan satu render aktif secara default. Ukuran dan rasio aktual bisa sedikit disesuaikan untuk tetap berada di batas piksel.
- File voice-over yang dipilih atau dibuat dengan Piper ikut diunggah ke server dan disinkronkan ke MP4. Hasil MP4 di-preview melalui HTTP byte-range dan diunduh langsung dari server agar browser HP tidak perlu menyimpan seluruh file ke Blob JavaScript.
- Preview 3D dan export WebM lokal berbasis Three.js/MediaRecorder tetap disediakan sebagai opsi ringan; proses lokal tetap memakai kemampuan HP. Tombol **RENDER MP4 VIA REMOTION** memakai server dan tidak membutuhkan GPU pada HP pengguna.
- Server rendering memerlukan server Linux/Docker dengan CPU, RAM, dan storage yang memadai. Render 4K dapat berjalan lambat dan tidak gratis bila server/VPS berbayar; Cloudflare Worker hanya menjadi gateway, bukan mesin render.
- Storyboard hanya menerima field data yang di-whitelist (teks, layout hero/split/editorial/kinetic/quote/closing, bentuk, warna, waktu, dan transisi fade/wipe/flash/slide). Layout dapat bervariasi antar-scene, sedangkan palet, tipografi, dan identitas proyek dijaga konsisten. Pengguna tidak bisa mengirim kode React/JavaScript untuk dieksekusi server. Komposisi Remotion RFHT merupakan template desain terstruktur, bukan generator text-to-video AI yang menghasilkan footage fotorealistik.
- Progres teks/storyboard disimpan di browser. File audio/video harus dipilih ulang setelah sesi browser dimuat ulang. Video referensi dianalisis dari beberapa frame yang dipilih; tidak direkonstruksi otomatis menjadi video identik.
- Voice-over dapat dibuat menggunakan Piper lokal, Cloud TTS, Voicebox server, atau file audio yang pengguna unggah (tergantung engine yang tersedia).

**Lisensi Remotion:** versi yang dipin adalah 4.0.547. Lisensi Remotion saat ini memberi Free License untuk individu dan organisasi sampai 3 orang, termasuk pembuatan dan automasi video sesuai persyaratan lisensi. Perusahaan di luar kelayakan tersebut memerlukan Company License; pricing halaman Remotion menyebut Automators $0,01 per render dengan minimum $100/bulan. Jangan menganggap lisensinya MIT/Apache atau mengoperasikan sebagai perusahaan tanpa memeriksa syarat yang berlaku. Lihat [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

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
3. TTS Piper lokal tidak membutuhkan API key. Pada Android bermemori rendah, RFHT tidak memuat ONNX dan menyediakan preview suara sistem agar halaman tidak ikut crash. Pada perangkat yang lebih kuat, RFHT mengambil konfigurasi kecil melalui proxy Worker dan meminta ONNX Runtime memuat URL model langsung pada WASM proxy worker. Runtime memakai WASM SIMD dengan satu thread, graph optimization basic, dan memory arena dinonaktifkan untuk mengurangi overhead. Jika alokasi tetap gagal, model tidak dicoba berulang kali.
4. Cloud TTS memakai Workers AI binding `AI` yang sudah ditambahkan pada `wrangler.jsonc`. Untuk mengaktifkannya, buat/siapkan AI Gateway pada akun Cloudflare, aktifkan **Unified Billing**, lalu buka AI Gateway → Settings → Spend limits untuk membuat batas belanja. Setelah itu ubah `TTS_CLOUD_ENABLED` dari `false` menjadi `true` pada `wrangler.jsonc` atau Worker variables. `TTS_CLOUD_GATEWAY_ID` default-nya `default`. Jangan mengaktifkan cloud TTS sebelum memahami tarifnya: model pihak ketiga MiniMax ditagih US$0,00006 per karakter (sekitar US$0,072 untuk 1.200 karakter); batas RFHT 1.200 karakter per permintaan dan biaya ditanggung pemilik akun Cloudflare. Pengunjung tidak perlu memasukkan provider API key.
5. Setelah mengubah `index.html`, jalankan `npm run build:worker` agar halaman yang di-embed dalam `worker.js` ikut disinkronkan.
6. Deploy melalui integrasi Cloudflare Workers yang sudah terhubung dengan repository atau jalankan `npm run deploy` dari lingkungan lokal.

## Fake Strava Studio — road-matched routes

The Summary Activity template has an editable profile name and profile photo. Both Summary Activity and Photo Poster use the same route geometry. To create a route, open Fake Strava Studio, choose **Tarik Rute di Peta**, then drag from the start point to the finish point. The Worker sends the sketched trace to Valhalla `trace_route` using pedestrian costing and `map_snap`, then draws the returned OpenStreetMap path in both templates.

Route matching is approximate and depends on the completeness of mapped pedestrian ways in the selected area. It does not create GPS data or prove that an activity happened. The map-matching proxy is available at `POST /api/route-match`; it validates 2–90 coordinates and applies a small per-IP request delay. It uses the public Valhalla demo service with an identifying `X-Client-Id`; the demo has a fair-use policy and may rate-limit requests. For a high-traffic public deployment, use a properly provisioned/self-hosted routing service rather than relying on the shared demo server.


## Video quality labels
The selector offers **HD**, **Full HD**, **2K**, and **4K**. When a Video2X GPU worker is online, the remote AI-upscale button enables 2K/4K independently of the visitor's phone/browser memory: the file is uploaded to the configured media server and processed by Video2X + Real-ESRGAN. Remote jobs are limited by the media-server upload/duration limits and the server's GPU/Vulkan capacity. If no remote worker is online, the browser-local Canvas renderer remains available; its 2K/4K options are gated by basic browser/device signals and are not guaranteed to succeed. The local Canvas path is resampling/re-encode and sharpening, not AI super-resolution. Remote Video2X is the AI super-resolution path for video. Photos continue using the progressive Canvas enlargement/sharpening routine adapted from the supplied MatzPastiHd HTML; this photo path is not AI super-resolution. The separate media server is not included in Cloudflare Workers and must be provisioned by the operator.

If an AI model download still fails, RFHT now reports the proxy/upstream status and host failures when the server returns diagnostic JSON. A successful static build does not guarantee the user's carrier/DNS or upstream model host will be reachable; deploy the matching `index.html` and `worker.js` together before testing.


## Stabilitas media
- Model TTS dan LaMa dimuat sebagai URL langsung ke ONNX Runtime, bukan diunduh ke array potongan lalu digabung menjadi ArrayBuffer di halaman utama.
- ONNX Runtime memakai WASM proxy worker dan jumlah thread satu; graph optimization disetel basic dan memory arena dinonaktifkan untuk mengurangi overhead. Proxy worker menjaga UI lebih responsif, tetapi bukan tambahan RAM perangkat.
- LaMa otomatis menawarkan Smart Fill saat pembuatan sesi atau inferensi gagal akibat alokasi memori. Smart Fill bukan AI inpainting, dan statusnya disebutkan secara eksplisit.
- MediaRecorder dimulai sebelum video sumber diputar dan audio track dipasang sebelumnya. Video HD memprioritaskan encoder MP4/H.264 yang didukung perangkat lalu fallback WebM/VP8, memakai canvas capture berkala; penghapusan background memakai requestFrame manual secara berurutan saat matte selesai diproses.
- Saat hapus background video, sumber dijeda selama inferensi frame sehingga audio ikut berhenti sementara dan tidak mendahului gambar. Akibatnya waktu render bisa lebih panjang, terutama pada HP kelas entry-level.
- Pada Android bermemori rendah, TTS neural lokal diblokir sebelum runtime diunduh; tombol suara sistem hanya menyediakan playback tanpa ekspor WAV. Cloud TTS diproses oleh model server-side sehingga RAM HP tidak dipakai untuk inferensi suara. Cloud TTS off secara default dan memakai billing per karakter.
- Foto transparan mempertahankan detail foto asli hingga batas piksel sesuai kelas perangkat, sementara mask dibuat di kanvas yang lebih ringan. Tidak ada layanan cutout API/key pada rilis ini.
- Video HD lokal tetap memakai sumber daya browser. Jika media server dan Video2X GPU worker online, pengguna dapat mengirim video ke renderer server untuk AI upscale 2K/4K; Cloudflare Worker hanya menjadi gateway, bukan mesin render.
- Jika TTS masih gagal membuat sesi pada perangkat yang tidak terdeteksi sebagai low-memory, RFHT menampilkan diagnosa alokasi, bukan mengaku berhasil.
, atur Worker variable `RFHT_MEDIA_API_URL` ke hostname HTTPS dari Cloudflare Tunnel, lalu simpan token yang sama dengan `.env` media server sebagai Worker Secret:

   ```bash
   npx wrangler secret put RFHT_MEDIA_API_TOKEN
   ```

   Langkah setup server lengkap ada di [`media-server/README.md`](media-server/README.md). Jangan mengisi token di frontend atau `wrangler.jsonc`.

7. Deploy ke Worker bernama `rfht-preset` (sesuai alamat `rfht-preset.<akun>.workers.dev`):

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

## AM Preset Finder — pembaruan v24

- Pemeriksaan link video TikTok kini membaca metadata video, caption, bio kreator, komentar yang tersedia, dan beberapa halaman bio-link publik yang didukung (misalnya Linktree, Beacons, bio.site, lynk.id, dan sejenisnya).
- Komentar diparsing dari beberapa bentuk respons TikTok/TikWM, termasuk balasan komentar. Fallback komentar dibatasi maksimal tiga halaman agar pencarian tidak mengirim permintaan tanpa batas.
- Deteksi link mengenali Alight Motion share, XML, dan file/share URL umum hanya saat konteks di sekitarnya menyebut preset/XML/Alight Motion. URL video TikTok tidak ditampilkan sebagai link preset.
- Pencarian lagu memiliki mode terpisah untuk **judul lagu** dan **potongan lirik**, kolom artis opsional, dan beberapa variasi query agar pencarian lebih terarah.
- Hasil lagu dibagi menjadi tautan preset/XML yang ditemukan, video TikTok yang sudah diperiksa dan punya tautan, serta halaman publik terkait sebagai petunjuk. Halaman petunjuk tidak diklaim sebagai link preset langsung.
- Hasil tidak dapat menjamin bahwa setiap lagu memiliki link preset publik. RFHT tidak membuat URL fiktif apabila kreator tidak mempublikasikannya.
- Pencarian judul/lirik membutuhkan secret `SERPER_API_KEY` pada Cloudflare Worker. Jangan pernah menaruh API key pada frontend atau mengirimkannya lewat chat.

## Status kesiapan tools

Beranda menampilkan tiga status: **Siap dipakai** untuk alur lokal/browser yang memang tersedia, **Perlu koneksi** untuk fitur yang masih membutuhkan API/layanan, dan **Tahap pengembangan** untuk bagian yang belum siap penuh. Status ini merupakan keterangan kesiapan berdasarkan konfigurasi dan cakupan implementasi pada paket, bukan health check live terhadap akun atau server. Halaman masing-masing tool memberi keterangan prasyarat dan batasannya.

## AI Auto Clipping — roadmap, belum aktif

- Konsepnya mencakup analisis multimodal video, pemilihan momen otomatis, input timestamp manual, template editing utuh (subtitle/animasi, zoom, framing, transisi, efek), watermark, preview, revisi, dan ekspor MP4.
- Pengguna dapat memilih template RFHT atau memakai video referensi milik sendiri/yang diizinkan. Referensi dianalisis sementara; yang disimpan adalah konfigurasi gaya, bukan file referensi.
- Livestream hanya dapat diproses apabila platform menyediakan akses pemrosesan yang sah dan stabil. Video private/membership atau sumber yang melarang pengunduhan/pengeditan tidak diproses. Konten publik tidak otomatis berarti bebas untuk diunduh atau diedit.
- Kebijakan storage yang direncanakan: Supabase/PostgreSQL untuk metadata/job/template; Cloudflare R2 untuk video sementara dan hasil render; video referensi dihapus setelah analisis; hasil render dihapus setelah 7 hari; Custom Template bertahan sampai pengguna menghapusnya; disk rendering dibersihkan setelah job selesai.
- Rencana model bisnis: Free dengan kuota/iklan, Premium, dan paket kredit sekali beli. Harga belum ditetapkan.
- **Fitur ini belum mempunyai engine Auto Clipping aktif pada rilis v24.** Halamannya merupakan roadmap, bukan fungsi yang sudah dapat menerima atau merender pekerjaan.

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

- Foto HD: pembesaran Canvas lokal dengan interpolasi dan sharpening ringan; tersedia juga opsi server-side Pillow yang memindahkan proses foto ke media server. Keduanya mengikuti pendekatan resize bertahap dan bukan AI super-resolution.
- Video HD: pilihan HD, Full HD, 2K, dan 4K. Opsi 2K/4K diperiksa berdasarkan encoder browser, WebGL texture limit, memori dan jumlah core yang dilaporkan perangkat; pemeriksaan ini hanya indikator dasar, bukan jaminan render akan berhasil. Resolusi yang dipilih tidak diam-diam diturunkan ke 720p. 4K dibatasi durasi 75 detik dan file 220 MB; 2K sampai 120 detik/160 MB. Recorder memasang track audio sebelum playback dan memulai MediaRecorder sebelum video sumber diputar. HD memakai capture canvas mengikuti frame sumber; MP4/H.264 diprioritaskan jika tersedia, lalu WebM/VP8 menjadi cadangan. Kode 4K adalah Canvas upscale/resampling dan sharpening ringan, bukan AI super-resolution atau detail yang direkonstruksi.
- Foto Object Studio: **AI SAM (Segment Anything / SlimSAM)** memilih objek dari titik yang diketuk atau bounding box yang digambar. Prompt kotak dikirim sebagai bounding box SAM yang sesungguhnya (bukan titik negatif di sudut), dengan margin tepi satu piksel untuk mengurangi risiko bagian tipis terpotong. Dapat memilih manusia, hewan, kendaraan, produk, atau benda lain. Tombol **AI Add Object** menggabungkan beberapa objek ke dalam satu mask.
- Mask bisa dirapikan dengan brush, eraser, lasso, ukuran kuas yang dapat diubah, undo, dan clear. Manual GrabCut dan Smart Fill tetap dipertahankan sebagai fallback.
- **AI Remove Object** memakai model **LaMa ONNX** untuk mengisi area terpilih. Model sekitar 37 MB dan dijalankan lokal di browser; perlu internet pada unduhan pertama. Lisensi model SlimSAM dan LaMa Apache-2.0.
- **Remove Background / isolate object** mengekspor objek terpilih sebagai PNG transparan dengan tepi diperhalus. Editor mask bekerja pada kanvas maksimal sekitar 1,6 megapiksel; ekspor transparan menggambar ulang foto asli dengan batas keluaran sekitar 2,4 megapiksel pada Android bermemori rendah dan 8 megapiksel pada perangkat lain.
- Foto lokal diproses pada kanvas sisi terpanjang maksimum 1.400 px dan sekitar 1,6 megapiksel untuk menjaga beban memori. Model SAM dan LaMa dimuat saat pertama kali digunakan dan kemudian dapat memanfaatkan cache browser.
- Video bawaan RFHT memakai segmentasi manusia per frame. Matte diproses pada resolusi kerja yang lebih kecil, tingkat keyakinan mask dirapikan, tepi foreground dipulihkan ringan, lalu mask distabilkan antarframe. Slider Kerapian Tepi mengatur kompromi antara sisa latar dan detail rambut. Recorder memproses frame secara berurutan dan memeriksa agar hasil bukan foto diam. Untuk tracking objek bebas pada video, UI menyediakan tautan ke tracker SAM 2.1 gratis pihak ketiga yang berjalan di browser desktop Chrome/Edge. Model video sekitar 190 MB dan mobile dinonaktifkan oleh penyedia tool karena kebutuhan memori/komputasi. Jangan menganggap ini fitur native RFHT.

**Batas kualitas:** AI segmentation/inpainting membantu pada banyak objek, tetapi hasil tetap dipengaruhi pencahayaan, objek yang saling menumpuk, motion blur, ukuran mask, dan tekstur latar. LaMa bekerja pada patch 512×512; objek sangat besar atau latar rumit mungkin perlu seleksi beberapa bagian atau retouch lanjutan. SAM memberi mask dari prompt titik, bukan identifikasi semantik nama benda. Video object tracking universal belum berjalan langsung di Worker/RFHT; pilihan SAM 2 eksternal membutuhkan desktop. Proses model lokal bisa kehabisan memori pada perangkat dengan RAM kecil.

### Remote Media Engine (Video2X + BackgroundRemover + Voicebox + Remotion)

- RFHT Worker kini menjadi gateway yang meneruskan job ke media server melalui `RFHT_MEDIA_API_URL` dan secret `RFHT_MEDIA_API_TOKEN`. UI memeriksa status engine terlebih dahulu; tombol server hanya aktif bila engine terkait online. File tidak diunggah otomatis—pengguna harus menekan tombol proses server.
- **Foto background removal:** server menjalankan BackgroundRemover U²-Net dengan alpha matting dan mengembalikan PNG transparan. Pilihan model mencakup U²-Net general, human segmentation, dan U²-NetP.
- **Video background removal:** server menjalankan BackgroundRemover per frame dan membuat WebM VP9 alpha, termasuk audio sumber melalui pipeline upstream. Pilih Human atau General. Ini bukan object tracker universal; objek cepat, saling menutupi, atau berubah bentuk dapat menyebabkan mask bergeser.
- **Video AI upscale:** Video2X 6.4.0 + Real-ESRGAN berjalan di worker GPU Vulkan terpisah. Model dapat dipilih. Resolusi target diambil dari pilihan HD/Full HD/2K/4K, dan output disimpan MP4. **GPU/Vulkan wajib untuk service Video2X.** CPU-only server tidak akan mengaktifkan engine ini.
- **Foto HD:** opsi lokal memakai enhancer Canvas dari kode contoh pengguna, dengan pembesaran bertahap 1,5×, interpolasi berkualitas tinggi, dan sharpening lokal. Batas piksel adaptif menjaga penggunaan memori pada Android. Tombol remote **UPSCALE PHOTO · SERVER** menjalankan port Pillow dari metode yang sama di media server. Kedua jalur ini bukan AI super-resolution. Project Video2X dipakai untuk video.
- **Voicebox TTS:** service self-hosted terpisah menyediakan endpoint `/v1/audio/speech`. RFHT mengirim teks dan preset berita/narator/promosi ke Voicebox, lalu menerima MP3. Model dan voice perlu dikonfigurasi di Voicebox. Dukungan Bahasa Indonesia dan karakter suara bergantung pada engine/model yang dipilih; jangan menganggap semua model Voicebox mendukung ID Indonesia. Admin UI hanya dibuka ke loopback host (port 17600), bukan ke internet publik.
- Job disimpan sementara di volume server, dibatasi 80 MiB upload, maksimal 120 detik video untuk adapter ini, 40 megapiksel foto, 2 job aktif secara default, 5 job per IP per jam, dan 15 request Voicebox per IP per jam dan 60 request Voicebox global per jam secara default. BackgroundRemover dijalankan bergiliran untuk menekan lonjakan RAM. Job file dihapus otomatis setelah 24 jam. Batas dapat disesuaikan lewat environment server setelah mempertimbangkan RAM, storage, dan biaya.
- Lihat [`media-server/README.md`](media-server/README.md) untuk setup Docker Compose, Cloudflare Tunnel, GPU, Voicebox, Remotion, serta cara menambahkan Worker URL/token. Server dan GPU cloud tidak disediakan di ZIP ini; pengelola perlu menyediakan mesin yang sesuai.
- Tidak ada API key, model weights, atau binary upstream yang disertakan. Docker image Video2X diambil dari GHCR; Voicebox source di-clone pada saat setup; BackgroundRemover dan model weights diunduh oleh server saat dipasang/dijalankan. Periksa `THIRD_PARTY_NOTICES.md` untuk lisensi dan ketentuan model.

### TTS lokal + cloud

- Piper TTS neural tetap tersedia secara lokal di browser pada perangkat yang cukup kuat; tidak memakai suara sistem untuk jalur neural.
- Memuat pasangan model ONNX Indonesia Q8 dan config secara langsung, agar tidak bergantung pada daftar voice wrapper lama yang tidak memetakan ID Indonesia.
- Model Q8 sekitar 15,75 MiB; engine juga memerlukan ONNX Runtime Web dan Piper/eSpeak phonemizer. Config diambil melalui proxy Worker; ONNX Runtime meminta model langsung dari URL melalui WASM proxy worker, dan cache browser dapat membantu pemuatan berikutnya.
- Pilihan **Pembawa berita**, **Narator**, dan **Promosi** adalah preset tempo, jeda, dan karakter pembawaan dari voice Indonesia News TTS yang sama; bukan tiga identitas suara berbeda.
- Teks dipotong per bagian, fonem dihasilkan dengan eSpeak, disintesis oleh ONNX Runtime Web, lalu digabung menjadi PCM WAV. Tidak membutuhkan API key atau biaya per karakter.
- Pada Android yang melaporkan memori perangkat 4 GB atau kurang, jumlah inti CPU 4 atau kurang, atau tidak melaporkan kemampuan perangkat, jalur ONNX neural diblokir lebih awal untuk mengurangi risiko tab crash. Tombol **Listen with device voice** menjadi jalur kompatibilitas: memakai voice `id-ID` yang tersedia di sistem/browser, hanya untuk playback dan tidak membuat file WAV.
- Cloud TTS memakai `minimax/speech-2.8-turbo` melalui Cloudflare AI binding + AI Gateway. Profil berita/narator/promosi memakai voice Indonesia yang berbeda. Model mendukung 40+ bahasa; harga yang tercantum saat rilis adalah US$0,00006 per karakter. Batas RFHT adalah 1.200 karakter per permintaan. Cloud TTS OFF secara default; tidak ada request berbayar sampai pemilik Worker mengaktifkannya. Pemilik akun Cloudflare membayar pemakaian, bukan pengunjung situs.
- Voicebox self-hosted tersedia sebagai engine alternatif melalui tombol **Generate via Voicebox MP3**. Voicebox memakai model yang diunduh di media server; server harus mengatur default voice/profile dan memilih engine yang cocok. Voicebox tidak disediakan sebagai cloud-hosting gratis oleh RFHT. Model weights memiliki lisensi sendiri, terpisah dari lisensi MIT aplikasi Voicebox.

### AI Motion Studio — Remotion server rendering

- AI tetap membuat narrative dan storyboard terstruktur melalui endpoint OpenAI-compatible yang dikonfigurasi pengguna. Remotion kemudian mengubah data scene yang sudah divalidasi menjadi komposisi React dan merender MP4 di server melalui Chromium headless + FFmpeg.
- Resolusi server: HD 720p dan Full HD 1080p hingga 60 detik; 2K hingga 45 detik; 4K UHD sampai 30 detik pada 24 FPS. Output dibatasi sekitar 8,29 megapiksel per frame dan satu render aktif secara default. Ukuran dan rasio aktual bisa sedikit disesuaikan untuk tetap berada di batas piksel.
- File voice-over yang dipilih atau dibuat dengan Piper ikut diunggah ke server dan disinkronkan ke MP4. Hasil MP4 di-preview melalui HTTP byte-range dan diunduh langsung dari server agar browser HP tidak perlu menyimpan seluruh file ke Blob JavaScript.
- Preview 3D dan export WebM lokal berbasis Three.js/MediaRecorder tetap disediakan sebagai opsi ringan; proses lokal tetap memakai kemampuan HP. Tombol **RENDER MP4 VIA REMOTION** memakai server dan tidak membutuhkan GPU pada HP pengguna.
- Server rendering memerlukan server Linux/Docker dengan CPU, RAM, dan storage yang memadai. Render 4K dapat berjalan lambat dan tidak gratis bila server/VPS berbayar; Cloudflare Worker hanya menjadi gateway, bukan mesin render.
- Storyboard hanya menerima field data yang di-whitelist (teks, layout hero/split/editorial/kinetic/quote/closing, bentuk, warna, waktu, dan transisi fade/wipe/flash/slide). Layout dapat bervariasi antar-scene, sedangkan palet, tipografi, dan identitas proyek dijaga konsisten. Pengguna tidak bisa mengirim kode React/JavaScript untuk dieksekusi server. Komposisi Remotion RFHT merupakan template desain terstruktur, bukan generator text-to-video AI yang menghasilkan footage fotorealistik.
- Progres teks/storyboard disimpan di browser. File audio/video harus dipilih ulang setelah sesi browser dimuat ulang. Video referensi dianalisis dari beberapa frame yang dipilih; tidak direkonstruksi otomatis menjadi video identik.
- Voice-over dapat dibuat menggunakan Piper lokal, Cloud TTS, Voicebox server, atau file audio yang pengguna unggah (tergantung engine yang tersedia).

**Lisensi Remotion:** versi yang dipin adalah 4.0.547. Lisensi Remotion saat ini memberi Free License untuk individu dan organisasi sampai 3 orang, termasuk pembuatan dan automasi video sesuai persyaratan lisensi. Perusahaan di luar kelayakan tersebut memerlukan Company License; pricing halaman Remotion menyebut Automators $0,01 per render dengan minimum $100/bulan. Jangan menganggap lisensinya MIT/Apache atau mengoperasikan sebagai perusahaan tanpa memeriksa syarat yang berlaku. Lihat [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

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
3. TTS Piper lokal tidak membutuhkan API key. Pada Android bermemori rendah, RFHT tidak memuat ONNX dan menyediakan preview suara sistem agar halaman tidak ikut crash. Pada perangkat yang lebih kuat, RFHT mengambil konfigurasi kecil melalui proxy Worker dan meminta ONNX Runtime memuat URL model langsung pada WASM proxy worker. Runtime memakai WASM SIMD dengan satu thread, graph optimization basic, dan memory arena dinonaktifkan untuk mengurangi overhead. Jika alokasi tetap gagal, model tidak dicoba berulang kali.
4. Cloud TTS memakai Workers AI binding `AI` yang sudah ditambahkan pada `wrangler.jsonc`. Untuk mengaktifkannya, buat/siapkan AI Gateway pada akun Cloudflare, aktifkan **Unified Billing**, lalu buka AI Gateway → Settings → Spend limits untuk membuat batas belanja. Setelah itu ubah `TTS_CLOUD_ENABLED` dari `false` menjadi `true` pada `wrangler.jsonc` atau Worker variables. `TTS_CLOUD_GATEWAY_ID` default-nya `default`. Jangan mengaktifkan cloud TTS sebelum memahami tarifnya: model pihak ketiga MiniMax ditagih US$0,00006 per karakter (sekitar US$0,072 untuk 1.200 karakter); batas RFHT 1.200 karakter per permintaan dan biaya ditanggung pemilik akun Cloudflare. Pengunjung tidak perlu memasukkan provider API key.
5. Setelah mengubah `index.html`, jalankan `npm run build:worker` agar halaman yang di-embed dalam `worker.js` ikut disinkronkan.
6. Deploy melalui integrasi Cloudflare Workers yang sudah terhubung dengan repository atau jalankan `npm run deploy` dari lingkungan lokal.

## Fake Strava Studio — road-matched routes

The Summary Activity template has an editable profile name and profile photo. Both Summary Activity and Photo Poster use the same route geometry. To create a route, open Fake Strava Studio, choose **Tarik Rute di Peta**, then drag from the start point to the finish point. The Worker sends the sketched trace to Valhalla `trace_route` using pedestrian costing and `map_snap`, then draws the returned OpenStreetMap path in both templates.

Route matching is approximate and depends on the completeness of mapped pedestrian ways in the selected area. It does not create GPS data or prove that an activity happened. The map-matching proxy is available at `POST /api/route-match`; it validates 2–90 coordinates and applies a small per-IP request delay. It uses the public Valhalla demo service with an identifying `X-Client-Id`; the demo has a fair-use policy and may rate-limit requests. For a high-traffic public deployment, use a properly provisioned/self-hosted routing service rather than relying on the shared demo server.


## Video quality labels
The selector offers **HD**, **Full HD**, **2K**, and **4K**. When a Video2X GPU worker is online, the remote AI-upscale button enables 2K/4K independently of the visitor's phone/browser memory: the file is uploaded to the configured media server and processed by Video2X + Real-ESRGAN. Remote jobs are limited by the media-server upload/duration limits and the server's GPU/Vulkan capacity. If no remote worker is online, the browser-local Canvas renderer remains available; its 2K/4K options are gated by basic browser/device signals and are not guaranteed to succeed. The local Canvas path is resampling/re-encode and sharpening, not AI super-resolution. Remote Video2X is the AI super-resolution path for video. Photos continue using the progressive Canvas enlargement/sharpening routine adapted from the supplied MatzPastiHd HTML; this photo path is not AI super-resolution. The separate media server is not included in Cloudflare Workers and must be provisioned by the operator.

If an AI model download still fails, RFHT now reports the proxy/upstream status and host failures when the server returns diagnostic JSON. A successful static build does not guarantee the user's carrier/DNS or upstream model host will be reachable; deploy the matching `index.html` and `worker.js` together before testing.


## Stabilitas media
- Model TTS dan LaMa dimuat sebagai URL langsung ke ONNX Runtime, bukan diunduh ke array potongan lalu digabung menjadi ArrayBuffer di halaman utama.
- ONNX Runtime memakai WASM proxy worker dan jumlah thread satu; graph optimization disetel basic dan memory arena dinonaktifkan untuk mengurangi overhead. Proxy worker menjaga UI lebih responsif, tetapi bukan tambahan RAM perangkat.
- LaMa otomatis menawarkan Smart Fill saat pembuatan sesi atau inferensi gagal akibat alokasi memori. Smart Fill bukan AI inpainting, dan statusnya disebutkan secara eksplisit.
- MediaRecorder dimulai sebelum video sumber diputar dan audio track dipasang sebelumnya. Video HD memprioritaskan encoder MP4/H.264 yang didukung perangkat lalu fallback WebM/VP8, memakai canvas capture berkala; penghapusan background memakai requestFrame manual secara berurutan saat matte selesai diproses.
- Saat hapus background video, sumber dijeda selama inferensi frame sehingga audio ikut berhenti sementara dan tidak mendahului gambar. Akibatnya waktu render bisa lebih panjang, terutama pada HP kelas entry-level.
- Pada Android bermemori rendah, TTS neural lokal diblokir sebelum runtime diunduh; tombol suara sistem hanya menyediakan playback tanpa ekspor WAV. Cloud TTS diproses oleh model server-side sehingga RAM HP tidak dipakai untuk inferensi suara. Cloud TTS off secara default dan memakai billing per karakter.
- Foto transparan mempertahankan detail foto asli hingga batas piksel sesuai kelas perangkat, sementara mask dibuat di kanvas yang lebih ringan. Tidak ada layanan cutout API/key pada rilis ini.
- Video HD lokal tetap memakai sumber daya browser. Jika media server dan Video2X GPU worker online, pengguna dapat mengirim video ke renderer server untuk AI upscale 2K/4K; Cloudflare Worker hanya menjadi gateway, bukan mesin render.
- Jika TTS masih gagal membuat sesi pada perangkat yang tidak terdeteksi sebagai low-memory, RFHT menampilkan diagnosa alokasi, bukan mengaku berhasil.
