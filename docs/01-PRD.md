# 01 - PRODUCT REQUIREMENTS DOCUMENT (PRD)
**Project:** Zer0Pass (v1.0.0 - MVP)  
**Role:** Senior PM  
**Architecture:** WebRTC P2P DataChannel + Custom Node.js WebSocket Signaling  

---

## 1. Problem Statement
Pengguna membutuhkan cara untuk memindahkan banyak file (multi-file) dan pesan teks secara instan antar perangkat tanpa perantara penyimpanan cloud pihak ketiga. Solusi yang ada saat ini mengharuskan login, menyimpan jejak data di server, memiliki batas kuota harian yang sempit, atau gagal menjaga privasi. Zer0Pass menyelesaikan ini dengan jalur pipa langsung (direct pipe) antar-browser yang bersifat ephemeral (sekali pakai dan langsung musnah).

## 2. Target User & Persona Detail
Profil Sasaran: Pengguna global (teknis maupun umum) yang memprioritaskan kecepatan, kemudahan akses tanpa akun, dan privasi penuh.

- **Persona 1 — "Raka" (DevOps / Software Engineer, 27 tahun):**
  - *Kebutuhan:* Sering memindahkan file `.env`, SSH keys, log produksi, dan build binary antar laptop kerja dan PC pribadi.
  - *Frustrasi:* Pantang mengunggah file kredensial ke Google Drive, Telegram, atau WhatsApp karena alasan keamanan dan kepatuhan privasi.
  - *Ekspektasi:* Antarmuka bergaya terminal/instrumen teknis yang transparan soal enkripsi dan status koneksi.
- **Persona 2 — "Nadia" (Desainer Grafis / Pengguna Umum, 23 tahun):**
  - *Kebutuhan:* Mengirim belasan aset desain mentah (300 MB - 800 MB) dan catatan revisi singkat ke komputer klien di ruangan yang sama atau jarak jauh.
  - *Frustrasi:* Malas login email di komputer orang lain atau menunggu proses upload-download dua kali di cloud storage.
  - *Ekspektasi:* Tinggal buka web, masukin kode 4 digit (`ZP-XXXX`), drag-and-drop banyak file, dan langsung terkirim.

## 3. Goals & Non-Goals
**Goals (Fokus Utama v1.0.0):**
- Membangun koneksi P2P murni antar-browser menggunakan WebRTC `RTCDataChannel`.
- Membangun custom signaling server ringan berbasis Node.js (`ws`) yang hanya menjembatani pertukaran SDP & ICE Candidate tanpa menyimpan log.
- Mendukung pengiriman banyak file sekaligus (*Multi-File Queue*) beserta *real-time progress bar* per file.
- Menyediakan fitur *Ephemeral Real-Time Text Chat* di dalam sesi kamar yang aktif.
- Mempertahankan identitas visual **Tactical Industrial Minimalist**.

**Non-Goals (Di Luar Skop v1.0.0):**
- Tidak ada sistem autentikasi pengguna (No Login / Register).
- Tidak ada database atau penyimpanan file di server (Zero-Cloud Storage).
- Tidak mendukung grup mesh lebih dari 2 perangkat (murni 1-on-1 Peer Connection untuk MVP).
- Tidak menangani file tunggal di atas **1 GB** (fitur *unlimited streaming* via File System Access API ditangguhkan ke v2.0).

## 4. User Journey & Core Scenarios
1. **Inisialisasi (Transmitter/Sender):** Pengguna A membuka Zer0Pass -> Klik `INITIALIZE ROOM` -> Sistem terhubung ke Signaling Server dan menghasilkan token kamar unik (`ZP-XXXX`).
2. **Sinkronisasi (Receiver):** Pengguna B membuka Zer0Pass -> Memasukkan token `ZP-XXXX` pada kolom `INBOUND_NODE` -> Klik `ESTABLISH LINK`.
3. **Handshake P2P:** Signaling server mempertemukan Peer A dan Peer B (pertukaran SDP Offer/Answer & ICE Candidates) -> Tunnel WebRTC terbuka -> Status berubah menjadi `CONNECTED // NODE_SYNCED`.
4. **Transmisi Multi-File & Chat:** Kedua pihak dapat saling mengirim pesan teks instan dan menambahkan beberapa file ke antrean. File dikirim berurutan dalam potongan kecil (*chunks*) hingga terunduh otomatis di browser penerima.
5. **Terminasi (Self-Destruct):** Salah satu pengguna menutup tab atau menekan tombol putus koneksi -> Kunci sesi dan riwayat chat langsung terhapus dari memori RAM.

## 5. MVP Scope Matrix (Must-Have vs Nice-to-Have)
- **Must-Have (Wajib Ada di v1.0.0):**
  - Custom WebSocket Signaling Server (Node.js).
  - Pembuatan dan validasi Room Token (`ZP-XXXX`).
  - WebRTC DataChannel dengan mekanisme *chunking* (64 KB per chunk) & kontrol *backpressure* memori.
  - Antrean pengiriman multi-file (*Multi-file upload & download queue*).
  - Real-time text chat di dalam sesi aktif.
  - Hard-limit validasi ukuran file maksimal **1 GB per file**.
  - **Trinitas Akses (Mode A Only):** Clickable PIN (`COPY_PIN`), Full URL Deep Link (`COPY_LINK`), dan QR Code Modal (`SHOW_QR`). Tombol tautan dan QR dihapus total saat sudah berada di Mode B (`CONNECTED`).
  - **One-Tap Deep-Link Handshake via `?room=` / `?join=` URL Query Parameter** — deteksi tautan QR tanpa mencuri slot di jendela perantara in-app preview iPhone/Android.
  - **Sabuk Pengaman Lintas Browser Anti-Refresh (`beforeunload` & `pagehide`)** — peringatan dialog sistem dan sinyal darurat penutupan tab WebKit Safari.
  - **Mobile & Cross-Browser Navigation Guard (`popstate` + `<ConfirmExitModal />`) & Anti Pull-to-Refresh** — pencegahan back button, swipe-back, dan pull-to-refresh dengan modal taktis tanpa `window.confirm()`.
  - **Screen Wake Lock API** — menjaga layar perangkat tetap aktif selama sesi atau transfer file berlangsung, terbuka via gesture ketukan.
  - **Tactical Daylight / E-Ink Mode & Visual HUD Toggle** — mode terang kontras tinggi dengan toggle `[ LIGHT | DARK ]` dan persistensi `zp_theme`.
- **Nice-to-Have (Ditunda ke v2.0):**
  - *Direct-to-disk streaming* (File System Access API) untuk file > 1 GB.
  - Riwayat kecepatan grafik transfer (MB/s chart).

## 6. Functional Requirements (Spesifikasi Detail Fitur)
- **FR-01 (Room & Signaling):** Token kamar berformat `ZP-` diikuti 4 angka acak. Satu kamar maksimal berisi 2 peer. Jika peer ke-3 mencoba masuk, tolak dengan status `ROOM_FULL`.
- **FR-02 (WebRTC DataChannel):** Gunakan protokol STUN publik (`stun:stun.l.google.com:19302`) untuk penembusan NAT dasar, dan buat 1 DataChannel terpadu untuk menangani paket kontrol JSON (chat/metadata) serta paket `ArrayBuffer` (potongan biner file).
- **FR-03 (Chunking & Memory Safety):** Setiap file wajib dipotong sebesar `65536 bytes` (64 KB). Gunakan penjaga antrean (`bufferedAmountLowThreshold`) agar pengiriman jeda otomatis saat buffer jaringan penuh, mencegah tab browser crash.
- **FR-04 (Multi-File Queue):** Jika pengguna memilih >1 file, proses pengiriman dilakukan secara sekuensial (satu per satu hingga 100% selesai) untuk menjaga stabilitas pipa WebRTC.
- **FR-05 (Ephemeral Chat):** Pesan teks dikirim melalui DataChannel yang sama dengan penanda tipe `CHAT_MSG` dan ditampilkan secara kronologis.
- **FR-06 (Queue Announcement):** Saat pengirim (*Transmitter*) menambahkan satu atau lebih file ke antrean, sebelum transmisi biner dimulai, harus segera dikirimkan paket kontrol `QUEUE_ANNOUNCEMENT` melalui DataChannel yang aktif. Paket ini berisi array metadata file lengkap sehingga penerima (*Receiver*) dapat menampilkan daftar file masuk dengan status `QUEUED` secara instan, tanpa harus menunggu byte pertama `FILE_START` tiba. Saat `FILE_START` untuk sebuah `fileId` yang sudah ada di antrean diterima, item tersebut cukup diperbarui status-nya menjadi `TRANSFERRING` tanpa duplikasi baris.
- **FR-07 (Access Trinity — Trinitas Akses Mode A):** Saat Transmitter berada di state `AWAITING_PEER` (Mode A), panel kiri menampilkan tiga metode akses sejajar: Clickable PIN, Copy Link (`?room=ZP-XXXX`), dan QR Code Modal. **Larangan Mode B:** Begitu ruangan terhubung (`CONNECTED`), tombol `[ COPY LINK ]` dan `[ QR ]` DIHAPUS TOTAL dari Session Info Strip maupun seluruh UI, karena kapasitas ruangan terbatas 1-on-1 (2 peer). Modal QR otomatis ditutup seketika saat fase mencapai `CONNECTED`. Session Info Strip di Mode B hanya menampilkan Room ID aktif, status TLS/enkripsi, badge peran (`TRANSMITTER` / `RECEIVER`), dan tombol `[ DISCONNECT / PUTUSKAN JALUR ]`.
- **FR-08 (One-Tap Deep-Link Handshake — Anti In-App Preview Double-Join):** Jika URL dibuka dengan parameter `?room=ZP-XXXX` atau `?join=ZP-XXXX` (misalnya hasil scan QR di iPhone/Android):
  1. Aplikasi TIDAK boleh langsung mengirim sinyal `JOIN_ROOM` ke WebSocket secara otomatis saat mount, dan TIDAK langsung menghapus query parameter dari address bar. Hal ini mencegah jendela perantara (in-app preview webview kamera) mencuri slot room sebelum pengguna menekan "Buka di Safari".
  2. Nilai token otomatis diisikan (*pre-filled*) ke kolom input Receiver dan banner taktis `LINK DETECTED — TAP BUTTON BELOW TO CONNECT` dimunculkan.
  3. Saat pengguna menekan tombol `[ ESTABLISH LINK / SAMBUNGKAN JALUR ]` (1x User Gesture fisik di browser tujuan seperti Safari/Chrome), barulah query parameter dibersihkan via `window.history.replaceState`, koneksi WebSocket `JOIN_ROOM` dieksekusi, serta izin WebKit Safari untuk `history.pushState` dan `Screen Wake Lock API` terbuka secara resmi.
- **FR-09 (Accidental Termination & Safari Pagehide Guard):** Pengaman penutupan tab aktif selama sesi berlangsung (`isSessionActive`). Selain event `beforeunload` untuk dialog browser desktop, sistem memasang listener `pagehide` khusus mesin WebKit Safari iOS yang sering mengabaikan `beforeunload` saat tab ditutup paksa. Event `pagehide` menembakkan sinyal darurat `PEER_ABORT` via DataChannel dan `LEAVE_ROOM` via WebSocket sehingga perangkat lawan langsung kembali ke Mode A seketika.
- **FR-10 (Synchronized Peer Disconnect & Auto-Exit):** Saat salah satu peer memutus sesi atau keluar kamar secara manual, sistem mengirimkan sinyal `PEER_ABORT` melalui DataChannel dan `LEAVE_ROOM` melalui WebSocket. Peer lawan yang menerima sinyal tersebut (atau mendeteksi terputusnya DataChannel/PeerConnection) wajib membersihkan seluruh state WebRTC dan otomatis kembali ke Mode A secara dinamis tanpa memerlukan refresh browser.
- **FR-11 (Bilingual Localization System EN | ID):** Antarmuka wajib mendukung dwibahasa 100% penuh (Inggris & Indonesia) yang dikunci melalui skema TypeScript ketat (`TranslationSchema`). Preferensi bahasa disimpan di `localStorage ('zp_lang')` dan dapat diubah secara instan melalui tombol toggle taktis `[ EN | ID ]` di header tanpa me-reset status koneksi.
- **FR-12 (Cross-Browser Safari/Chrome Navigation Guard via `<ConfirmExitModal />`):** Sistem menerapkan `history.pushState` guard terpadu saat sesi aktif. Saat event `popstate` terpanggil (Back button / swipe-back gesture) atau tombol `[ DISCONNECT ]` ditekan:
  1. Sistem DILARANG menggunakan `window.confirm()` yang tidak reliabel dan diblokir oleh WebKit Safari mobile.
  2. Sistem segera mendorong kembali `window.history.pushState({ zer0passGuard: true }, '', window.location.href)` untuk menahan halaman.
  3. Membuka modal konfirmasi taktis in-app `<ConfirmExitModal />`. Jika pengguna memilih konfirmasi keluar, modal ditutup, sinyal `PEER_ABORT` + `LEAVE_ROOM` dikirim, dan sesi di-reset bersih ke Mode A.
- **FR-13 (Anti Pull-to-Refresh):** Pada selektor root `html, body`, disematkan properti CSS `overscroll-behavior: none;` untuk mencegah gestur tarikan layar ke bawah (*pull-to-refresh*) di browser mobile memicu *reload* halaman yang dapat menghancurkan pipa transmisi WebRTC.
- **FR-14 (Screen Wake Lock):** Saat sesi aktif (`isSessionActive`), aplikasi secara otomatis meminta kunci layar tetap aktif melalui `navigator.wakeLock.request('screen')` agar layar perangkat mobile tidak mati atau terkunci saat transfer file besar atau percakapan berlangsung. Saat tab sempat diminimalkan dan kembali aktif, listener `visibilitychange` secara otomatis meminta ulang kunci layar (*re-acquire wake lock*). Kunci dilepas secara bersih (*released*) saat sesi berakhir atau di-reset.
- **FR-15 (Tactical Daylight / E-Ink Visual HUD Mode & Theme Toggle):** Sistem mendukung dua tema visual: "Tactical Cyberpunk Dark Mode" (default `#09090b` / `zinc-950`) dan "Tactical Daylight / E-Ink Light Mode" (latar kontras tinggi `#f4f4f5` / `zinc-100`, teks `#09090b` / `zinc-950`, border tajam `border-zinc-300`, aksen `emerald-700`, dan bayangan tegas industrial). Pengguna dapat berpindah tema kapan saja secara instan melalui tombol toggle `[ LIGHT | DARK ]` (atau `[ TERANG | GELAP ]`) di Header bar. Preferensi visual disimpan di `localStorage ('zp_theme')` dan diaktifkan secara class-based pada root elemen `document.documentElement` (`class="dark"`), sehingga tidak me-reset WebRTC connection atau state antrean file.


## 6.1 Sketsa Data Model (Ephemeral Contracts)
Seluruh data hanya hidup di memori (RAM) selama sesi berlangsung:

```typescript
// 1. Kontrak Pesan Signaling (WebSocket Node.js <-> Client)
type SignalingPayload =
  | { type: 'CREATE_ROOM'; roomId: string }
  | { type: 'JOIN_ROOM'; roomId: string }
  | { type: 'LEAVE_ROOM'; roomId: string }
  | { type: 'PEER_JOINED'; roomId: string }
  | { type: 'PEER_DISCONNECTED'; code: string; message: string }
  | { type: 'SDP_OFFER'; roomId: string; sdp: RTCSessionDescriptionInit }
  | { type: 'SDP_ANSWER'; roomId: string; sdp: RTCSessionDescriptionInit }
  | { type: 'ICE_CANDIDATE'; roomId: string; candidate: RTCIceCandidateInit }
  | { type: 'ERROR'; code: 'ROOM_NOT_FOUND' | 'ROOM_FULL' | 'PEER_DISCONNECTED'; message: string };

// 2. Kontrak Paket Kontrol DataChannel (RTCDataChannel JSON)
type DataChannelControlPayload =
  | { type: 'PEER_ABORT' }
  | { type: 'QUEUE_ANNOUNCEMENT'; files: Array<{ fileId: string; fileName: string; fileSize: number; fileType: string }> }
  | { type: 'FILE_START'; fileId: string; fileName: string; fileSize: number; fileType: string }
  | { type: 'FILE_END'; fileId: string }
  | { type: 'CHAT_MSG'; id: string; text: string; timestamp: number };
// Binary ArrayBuffer chunks dikirim sebagai pesan biner (non-JSON) di antara FILE_START dan FILE_END.

// 3. Entitas Antrean File (Frontend State & Metadata)
interface FileQueueItem {
  fileId: string;
  fileName: string;
  fileSize: number; // Maksimal 1_073_741_824 bytes (1 GB)
  fileType: string;
  progress: number; // 0 - 100
  status: 'QUEUED' | 'TRANSFERRING' | 'COMPLETED' | 'FAILED';
  direction: 'OUTBOUND' | 'INBOUND';
}

// 4. Entitas Pesan Chat (DataChannel)
interface ChatMessage {
  id: string;
  sender: 'SELF' | 'PEER';
  text: string;
  timestamp: number;
}
```

---

## SECTION 7: THE v2.0 ROADMAP (TACTICAL P2P SUITE)

Dokumen ini merupakan cetak biru arsitektur (*architectural blueprint*) untuk evolusi Zer0Pass dari saluran transmisi 1-on-1 menjadi *Tactical Decentralized P2P Data Suite* berstandar militer. Setiap modul dirancang untuk dieksekusi secara terukur dalam **4 Gelombang Taktis (Waves 1-4)** tanpa mengorbankan prinsip dasar: **100% RAM-Only, Zero-Cloud Storage, dan Zero-Log Signaling**.

### Matriks Rencana Eksekusi 4 Gelombang Taktis

| Gelombang | Fokus Strategis & Fitur | Komponen Terdampak | Status |
| :--- | :--- | :--- | :---: |
| **GELOMBANG 1** | **Core Defense, Streaming CRC32 Hash & Secret Beam**<br>• Fitur A: Secret Beam & Instant Clipboard (Copy & Shred)<br>• Fitur B: Streaming Auto-Hash (CRC32) + Quarantine Force-Save + Executable Guard<br>• Fitur C: Anti-Brute-Force Rate Limiter pada Signaling Relay | `server.js`<br>`integrity.ts`<br>`App.tsx`<br>`ChatTerminalBox.tsx`<br>`FileQueueRow.tsx` | **IN EXECUTION** |
| **GELOMBANG 2** | **High-Capacity Storage & Pipe Resilience**<br>• Direct-to-Disk Streaming via File System Access API (file 5 GB – 50 GB+)<br>• Resume-able P2P Transfer (1 MB block offset & bitmap parity) | `streamWriter.ts`<br>`App.tsx`<br>`chunkProtocol.ts` | **PLANNED** |
| **GELOMBANG 3** | **Multi-Peer Mesh & Virtual Tree Directories**<br>• Multi-Node Mesh (4–6 peers) dengan Selective Node Targeting<br>• Drag-and-Drop Folder (On-the-fly zero-compression tree bundle) | `server.js` (Mesh)<br>`meshCoordinator.ts`<br>`directoryBundle.ts` | **PLANNED** |
| **GELOMBANG 4** | **Anti-Forensics & Ultra-HD Visual Presentation**<br>• Burn-After-Read Vault dengan Dynamic Forensic Watermarking<br>• RAW Screen-Cast (4K/60FPS direct P2P MediaStream) | `vaultModal.tsx`<br>`forensicCanvas.ts`<br>`screenCast.ts` | **PLANNED** |

---

### Rincian Spesifikasi Fitur v2.0 (7 Cetak Biru Inti)

### 7.1 Multi-Node Mesh (4–6 Peers) dengan Selective Node Targeting
- **Arsitektur Jaringan:** Kamar beralih dari limit kaku 2-peer menjadi topologi *Hybrid Mesh* berkapasitas 4–6 node aktif. Signaling server bertindak sebagai koordinator session discovery dan mendistribusikan daftar node UUID yang terdaftar di dalam kamar.
- **Selective Node Targeting:**
  - Antarmuka menampilkan selector node taktis di atas panel antrean: `[ BROADCAST_ALL ]`, `[ NODE_ALPHA ]`, `[ NODE_BRAVO ]`, `[ NODE_CHARLIE ]`.
  - Paket kontrol `QUEUE_ANNOUNCEMENT` dan biner `FILE_START` menyertakan header routing `targetNodeId`. Jika bernilai `ALL`, transmisi di-fan-out secara simultan ke seluruh DataChannel aktif. Jika berisi node UUID spesifik, data hanya dikirimkan ke pipa peer tersebut, menjaga kerahasiaan transmisi di dalam kamar bersama.
- **Independent Flow Control:** Setiap peer memiliki antrean buffer mandiri sehingga degradasi jaringan pada satu node penerima tidak melumpuhkan throughput pengiriman ke node lainnya.

### 7.2 Auto-Hash Integrity Verification (CRC32/SHA-256) dengan Opsi Force-Save
- **Dual-Engine Streaming Hashing:**
  - **CRC32 Engine:** Perhitungan berkecepatan tinggi per chunk 64 KB untuk deteksi cepat paket korup (*fast frame checksum*).
  - **SHA-256 Engine:** Akumulasi hash kriptografis berstandar FIPS 180-4 yang diproses secara progresif saat chunk dibaca dari memori/disk.
- **Verification Gate & Force-Save Override:**
  - Saat `FILE_END` tiba, penerima menghitung hash akhir berkas yang diterima. Jika hash cocok, status berubah menjadi `VERIFIED // CHECKSUM_OK`.
  - Jika terjadi ketidakcocokan hash (misal akibat fluktuasi bit atau socket terputus prematur), sistem secara default menahan penyimpanan otomatis dan memunculkan panel peringatan: `INTEGRITY_ALERT // HASH_MISMATCH`.
  - **Opsi Force-Save:** Pengguna diberikan tombol taktis `[ FORCE_SAVE // OVERRIDE_CORRUPTION ]` untuk memaksakan penyimpanan berkas ke disk lokal (sangat krusial untuk pemulihan log produksi, binary debugging, atau file multimedia yang tetap dapat diputar sebagian).

### 7.3 Burn-After-Read Vault & Dynamic Forensic Watermarking
- **Ephemeral In-Memory Sandbox:**
  - Pengirim dapat mengaktifkan flag `BURN_AFTER_READ` pada berkas teks, gambar, atau PDF sensitif.
  - Berkas TIDAK langsung diunduh ke disk penerima, melainkan didekripsi langsung ke dalam canvas memori sementara yang terisolasi.
- **Auto-Destruction Countdown:**
  - Setelah dibuka, penghitung waktu mundur taktis (10s, 30s, atau 60s) berjalan secara real-time di antarmuka. Saat timer habis, buffer memori langsung di-zero-fill (`crypto.getRandomValues()`), elemen DOM dihancurkan, dan tab sandbox ditutup otomatis.
- **Dynamic Forensic Watermarking:**
  - Lapisan kanvas forensik semi-transparan dirender di atas dokumen dengan pergerakan matematis periodik.
  - Watermark menampilkan: `NODE_ID // IP_HASH // UTC_TIMESTAMP // SESSION_TOKEN`.
  - Jika penerima mencoba memotret layar menggunakan kamera ponsel fisik, jejak identitas visual tersebut secara permanen menempel pada foto sebagai bukti forensik anti-kebocoran data.

### 7.4 Secret Beam (Transfer Teks Rahasia Instan via Clipboard)
- **Clipboard-to-Clipboard Dedicated Pipe:**
  - Fitur instan untuk pertukaran kredensial darurat (token API, master key SSH, seed phrase kripto, kredensial `.env`) tanpa meninggalkan jejak di riwayat obrolan (*chat history*).
- **Protokol Eksekusi:**
  1. Pengirim menekan `[ SECRET_BEAM ]` -> Menempelkan teks sensitif -> Menentukan enkripsi ephemeral -> Klik `[ BEAM_PAYLOAD ]`.
  2. DataChannel mentransmisikan paket dengan tipe kontrol `SECRET_BEAM_DISPATCH`.
  3. Pada perangkat penerima, sistem membunyikan audio klik taktis, memunculkan modal overlay enkripsi, dan menyediakan tombol `[ INGEST TO CLIPBOARD ]`.
  4. Begitu disalin ke clipboard, timer pembersih 15 detik aktif. Setelah 15 detik, teks otomatis dihapus dari memori RAM dan clipboard penerima dibersihkan (*zeroized*).

### 7.5 Drag-and-Drop Folder (Zero-Compression RAW Folder Bundle) — [STATUS: IMPLEMENTED & ACTIVE // GELOMBANG 2]
- **Recursive Directory Traversal (`folderArchive.ts`):**
  - Menggunakan `webkitGetAsEntry()` untuk mendeteksi berkas biasa atau direktori secara rekursif.
  - Mengimplementasikan pembacaan batch berulang (*infinite loop batch reader*) pada `FileSystemDirectoryReader.readEntries()` hingga menghasilkan array kosong `[]`, secara tuntas melenyapkan bug klasik limit 100 berkas di peramban Chromium/WebKit.
- **Zero-Compression ZIP STORE Builder (100% RAW & Fast Batching):**
  - Mengonstruksi arsip ZIP standar menggunakan metode kompresi 0 (`STORE` / 0% Kompresi / Bit-for-bit RAW).
  - Alokasi memori zero-copy: Objek `File` dan `Blob` asli dirakit langsung sebagai bagian komponen dalam konstruktor `Blob`, sehingga tidak menduplikasi isi berkas di RAM pengguna.
  - Header ZIP (Local File Header `0x04034b50`, Central Directory `0x02014b50`, dan EOCD `0x06054b50`) diproduksi secara murni menggunakan `Uint8Array` dan `DataView` tanpa ketergantungan library npm eksternal apa pun.
  - **High-Speed Parallel CRC-32 Batching:** Menghitung CRC-32 berkas secara konkruen (batch 8 berkas) menggunakan `arrayBuffer()` native untuk berkas <=16MB dan 4MB chunking untuk berkas besar, memangkas durasi pembungkusan folder dari 30+ detik menjadi kurang dari 1 detik.
- **Integrasi Antarmuka:**
  - Dropzone mendukung drag-and-drop folder maupun campuran berkas & folder.
  - Disediakan tombol taktis ganda `[ + PILIH BERKAS / + FILES ]` dan `[ + PILIH FOLDER / + FOLDER ]` (menggunakan atribut `webkitdirectory`).
  - Baris berkas folder bundle menampilkan badge khusus: `[ RAW FOLDER // X FILES // 0% COMPRESSION ]`.

### 7.6 RAW Screen-Cast (Share Screen Resolusi 4K Tanpa Kompresi Server)
- **P2P Zero-Relay Screen Stream:**
  - Memanfaatkan API native peramban `navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: 'monitor', width: { ideal: 3840 }, height: { ideal: 2160 }, frameRate: { ideal: 60 } } })`.
  - Aliran video dinegosiasikan langsung via WebRTC `MediaStreamTrack` terpisah yang berjalan berdampingan dengan `RTCDataChannel`.
- **Keunggulan Teknis:**
  - 100% Peer-to-Peer murni tanpa melewati server konferensi SFU/MCU komersial. Tidak ada kompresi bitrate agresif pihak ketiga.
  - Latensi ultra-rendah (< 100 ms pada jaringan lokal/fiber optic) dengan ketajaman piksel teks terminal/source code sempurna.
  - Dilengkapi fitur koordinasi kursor interaktif taktis (*telemetry cursor overlay*) yang dikirimkan melalui DataChannel kontrol.

### 7.7 Zero-Touch Auto-Reconnect & Auto-Resume P2P Engine — [STATUS: IMPLEMENTED & ACTIVE // GELOMBANG 2]
- **Server Reconnect Grace Period & Role Eviction (`server.js`):**
  - Server membedakan antara keluar sengaja (`LEAVE_ROOM`) dan pemutusan sinyal mendadak (`ws.on('close')` tanpa `LEAVE_ROOM`).
  - Pemutusan sengaja langsung menghancurkan kamar detik itu juga.
  - Pemutusan mendadak menahan kamar dalam masa tenggang (*grace period*) selama 90 detik dan mengirimkan sinyal `PEER_CONNECTION_INTERRUPTED` ke peer yang masih bertahan.
  - Peer yang terputus mengirim sinyal `REJOIN_ROOM { roomId, role }`. Server secara cerdas membersihkan socket stale lama dan menggantikannya dengan socket aktif baru (tanpa false-positive `ROOM_FULL`), lalu memicu event `PEER_REJOINED` bagi kedua peer untuk otomatis melakukan renegosiasi WebRTC (`SDP Offer/Answer/ICE`).
- **File Retention di RAM Pengirim & Penerima:**
  - Sisi pengirim menyimpan berkas aktif di dalam `activeSenderFilesRef` dengan kunci deterministik fingerprint `${file.name}_${file.size}_${file.lastModified}`.
  - Sisi penerima menyimpan chunk yang telah diterima beserta state CRC-32 berjalan di dalam `partialReceiverBuffersRef`.
  - Gangguan jaringan tidak mengeluarkan pengguna dari Mode B dan tidak mereset antrean berkas; status berkas diubah menjadi `INTERRUPTED` (UI: `TERJEDA (SINYAL PUTUS) — MENUNGGU AUTO-RESUME @ XX%`).
  - Klien mendengarkan event window `online` untuk langsung menyambung kembali seketika begitu Wi-Fi menyala (tanpa menunggu timer retry).
- **100% Zero-Touch Byte-Accurate Auto-Resume (Deadlock-Free Engine):**
  - Menggunakan pelindung epoch transmisi (`transferEpochRef`) dan timeout safety guard pada backpressure drain untuk mencegah deadlock promise saat koneksi putus mendadak.
  - Begitu `RTCDataChannel` kembali terbuka, pengirim otomatis memeriksa berkas berstatus `INTERRUPTED` dan mengirimkan paket `FILE_META`.
  - Penerima memeriksa buffer parsial dan membalas dengan `FILE_OFFSET_ACK { offsetBytes }`.
  - Pengirim memotong berkas mulai dari `offsetBytes` (`file.slice(offsetBytes)`), menyamakan state CRC-32 awal, dan langsung melanjutkan transmisi 64KB chunk dari posisi byte terakhir hingga 100% selesai secara otomatis tanpa perlu tombol manual.
  - Kartu antrean menampilkan badge taktis `[ AUTO-RESUMED @ XX% ]`.
- **Universal Mobile Screen Keep-Awake Guard:**
  - Menggabungkan Screen Wake Lock API dengan pemutar video bisu inline loop `<video playsinline muted loop>` yang aktif selama sesi berlangsung.
  - Bekerja 100% di semua perangkat mobile (iOS Safari, Android Chrome, Samsung Internet) baik melalui HTTPS maupun jaringan lokal HTTP/LAN, menjamin layar ponsel tidak pernah redup atau mati sendiri selama pengiriman berkas.

### 7.8 Turbo Engine: 2MB Macro-Buffer Read, 4MB High-Water Pipeline & UI Throttling — [STATUS: IMPLEMENTED & ACTIVE // TURBO v2.0]
- **2MB Macro-Window File Read (`READ_WINDOW_SIZE = 2 * 1024 * 1024`):**
  - Mengeliminasi disk I/O bottleneck dari pemanggilan `file.slice().arrayBuffer()` per 64 KB.
  - Membaca blok besar 2 MB sekaligus dari disk menggunakan 1 kali Promise async per jendela, kemudian memotong secara sinkron menggunakan `subarray()` per 60 KB di dalam RAM tanpa overhead GC.
- **4MB High-Water Mark / 1MB Low-Water Mark Aggressive Backpressure:**
  - `bufferedAmountLowThreshold` disetel ke `1024 * 1024` (1 MB).
  - Pipa WebRTC terus-menerus memompa potongan biner tanpa `setTimeout` selama `dc.bufferedAmount < 4 * 1024 * 1024` (4 MB High-Water Mark).
  - Loop pengiriman hanya menunggu event `bufferedamountlow` saat buffer melampaui 4 MB, memaksimalkan saturasi bandwidth hingga batas teoretis jaringan kabel/Wi-Fi.
- **UI Telemetry Throttling (120ms Render Cap — Anti CPU Freeze):**
  - Pembaruan telemetry progress (`transferredBytes`, `progress`, `status`) dicatat ke dalam `useRef` di memori dan hanya disinkronkan ke React State (`setFileQueue`) maksimal setiap **120ms**.
  - Pengecualian bypass instan diterapkan saat file mencapai 100% selesai atau status berubah kritis (Completed/Quarantined), menjamin keakuratan 100% visual tanpa pembekuan CPU main-thread.

### 7.9 Multiplexed Binary Framing & Concurrent Multi-Stream Transfer (Parallel Streams = 3) — [STATUS: IMPLEMENTED & ACTIVE // TURBO v2.0]
- **Multiplexed Binary Framing Header:**
  - Format paket biner di atas DataChannel: `[1 Byte: idLen (N)] + [N Bytes: ASCII transferId] + [Payload Biner 60 KB]`.
  - Ukuran paket biner total: `1 + ~22 + 61440 = ~61463 bytes`, secara konsisten dan aman berada di bawah batas SCTP 65536 bytes (64 KB) di seluruh browser desktop dan mobile (iOS Safari WebKit).
- **Concurrent Multi-Stream Scheduler (`MAX_CONCURRENT_STREAMS = 3`):**
  - Menghapus pembatasan antrean sekuensial tunggal yang memblokir berkas baru.
  - Hingga 3 berkas dapat dikirimkan secara simultan/bersamaan melalui pompa paralel di atas `RTCDataChannel`.
  - Berkas/foto baru yang ditambahkan saat transfer folder besar sedang berlangsung **langsung berstatus `TRANSFERRING`** dan ditransfer paralel berdampingan tanpa tertahan di status `QUEUED`.
- **Multi-Stream Receiver Routing:**
  - Sisi penerima membaca byte pertama `idLen`, mengekstrak `transferId`, dan mengarahkan payload ke `receiverStreamsRef` masing-masing stream secara independen dan akurat.

### 7.10 Zero-Delay CRC32 Rolling Checkpoints & Instant Auto-Recovery Sensor — [STATUS: IMPLEMENTED & ACTIVE // TURBO v2.0]
- **Instant Network Recovery Sensor (< 3s Interruption Detection & 0ms Reconnect):**
  - Mendaftarkan listener `window.addEventListener('online')` dan `document.addEventListener('visibilitychange')` yang langsung memicu fungsi rekoneksi WebSocket dengan delay 0 milidetik begitu jaringan terdeteksi kembali menyala.
  - Heartbeat aplikasi dua arah setiap 3 detik (`{ type: 'PING' }` -> `{ type: 'PONG' }`) saat berada di Mode B, mendeteksi putusnya jalur jaringan dalam waktu < 3 detik tanpa menunggu TCP timeout lambat browser.
  - Pembatalan seketika pada loop pengiriman menggunakan `AbortController` per stream (`activeTransferAbortRef`) saat terjadi pemutusan koneksi untuk mencegah race condition atau deadlock.
- **Rolling CRC32 Checkpoints Map (`senderCheckpointsRef`):**
  - Pengirim mencatat checkpoint `{ offsetBytes: crcState }` di setiap kelipatan chunk.
  - Saat menerima `FILE_OFFSET_ACK` dengan `offsetBytes`, pengirim mengambil `crcState` dari checkpoint dalam waktu < 1 milidetik tanpa perlu membaca ulang berkas dari byte 0.
- **Fresh WebRTC Renegotiation pada `PEER_REJOINED`:**
  - Begitu salah satu peer mengirimkan `REJOIN_ROOM`, signaling server memperbarui socket referensi dan membroadcast `{ type: 'PEER_REJOINED', initiatorRole: 'host' }`.
  - Klien menutup `RTCPeerConnection` lama, menginstansiasi instance baru yang bersih, dan pihak Transmitter langsung meluncurkan `SDP Offer` baru secara otomatis.

### 7.11 Gelombang 3: Burn-After-Read Vault, RAW 4K Screen-Cast & Instant Mobile Comms — [STATUS: IMPLEMENTED & ACTIVE // GELOMBANG 3]
- **Hotfix Chat Instan & Dual-Path Ephemeral Relay (`SIGNAL_CHAT_RELAY`):**
  - **Fast-Lane Zero-Latency Bypass:** Seluruh pesan kontrol teks (`CHAT_MSG`, `SECRET_BEAM`, `SECRET_SHREDDED`, `VAULT_OPENED`, `VAULT_INCINERATED`, `SCREEN_CAST_STOPPED`) dieksekusi seketika saat diterima pada `dc.onmessage` dengan latensi 0ms, melewati rantai antrean potongan biner `messageQueueRef`.
  - **Dual-Path Redundant Delivery:** Setiap pesan dipancarkan secara serentak melalui `RTCDataChannel` (jika berstatus `OPEN`) dan WebSocket `SIGNAL_CHAT_RELAY` (in-memory relay murni tanpa penyimpanan RAM di server). Pelacak `seenMessageIdsRef` mengeliminasi duplikasi secara deterministik, menjamin keandalan pengiriman 100% pada peralihan jaringan seluler/Wi-Fi.
  - **Mobile Touch Ergonomics:** Antarmuka `ChatTerminalBox` memisahkan bar kontrol mode di atas kolom input, menggunakan ukuran font minimal 16px (`text-base sm:text-xs`) untuk mematikan auto-zoom peramban mobile, serta tombol kirim taktis berkemampuan `touch-manipulation`.
- **Fitur A: Burn-After-Read Vault & Forensic Watermarking:**
  - **Volatile RAM Ingestion:** Berkas rahasia (Gambar, PDF, Teks/Kode/Env, Media) ditransmisikan dengan flag `isBurnVault: true` dan masa aktif TTL (`burnDuration`: 15s, 30s, 60s, 180s). Begitu tiba di penerima, `triggerDownload` dinonaktifkan sepenuhnya; berkas disimpan murni di memori RAM `burnVaultBlobsRef` tanpa pernah menyentuh disk fisik.
  - **Layar Penampil Brankas (`BurnVaultModal`):** Komponen modal taktis multi-format dengan hitung mundur mematikan (*countdown timer*). Saat timer habis atau tombol `[ INCINERATE NOW ]` ditekan, `URL.revokeObjectURL()` dipanggil seketika, blob dihapus dari memori, dan status berkas berubah permanen menjadi `INCINERATED` di kedua perangkat.
  - **Dynamic Forensic Watermark:** Lapisan overlay diagonal transparan (-25 derajat) memancarkan pola sidik jari sesi real-time: `ZER0PASS FORENSIC WATERMARK // ROOM: {roomId} // VIEWER: {platformInfo} // {liveTimestamp} // DO NOT CAPTURE`.
  - **Anti-Screenshot & Focus Shield:** Memantau event `blur`, `visibilitychange`, dan kombinasi tombol pintas tangkapan layar/cetak (`PrintScreen`, `Ctrl+P`, `Ctrl+S`, `Meta+Shift+S`). Begitu jendela kehilangan fokus, layar dokumen otomatis ditutup perisai buram tebal (`backdrop-blur-2xl bg-black/95`) sementara timer pemusnahan tetap berjalan di latar belakang.
- **Fitur B: RAW 4K Screen-Cast (Unthrottled WebRTC Display Streaming):**
  - **Unthrottled Bitrate & Detail Hint:** Menggunakan API `navigator.mediaDevices.getDisplayMedia` dengan resolusi ideal 4K (`3840x2160 @ 60fps`). Track video disetel ke `videoTrack.contentHint = 'detail'` dan parameter enkoder dinaikkan ke batas unthrottled `20_000_000` bps (20 Mbps) serta 60 fps, menghasilkan teks kode dan antarmuka dengan ketajaman piksel sempurna.
  - **Dynamic SDP Renegotiation:** P2P video stream ditambahkan atau dihapus melalui renegosiasi WebRTC Offer/Answer tanpa memutus koneksi `RTCDataChannel` yang sedang aktif mentransfer berkas atau pesan obrolan.
  - **Panggung Tayang Taktis (`ScreenCastStage`):** Penampil video real-time dengan telemetri siaran langsung (`LIVE RAW SCREEN-CAST`), kontrol peralihan layar penuh (`Fullscreen`), dan saklar pembesaran piksel asli 1:1 (`1:1 Pixel Zoom vs Fit Screen`) untuk kenyamanan inspeksi kode pada perangkat mobile.

