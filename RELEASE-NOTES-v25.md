# RFHT v25 — Email Generator, Nokos, Top Up

- **Email Generator** (tool 17): proxy Worker `/api/mail/create|inbox|wait` ke TempMailBase. Secret `TEMPMAIL_API_KEY`. Dibatasi per IP karena kuota upstream dibagi semua pengunjung (create 200/hari, wait 200/hari, inbox 1000/hari).
- **Nokos** (tool 18): halaman gerbang ke `RFHT_CONFIG.services.nokos`. Aplikasi otpku adalah platform penuh (FastAPI + MongoDB + wallet + payment) sehingga tidak ditanam ke Worker.
- **Top Up Center** (tool 19): form game, e-wallet, token PLN, pulsa, PDAM yang mengirim pesanan ke WhatsApp admin. Otomatisasi menunggu provider API dan payment gateway.
- Cek rilis diperbarui ke 19 tools.

Belum diuji terhadap TempMailBase asli (key tidak tersedia di sesi build). Respons `inbox` belum punya contoh di docs; UI membaca beberapa bentuk umum (`emails`, `messages`, array).
