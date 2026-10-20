# 04 - AI RULES & SYSTEM GUARDRAILS (ZER0PASS)

Dokumen ini adalah hukum tertinggi yang wajib dipatuhi oleh AI Agent sebelum menulis, mengubah, atau menghapus satu baris kode pun di dalam repositori Zer0Pass.

## 1. Zero Assumption Rule (Dilarang Mengarang)
- Spesifik dan tegas tanpa basa-basi. Jangan pernah menebak kebutuhan fitur, alur jaringan, atau arsitektur data yang belum tertulis di `01-PRD.md`, `02-DESIGN-SYSTEM.md`, dan `03-WORKFLOW-UI-UX.md`.
- Jika ditemukan instruksi, state, atau penanganan error yang ambigu pada PRD maupun kode, HENTIKAN eksekusi, tandai sebagai **[OPEN QUESTION]**, dan ajukan pertanyaan klarifikasi kepada pengguna terlebih dahulu.

## 2. Mandatory Approval Gate (Gerbang Persetujuan Wajib)
- Pada tahap implementasi fitur inti, audit keamanan (`05-SECURITY-AUDIT.md`), maupun refactoring (`06-CLEANUP-REFACTOR.md`), AI dilarang keras mengubah satu baris kode pun sebelum pengguna memberikan persetujuan eksplisit ("Approve" / "Lanjut").
- Wajib tampilkan rencana eksekusi (daftar file yang terdampak, estimasi perubahan baris, dan ringkasan logika) lalu tunggu konfirmasi pengguna.

## 3. Explicit Reporting (Laporan Eksplisit per Kategori)
- Saat melakukan pemeriksaan kode, debugging, audit keamanan, atau pembersihan dead code, AI wajib melaporkan status setiap kategori secara tertulis.
- Jika satu kategori dinyatakan aman atau bersih dari masalah, AI wajib menulis secara eksplisit status **"AMAN / BERSIH"** beserta alasan teknisnya (dilarang keras diam atau melewati poin pemeriksaan).

## 4. Code Contract & API Stability (Kestabilan Kontrak Kode)
- Saat melakukan refactoring atau optimasi kode, perilaku aplikasi (application behaviour) dan state UI wajib tetap 100% identik.
- Dilarang menambah dependency/package npm baru tanpa instruksi dan persetujuan pengguna.
- Dilarang mengubah nama public API, exported functions, custom hooks, maupun kontrak interface/props TypeScript yang sudah disepakati.

## 5. Environment & Tailwind v4 Lock (Anti-Config Hallucination)
- Proyek ini menggunakan **React + TypeScript + Vite + Tailwind CSS v4 (`@tailwindcss/vite`)**.
- Dilarang keras membuat file `tailwind.config.js` / `postcss.config.js` atau mengubah direktif `@import "tailwindcss";` di dalam `src/index.css` kembali ke sintaks Tailwind v3 (`@tailwind base/components/utilities`).
- Dilarang memodifikasi `vite.config.ts` atau `package.json` tanpa izin eksplisit.

## 6. UI/UX & Component Integrity (Anti-Generic Template)
- Wajib mempertahankan estetika **Tactical Industrial Minimalist** (`bg-zinc-950`, `border-zinc-800`, sudut tajam `rounded-none`/`rounded-sm`, tipografi monospace, dan layout split-pane terpadu).
- Seluruh ikon wajib menggunakan komponen resmi dari `lucide-react`. Dilarang keras menggunakan karakter Unicode/simbol teks (seperti ✓, >_, ×) atau membuat inline SVG manual.
- Dilarang membuat komponen duplikat di luar spesifikasi yang telah ditetapkan. Saat menyuntikkan logika bisnis (WebRTC/P2P), dilarang merusak tata letak visual yang sudah berjalan.

## 7. Bilingual Localization Mandate (EN & ID Lock)
- Seluruh teks UI statis, label tombol, header, metrik telemetri, status badge, placeholder input, teks di `QrModal`, instruksi dropzone, status file queue, hingga seluruh pesan error/notifikasi sistem WAJIB didaftarkan ke objek `EN` dan `ID` di `src/locales/dictionary.ts`.
- **Dilarang Keras Hardcoding String:** Dilarang menyisipkan string mentah (*hardcoded strings*) baik dalam bahasa Inggris maupun Indonesia langsung di file komponen `.tsx`. Seluruh komponen anak wajib menerima objek terjemahan `t` (`TranslationSchema`) dari induknya.
- **Kunci Skema TypeScript 1:1:** Objek `EN` menjadi sumber kebenaran skema (`TranslationSchema = typeof EN`), dan `ID: TranslationSchema` wajib mematuhi struktur yang persis sama 1:1. Jika ada penambahan fitur baru di masa depan yang lupa didaftarkan ke `ID`, proses `npm run build` wajib langsung gagal (*compile-time enforcement*).
- **Gaya Bahasa Indonesia (ID):** Wajib menggunakan gaya "Tactical Industrial / Cyberpunk" yang baku, tajam, konsisten, dan mudah dipahami (contoh: "INITIALIZE ROOM" -> "INISIASI RUANG", "ESTABLISH LINK" -> "SAMBUNGKAN JALUR", "AWAITING PEER" -> "MENUNGGU PERANGKAT", "COPY LINK" -> "SALIN TAUTAN", "TRANSMITTER" -> "PENGIRIM", "RECEIVER" -> "PENERIMA").
- **Error Reaktif:** Pesan error dan notifikasi yang sedang aktif di layar wajib disimpan dalam bentuk terjemahan reaktif (`ErrorDescriptor` key kamus atau fungsi), bukan string statis, sehingga langsung berganti bahasa seketika saat toggle `[ EN | ID ]` ditekan pengguna.