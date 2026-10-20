<div align="center">

```text
███████╗███████╗██████╗  ██████╗ ██████╗  █████╗ ███████╗███████╗
╚══███╔╝██╔════╝██╔══██╗██╔═████╗██╔══██╗██╔══██╗██╔════╝██╔════╝
  ███╔╝ █████╗  ██████╔╝██║██╔██║██████╔╝███████║███████╗███████╗
 ███╔╝  ██╔══╝  ██╔══██╗████╔╝██║██╔═══╝ ██╔══██║╚════██║╚════██║
███████╗███████╗██║  ██║╚██████╔╝██║     ██║  ██║███████║███████║
╚══════╝╚══════╝╚═╝  ╚═╝ ╚═════╝ ╚═╝     ╚═╝  ╚═╝╚══════╝╚══════╝
```

# Zer0Pass
### **Ephemeral, Zero-Log P2P Data Suite. 100% RAM-Only. No Cloud, No Limits.**

[![React 19](https://img.shields.io/badge/React-19.2-22c55e?style=for-the-badge&logo=react&logoColor=white)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-6.0-3178c6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-8.3-646cff?style=for-the-badge&logo=vite&logoColor=white)](https://vitejs.dev/)
[![Tailwind CSS v4](https://img.shields.io/badge/Tailwind_CSS-v4.3-38bdf8?style=for-the-badge&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![WebRTC](https://img.shields.io/badge/WebRTC-DTLS_1.3_|_AES--256--GCM-ea580c?style=for-the-badge&logo=webrtc&logoColor=white)](https://webrtc.org/)
[![MIT License](https://img.shields.io/badge/License-MIT-emerald?style=for-the-badge)](LICENSE)

[The v1.0 Core Architecture](#1-the-v10-core-architecture-current-state) • [The v2.0 Vision](#2-the-v20-vision-roadmap--upcoming-features) • [Monorepo Structure](#3-monorepo-project-structure) • [Local Setup](#4-local-setup--quickstart) • [Security & Specs](#5-security-baseline--technical-specifications)

---

</div>

## ⚡ Tactical Overview

**Zer0Pass** is a mil-spec, zero-knowledge, peer-to-peer data pipeline engineered for secure file transfer and live encrypted communications between web browsers.

Every interaction is 100% ephemeral and held strictly in volatile RAM. No intermediate cloud buckets, no persistent server disks, no accounts, and zero telemetry. When the tunnel terminates or the browser tab closes, every session key, file queue, and message buffer self-destructs instantly.

---

## 1. The v1.0 Core Architecture (Current State)

```text
 ┌────────────────────────────────────────────────────────────────────────┐
 │                      PHASE 1: SIGNALING RENDEZVOUS                     │
 │                   (Node.js WebSocket Server - Port 8888)               │
 └───────────────────────────────────┬────────────────────────────────────┘
                                     │
                 1. CREATE_ROOM      │      2. JOIN_ROOM (ZP-XXXX)
                 (Generates ZP-XXXX) │      (Token Validation)
                 ┌───────────────────┴───────────────────┐
                 ▼                                       ▼
       ┌──────────────────┐                     ┌──────────────────┐
       │   TRANSMITTER    │                     │     RECEIVER     │
       │   (Browser A)    │◄─── SDP & ICE ────►│   (Browser B)    │
       └─────────┬────────┘      Exchanges      └────────┬─────────┘
                 │               (In-Memory)             │
                 │                                       │
 ┌───────────────┴───────────────────────────────────────┴────────────────┐
 │                      PHASE 2: DIRECT P2P PIPELINE                      │
 │                   (WebRTC RTCDataChannel • Port-to-Port)               │
 └────────────────────────────────────────────────────────────────────────┘
                 │                                       │
                 │ ─── 1. QUEUE_ANNOUNCEMENT (Metadata) ─►
                 │ ─── 2. FILE_START (fileId, size) ────►
                 │ ─── 3. Binary Chunks (64 KB array) ──► (Stream assembly)
                 │ ─── 4. FILE_END (Auto-trigger download)►
                 │ ◄─── Ephemeral Real-Time Chat (JSON) ─►
                 │                                       │
                 ▼                                       ▼
       [ Backpressure Guard ]                  [ Dynamic Memory Flush ]
       bufferedAmount <= 512KB                 URL.revokeObjectURL()
```

### 🛡️ 100% Ephemeral & Zero-Log
- **Zero Server Retention:** Binary files and chat messages never touch the signaling server or secondary storage disks.
- **In-Memory Signaling:** The Node.js signaling daemon (`ws`) keeps room mappings in RAM (`Map<roomId, Set<WebSocket>>`). Rooms vanish when peers leave.
- **Instant Vaporization:** Closing the browser tab executes synchronous socket teardown and WebRTC termination, purging all session memory.

### 📦 64KB Chunking & Backpressure Flow Control
- **Deterministic Slicing:** Outbound files are sliced into uniform `65,536-byte` (64 KB) `ArrayBuffer` packets.
- **Dynamic Backpressure Guard:** The engine monitors `dc.bufferedAmount <= 524,288 bytes` (512 KB). When the network pipe saturates, transmission pauses automatically until `onbufferedamountlow` triggers, preventing browser heap exhaustion and tab crashes.
- **Memory Hygiene:** Receiver reassembles binary slices, initiates sandbox local download, and immediately revokes blob URLs via `URL.revokeObjectURL()` to prevent memory leaks.

### 🍏 WebKit / Safari Guard Bypassed ("One-Tap Handshake")
- **In-App Camera Sheet Protection:** Scanning QR codes on iOS or Android opens webview preview sheets that often steal room slots and corrupt history state.
- **The One-Tap Protocol:** Deep links (`?room=ZP-XXXX`) populate the receiver's token field passively without firing WebSocket connection on mount. A single conscious tap on `[ ESTABLISH LINK ]` activates the connection, clearing URL queries, satisfying WebKit's strict physical gesture mandate, enabling `history.pushState`, and unlocking the `Screen Wake Lock API`.
- **Safari `pagehide` Emergency Hook:** WebKit regularly bypasses `beforeunload` when tabs are closed. Zer0Pass hooks `pagehide` to broadcast synchronous `PEER_ABORT` and `LEAVE_ROOM` signals across the channel.
- **Navigation Lock (`popstate` + `<ConfirmExitModal />`):** Hardware back buttons and swipe-back gestures are trapped via state pushbacks, presenting an in-app tactical confirmation modal instead of blocked `window.confirm()` calls.
- **Anti Pull-to-Refresh:** Viewport CSS `overscroll-behavior: none` prevents accidental downward drag reloads that would tear down the WebRTC connection.

### 🖥️ Tactical Dual-HUD
- **Tactical Cyberpunk Dark Mode (Default):** Deep industrial `#09090B` canvas, razor-sharp 1px `zinc-800` borders, monospace technical typography (`JetBrains Mono`), and neon emerald `#10B981` status telemetry.
- **Tactical Daylight / E-Ink Light Mode:** Ultra-high contrast `#F4F4F5` canvas, dark zinc `#09090B` text, and crisp borders designed for intense sunlight environments.
- **Zero-Drop Theme Switcher:** Hot-swapping themes via `[ LIGHT | DARK ]` mutates root CSS classes (`class="dark"`) with zero socket reconnection and zero state reset.

---

## 2. The v2.0 Vision (Roadmap & Upcoming Features)

The next tactical evolution of Zer0Pass expands from 1-on-1 pipelines into an advanced, resilient decentralized data suite:

```text
 ┌────────────────────────────────────────────────────────────────────────┐
 │                      ZER0PASS v2.0 TACTICAL BLUEPRINT                  │
 ├────────────────────────────────────────────────────────────────────────┤
 │  [ Multi-Node Mesh ]      4-6 Peers, Selective Node Target Routing    │
 │  [ Auto-Hash Parity ]     CRC32/SHA-256 Checksum with Force-Save Mode  │
 │  [ Burn Vault ]           Self-destruct timer & forensic watermarking  │
 │  [ Secret Beam ]          End-to-End encrypted clipboard streaming    │
 │  [ Directory Bundle ]     Zero-compression on-the-fly tree streaming   │
 │  [ RAW Screen-Cast ]      Zero-cloud 4K 60FPS WebRTC desktop stream    │
 │  [ Resume-able P2P ]      Bit-level parity sync & stateful reconnection│
 └────────────────────────────────────────────────────────────────────────┘
```

1. **Multi-Node Mesh (4–6 Peers) & Selective Targeting:**
   - Transition from 1-on-1 tunnel to an in-room star/full mesh supporting 4–6 concurrent peer nodes.
   - **Selective Node Targeting:** Choose to broadcast files to all connected peers or beam packets exclusively to a specific peer UUID within the room.
2. **Auto-Hash Integrity Verification (CRC32 / SHA-256) & Force-Save:**
   - Parallel streaming hash computation on the fly during binary chunk transmission.
   - Bit-by-bit cryptographic integrity validation prior to file finalization, with an optional **Force-Save** override allowing extraction of partially corrupted or incomplete transfers.
3. **Burn-After-Read Vault & Dynamic Forensic Watermarking:**
   - Ephemeral vault mode for hyper-sensitive assets: files viewable only within an in-memory browser sandbox with configurable auto-destruction timers (e.g. 10s, 30s, 60s).
   - Dynamic forensic watermark canvas rendering peer ID, IP snippet, and timestamp across decrypted payloads to deter unauthorized photography or screen recording.
4. **Secret Beam (Instant Encrypted Clipboard-to-Clipboard):**
   - 1-click clipboard beam: pastes formatted passwords, private keys, API tokens, or 2FA seeds across peers, bypassing chat history and auto-clearing from target memory after 15 seconds.
5. **Drag-and-Drop Folder (On-the-Fly Zero-Compression Bundle):**
   - Drop nested directory structures directly into the dropzone.
   - Streams virtual file manifests and directory hierarchy over the DataChannel, recreating folder structures directly onto receiver disks via the File System Access API without overhead `.zip` compression.
6. **RAW Screen-Cast (Zero-Server 4K Screen Streaming):**
   - High-fidelity, low-latency screen casting via WebRTC `getDisplayMedia()` without passing video frames through a media server.
   - Supports 4K 60FPS local presentation, hardware diagnostic streaming, and real-time remote pointer coordination.
7. **Resume-able P2P Transfer (Stateful Block Parity Sync):**
   - Session interruption resilience: tracks 64KB block offsets and parity bitmaps.
   - If a peer disconnects momentarily (e.g., Wi-Fi roam), the pipe re-establishes via signaling and resumes transmission directly from the last verified block offset without re-sending the whole file.

---

## 3. Monorepo Project Structure

```text
project-2026/
├── .gitignore                     # Monorepo-wide ignore (node_modules, builds, secrets, IDEs)
├── README.md                      # Senior engineering documentation & architectural manual
│
├── docs/                          # Architectural specifications & security documents
│   ├── 01-PRD.md                  # PRD & SECTION 7: THE v2.0 ROADMAP (TACTICAL P2P SUITE)
│   ├── 02-DESIGN-SYSTEM.md        # Tactical Industrial Minimalist design system tokens
│   ├── 03-WORKFLOW-UI-UX.md       # State machines, user journeys & accessibility guidelines
│   ├── 04-AI-RULES.md             # Engineering guardrails & Tailwind v4 lock
│   ├── 05-SECURITY-AUDIT.md       # STRIDE Threat Model & Application Security audit
│   └── 06-CLEANUP-REFACTOR.md     # Code modularization & ESLint remediation report
│
├── zer0pass-client/               # React 19 Frontend Web Application
│   ├── index.html                 # Viewport config, anti-pull-to-refresh & font preload
│   ├── vite.config.ts             # Vite configuration with @tailwindcss/vite plugin
│   ├── package.json               # Client dependencies (React 19, Lucide, QRCode)
│   ├── README.md                  # Client-specific quickstart & component guides
│   └── src/
│       ├── App.tsx                # Master state controller, WebRTC engine & socket manager
│       ├── index.css              # Tailwind v4 import, custom scrollbar & tactical tokens
│       ├── components/
│       │   ├── ActionButton.tsx   # Mechanical tactile action button with variants & loading state
│       │   ├── TokenInput.tsx     # Monospace room token input with focus reticle
│       │   ├── FileQueueRow.tsx   # Per-item transfer progress bar with directional indicators
│       │   ├── ChatTerminalBox.tsx# Ephemeral encrypted live terminal with auto-scroll
│       │   ├── QrModal.tsx        # High-contrast tactical HUD QR code modal (Mode A only)
│       │   └── ConfirmExitModal.tsx# In-app navigation & disconnect confirmation modal
│       └── locales/
│           └── dictionary.ts      # Strictly typed 1:1 bilingual dictionary (EN & ID)
│
└── zer0pass-server/               # Lightweight WebSocket Signaling Relay
    ├── package.json               # Server dependencies (ws)
    ├── README.md                  # Server-specific runtime specifications
    └── server.js                  # Zero-log, zero-storage Node.js signaling daemon
```

---

## 4. Local Setup & Quickstart

### Prerequisites
- **Node.js:** `>= 18.0.0`
- **npm:** `>= 9.0.0`
- Modern WebRTC-compliant web browser (Chrome, Edge, Firefox, Safari)

### 1. Installation
Clone the repository and install dependencies in both packages:
```bash
# Clone repository
git clone https://github.com/your-username/zer0pass.git
cd zer0pass

# Install Signaling Server dependencies
cd zer0pass-server
npm install

# Install Client Frontend dependencies
cd ../zer0pass-client
npm install
```

### 2. Boot Signaling Daemon
In your first terminal tab:
```bash
cd zer0pass-server
node server.js
```
*Output: `[ZER0PASS // SIGNALING] Server listening on 0.0.0.0:8888`.*

### 3. Boot Client Application
In your second terminal tab:
```bash
cd zer0pass-client
npm run dev -- --host
```
*Output: `Local: http://localhost:5173 | Network: http://192.168.x.x:5173`.*

### 4. Cross-Device LAN Verification
1. Open `http://localhost:5173` on your workstation.
2. Click `[ INITIALIZE ROOM ]` to receive your 4-digit token (`ZP-XXXX`).
3. Click `[ SHOW QR ]` to reveal the tactical QR modal, or copy the URL.
4. Scan the QR code or navigate to `http://192.168.x.x:5173` on a secondary mobile device.
5. Tap `[ ESTABLISH LINK ]` on the receiver device.
6. The tunnel synchronizes (`CONNECTED // NODE_SYNCED`). Drag and drop files to stream them peer-to-peer at full LAN throughput!

---

## 5. Security Baseline & Technical Specifications

```text
┌───────────────────────────────────────┬────────────────────────────────────────┐
│ PARAMETER                             │ SPECIFICATION                          │
├───────────────────────────────────────┼────────────────────────────────────────┤
│ P2P Transport Protocol                │ WebRTC RTCDataChannel (SCTP over DTLS) │
│ Transport Encryption                  │ DTLS 1.3 with AES-256-GCM              │
│ Signaling Protocol                    │ WebSocket (RFC 6455) via Node.js 'ws'  │
│ NAT Traversal Protocol                │ STUN (stun:stun.l.google.com:19302)    │
│ Chunk Slicing Size                    │ 65,536 bytes (64 KB per packet)        │
│ Backpressure High-Water Mark          │ 524,288 bytes (512 KB threshold)       │
│ Single-File Maximum Ceiling (v1.0.0)  │ 1,073,741,824 bytes (1.0 GB)           │
│ UI State Throttling Interval          │ 120 ms (Smooth 60 FPS DOM performance) │
│ Client Framework                      │ React 19 + TypeScript + Vite           │
│ Styling Architecture                  │ Tailwind CSS v4 (@tailwindcss/vite)    │
│ Iconography Library                   │ Lucide React (100% SVG Components)     │
│ Localization Support                  │ Bilingual 1:1 Strict (English & Indo)  │
└───────────────────────────────────────┴────────────────────────────────────────┘
```

### STRIDE Security Audit Verification
As audited in [`docs/05-SECURITY-AUDIT.md`](docs/05-SECURITY-AUDIT.md):
- **Spoofing:** **AMAN / BERSIH** — Max 2-peer hard ceiling per room (`ROOM_FULL`); single-use token destroyed on exit.
- **Tampering:** **AMAN / BERSIH** — DTLS 1.3 + AES-256-GCM cipher suite natively enforced by browser WebRTC stack.
- **Repudiation:** **AMAN / BERSIH** — Zero log retention on server, zero database, zero disk writes.
- **Information Disclosure:** **AMAN / BERSIH** — 4-digit ephemeral room tokens locked upon connection; credentials purged on tab close.
- **Denial of Service:** **AMAN / BERSIH** — 1 GB client limit, 512 KB backpressure threshold, immediate `URL.revokeObjectURL()` garbage collection.
- **Elevation of Privilege:** **AMAN / BERSIH** — Chat messages rendered as pure JSX string literals; zero `dangerouslySetInnerHTML`.

---

## 🛠️ Verification & Quality Gates

Run automated validation suites to verify complete code and architectural integrity:

```bash
# Verify client code cleanliness and React 19 hook safety
cd zer0pass-client
npm run lint

# Verify TypeScript type correctness and Vite compilation
npm run build

# Verify Node.js signaling server syntax
cd ../zer0pass-server
node -c server.js
```

---

## 📄 License

This project is licensed under the **MIT License**.  
Engineered for absolute privacy, zero third-party telemetry, and sovereign data exchange.

<div align="center">
  <sub>ZER0PASS // TACTICAL EPHEMERAL DATA PIPELINE</sub>
</div>
