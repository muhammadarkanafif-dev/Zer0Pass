# 03 - WORKFLOW UI/UX & SCREEN ARCHITECTURE
**Project:** Zer0Pass (v1.0.0 - MVP)  
**Role:** Senior UI/UX Architect  

---

## 1. Screen Inventory (Daftar Layar & Tujuan)
Zer0Pass adalah **Single-Screen Workspace Application** (1 rute URL `/`). Tidak ada halaman *landing page* terpisah atau *pop-up modal* yang menutupi layar. Seluruh siklus penggunaan terjadi di dalam satu *Main Control Panel Container* yang memiliki 2 mode tampilan (*View Modes*):

| Screen / View Mode | Tujuan Utama | Pemicu Transisi |
| :--- | :--- | :--- |
| **Mode A: Handshake & Pairing View** | Membuat token kamar (`ZP-XXXX`) di sisi pengirim atau memasukkan token di sisi penerima untuk membuka jalur WebRTC. | Tampilan *default* saat aplikasi pertama kali dibuka atau setelah sesi diputus. |
| **Mode B: Active Tactical Workspace** | Mengelola antrean pengiriman/penerimaan *multi-file* (maks 1 GB/file) sekaligus bertukar pesan teks *real-time*. | Aktif otomatis begitu `RTCPeerConnection` & `RTCDataChannel` mencapai status `OPEN` (`NODE_SYNCED`). |

## 2. User Flow (Urutan Langkah Pengguna Step-by-Step)

### A. Flow 1 — Pembukaan Kamar & Koneksi P2P (Pairing)
1. **Pengirim (Node 01):** Membuka web -> Klik tombol `INITIALIZE ROOM` -> Klien terhubung ke WebSocket Signaling -> Layar menampilkan `SESSION_TOKEN` (contoh: `ZP-5495`) dengan status `TUNNEL_READY // AWAITING_PEER` -> Klik tombol `COPY` dan kirim kode ke rekan.
2. **Penerima (Node 02):** Membuka web -> Ketik `ZP-5495` di kolom `INBOUND_NODE` -> Tekan `Enter` atau klik `ESTABLISH LINK`.
3. **Pertukaran Otomatis:** Signaling server mencocokkan kedua *peer* -> Pertukaran SDP & ICE selesai dalam <2 detik -> Kedua layar berganti ke **Mode B (Active Tactical Workspace)** dengan status `CONNECTED // NODE_SYNCED`.

### B. Flow 2 — Pengiriman Multi-File & Chat Real-Time
1. **Pilih File:** Salah satu pengguna mengeklik area `SELECT / DROP FILES` di Kolom Kiri dan memilih 3 *file* sekaligus.
2. **Validasi Kapasitas:** Sistem memeriksa ukuran tiap *file*. Jika ada *file* > 1 GB, *file* tersebut langsung ditolak dengan pesan error merah tanpa membatalkan *file* lain yang valid.
3. **Streaming Chunk:** File yang valid masuk ke daftar `FILE_TRANSFER_QUEUE` -> Dikirim berurutan per `64 KB` -> *Progress bar* di kedua layar bergerak serentak dari `0%` hingga `100%` -> File otomatis terunduh di *browser* penerima.
4. **Komunikasi Chat:** Sambil menunggu *file* terkirim, pengguna mengetik pesan di Kolom Kanan (`TERMINAL_COMMS`) -> Tekan `Enter` -> Pesan langsung muncul di layar lawan secara instan.

## 3. Layout per Screen & Hierarki Informasi
Kontainer utama (`max-w-5xl mx-auto border border-zinc-800 bg-zinc-950`) dibagi menjadi 3 lapisan vertikal:

1. **Top System Bar (Hierarki Informasi Sekunder):**
   - *Kiri:* Identitas aplikasi `ZER0PASS // v1.0.0` dengan ikon `Shield`.
   - *Kanan:* Indikator status *signaling* (`NET_STATUS: ACTIVE_MESH` / `OFFLINE`) dan label enkripsi `TLS 1.3 DIRECT`.
2. **Split-Pane Workspace (Hierarki Informasi Primer — `grid-cols-2 divide-x divide-zinc-800`):**
   - **Panel Kiri (`01 // OUTBOUND_NODE` -> `DATA_PIPELINE`):**
     - *Primary Action (Saat Disconnected):* Tombol `INITIALIZE ROOM` & `COPY` token.
     - *Primary Action (Saat Connected):* Area *Drag-and-Drop* / tombol `ADD FILES TO QUEUE` + daftar antrean *file* (`FileQueueRow`) beserta persentase pengiriman.
   - **Panel Kanan (`02 // INBOUND_NODE` -> `TERMINAL_COMMS`):**
     - *Primary Action (Saat Disconnected):* Kolom *input* token `ZP-XXXX` & tombol `ESTABLISH LINK`.
     - *Primary Action (Saat Connected):* Kotak riwayat *chat* (`ChatTerminalBox`), *input* teks pesan baru, dan tombol `DISCONNECT` di sudut atas panel untuk mengakhiri sesi.
3. **Integrated Telemetry Footer (Hierarki Informasi Tersier):**
   - Baris padat 4 kolom (`grid-cols-4 divide-x divide-zinc-800`) yang menampilkan metrik *real-time*: `ARCHITECTURE` (WebRTC Mesh), `CIPHER SUITE` (AES-256-GCM), `MEMORY BUFFER` (jumlah *chunk* aktif di RAM), dan `TUNNEL STATUS` (`STANDBY` / `PEER_ENGAGED`).

## 4. 5 UI States Matrix (Ketahanan Antarmuka)
Setiap kondisi wajib memiliki tampilan visual eksplisit agar pengguna tidak pernah menebak apa yang sedang terjadi:

| UI State | Kondisi Pemicu | Tampilan Eksplisit di Layar |
| :--- | :--- | :--- |
| **1. Empty State** | Koneksi P2P sudah `NODE_SYNCED`, namun belum ada *file* yang dipilih atau belum ada pesan *chat*. | Panel Kiri menampilkan kotak garis putus-putus (`border-dashed border-zinc-800`) bertuliskan `NO_ACTIVE_PAYLOAD // DROP FILES HERE (MAX 1GB)`. Panel Kanan menampilkan teks redup `ENCRYPTED_CHANNEL_OPEN // NO MESSAGES YET`. |
| **2. Loading State** | Sedang menghubungi *signaling server*, melakukan *handshake* ICE, atau sedang memotong/mengirim *file*. | Tombol menampilkan ikon `Loader2` (`animate-spin`) dengan teks `SYNCING_HANDSHAKE...`. Pada saat transfer *file*, *progress bar* hijau (`bg-emerald-500`) bergerak sesuai persentase *chunk* dan status kaki menampilkan kecepatan `KB/s` atau `MB/s`. |
| **3. Error State** | Token kamar salah (`ROOM_NOT_FOUND`), kamar penuh (`ROOM_FULL`), *file* > 1 GB (`MAX_CAPACITY_EXCEEDED`), atau *peer* keluar. | Banner peringatan tipis di atas panel terkait dengan latar `bg-red-950/30 border border-red-800 text-red-400` dan ikon `AlertTriangle` beserta kode error spesifik. |
| **4. Success State** | Koneksi P2P berhasil terhubung atau *file* mencapai `100%` transfer. | Badge status menyala hijau `CONNECTED // NODE_SYNCED`. Baris *file* yang selesai berubah menjadi ikon `CheckCircle2` hijau dengan label `COMPLETED // SAVED_TO_DISK`. |
| **5. Offline State** | Koneksi internet pengguna putus atau *server* Node.js (`ws://localhost:8080`) belum dinyalakan. | Indikator di Top System Bar berubah menjadi merah berkedip (`NET_STATUS: SIGNALING_OFFLINE` dengan ikon `WifiOff`). Seluruh tombol pembuatan/join kamar dikunci (`disabled`) dengan pesan `WAITING_FOR_SIGNALING_SERVER`. |

## 5. Responsive Behaviour (Adaptasi Layar Spesifik)
- **Desktop (`>= 1024px` / `lg`):**
  - Kontainer berada tepat di tengah layar (`min-h-screen flex items-center justify-center p-6`).
  - Workspace menggunakan 2 kolom berdampingan (`grid-cols-2 divide-x divide-zinc-800`).
  - Telemetry Footer menggunakan 4 kolom sejajar (`grid-cols-4`).
- **Tablet (`640px - 1023px` / `sm` ke `md`):**
  - Kontainer mengisi lebar layar dengan jarak tepi `p-4`.
  - Workspace tetap 2 kolom (`grid-cols-2`), namun *padding* dalam panel diperkecil dari `p-6` menjadi `p-4`.
  - Telemetry Footer dibagi menjadi 2x2 (`grid-cols-2 divide-y divide-x divide-zinc-800`).
- **Mobile (`< 640px` / Layar HP):**
  - Workspace berubah dari 2 kolom menyamping menjadi **1 kolom bertumpuk vertikal (`grid-cols-1 divide-y divide-zinc-800`)**. Panel Transmitter/File di atas, Panel Receiver/Chat di bawah.
  - Tinggi kotak *chat* dan antrean *file* dibatasi (`max-h-60`) agar pengguna tidak terjebak *scroll* ganda.
  - Telemetry Footer berubah menjadi 2 kolom rapat (`grid-cols-2`) dengan ukuran teks `11px`.

## 6. Trinitas Akses (Access Trinity — Mode A, Transmitter State `AWAITING_PEER`)
Saat Transmitter berhasil membuat kamar dan menunggu peer, tiga metode akses ditampilkan secara sejajar di bawah kotak `SESSION_TOKEN`:

| Metode | Elemen UI | Aksi Clipboard / Overlay |
| :--- | :--- | :--- |
| **1. Clickable PIN** | Kotak token `ZP-XXXX` (seluruh area klikable, `cursor-pointer`) | Salin teks murni `ZP-XXXX`. Feedback: `[ CLICK_TO_COPY_PIN ]` → `✓ PIN_COPIED` (1500ms). |
| **2. Copy Link** | Tombol `[ COPY LINK ]` memanjang (`flex-1`) | Salin URL `${origin}/?room=${token}`. Feedback: `✓ LINK_COPIED` (1500ms). |
| **3. QR Modal** | Tombol ikon `[ QR ]` di sebelah kanan `Copy Link` | Buka `QrModal` overlay: QR Code dari URL lengkap, scannable oleh kamera HP. |

### Alur Trinitas Akses & Penghapusan Tombol di Mode B:
1. Transmitter klik `INITIALIZE ROOM` → panel kiri menampilkan kotak PIN + baris tombol `[ COPY LINK ] [ QR ]`.
2. **Via PIN:** Transmitter salin `ZP-XXXX`, kirim ke Receiver via chat/teks. Receiver ketik manual di `INBOUND_NODE`.
3. **Via Link:** Transmitter salin URL penuh `?room=ZP-XXXX`, kirim ke Receiver. Receiver buka URL → One-Tap Deep-Link Handshake (FR-08).
4. **Via QR:** Transmitter klik `[QR]` → arahkan HP Receiver ke QR di layar → kamera scan → browser HP buka URL → One-Tap Deep-Link Handshake.
5. **Mode B Clean Strip (Tanpa Tombol Link/QR):** Begitu peer bergabung dan fase menjadi `CONNECTED`, modal QR otomatis ditutup (`isQrModalOpen = false`). Tombol `[ COPY LINK ]` dan `[ QR ]` DIHAPUS TOTAL dari Session Info Strip maupun seluruh antarmuka, karena koneksi Zer0Pass bersifat eksklusif 1-on-1 (maksimal 2 peer). Session Info Strip hanya menampilkan status Room, enkripsi TLS, peran, dan tombol Disconnect.

## 7. One-Tap Deep-Link Handshake (Anti In-App Preview Double-Join — FR-08)
**Problem Skenario Scanner iOS / Android:**
Saat scan QR di iOS Safari atau aplikasi kamera Android, link sering terbuka di jendela perantara (*in-app preview webview*) sebelum pengguna menekan tombol "Open in Safari" / "Buka di Browser Utama". Jika sistem melakukan auto-join 0-klik pada saat mount dan langsung membersihkan URL:
1. Jendela perantara langsung mengirim sinyal `JOIN_ROOM` ke server signaling, mencuri slot room sehingga laptop menganggap peer sudah terhubung.
2. Query `?room=ZP-XXXX` terhapus dari address bar.
3. Saat pengguna berpindah ke Safari asli, browser membuka URL tanpa parameter atau mendapati kamar telah penuh (`ROOM_FULL`).
4. Mesin WebKit Safari memblokir `history.pushState` (Sabuk Pengaman) dan `Screen Wake Lock API` karena halaman dimuat tanpa sentuhan fisik pengguna (*User Gesture*).

**Solusi Arsitektural (One-Tap Deep-Link Handshake):**
1. Saat aplikasi dibuka dengan parameter `?room=ZP-XXXX` atau `?join=ZP-XXXX`, sistem TIDAK menjalankan `JOIN_ROOM` dan TIDAK menghapus URL pada saat mount.
2. Nilai token otomatis diisikan (*pre-fill*) ke dalam state input Receiver (`joinInput`).
3. Banner taktis `LINK DETECTED — TAP BUTTON BELOW TO CONNECT` (atau `TAUTAN TERDETEKSI — KETUK TOMBOL DI BAWAH UNTUK MASUK`) ditampilkan di atas form Receiver, dan tombol `[ ESTABLISH LINK ]` diberi penanda visual aktif.
4. Ketika pengguna menekan tombol `[ ESTABLISH LINK ]` (1x ketukan fisik di dalam browser tujuan):
   a. Query parameter dibersihkan dari address bar via `window.history.replaceState`.
   b. Sinyal `JOIN_ROOM` dikirimkan ke server WebSocket signaling.
   c. Ketukan fisik ini bertindak sebagai *User Gesture* resmi yang mengizinkan WebKit Safari mengaktifkan `history.pushState` (Sabuk Pengaman) dan `Screen Wake Lock API`.

## 8. Sabuk Pengaman Anti-Refresh & Safari Pagehide Guard (FR-09)
**Skenario:** User tidak sengaja menekan F5, Ctrl+R, atau menutup tab saat sesi atau transfer file sedang berjalan.

**Kondisi Aktif Guard:**
```
Boolean(roomId) || phase === 'WAITING' || phase === 'HANDSHAKE' || phase === 'CONNECTED' || fileQueue.some(q => q.status === 'TRANSFERRING' || q.status === 'QUEUED')
```

**Lapisan Pengaman Ganda:**
1. **Desktop & Browser Umum (`beforeunload` + keydown):** Mencegah navigasi tak sengaja dan memunculkan konfirmasi modal `<ConfirmExitModal />` pada penekanan F5 / Ctrl+R / Cmd+R.
2. **WebKit Safari iOS (`pagehide` listener):** Safari pada iOS sering kali mengabaikan event `beforeunload` saat tab ditutup paksa atau disapu (*swiped away*). Sistem mendaftarkan listener `pagehide` yang secara sinkron menembakkan sinyal darurat `{ type: 'PEER_ABORT' }` via DataChannel dan `{ type: 'LEAVE_ROOM', roomId }` via WebSocket, menjamin perangkat lawan di laptop langsung keluar dari kamar detik itu juga.

## 9. Mekanisme Pemutusan Koneksi Sinkron & Dynamic Auto-Exit Room (FR-10)
**Tujuan:** Mencegah perangkat lawan (misalnya di ponsel atau browser terpisah) tertahan (*hanging*) di Mode B ketika pasangannya keluar, menutup tab, atau memutus sesi.

### Alur Eksekusi Pemutusan Dinamis:
1. **Pemicu Keluar Sisi Peer A (Inisiator):**
   - User menekan tombol `DISCONNECT` di Mode B atau tombol batal `X` di Mode A.
   - Modal taktis `<ConfirmExitModal />` muncul untuk konfirmasi pembatalan.
   - Saat dikonfirmasi:
     - **Langkah 1a (Jalur DataChannel):** Jika `dc.readyState === 'open'`, kirim sinyal instan `{ type: 'PEER_ABORT' }`.
     - **Langkah 1b (Jalur Signaling WS):** Jika `ws.readyState === WebSocket.OPEN` dan ada `roomId`, kirim `{ type: 'LEAVE_ROOM', roomId }`.
     - **Langkah 1c (Lokal Teardown):** Panggil `fullReset()`, tutup DataChannel & PeerConnection, kosongkan `roomId`, dan kembalikan fase ke `IDLE` (Mode A) secara dinamis.
2. **Penanganan Otomatis Sisi Peer B (Remote Partner):**
   - Mendeteksi pemutusan melalui salah satu dari 4 lapisan pengaman:
     1. Pesan DataChannel `{ type: 'PEER_ABORT' }`.
     2. Pesan Signaling WebSocket `{ type: 'PEER_DISCONNECTED' }`.
     3. Event WebRTC `dataChannel.onclose` / `dataChannel.onerror`.
     4. Event WebRTC `pc.onconnectionstatechange` berubah menjadi `'disconnected' | 'failed' | 'closed'`.
   - **Aksi Pemulihan Sisi Peer B:**
     - Langsung panggil `fullReset()`: tutup RTCPeerConnection & RTCDataChannel, tutup modal QR jika terbuka, reset antrean file & chat, dan set fase kembali ke Mode A (`IDLE`).
     - **TANPA REFRESH HALAMAN:** Antarmuka langsung kembali ke layar pemilihan Transmitter / Receiver.
     - **Notifikasi Terlokalisasi:** Tampilkan banner error taktis yang jelas: *"Perangkat lawan telah memutus jalur data."* (ID) atau *"Remote peer disconnected."* (EN).
     - **Kesiapan Jaringan:** Socket WebSocket signaling tetap aktif dan langsung siap membuat atau bergabung ke kamar baru.

## 10. Terminal Localization Toggle & LocalStorage Flow (FR-11)
**Tujuan:** Memberikan pengalaman antarmuka dwibahasa (Inggris & Indonesia) secara 100% konsisten dengan persistensi preferensi antar-sesi.

### Alur Kerja:
1. **Inisialisasi Awal:**
   - Aplikasi membaca preferensi dari browser: `localStorage.getItem('zp_lang')`.
   - Jika bernilai `'ID'`, aplikasi memuat kamus bahasa Indonesia (`ID`). Jika kosong atau selain itu, gunakan bahasa Inggris (`EN`).
2. **Interaksi Pengguna:**
   - Pengguna mengeklik toggle `[ EN | ID ]` di Header atas.
   - Fungsi `toggleLang(nextLang)` memperbarui state `lang` dan menyimpan ke `localStorage.setItem('zp_lang', nextLang)`.
3. **Penyebaran Reaktif:**
   - Objek `t = dictionary[lang]` disebarkan ke seluruh seksi Mode A, Mode B, `PayloadMetricsBar`, `FileQueueRow`, `ChatTerminalBox`, `QrModal`, `<ConfirmExitModal />`, dan `Telemetry Footer`.
   - Pesan error aktif yang disimpan sebagai `ErrorDescriptor` (`{ key: ErrorKey; param?: string }`) secara reaktif diterjemahkan ulang ke bahasa yang baru dipilih tanpa perlu memuat ulang halaman atau memicu ulang alur koneksi.

## 11. Mobile Experience & Resilience Systems (FR-12, FR-13, FR-14)
**Tujuan:** Mengamankan sesi aktif dan integritas transfer file pada perangkat mobile (iOS / Android) dari gangguan navigasi bawaan browser dan manajemen daya sistem operasi.

### A. Mobile Navigation Guard (`popstate` + `<ConfirmExitModal />` — FR-12)
- **Problem:** Di perangkat mobile, browser sering mengabaikan event `beforeunload` saat pengguna menekan tombol Back fisik perangkat Android atau melakukan gestur *swipe-back* di iOS Safari. Selain itu, fungsi native `window.confirm()` tidak dapat diandalkan dan sering diblokir oleh WebKit Safari.
- **Solusi Arsitektural:**
  1. Saat `isSessionActive` bernilai `true`, sistem menyuntikkan history entry artifisial via `window.history.pushState({ zer0passGuard: true }, '', window.location.href)`.
  2. Saat event `popstate` terpicu (pengguna menekan Back atau swipe-back):
     a. DILARANG menggunakan `window.confirm()`.
     b. Sistem segera mendorong kembali `window.history.pushState({ zer0passGuard: true }, '', window.location.href)` untuk menahan halaman.
     c. Membuka modal konfirmasi taktis in-app `<ConfirmExitModal />`.
  3. **Jika Batal:** Pengguna mengeklik `[ RESUME SESSION ]`, modal tertutup, dan sesi WebRTC berlanjut tanpa gangguan.
  4. **Jika Setuju Keluar:** Pengguna mengeklik `[ DISCONNECT & EXIT ]`, `handleDisconnect()` dipanggil untuk mengirim `PEER_ABORT` dan `LEAVE_ROOM` ke peer lawan, serta mereset antarmuka ke Mode A secara bersih.

### B. Anti Pull-to-Refresh (`overscroll-behavior: none` — FR-13)
- **Problem:** Gestur usap ke bawah saat memeriksa antrean file atau membaca riwayat chat dapat memicu *pull-to-refresh* browser mobile, yang menyebabkan pemuatan ulang halaman dan pemutusan koneksi WebRTC.
- **Solusi:** Menerapkan `overscroll-behavior: none;` pada selektor `html, body` di `src/index.css`. Meniadakan reload gestur tanpa mengorbankan fungsionalitas scroll internal pada antrean file dan terminal pesan.

### C. Universal Dual-Engine Screen Keep-Awake Guard (FR-14)
- **Problem:** Layar HP yang mati atau terkunci secara otomatis selama transfer file berukuran ratusan megabyte memicu OS mobile menangguhkan thread JavaScript browser (*throttling/deep sleep*), yang berakibat pada kegagalan transmisi DataChannel WebRTC. Selain itu, `navigator.wakeLock` strictly dibatasi hanya pada HTTPS (`window.isSecureContext === true`), sehingga pada pengujian IP LAN lokal (`http://192.168.x.x`), Wake Lock API bawaan ditolak.
- **Solusi Arsitektural Dual-Engine:**
  1. **Engine 1 (W3C Screen Wake Lock API):** Saat `isSessionActive` bernilai `true`, aplikasi meminta kunci layar via `navigator.wakeLock.request('screen')` (jika didukung dan dalam konteks aman).
  2. **Engine 2 (HTML5 Silent Video Keep-Awake Engine):** Sebagai fallback universal (berjalan 100% di semua browser mobile, iOS Safari, Android Chrome, Samsung Internet, baik HTTPS maupun HTTP LAN lokal), sistem memutar elemen video tak terlihat berputar terus menerus (*muted, playsinline, loop*) dari data URI MP4 mini di memori. OS mobile mengenali pemutaran media ini sebagai status aktif dan menolak mengunci/mematikan layar.
  3. **Auto-Reacquire & Event Recovery:** Listener `visibilitychange` dan gestur sentuhan pengguna (`touchstart`, `click`) secara otomatis mengaktifkan kembali kedua engine jika pengguna sempat beralih aplikasi atau jika OS sempat menjeda media.
  4. **Clean Teardown:** Begitu sesi diputus (`isSessionActive === false`), Wake Lock dilepaskan dan elemen video dihentikan serta dibersihkan dari RAM secara tuntas.

## 12. Tactical Daylight / E-Ink HUD Mode & Theme Switcher (FR-15)
**Tujuan:** Memberikan kenyamanan visual maksimal di lingkungan pencahayaan terang atau luar ruangan (outdoor / daylight) dengan estetika instrumen hardware E-Ink monokromatik kontras tinggi, sambil tetap mempertahankan identitas Cyberpunk Dark Mode sebagai default.

### Alur Kerja & Interaksi:
1. **Inisialisasi Tema:**
   - Saat aplikasi dimuat, state `theme` diinisialisasi dari `localStorage.getItem('zp_theme')`. Jika bernilai `'light'`, aplikasi menggunakan mode Daylight; selain itu, default `'dark'`.
   - `useEffect` menyinkronkan status ke root DOM: menambahkan class `'dark'` pada `<html class="dark">` jika mode gelap, atau menghapusnya jika mode terang.
2. **Interaksi Toggle di Header:**
   - Tombol toggle taktis `[ LIGHT | DARK ]` (atau `[ TERANG | GELAP ]` mengikuti kamus aktif) terletak di pojok kanan atas Header bar, berdampingan dengan toggle bahasa `[ EN | ID ]`.
   - Mengklik label tema yang diinginkan langsung memperbarui state, menyinkronkan class DOM, dan memperbarui `localStorage ('zp_theme')` secara instan dalam 1 frame render (<16ms) tanpa me-refresh halaman atau mereset WebRTC DataChannel.
3. **Penyebaran Gaya Komponen (Dual-Theme Classes):**
   - **Kanvas Utama:** `bg-zinc-100 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-300`
   - **Panel & Card:** `bg-white border-zinc-300 dark:bg-zinc-950 dark:border-zinc-700/90`
   - **Status & Progress:** `text-emerald-700 dark:text-emerald-400`, `bg-emerald-600 dark:bg-emerald-500`
   - **Input & Terminal:** `bg-white dark:bg-zinc-900/80`, `border-zinc-300 dark:border-zinc-700`, `placeholder:text-zinc-400 dark:placeholder:text-zinc-600`
   - **Modal QR & Exit Guard:** Beradaptasi dengan latar putih tegas dan retikulum sudut militer berdaya kontras tinggi di Light Mode, serta latar hitam pekat bercahaya neon di Dark Mode.

## 13. Universal Mobile-First Viewport Matrix & Anti-Clipping Standards (FR-16)
**Tujuan:** Menjamin keandalan operasional dan kenyamanan taktil antarmuka pada seluruh ukuran perangkat mobile dari 320px hingga desktop tanpa clipping, overflow horizontal, atau pemotongan konten.

### A. Breakpoint Viewport Matrix
| Device Class | Viewport Range | Layout Workspace | Header Structure | Telemetry Footer |
| :--- | :--- | :--- | :--- | :--- |
| **Compact Mobile (Galaxy Fold, SE)** | 320px – 374px | 1 Kolom Bertumpuk (`grid-cols-1`) | 2 Baris Fleksibel (`flex-wrap gap-2`) | 2 Kolom Rapat (`grid-cols-2`) |
| **Standard Mobile (iOS / Android)** | 375px – 639px | 1 Kolom Bertumpuk (`grid-cols-1`) | 2 Baris Seimbang (`flex-wrap gap-2.5`) | 2 Kolom Rapat (`grid-cols-2`) |
| **Tablet (iPad Mini, Android Tab)** | 640px – 1023px | 1 Kolom Bertumpuk / Semi-dual | 1 Baris Melebar (`justify-between`) | 2 Kolom Melebar (`grid-cols-2 sm:grid-cols-4`) |
| **Desktop / Laptop** | >= 1024px | 2 Kolom Sejajar (`lg:grid-cols-2` / `12-col`) | 1 Baris Presisi (`justify-between`) | 4 Kolom Penuh (`lg:grid-cols-4`) |

### B. Spesifikasi Ergonomi Komponen Mobile
1. **Header System Bar:**
   - Diatur dengan `flex-wrap items-center justify-between gap-y-2 gap-x-2 px-3 py-2.5 sm:px-5 sm:py-3.5`.
   - Brand dan versi memiliki proteksi `truncate` dan `shrink`.
   - Grup kontrol kanan (`[ LIGHT | DARK ]`, `[ EN | ID ]`, dan indikator status) tidak saling bertabrakan atau terpotong pada lebar 320px.
2. **Mode A (Transmitter, Receiver, & Waiting Room):**
   - Kartu disusun bertumpuk `grid-cols-1 lg:grid-cols-2` dengan padding adaptif `p-4 sm:p-6 lg:p-7`.
   - Kotak PIN `ZP-XXXX` menggunakan format vertikal terpusat `flex flex-col items-center justify-center text-center p-3.5 sm:p-4 rounded-sm` dengan font `text-2xl sm:text-3xl font-black font-mono tracking-wider select-all whitespace-nowrap` (bebas dari `break-all` dan bebas dari font raksasa `lg:text-4xl`), label `SESSION_TOKEN` di atas, dan petunjuk salin `[ CLICK_TO_COPY_PIN ]` / `[ KLIK_UNTUK_SALIN_PIN ]` atau feedback `✓ PIN_COPIED` di bawah PIN secara lapang tanpa berdesakan di layar ponsel.
   - Tombol Trinitas Akses (`Copy Link` dan `Show QR`) disusun dalam `grid grid-cols-1 sm:grid-cols-2 gap-2` dengan tinggi area sentuh minimal `min-h-[42px]`.
3. **Mode B (Data Pipeline, Chat, & Session Strip):**
   - Kolom transfer dan chat menggunakan pembagian grid `grid-cols-1 lg:grid-cols-12` dengan `min-w-0` pada kedua kolom.
   - `PayloadMetricsBar` disusun menjadi matriks 2x2 pada mobile (`grid grid-cols-2 sm:grid-cols-4 gap-2`) agar seluruh metrik (Outbound, Inbound, Volume Sesi, dan Progress %) terbaca jelas tanpa meluber ke samping.
   - Antrean file memiliki batas tinggi adaptif `min-h-[90px] max-h-[260px] sm:max-h-[320px] overflow-y-auto min-w-0`.
   - Session info strip pada mobile disusun vertikal terstruktur (`flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 p-3`) dengan indikator Room ID aktif, status TLS 1.3 Direct, role badge (`TRANSMITTER` / `RECEIVER`), dan tombol taktis pemutus jalur `[ DISCONNECT / PUTUSKAN JALUR ]` tanpa tombol undangan tautan atau QR (mematuhi batasan mutlak kapasitas 1-on-1).
4. **Anti Auto-Zoom, Native Mobile Touch Scroll, & Mobile Safety Belt:**
   - Arsitektur scroll global `html` (`overflow-x: hidden; overflow-x: clip; overscroll-behavior-y: contain;`) dan `body` (bebas dari `overflow`, `touch-action`, maupun `overscroll-behavior`) mengalirkan gesture sentuh langsung ke window scroller hardware bawaan perangkat, meniadakan scroll-freeze di seluruh perangkat mobile (iOS Safari & Chrome Android) sekaligus menonaktifkan gestur pull-to-refresh secara efektif.
   - Sabuk Pengaman Mobile diperkuat: `beforeunload` dengan `e.returnValue = ''` standar W3C, penjaga riwayat `popstate` (`window.history.pushState`) yang mencegat tombol Back fisik dan gestur swipe-back dengan modal konfirmasi taktis `ConfirmExitModal`, serta Screen Wake Lock API yang mencegah layar ponsel redup/mati selama sesi aktif.
   - Semua elemen input teks (`TokenInput`, chat input) menggunakan `text-base sm:text-sm` (minimal 16px pada mobile) untuk mematikan bug auto-zoom iOS Safari saat virtual keyboard muncul.
   - Gelembung pesan chat menggunakan `break-words [overflow-wrap:anywhere]` untuk memecah string panjang atau URL acak tanpa mendorong lebar kontainer.
   - Modal (`QrModal`, `ConfirmExitModal`) dikunci dengan `max-w-[92vw] sm:max-w-md max-h-[90dvh] overflow-y-auto p-4 sm:p-6` sehingga modal dapat di-scroll secara aman jika tinggi layar ponsel terbatas.

## 14. Gelombang 1 UI/UX Architecture: Secret Beam, Streaming CRC32, & Quarantine Matrix

Pada Zer0Pass v2.0 (Gelombang 1), antarmuka diperkuat dengan tiga interaksi taktis baru:

### A. Secret Beam & Instant Clipboard UI Workflow
1. **Mode Switcher:** Di samping terminal input chat, terdapat toggle taktis `[ MODE: STANDARD ]` / `[ MODE: SECRET BEAM ]` serta tombol cepat `[ BEAM CLIPBOARD ]`.
2. **Masked Memory Entry:** Saat mode Secret Beam aktif, kolom input disamarkan (`type="password"`) dengan placeholder `TYPE SECRET PAYLOAD — MASKED IN MEMORY` dan aksen amber taktis.
3. **Beam Clipboard (0-Paste Leak):** Mengetuk `[ BEAM CLIPBOARD ]` membaca clipboard dan langsung mengirimkannya ke peer tanpa pernah menampilkan teks di input box.
4. **Card Sensor & Hold-to-Peek:** Pesan rahasia ditampilkan sebagai deretan sensor `••••••••••••••••••••` dengan badge `[ SECRET BEAM // RAM-ONLY ]`. Menekan tombol `[ HOLD TO PEEK ]` menampilkan string teks secara deklaratif hanya selama tombol ditahan.
5. **Copy & Shred (1-Tap Physical Gesture):** Penerima dapat menekan `[ COPY & SHRED ]` untuk menyalin rahasia ke clipboard dan secara sinkron melenyapkan payload string dari RAM di kedua perangkat (`[ SECRET SHREDDED FROM RAM // DATA DESTROYED ]`).

### B. Streaming Auto-Hash (CRC32) & Quarantine UI Matrix
1. **Verified Integrity Badge:** File yang lolos pemeriksaan hash 100% dan bukan berkas berbahaya langsung diunduh dan ditandai badge hijau `CRC32 #XXXXXXXX // 100% RAW`.
2. **Executable Quarantine Guard:** Jika berkas biner berekstensi risiko tinggi (`.exe`, `.bat`, `.cmd`, `.msi`, `.sh`, dll.), auto-download ditahan seketika. Kartu antrean memunculkan panel amber dengan pilihan:
   - `[ ALLOW SAVE ]`: Memicu unduhan manual atas izin eksplisit pengguna.
   - `[ DISCARD ]`: Menghapus blob dari memori RAM seketika.
3. **Integrity Mismatch Quarantine Guard:** Jika computed hash berbeda dengan expected hash, auto-download diblokir dan kartu antrean menampilkan selisih hash beserta kontrol:
   - `[ FORCE SAVE ]`: Memaksakan unduhan file yang terindikasi mutasi/cacat untuk kebutuhan recovery/forensik.
   - `[ DISCARD ]`: Membuang file yang korup dari RAM.

### C. Rate Limit Notification
Jika peer mencoba brute-force token kamar >8 kali dalam 60 detik, server mengirim status `RATE_LIMITED`. Antarmuka menangkap status ini dan memunculkan banner peringatan reaktif dwibahasa:
`RATE_LIMITED // Too many failed attempts. Access throttled for 60 seconds.`

## 15. Gelombang 2 UI/UX Architecture: RAW Folder Bundle & Zero-Touch Auto-Resume Suite

Pada Zer0Pass v2.0 (Gelombang 2), sistem antarmuka dan mesin transfer diperluas untuk mendukung folder utuh tanpa kompresi dan ketahanan jaringan ekstrem:

### A. Zero-Compression RAW Folder Bundle Workflow
1. **Direct Drag-and-Drop Folder:**
   - Pengguna dapat melepaskan berkas tunggal, banyak berkas, atau satu/beberapa folder utuh sekaligus ke area Dropzone.
   - Deteksi otomatis dilakukan melalui `webkitGetAsEntry()`. Jika terdeteksi direktori, sistem mengaktifkan pembacaan batch rekursif tanpa batas (`readAllEntriesFromReader`).
2. **Dual Tactical Selection Buttons:**
   - Di dalam Dropzone, disediakan 2 tombol taktis:
     - `[ + FILES / + PILIH BERKAS ]`: Memicu pemilih berkas biasa multi-file.
     - `[ + FOLDER / + PILIH FOLDER ]`: Membuka pemilih direktori browser (`webkitdirectory`).
3. **Bundling Telemetry Banner & High-Speed Batch CRC-32:**
   - Saat perakitan folder berlangsung di sisi klien, muncul banner animasi pulsatif bernuansa cyan: `BUNDLING RAW FOLDER ({count} files)...`.
   - Proses ini murni zero-compression (STORE mode) dan zero heap copying via referensi Blob langsung.
   - Perhitungan CRC-32 berkas dioptimasi secara drastis menggunakan pemrosesan paralel (`Promise.all` dalam batch 8 file) serta pembacaan native `arrayBuffer()` untuk berkas <= 16MB (dan 4MB chunked stream untuk berkas besar). Waktu pembungkusan folder ratusan berkas terpangkas dari 30+ detik menjadi di bawah 1 detik (<1000ms).
4. **Tactical Queue Badge:**
   - Berkas folder yang masuk antrean ditandai dengan badge cyan khas: `[ RAW FOLDER // X FILES // 0% COMPRESSION ]`.

### B. Zero-Touch Auto-Reconnect & Auto-Resume Workflow (100% Autonomous)
1. **Network Interrupted State (Grace Period Handshake):**
   - Ketika koneksi fisik Wi-Fi atau data seluler terputus tiba-tiba, pengguna TIDAK ditendang keluar dari Mode B dan antrean berkas tidak di-reset.
   - Status transmisi berubah menjadi `INTERRUPTED` dengan teks:
     `TERJEDA (SINYAL PUTUS) — MENUNGGU AUTO-RESUME @ XX%`.
   - Banner amber pulsatif muncul di atas dropzone: `SIGNAL LOST // AWAITING AUTO-RESUME` berdampingan dengan `RECONNECTING MESH...`.
2. **Instant Rejoin & Renegotiation:**
   - Klien mendengarkan event native `window.ononline` untuk memicu koneksi ulang instan (<50ms) saat Wi-Fi kembali terhubung, didukung fallback polling interval 2.5 detik.
   - Server menahan kamar dalam masa tenggang 90 detik dan melakukan eviksi cerdas (*stale socket cleanup by peer role*) untuk mengeliminasi false-positive `ROOM_FULL`.
   - Event `PEER_REJOINED` memicu pembuatan ulang WebRTC Offer/Answer secara otomatis di latar belakang.
3. **Byte-Accurate Stream Auto-Resume:**
   - Begitu DataChannel kembali berstatus `OPEN`, pengirim langsung memancarkan `FILE_META`.
   - Penerima memverifikasi byte parsial yang telah tersimpan di RAM dan membalas dengan `FILE_OFFSET_ACK { offsetBytes }`.
   - Pengirim memotong berkas dari byte `offsetBytes`, menyamakan state CRC-32 awal, dan melanjutkan pengiriman potongan 64KB dari titik terakhir tersebut hingga 100% tanpa meminta input apa pun dari pengguna.
   - Kartu antrean menampilkan badge hijau zamrud: `[ AUTO-RESUMED @ XX% ]`.
4. **100% Zero-Touch Automation (No Manual Buttons):**
   - Seluruh tombol manual `[ PAUSE ]` dan `[ RESUME ]` ditiadakan demi menjaga alur transmisi tetap deterministik, bebas interupsi manual, dan sepenuhnya otomatis.
   - Deadlock-Free Backpressure Engine: Timeout pengaman 300ms mencegah DataChannel macet selamanya jika sinyal terputus saat `bufferedAmount` tinggi.
   - Transfer Epoch Guard: Pergantian epoch transmisi (`transferEpochRef`) membatalkan loop chunk lama yang terjebak dan memulai stream baru dengan offset akurat begitu kanal pulih.

## 16. Turbo Overhaul v2.0: Multiplexed Concurrent Streaming, 2MB Macro-Buffer & Instant Auto-Recovery

### A. Multiplexed Binary Framing Protocol
- Paket biner di atas DataChannel dibungkus dengan header ringan:
  `[1 Byte: idLen (N)] + [N Bytes: ASCII transferId] + [Payload Biner 60 KB]`
- Dengan payload per chunk sebesar `60 * 1024` (60 KB) dan `transferId` sepanjang ~22 byte, total ukuran paket berada di angka ~61.4 KB, jauh di bawah batas SCTP 64 KB (65536 bytes) pada WebKit iOS Safari dan Android Chrome.
- Penerima membaca byte pertama, mengekstrak `transferId`, dan menyalurkan payload langsung ke `receiverStreamsRef` masing-masing stream secara konkuren dan terisolasi.

### B. Concurrent Multi-Stream Transfer Scheduler (No Queue Blocking)
- Sistem mendukung hingga **3 transfer aktif sekaligus (`MAX_CONCURRENT_STREAMS = 3`)** secara simultan di atas satu `RTCDataChannel`.
- Saat pengguna sedang mengirim folder besar (Stream #1) dan menambahkan berkas/foto baru (Stream #2), berkas baru tersebut **seketika berubah menjadi status `TRANSFERRING`** dan ditransmisikan bersamaan tanpa mengantre di status `QUEUED`.
- Ketika salah satu stream selesai (`FILE_END`), scheduler segera mengambil berkas berikutnya dari antrean secara otomatis.

### C. 2MB Macro-Buffer & 4MB Aggressive WebRTC Backpressure
- **2MB Macro-Read:** Membaca berkas per blok 2 MB (`READ_WINDOW_SIZE = 2 * 1024 * 1024`) dengan 1 kali pemanggilan `await file.slice().arrayBuffer()`, lalu memotong secara sinkron menggunakan `subarray()` per 60 KB. Menghilangkan ribuan Promise overhead dan memangkas waktu transfer 50+ foto secara dramatis.
- **4MB High-Water Mark / 1MB Low-Water Mark:**
  - `bufferedAmountLowThreshold = 1024 * 1024` (1 MB).
  - WebRTC DataChannel memompa potongan biner tanpa `setTimeout` selama `dc.bufferedAmount < 4 * 1024 * 1024`.
  - Hanya menunggu event `bufferedamountlow` jika buffer melampaui 4 MB, memaksimalkan utilisasi bandwidth fisik.

### D. UI Telemetry Throttling (120ms Render Cap — Anti CPU Freeze)
- Progres transmisi (`sentBytes`, `progress`, `status`) dicatat dalam memori (`fileProgressRef`) dan disinkronkan ke React state (`setFileQueue`) maksimal setiap **120ms**.
- Pengecualian instan diaplikasikan saat berkas selesai 100% atau berubah status kritis, menjaga kelancaran 60 FPS antarmuka pengguna tanpa pembekuan CPU.

### E. Instant Network Recovery Sensor (<3s Application Ping & 0ms Reconnect)
- **Instant Sensor:** Event listener `window.addEventListener('online')` dan `document.addEventListener('visibilitychange')` memicu rekoneksi WebSocket seketika (delay 0 milidetik).
- **3-Second Application Ping:** Klien memancarkan `{ type: 'PING' }` setiap 3 detik ke server saat berada di Mode B. Server membalas dengan `{ type: 'PONG' }`. Putusnya jaringan terdeteksi dalam waktu < 3 detik tanpa menunggu timeout TCP lambat browser.
- **Rolling CRC32 Checkpoints:** Checkpoint `{ offsetBytes: crcState }` dicatat pada setiap kelipatan chunk. Pada saat pelanjutan (`FILE_OFFSET_ACK`), pengirim langsung mengambil `crcState` dari checkpoint dalam waktu < 1ms tanpa perlu membaca ulang berkas dari byte 0.

## 17. Gelombang 3 UI/UX Architecture: Burn-After-Read Vault, Forensic Watermark & RAW 4K Screen-Cast

### A. Burn-After-Read Vault & Dynamic Forensic Watermark Flow
1. **Dropzone Mode Switch & TTL Selector:**
   - Di dalam dropzone, pengguna dapat beralih antara `[ MODE: NORMAL (SIMPAN DISK) ]` dan `[ MODE: BURN VAULT (RAM-ONLY) ]`.
   - Saat mode Burn Vault aktif, pemilih masa aktif (*TTL Selector*) muncul: `15s`, `30s`, `60s`, `180s`.
2. **Kartu Antrean & Penolakan Auto-Download:**
   - Berkas Burn Vault yang selesai ditransfer ditandai dengan badge oranye/merah taktis: `[ BURN-AFTER-READ VAULT // RAM-ONLY // TTL: XXs ]`.
   - Sistem menolak pemanggilan `triggerDownload`, menyimpan Blob murni di memori RAM, dan menyediakan tombol mencolok:
     - `[ BUKA BRANKAS & MULAI TIMER / OPEN BURN VAULT ]`
     - `[ BAKAR SEKARANG / INCINERATE ]`
3. **Penampil Layar Penuh Anti-Bocor (`BurnVaultModal`):**
   - **Hitung Mundur Mematikan:** Membuka brankas memulai timer visual dan progress bar yang menyusut ke 0.
   - **Multi-Format In-Memory Renderer:** Menampilkan Gambar (klik kanan mati, drag dinonaktifkan), Teks/Kode/Env (terminal `pre/code` dengan sintaks bersih), atau PDF/Media dengan kontrol unduh disembunyikan.
   - **Dynamic Forensic Watermark:** Pola teks diagonal berulang memancarkan Room ID, viewer device fingerprint, dan live UTC clock untuk mencegah rekaman kamera fisik.
   - **Anti-Screenshot / Focus Shield:** Begitu jendela kehilangan fokus (`blur`, `visibilitychange`) atau pengguna menekan kombinasi tangkapan layar (`PrintScreen`, `Ctrl+P`, dll.), layar seketika ditutup perisai `[ ANTI-CAPTURE SHIELD ACTIVE ]`.
   - **Incineration Permanen:** Saat timer habis atau tombol `[ INCINERATE NOW ]` ditekan, blob dan URL objek dimusnahkan seketika dari RAM (`URL.revokeObjectURL`), kartu di kedua perangkat berganti menjadi `[ INCINERATED // ZERO BYTES REMAINING IN RAM ]`.

### B. RAW 4K Screen-Cast (Unthrottled P2P Display Streaming)
1. **Pemicu Siaran Taktis:**
   - Tombol `[ RAW SCREEN-CAST (4K/60FPS) ]` di bar navigasi Mode B.
   - Deteksi peramban pintar: desktop/laptop memicu `navigator.mediaDevices.getDisplayMedia`, sedangkan mobile menampilkan notifikasi edukatif bahwa ponsel bertindak sebagai *4K Viewer*.
2. **Panggung Layar Interaktif (`ScreenCastStage`):**
   - Mengudara seketika di bagian atas Mode B begitu media track diterima.
   - Kontrol panggung: `[ FULLSCREEN ]`, saklar `[ FIT LAYAR vs 1:1 PIXEL ASLI ]`, dan tombol penghenti siaran `[ STOP CAST ]`.

### C. Hotfix Responsivitas Chat Mobile
1. **Pemisahan Bar Kontrol Mode:** Kontrol `STANDARD`, `SECRET BEAM`, dan `BEAM CLIPBOARD` diletakkan di bar tersendiri di atas baris input agar tidak berdesakan di layar HP 360px.
2. **Input Ramah Sentuh:** Menggunakan font minimal 16px (`text-base sm:text-xs`) untuk mematikan auto-zoom paksa iOS/Android, serta tombol `[ SEND ]` berkemampuan `touch-manipulation` dengan tinggi sentuh minimal 42px.
3. **Dual Smooth Scrolling:** Menjamin pesan baru langsung terlihat di viewport pesan secara otomatis.




