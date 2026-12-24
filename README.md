# Bookin Camera v2

Business logic kamera langsung (Vanilla JS / ES Module, tanpa framework) + web dummy minimalis untuk fitur **foto bukti filter mesin cuci** pada website **Bookin**.

## Fitur Inti
1. **Khusus HP kamera belakang — blokir laptop/PC & galeri** (`getUserMedia` dengan `facingMode: { exact: 'environment' }`, tidak pernah menyalakan webcam desktop, dan tidak ada `<input type="file">`).
2. **Gerbang 45 menit terakhir** sebelum `endTime` booking (state terpisah `LOCKED` sebelum waktunya vs `EXPIRED` sesudah selesai, auto-tutup kamera jika waktu habis).
3. **Hard watermark bersih** — hanya **Nama Akun** + **Timestamp** dibakar permanen ke piksel JPEG lewat `<canvas>`, lalu tampil **Preview** (`Foto Ulang` / `Kirim Bukti`).

## Struktur Folder
```text
Bookin Camera 2/
├── index.html               # Web dummy (Jam + Switcher Start / 45 Menit Terakhir / Selesai + Tombol Kamera)
├── package.json             # Zero runtime dependencies
├── scripts/dev-server.mjs   # Server statis lokal (http://localhost:5173)
└── src/
    ├── core/                # <-- Ambil folder ini untuk integrasi ke website Bookin
    │   ├── liveCamera.js    # Akses kamera belakang HP (blokir laptop/PC & tanpa galeri)
    │   ├── watermark.js     # Capture <video> ke <canvas> + hard watermark Nama & Timestamp
    │   ├── proofFlow.js     # Cek 45 menit terakhir + BookinProofFlow + buildProofFormData
    │   └── index.js         # Barrel export
    ├── demo/app.js          # Penghubung tombol dummy ke BookinProofFlow
    └── styles/main.css      # Styling minimalis + modal kamera
```

## Menjalankan Lokal
```bash
npm run dev
```
Buka `http://localhost:5173`. Untuk uji kamera belakang asli di HP, deploy langsung repo ini ke **GitHub Pages** (otomatis HTTPS, tanpa build step).

## Contoh Integrasi ke Website Bookin
```js
import { BookinProofFlow } from './src/core/index.js';

const flow = new BookinProofFlow({
  userName: currentUser.name,      // Diambil dari akun Bookin yang login
  endTime: activeBooking.endTime,  // Waktu selesai booking
  windowMinutes: 45,
  // Opsional (disarankan di production): pakai jam sinkronisasi server
  nowProvider: () => new Date(Date.now() + serverClockOffsetMs),
  async onSubmit({ formData }) {
    const res = await fetch('/api/bookings/filter-proof', {
      method: 'POST',
      body: formData, // field: photo (File JPEG), userName, capturedAt
    });
    if (!res.ok) throw new Error('Gagal mengunggah bukti foto.');
    return res.json();
  },
  onChange(snap) {
    // Update UI di React / Vue / Laravel / Vanilla JS berdasarkan snap.state
  },
});

flow.startTimer(1000);
```
