# RFHT v10 — AI + Media Studio

Paket ini dibuat dari project RFHT v9 yang diberikan, dengan fitur lama dipertahankan dan halaman utama disinkronkan ke Cloudflare Worker.

## Penambahan

- CV/Makalah: template kosong DOCX, ekspor DOCX editable, HTML, Print/PDF, serta cross-check DOCX/PDF/TXT/MD.
- HD Enhancer: upscale foto, sharpening, resize dan re-encode video ke WebM.
- Background Remover: segmentasi manusia pada foto (PNG transparan) dan video (latar warna solid, WebM).
- TTS: Piper browser untuk News TTS Indonesia; Indo Goreng bisa dicoba melalui PiperHub.
- AI Motion Studio: draft cerita, storyboard, analisis tiga frame video referensi, penyimpanan progres browser, preview 3D prosedural, input audio, dan ekspor WebM.
- AI connection menggunakan endpoint OpenAI-compatible dan API key pengguna sendiri, disimpan dalam sessionStorage.

## Batasan penting

- HD Enhancer bukan AI super-resolution.
- Background Remover fokus pada orang/manusia, bukan semua objek.
- Video output berupa WebM.
- Indo Goreng belum tersedia di katalog internal library Piper RFHT; tautannya menuju sintesis lokal PiperHub. News TTS merupakan model yang bisa dibuat langsung dari RFHT.
- Motion Studio belum menjadi generator AI text-to-video/3D penuh; renderer 3D saat ini berbasis bentuk dan animasi prosedural.
- AI Review dan generasi AI di Motion memerlukan API key milik pengguna. Gunakan provider yang mendukung format OpenAI Chat Completions dan CORS.
- File besar/video dan model TTS dapat berat di perangkat dengan RAM terbatas.

## Berkas dan sinkronisasi

`index.html` adalah halaman sumber. `worker.js` menyimpan salinan embed halaman yang diperbarui menggunakan:

```bash
npm run build:worker
```

Paket ini sudah menjalankan sinkronisasi tersebut. Jalankan `npm run check` untuk pemeriksaan sintaks Worker/server/scripts sebelum deploy.

## Unggah ke repository yang sudah terhubung

1. Ekstrak ZIP.
2. Buka repository RFHT yang sudah terhubung ke Cloudflare.
3. Unggah isi folder `RFHT-Preset-main` ke root repository (replace file yang ada), jangan membuat Worker/domain baru.
4. Commit ke branch yang selama ini dipakai.
5. Tunggu deployment otomatis dari integrasi GitHub–Cloudflare selesai, lalu buka alamat Worker lama.

Jangan menambahkan API key, token, atau secret ke file repository. Secret Worker yang sudah disimpan di Cloudflare dipertahankan.
