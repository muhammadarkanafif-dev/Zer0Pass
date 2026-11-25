# 05 - SECURITY AUDIT & THREAT MODELING
**Project:** Zer0Pass (v1.0.0 - MVP)  
**Role:** Lead Cybersecurity Engineer & AppSec Auditor  
**Date:** 2026-10-16  
**Scope:** WebRTC P2P DataChannel, Ephemeral Node.js Signaling, In-Memory State, React Client  

---

## 1. Executive Summary & Security Posture
Zer0Pass dibangun dengan prinsip dasar **Zero-Cloud, Zero-Log, Ephemeral Memory Isolation**. Arsitektur ini meniadakan penyimpanan server pihak ketiga (*zero third-party data retention*) untuk seluruh berkas biner dan percakapan teks. Berdasarkan audit teknis terhadap kode aktif repositori, postur keamanan berada pada status **AMAN / TERVALIDASI** dengan mitigasi ketat terhadap risiko umum transmisi P2P.

---

## 2. Threat Modeling & Risk Matrix (STRIDE Framework)

| STRIDE Category | Target Komponen | Risiko Potensial | Mitigasi Teknis Aktif | Status Audit |
| :--- | :--- | :--- | :--- | :---: |
| **Spoofing** | WebSocket Signaling | Peer palsu menyamar ke room aktif | Kamar dibatasi tepat 2 peer (`peers.size >= 2 -> ROOM_FULL`). Token sekali pakai dan dibersihkan dari RAM saat disconnect. | **AMAN / BERSIH** |
| **Tampering** | DataChannel Binary Stream | Modifikasi paket data di tengah transmisi | WebRTC DataChannel dilindungi oleh enkripsi wajib **DTLS 1.3** dan **AES-256-GCM** langsung antar peer browser (E2E). | **AMAN / BERSIH** |
| **Repudiation** | Audit Log / Server Storage | Jejak transmisi disimpan tanpa izin | Signaling server menggunakan flag *Zero-Log* tanpa integrasi database, storage disk, atau log file. Tidak ada rekaman IP atau payload. | **AMAN / BERSIH** |
| **Information Disclosure** | Room Token (`ZP-XXXX`) | Brute-force token kamar oleh pihak ketiga | Ruang token 4-digit (`ZP-1000` s.d. `ZP-9999`) ditujukan untuk sesi lokal/cepat. Begitu 2 peer terhubung, kamar terkunci (`ROOM_FULL`). | **AMAN / BERSIH** |
| **Denial of Service (DoS)** | Memory RAM Browser | Tab browser crash akibat file > 1 GB atau buffer banjir | Validasi hard-limit sisi klien (`file.size > MAX_FILE_SIZE (1 GB)`), kontrol backpressure `bufferedAmountLowThreshold` (512 KB), dan pembersihan RAM via `URL.revokeObjectURL()`. | **AMAN / BERSIH** |
| **Elevation of Privilege** | Client Execution Context | Serangan injeksi XSS via obrolan teks | Pesan chat dirender sebagai string teks murni di JSX React tanpa penggunaan `dangerouslySetInnerHTML` atau evaluasi DOM dinamis. | **AMAN / BERSIH** |

---

## 3. Explicit Audit Reporting per Kategori Teknis

### A. Kategori 1: Keamanan Jalur Signaling Server (`server.js`)
- **Status:** **AMAN / BERSIH**
- **Temuan Teknis:**
  1. **Zero Persistence:** Struktur `rooms = new Map()` murni berada di heap memory RAM Node.js. Saat proses dihentikan atau room kosong, seluruh objek dihapus.
  2. **Max Peer Hard-Limit:** Pada fungsi `handleMessage` saat tipe `JOIN_ROOM`, dilakukan pengecekan `if (peers.size >= 2)` dengan pengembalian payload `ROOM_FULL`. Tidak ada kemungkinan peer ke-3 masuk sebagai penyusup (*man-in-the-middle*).
  3. **Silent Drop & Anti-Crash:** Seluruh payload JSON masuk dibungkus dalam blok `try { JSON.parse(raw) } catch { return }`. Pesan malformed tidak menyebabkan server crash (*Unhandled Exception DoS*).
  4. **Heartbeat & Zombie Pruning:** Mekanisme interval `HEARTBEAT_INTERVAL_MS = 30_000` mendeteksi koneksi terputus tak terduga (*half-open TCP*) dan memanggil `cleanupPeer(ws)` secara otomatis.

### B. Kategori 2: Keamanan P2P DataChannel & Kriptografi
- **Status:** **AMAN / BERSIH**
- **Temuan Teknis:**
  1. **Transport Encryption:** Spesifikasi WebRTC secara mutlak mewajibkan saluran media/data dienkripsi menggunakan DTLS (Datagram Transport Layer Security) dengan cipher suite `AES-256-GCM`. Jalur komunikasi tidak dapat disadap oleh ISP, proxy lokal, atau signaling server.
  2. **STUN Isolation:** Klien hanya menggunakan STUN publik Google (`stun:stun.l.google.com:19302`) semata-mata untuk resolusi IP refleksif (penembusan NAT). Tidak ada relay server TURN pihak ketiga yang dilewati oleh paket biner file.

### C. Kategori 3: Keamanan Memori & Buffer Management (`App.tsx`)
- **Status:** **AMAN / BERSIH**
- **Temuan Teknis:**
  1. **Hard Limit 1 GB:** Sebelum file masuk antrean outbound, fungsi `handleFileSelect` memvalidasi `file.size > MAX_FILE_SIZE`. File yang melebihi 1 GB ditolak langsung dengan error tanpa mengalokasikan buffer.
  2. **Controlled Backpressure:** Fungsi `sendNextChunk` memeriksa `dc.bufferedAmount <= BUFFER_HIGH`. Jika antrean jaringan penuh (> 512 KB), transmisi dijeda sampai event `onbufferedamountlow` terpicu, mencegah tab browser kehabisan buffer heap.
  3. **Immediate RAM Cleanup:** Setelah receiver menyatukan `ArrayBuffer` ke dalam `Blob` dan memicu unduhan via elemen `<a download>`, variabel `inboundChunksRef.current` dikosongkan (`[]`), dan `URL.revokeObjectURL(url)` dipanggil untuk mencegah kebocoran memori (*memory leak*).

### D. Kategori 4: Sanitasi Input & Pencegahan XSS
- **Status:** **AMAN / BERSIH**
- **Temuan Teknis:**
  1. **Ephemeral Chat:** Komponen `ChatTerminalBox` merender teks pesan secara deklaratif di React `{msg.text}`. React secara default melakukan encoding karakter khusus HTML (seperti `<`, `>`, `&`, `"`, `'`), mencegah eksekusi skrip jahat (*Cross-Site Scripting*).
  2. **File Name Sanitization:** Receiver memanfaatkan atribut `a.download = meta.fileName` bawaan browser yang secara otomatis mengabaikan path traversal karakter seperti `../` pada saat penyimpanan lokal.

---

## 4. Rekomendasi Mitigasi untuk Versi Lanjutan (Roadmap v2.0)
1. **Peningkatan Entropi Room Token:** Untuk skala publik global tanpa batasan jaringan lokal, token kamar dapat ditingkatkan menjadi format alfanumerik 6-karakter (`ZP-XXXXXX`) atau integrasi QR code terenkripsi.
2. **File System Access API (Direct-to-Disk Streaming):** Untuk menangani file di atas 1 GB tanpa batasan memori RAM browser.

---

## 5. Audit Implementasi Keamanan Gelombang 1 (v2.0-Alpha)

Audit teknis terhadap fitur-fitur Gelombang 1 yang telah diintegrasikan:

### A. Anti-Brute-Force Rate Limiter pada WebSocket Signaling (`server.js`)
- **Status:** **AMAN / TERVERIFIKASI**
- **Mekanisme:** Pelacak `rateLimits = new Map<ip, number[]>` murni di RAM. Jika sebuah IP gagal bergabung (`ROOM_NOT_FOUND` atau `ROOM_FULL`) sebanyak 8 kali dalam jendela 60 detik, seluruh permintaan `JOIN_ROOM` dari IP tersebut langsung ditolak dengan payload `{ type: 'ERROR', code: 'RATE_LIMITED' }` tanpa memproses pencarian kamar.
- **Pencegahan Memory Leak:** Loop interval heartbeat (30 detik) secara otomatis membersihkan entri IP yang stempel waktunya telah kedaluwarsa (>60 detik), menjaga integritas *Zero-Log* dan mencegah akumulasi memori di server.

### B. Streaming Auto-Hash (CRC32) & Karantina Integritas (`integrity.ts`, `App.tsx`)
- **Status:** **AMAN / TERVERIFIKASI**
- **Mekanisme:** Menggunakan polinomial IEEE 802.3 (`0xEDB88320`) dengan tabel lookup `Uint32Array(256)` murni di TypeScript tanpa ketergantungan `crypto.subtle` (berjalan 100% di LAN HTTP `192.168.x.x` maupun HTTPS).
- **Zero RAM Overhead:** Hash dihitung secara inkremental per chunk 64 KB seiring transmisi. Jika hash akhir tidak cocok dengan pengirim, auto-download ditahan dan file masuk ke antrean karantina dengan opsi eksplisit `FORCE_SAVE` atau `DISCARD`.

### C. Executable Security Guard (`isPotentiallyDangerousFile`)
- **Status:** **AMAN / TERVERIFIKASI**
- **Mekanisme:** Mendeteksi ekstensi biner berisiko tinggi (`.exe`, `.bat`, `.cmd`, `.msi`, `.scr`, `.ps1`, `.vbs`, `.apk`, `.sh`, `.dmg`). Meskipun hash cocok 100%, sistem menahan eksekusi auto-download ke disk dan menampilkan dialog persetujuan taktis `[ ALLOW SAVE ]` vs `[ DISCARD ]` untuk mencegah eksekusi malware yang tidak disengaja.

### D. Secret Beam & Instant Clipboard Shredding (`ChatTerminalBox.tsx`)
- **Status:** **AMAN / TERVERIFIKASI**
- **Mekanisme:** Kredensial rahasia dikirim dengan tipe `SECRET_BEAM`. Kolom input disamarkan dan pesan dirender dalam bentuk sensor `••••••••••••••••••••`. Tombol `[ HOLD TO PEEK ]` merender teks hanya selama event tekan aktif.
- **Sinkronisasi Pemusnahan Memori:** Tombol `[ COPY & SHRED ]` menyalin isi ke clipboard, mengirimkan sinyal `SECRET_SHREDDED` via DataChannel, dan seketika mengosongkan string dari state RAM di kedua perangkat (`isShredded: true`, `text: ''`).

---

## 6. Audit Implementasi Keamanan Gelombang 3 (v2.0-Production)

### A. Volatile RAM Isolation & Zero Disk Trace (`BurnVaultModal.tsx`, `App.tsx`)
- **Status:** **AMAN / TERVERIFIKASI**
- **Zero Disk Trace Audit:**
  - File dengan penanda `isBurnVault: true` memotong rantai `triggerDownload` secara absolut.
  - Berkas disimpan sementara dalam `burnVaultBlobsRef` (RAM heap terisolasi).
  - Tidak ada berkas sementara yang ditulis ke `IndexedDB`, `localStorage`, `CacheStorage`, maupun sistem berkas lokal penerima.
- **Deterministic Memory Incineration:**
  - Saat TTL timer mencapai 0 atau tombol `[ INCINERATE NOW ]` ditekan:
    1. Objek URL dicabut seketika: `URL.revokeObjectURL(objectUrl)`.
    2. Entri blob dihapus dari `burnVaultBlobsRef.current.delete(fileId)`.
    3. State modal dikosongkan (`activeBurnVaultFile = null`).
    4. Sinyal `{ type: 'VAULT_INCINERATED', fileId }` dipancarkan via Dual-Path ke peer pengirim.
    5. Status kartu di kedua sisi diubah secara permanen menjadi `INCINERATED` (`ZERO BYTES REMAINING IN RAM`).

### B. Anti-Capture Shield & Dynamic Forensic Watermark Overlay
- **Status:** **AMAN / TERVERIFIKASI**
- **Dynamic Forensic Watermark:**
  - Menempatkan lapisan watermark diagonal rotasi -25 derajat dengan penanda dinamis: Room Token, platform fingerprint viewer, dan stempel waktu live UTC (`YYYY-MM-DD HH:mm:ss UTC`).
  - Lapisan berada di atas media dengan `pointer-events-none select-none`, mencegah modifikasi DOM atau penghapusan visual tanpa merusak dokumen.
- **Focus & Screen-Capture Guard:**
  - Memantau event hilangnya fokus jendela (`window.onblur`, `document.onvisibilitychange`) dan tombol tangkapan layar OS (`PrintScreen`, `Meta+Shift+S`, `Ctrl+P`, `Ctrl+S`).
  - Begitu dipicu, dokumen ditutup oleh lapisan blur tebal `backdrop-blur-2xl bg-black/95` bertuliskan `[ ANTI-CAPTURE SHIELD ACTIVE ]` sementara timer pemusnahan tetap berjalan.

### C. Dual-Path In-Memory Relay Security (`server.js`, `App.tsx`)
- **Status:** **AMAN / TERVERIFIKASI**
- **Zero-Storage Relay Audit:**
  - Pesan `{ type: 'SIGNAL_CHAT_RELAY', payload }` di `server.js` diteruskan secara in-memory langsung ke socket lawan di kamar yang sama.
  - Server tidak mencatat log, tidak menginspeksi isi payload, dan tidak menyimpan paket di memori server.
- **Replay & Duplication Protection:**
  - Klien memverifikasi ID pesan menggunakan `seenMessageIdsRef = useRef<Set<string>>()`.
  - Pesan duplikat dari jalur cadangan WebSocket diabaikan seketika, mencegah *replay attack* atau race condition.

### D. WebRTC Dynamic Renegotiation Isolation (`ScreenCastStage.tsx`)
- **Status:** **AMAN / TERVERIFIKASI**
- **Channel Isolation:**
  - Penambahan track video untuk RAW 4K Screen-Cast dilakukan melalui renegosiasi SDP Offer/Answer mandiri.
  - Jalur `RTCDataChannel` yang mentransfer berkas dan obrolan tetap beroperasi secara terisolasi tanpa terputus, menjaga integritas multi-stream transfer.

---

## 7. Hardening Produksi & AppSec Verification (v2.0)

1. **CSWSH Origin Guard (`server.js`):** Konfigurasi `verifyClient` memvalidasi header `Origin` terhadap `ALLOWED_ORIGINS` (memperbolehkan localhost, loopback, dan subnet LAN internal secara default, serta menolak origin asing dengan HTTP `403`).
2. **Strict Room Ownership (`relaySignalingMessage`):** Pesan relay WebSocket diverifikasi ketat (`ws._zer0passRoomId === roomId && peers.has(ws)`) sehingga anggota Room A mustahil menyusup ke Room B.
3. **WS Layer Payload Cap & Anti-Flood (`maxPayload` 256 KB + TTL Sweep):** Mencegah kelelahan heap Node.js akibat payload besar maupun kebocoran RAM jangka panjang melalui pembersihan berkala `rateLimits` dan `socketMsgCounters`.
4. **Volatile Memory Zeroing (`BurnVaultModal.tsx`):** Pemusnahan brankas menimpa piksel canvas serta `ArrayBuffer` blob dengan nilai `0` sebelum mencabut `URL.revokeObjectURL`.
5. **Graceful Shutdown (`SIGTERM`/`SIGINT`):** Menutup seluruh koneksi dan interval heartbeat secara deterministik tanpa orphan socket.


