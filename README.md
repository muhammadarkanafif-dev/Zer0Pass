# Zer0Pass

Direct browser-to-browser file transfer and ephemeral messaging with zero cloud storage.

[English](#english) | [Bahasa Indonesia](#bahasa-indonesia)

![Node.js 20+](https://img.shields.io/badge/Node.js-20%2B-339933?style=flat-square)
![React 19](https://img.shields.io/badge/React-19-149ECA?style=flat-square)
![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178C6?style=flat-square)
![WebRTC P2P](https://img.shields.io/badge/WebRTC-P2P%20DTLS-10B981?style=flat-square)
![License MIT](https://img.shields.io/badge/License-MIT-zinc?style=flat-square)

---

# English

## What is Zer0Pass?

Zer0Pass lets you send files, folders, links, and confidential notes directly from one device to another through a web browser, without uploading anything to cloud drives, creating accounts, or leaving copies on a server. Open a room on your laptop or phone, share the short room code or scan the QR code on the other device, and files stream straight between your browsers over an encrypted peer-to-peer connection—vanishing from memory the moment the session closes.

## Core Capabilities

| Capability | What It Does for Users | Technical Mechanism |
|---|---|---|
| **Quick Drop** | Drag and drop files or entire folders at full local Wi-Fi or LAN speed without compression | Ordered WebRTC `RTCDataChannel` streaming in 64 KB multiplexed binary chunks + zero-compression ZIP STORE folder bundling |
| **Stealth Vault** | Share sensitive photos, PDFs, or text that can only be held-to-view in memory and cannot be saved to disk | RAM-only blob viewer (`BurnVaultModal`) with countdown auto-incineration, blur shield, forensic watermark overlay, and buffer zeroing |
| **Secret Beam** | Send passwords or keys in chat that stay masked and disappear from both devices once copied | Ephemeral `SECRET_BEAM` message mode with hold-to-peek mask and synchronized `SECRET_SHREDDED` memory wipe |
| **Multi-Peer Mesh** | Connect up to 8 laptops or phones in one room and send to all devices or a single target | Multi-peer `RTCPeerConnection` mesh (`MAX_ROOM_PEERS = 8`) with per-peer targeting |
| **CRC32 Integrity Check** | Automatically verifies that every single byte arrives identical to the original | Incremental IEEE 802.3 CRC32 verification on sender and receiver, plus executable quarantine warning |
| **Cross-Device Resume** | If Wi-Fi blinks or the screen dims mid-transfer, resume from the exact byte stopped instead of 0% | Dual-path `FILE_RESUME_QUERY` / `FILE_OFFSET_ACK` checkpoint sync + self-healing ICE restart + completed receipt registry |
| **SCTP Backpressure** | Prevents mobile browsers from crashing or freezing when sending large files or 50+ file folders | 1 MB macro-slice reader with `bufferedAmountLowThreshold` (128 KB) adaptive flow control and 16 MB blob consolidation |

## System Architecture

```mermaid
flowchart LR
    subgraph PeerA ["Device A (Browser / React 19)"]
        UI_A["UI & Queue State"]
        RTC_A["WebRTC PeerConnection\nDTLS + Ordered DataChannel"]
    end

    subgraph Signaling ["zer0pass-server (Node.js + ws)"]
        RELAY["Blind In-Memory Relay\nRoom Map + SDP / ICE Only"]
    end

    subgraph PeerB ["Device B (Browser / React 19)"]
        UI_B["UI & Queue State"]
        RTC_B["WebRTC PeerConnection\nDTLS + Ordered DataChannel"]
    end

    UI_A -->|"CREATE_ROOM / SDP_OFFER / ICE"| RELAY
    UI_B -->|"JOIN_ROOM / SDP_ANSWER / ICE"| RELAY
    RELAY -.->|"Signaling Control Relay Only"| RTC_A
    RELAY -.->|"Signaling Control Relay Only"| RTC_B
    RTC_A <-->|"End-to-End DTLS Encrypted P2P Stream\n64 KB Binary Chunks & Chat"| RTC_B
```

- **Zero file visibility on server:** `zer0pass-server` only forwards JSON room signaling (`SDP_OFFER`, `SDP_ANSWER`, `ICE_CANDIDATE`, and lightweight reconnect controls). File bytes never touch server memory or disk.
- **Direct peer tunnel:** Once the WebRTC handshake succeeds, files and messages travel directly between devices over DTLS-encrypted DataChannels.

## Repository Structure

```text
.
├── .github/
│   ├── workflows/ci.yml           # Node 20/22 CI for client, server, and secret hygiene
│   └── pull_request_template.md   # PR review checklist
├── docs/                          # Product requirements, design tokens, workflow, security audit
├── zer0pass-client/               # React 19 + TypeScript + Vite + Tailwind CSS v4 frontend
│   ├── src/
│   │   ├── App.tsx                # Multi-peer WebRTC coordinator, chunking & resume engine
│   │   ├── components/            # UI components (Quick Drop, Burn Vault, Chat, Modals)
│   │   ├── locales/dictionary.ts  # Strict 1:1 EN/ID localization schema
│   │   └── utils/                 # CRC32 integrity, ZIP STORE bundler, binary framing helpers
│   ├── tests/utils.test.ts        # Automated unit tests (node --test)
│   ├── tsconfig.test.json         # Standalone test compiler configuration
│   └── .env.example               # Client environment variable template
├── zer0pass-server/               # Node.js + ws signaling daemon
│   ├── test/server.test.js        # Security & WebSocket integration test suite
│   ├── server.js                  # Ephemeral signaling server with AppSec hardening
│   └── .env.example               # Server environment variable template
├── .gitattributes                 # Consistent LF line endings across OSes and CI
├── .gitignore                     # Blocks .env, keys, build outputs, and node_modules
├── CONTRIBUTING.md                # Contributor guidelines and verification steps
├── LICENSE                        # MIT License (Muhammad Arkan Afif, 2026)
├── README.md                      # This documentation
└── SECURITY.md                    # Threat model, known limits, and disclosure policy
```

## Security & Privacy Model

- **RAM-only lifecycle:** Transferred data lives strictly in volatile browser memory (`ArrayBuffer` / `Blob`). Closing a tab or incinerating a Stealth Vault item revokes object URLs and overwrites canvas/buffer bytes with zeros.
- **Strict room isolation:** `relaySignalingMessage` verifies that the sender WebSocket belongs to the target `roomId` before forwarding any control packet. Cross-room injection is dropped silently.
- **CSWSH origin guard:** `verifyClient` validates browser `Origin` headers against `ALLOWED_ORIGINS` (always allowing `localhost`, `127.0.0.1`, and RFC1918 LAN subnets for local pairing).
- **DoS & flood protection:** `WebSocketServer` enforces a `256 KB` `maxPayload` cap, drops non-object JSON frames (`null`, arrays, primitives), rate-limits repeated failed `JOIN_ROOM` attempts (`8` per `60s`), and prunes expired counters/grace timers periodically.
- **Honest limitations:**
  - **Symmetric NAT / strict carrier firewalls:** Zer0Pass uses public STUN servers (`stun.l.google.com`, `stun.cloudflare.com`). On symmetric NATs where direct hole-punching is blocked, a TURN relay would be required (not bundled by default).
  - **Non-HTTPS LAN clipboard fallback:** Browsers restrict `navigator.clipboard` over plain HTTP (`http://192.168.x.x`), so Zer0Pass falls back to `document.execCommand('copy')` on local HTTP sessions.
  - **CRC32 role:** Transport confidentiality and cryptographic integrity are handled by WebRTC DTLS; CRC32 serves as an application-layer check against truncation or accidental corruption.

## Quickstart & Testing

### Prerequisites

- Node.js `20` or `22` (verified up to Node `24`)
- npm `10+`

### 1. Configure & Start Signaling Server

```bash
cd zer0pass-server
cp .env.example .env
npm install
node server.js
# Listening by default on ws://0.0.0.0:8888
```

Server environment variables (`.env`):

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `8888` | TCP port for the WebSocket signaling server |
| `HOST` | `0.0.0.0` | Network interface (`0.0.0.0` allows LAN devices to connect) |
| `ALLOWED_ORIGINS` | `(empty)` | Comma-separated origin allow-list in production |

### 2. Configure & Start Client

```bash
cd zer0pass-client
cp .env.example .env
npm install
npm run dev
# Vite dev server opens with --host for LAN access (http://localhost:5173)
```

Client environment variable (`.env`):

| Variable | Default | Purpose |
|---|---|---|
| `VITE_SIGNALING_URL` | `(auto-detected)` | Explicit signaling URL (`wss://signal.your-domain.com`) for production builds |

### 3. Run Automated Verification

```bash
# Client: TypeScript check, ESLint, unit tests, and production bundle
cd zer0pass-client
npx tsc --noEmit
npm run lint
npm test
npm run build

# Server: syntax check and WebSocket security integration suite
cd zer0pass-server
node --check server.js
npm test
```

---

# Bahasa Indonesia

[Back to English](#english)

## Apa itu Zer0Pass?

Zer0Pass adalah aplikasi web untuk mengirim file, folder, tautan, dan catatan rahasia **langsung dari satu perangkat ke perangkat lain** melalui browser—tanpa perlu login akun, tanpa mengunggah ke Google Drive atau cloud pihak ketiga, dan tanpa meninggalkan salinan file di server mana pun. Cukup buat room di laptop atau HP, bagikan kode room singkat atau scan QR Code dari perangkat tujuan, lalu file mengalir langsung antar-browser secara terenkripsi dan otomatis lenyap dari RAM begitu sesi selesai.

## Fitur Utama

| Fitur | Manfaat Langsung untuk Pengguna | Mekanisme Teknis |
|---|---|---|
| **Quick Drop** | Kirim file atau satu folder utuh (puluhan foto/video) pada kecepatan penuh Wi-Fi lokal tanpa kompresi yang merusak kualitas | WebRTC `RTCDataChannel` terurut dalam potongan 64 KB + bundler ZIP metode STORE tanpa kompresi |
| **Stealth Vault** | Kirim dokumen, gambar, atau kredensial sensitif yang hanya bisa dilihat saat ditahan (hold-to-view) dan tidak bisa disimpan ke disk | Penampil RAM-only (`BurnVaultModal`) dengan timer bakar otomatis, layar blur anti-intip, watermark dinamis, dan penghapusan buffer |
| **Secret Beam** | Kirim password atau token rahasia di chat dalam kondisi tersensor dan langsung terhapus dari kedua perangkat setelah disalin | Pesan mode `SECRET_BEAM` sekali baca dengan sinkronisasi pemusnahan memori `SECRET_SHREDDED` |
| **Multi-Peer Mesh** | Hubungkan hingga 8 perangkat (laptop dan HP) sekaligus dalam satu room untuk kirim massal atau ke satu perangkat tertentu | Koneksi mesh P2P independen (`MAX_ROOM_PEERS = 8`) dengan pemilih target perangkat |
| **CRC32 Integrity Check** | Memastikan file yang sampai 100% identik bit-demi-bit dengan aslinya dan menahan file berbahaya seperti `.exe`/`.apk` | Verifikasi checksum IEEE 802.3 CRC32 di pengirim & penerima plus karantina ekstensi berisiko |
| **Cross-Device Resume** | Jika sinyal Wi-Fi goyang atau layar HP redup di tengah jalan, transfer dapat dilanjutkan dari byte terakhir tanpa mengulang dari 0% | Sinkronisasi checkpoint `FILE_RESUME_QUERY` / `FILE_OFFSET_ACK`, self-healing ICE restart, dan pencatat receipt selesai |
| **SCTP Backpressure** | Mencegah browser HP hang atau kehabisan memori saat mengirim file besar atau folder berisi 50+ file | Pembacaan bertahap 1 MB dengan batas backpressure `128 KB` dan konsolidasi memori berkala tiap `16 MB` |

## Arsitektur & Cara Kerja Singkat

1. **Perkenalan awal lewat signaling ringan:** `zer0pass-server` hanya berfungsi sebagai papan pertemanan sementara di RAM untuk mencocokkan kode room (`ZP-XXXX`) serta menukar metadata jaringan WebRTC (SDP & ICE candidate).
2. **Jalur data langsung antar-perangkat:** Begitu kedua browser saling menemukan, jalur WebRTC langsung terbuka secara peer-to-peer. Isi file, folder, dan pesan chat mengalir langsung antar-perangkat dengan enkripsi DTLS—tidak pernah melewati atau tersimpan di server.
3. **Hilang setelah selesai:** Saat sesi ditutup atau tab diakhiri, daftar antrean, chat, dan blob di memori RAM langsung dibersihkan.

## Struktur Proyek & Keamanan Data

Monorepo terdiri dari dua bagian utama:
- `zer0pass-client/` — Antarmuka React 19 + TypeScript + Tailwind CSS v4 (berisi logika P2P WebRTC, Quick Drop, Stealth Vault, Secret Beam, lokalisasi `EN`/`ID`, serta unit test di `tests/utils.test.ts`).
- `zer0pass-server/` — Server signaling Node.js + `ws` tanpa database dan tanpa log file (berisi guard keamanan dan integration test di `test/server.test.js`).
- `docs/` & file standar root — Dokumentasi arsitektur, `CONTRIBUTING.md`, `SECURITY.md`, `LICENSE` (MIT, 2026), template `.env.example`, `.gitattributes`, dan workflow CI `.github/workflows/ci.yml`.

Ringkasan perlindungan keamanan dan batasan teknis:
- **Isolasi room ketat:** Pesan signaling dari room A tidak pernah dapat disusupkan atau bocor ke room B.
- **Proteksi CSWSH & DoS:** Server memeriksa header `Origin` (`ALLOWED_ORIGINS`), membatasi ukuran frame WebSocket maksimal `256 KB`, menolak JSON non-objek (`null`, angka, array), membatasi percobaan `JOIN_ROOM` gagal (`8` kali per `60` detik), dan membersihkan counter kedaluwarsa secara berkala.
- **Batasan yang perlu diketahui:** Zer0Pass menggunakan STUN publik untuk menembus router standar/LAN. Pada jaringan seluler tertentu dengan symmetric NAT ketat, koneksi P2P langsung mungkin memerlukan server TURN tambahan yang belum dibundel secara default.

## Cara Menjalankan Lokal & Pengujian

### 1. Menjalankan Server Signaling (`zer0pass-server`)

```bash
cd zer0pass-server
cp .env.example .env
npm install
node server.js
```

Server aktif secara default di `ws://0.0.0.0:8888` agar bisa diakses perangkat lain di Wi-Fi/LAN yang sama.

### 2. Menjalankan Client (`zer0pass-client`)

```bash
cd zer0pass-client
cp .env.example .env
npm install
npm run dev
```

Buka URL lokal yang tampil di laptop (`http://localhost:5173`), klik **Create Room**, lalu buka alamat LAN atau scan QR Code dari HP untuk mulai mengirim file secara langsung.

### 3. Menjalankan Seluruh Pengujian Otomatis

```bash
# Client: cek tipe TypeScript, linter, unit test, dan build produksi
cd zer0pass-client
npx tsc --noEmit
npm run lint
npm test
npm run build

# Server: cek sintaks dan jalankan test integrasi keamanan WebSocket
cd zer0pass-server
node --check server.js
npm test
```

---

## License

MIT License — Copyright (c) 2026 Muhammad Arkan Afif. See [LICENSE](./LICENSE).
