# RFHT v25 — Email Generator, Nokos, Top Up

- **Email Generator** (tool 17): proxy Worker `/api/mail/create|inbox|wait` ke TempMailBase. Secret `TEMPMAIL_API_KEY`. Dibatasi per IP karena kuota upstream dibagi semua pengunjung.
- **Nokos** (tool 18): nomor virtual buatan sendiri di Worker (`nokos.js`) dengan D1. Akun email+password (PBKDF2, cookie HttpOnly), saldo rupiah, katalog dan pesanan lewat provider sms-virtuals, isi saldo QRIS lewat Force Pay (polling dari halaman, saat akun dimuat, dan cron; tanpa webhook), refund otomatis dan cron 5 menit. Setup: lihat README.
- **Top Up Center** (tool 19): form game, e-wallet, token PLN, pulsa, PDAM yang mengirim pesanan ke WhatsApp admin. Otomatisasi menunggu provider API.
- `scripts/test-nokos.js` menguji alur saldo, refund, pembayaran Force Pay, dan anti-double-credit memakai SQLite (`node:sqlite`).

## Belum diuji pada layanan asli

Belum ada API key TempMailBase, sms-virtuals, atau Force Pay di sesi build, dan D1 asli belum dipakai. Semua panggilan eksternal diuji dengan tiruan. Bentuk request/response diambil dari dokumentasi dan kode otpku; uji dengan nominal kecil sebelum dibuka ke publik.
