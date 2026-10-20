# 02 - DESIGN SYSTEM & VISUAL TOKENS
**Project:** Zer0Pass (v1.0.0 - MVP)  
**Role:** Senior Product Designer  
**Aesthetic:** Tactical Industrial Minimalist  

---

## 1. Design Principles (3 Aturan Utama)
1. **Tactical Instrument Utility:** Antarmuka diperlakukan sebagai panel instrumen perangkat keras teknis, bukan halaman pemasaran SaaS. Fokus mutlak pada keterbacaan status jaringan dan kontrol eksekusi.
2. **High Information Density:** Mengutamakan kepadatan informasi dalam satu layar (*viewport*) dengan *padding* terukur dan garis pembatas tegas (`1px`), meminimalkan kebutuhan *scrolling*.
3. **Zero Visual Friction:** Menghapus seluruh elemen dekoratif yang tidak memiliki fungsi teknis (tanpa *loading screen* kosmetik, tanpa ilustrasi pemanis, tanpa animasi lambat).

## 2. Visual Direction & Mandat Desain Tegas (Anti-Default Generik)
- **Mood & Referensi Visual:** Terminal perangkat keras militer, antarmuka *network analyzer* (Wireshark CLI), dan instrumen *hardware* Teenage Engineering.
- **Gaya yang Dilarang Keras (Anti-AI Template):**
  - Dilarang menggunakan *gradient background* (terutama gradasi ungu/biru/cyan khas *template* AI).
  - Dilarang menggunakan sudut membulat besar (`rounded-lg`, `rounded-xl`, `rounded-2xl`, `rounded-full` pada kontainer).
  - Dilarang menggunakan efek *neon drop-shadow* tebal atau *glassmorphism* blur berlebihan yang mengaburkan batas elemen.
- **Alasan Fungsional Pemilihan Warna & Tipografi:**
  - **Latar Hitam Industrial (`#09090B`):** Dipilih untuk meminimalkan kelelahan mata (*eye strain*) pada penggunaan ruang gelap dan membuat indikator status koneksi langsung menonjol secara visual.
  - **Aksen Hijau Fungsional (`#10B981`):** Dipilih karena secara psikologis dan teknis di dunia jaringan merepresentasikan jalur pipa aktif (*active pipe / link established*).
  - **Tipografi Monospace (`JetBrains Mono`):** Wajib digunakan karena setiap karakter memiliki lebar identik, memastikan token kamar (`ZP-XXXX`), perhitungan *bytes*, dan persentase *progress bar* tidak bergeser (*jitter*) saat nilainya berubah secara *real-time*.

## 3. Design Tokens (Variabel Visual Mutlak)

### A. Palet Warna (HEX Pasti & Tailwind Dual-Theme Mapping)
| Token Role | Dark Mode (Default) | Daylight / E-Ink Mode | Tailwind Mapping | Penggunaan Fungsional |
| :--- | :--- | :--- | :--- | :--- |
| **Base Canvas** | `#09090B` | `#F4F4F5` | `bg-zinc-100 dark:bg-zinc-950` | Latar belakang kanvas utama layar |
| **Surface Panel** | `#18181B` | `#FFFFFF` | `bg-white dark:bg-zinc-900/60` | Panel instrumen, control box, kartu modal |
| **Sub-panel / Input** | `#09090B` | `#FAFAFA` | `bg-zinc-50 dark:bg-zinc-950` | Area input token, chat history, info strip |
| **Border / Divider** | `#27272A` | `#E4E4E7` / `#D4D4D8` | `border-zinc-200 dark:border-zinc-800` | Garis pemisah struktural 1px (`divide`, `border`) |
| **Border Container** | `#3F3F46` | `#D4D4D8` | `border-zinc-300 dark:border-zinc-700/90` | Batas luar kontainer utama & card |
| **Text Primary** | `#F4F4F5` | `#09090B` | `text-zinc-900 dark:text-zinc-100` | Judul panel, nilai metrik aktif, teks input |
| **Text Secondary** | `#A1A1AA` | `#52525B` | `text-zinc-600 dark:text-zinc-400` | Deskripsi teknis, pesan chat lawan |
| **Text Muted** | `#71717A` | `#71717A` | `text-zinc-500 dark:text-zinc-500` | Label parameter (`SESSION_TOKEN`, `ARCHITECTURE`) |
| **Accent Primary** | `#10B981` | `#047857` / `#059669` | `text-emerald-700 dark:text-emerald-400` | Tombol utama, active mesh, token PIN, link status |
| **Accent Border** | `#10B981` (50%) | `#059669` (60%) | `border-emerald-600/60 dark:border-emerald-500/50` | Garis aksen aktif, retikulum, input focus |
| **Accent Light Surface** | `#022C22` (10%) | `#ECFDF5` | `bg-emerald-50/40 dark:bg-emerald-950/10` | Latar aktif box waiting & highlight card |
| **Status Warning** | `#F59E0B` | `#B45309` | `text-amber-700 dark:text-amber-400` | Status handshake / transfer progress |
| **Status Danger** | `#EF4444` | `#B91C1C` | `text-red-700 dark:text-red-400` | Banner error, abort button, exit guard |
| **Danger Surface** | `#450A0A` (30%) | `#FEF2F2` | `bg-red-50 dark:bg-red-950/30` | Latar error banner & konfirmasi exit |

### B. Skala Tipografi (Typography Scale)
- **Font Family:** `JetBrains Mono`, `monospace` (Utama untuk seluruh UI teknis) & `Inter`, `sans-serif` (Opsional hanya untuk paragraf deskripsi).
- **Scale Ukuran:**
  - `xs` — **12px (`0.75rem`)** / Line-height `16px`: Label metrik, *badge* `P2P_TX`, *timestamp chat*.
  - `sm` — **14px (`0.875rem`)** / Line-height `20px`: Teks tubuh utama, daftar *file*, pesan *chat*, tombol.
  - `base` — **16px (`1rem`)** / Line-height `24px`: Header seksi (`01 // OUTBOUND_NODE`) dan *input* token.
  - `xl` — **20px (`1.25rem`)** / Line-height `28px`: Angka nilai `SESSION_TOKEN` (`ZP-5495`).

### C. Skala Jarak (Spacing Scale), Border-Radius & Shadow
- **Spacing Scale:** Menggunakan kelipatan `4px` (`0.25rem`):
  - `p-2` (`8px` / `0.5rem`): Jarak dalam *badge* dan tombol kecil.
  - `p-4` (`16px` / `1rem`): Jarak dalam kotak status, item antrean *file*, dan *telemetry footer*.
  - `p-6` (`24px` / `1.5rem`): Jarak dalam (*padding*) panel utama kiri dan kanan.
- **Border Radius:** Maksimal `0px` (`rounded-none`) untuk kontainer utama, dan `2px` (`rounded-sm`) untuk tombol, *badge*, serta kotak *input*.
- **Border Contrast:** Kontainer utama menggunakan `border-zinc-700/90` (bukan `border-zinc-800`) untuk batas tegas antarpanel. Header panel aksen menggunakan `border-b border-emerald-500/30`. Sub-elemen non-interaktif tetap menggunakan `border-zinc-800/80`.
- **Shadow System (Hard-Edge Tactical Glow):**
  - `shadow-none` untuk elemen dekoratif non-interaktif dan panel statis.
  - **Panel Container:** `shadow-[0_0_25px_rgba(0,0,0,0.85)]` — kedalaman kontrast hitam industrial.
  - **Tactical Glow (Hover Accent):** `shadow-[0_0_16px_rgba(16,185,129,0.55)]` — digunakan *hanya* pada elemen interaktif utama saat *state hover* (tombol *primary*/*secondary*, input terfokus).
  - **Hard Offset:** `shadow-[3px_3px_0px_#18181B]` — offset bayangan siku kaku sebagai efek "kedalaman mekanis" pada tombol penting.
  - **Dilarang:** *Drop-shadow* neon blur berlebihan dengan `blur()` filter pada kontainer panel — tetap menggunakan kontras *border* 1px.
- **Transition Speed (Animasi Mekanis Snappy):**
  - Elemen interaktif menggunakan `transition-all duration-100 ease-out` (75–120 ms) untuk respons klik yang terasa mekanis dan instan.
  - Pemisahan mode UI (Mode A → Mode B) menggunakan `transition-all duration-[120ms]`.
  - Dilarang menggunakan `duration-300` atau lebih lambat pada elemen *action* kritis.
- **Custom Industrial Scrollbar:** Area *scroll* (antrean file, terminal chat) wajib menggunakan class utility `.industrial-scrollbar` yang didefinisikan di `src/index.css`:
  - Lebar tipis kaku: `5px`.
  - *Track* hitam pekat `#09090B` dengan border kiri `1px solid #27272A`.
  - *Thumb* kotak tajam (`border-radius: 0`), warna `#27272A` berubah menjadi `#10B981` (hijau neon) saat *hover* aktif.

## 4. Component Library Specification (Aturan Komponen & Props)
**LARANGAN MUTLAK:** Dilarang membuat komponen duplikat di luar spesifikasi di bawah ini. Seluruh ikon wajib diimpor dari `lucide-react` (`size={16}` atau `size={18}`, `strokeWidth={1.75}`).

1. **`ActionButton` (Tombol Eksekusi):**
   - *Props:* `{ label: string; icon: LucideIcon; variant: 'primary' | 'secondary' | 'danger'; disabled?: boolean; isLoading?: boolean; onClick: () => void }`
   - *Conditions:* `primary` (`bg-emerald-500 text-zinc-950 hover:bg-emerald-400`), `secondary` (`bg-zinc-900 border border-zinc-700 text-zinc-200 hover:bg-zinc-800`), `disabled` (`opacity-40 cursor-not-allowed`).
2. **`TokenInput` (Input Kode Kamar & Chat):**
   - *Props:* `{ value: string; onChange: (val: string) => void; placeholder: string; prefixIcon: LucideIcon; error?: string; disabled?: boolean }`
   - *Conditions:* Fokus menampilkan `border-emerald-500 ring-1 ring-emerald-500/30`. Error menampilkan `border-red-500 text-red-400`.
3. **`FileQueueRow` (Baris Antrean File):**
   - *Props:* `{ fileName: string; fileSize: number; progress: number; status: 'QUEUED' | 'TRANSFERRING' | 'COMPLETED' | 'FAILED'; direction: 'OUTBOUND' | 'INBOUND' }`
   - *Visual:* Menampilkan ikon arah (`ArrowUpRight` / `ArrowDownLeft`), nama *file* (`truncate`), ukuran dalam MB, dan *bar* horizontal tipis (`h-1.5 bg-zinc-800` dengan isi `bg-emerald-500`).
4. **`ChatTerminalBox` (Panel Pesan Ephemeral):**
   - *Props:* `{ messages: ChatMessage[]; onSendMessage: (text: string) => void; isConnected: boolean }`
   - *Visual:* Area *scroll* vertikal (`h-64 overflow-y-auto font-mono text-xs`) dengan format baris `[HH:MM:SS] <PEER/SELF>: isi pesan`.
5. **`QrModal` (Tactical HUD QR Code Modal):**
   - *Props:* `{ isOpen: boolean; roomToken: string; joinUrl: string; onClose: () => void; t: TranslationSchema['qrModal'] }`
   - *Kondisi Render:* Hanya dapat dibuka pada Mode A saat Transmitter menunggu peer (`AWAITING_PEER`). Jika `phase === 'CONNECTED'` atau `!isOpen`, return `null`. Tombol pemicu QR modal DILARANG tampil di Mode B.
   - *Backdrop:* `fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-[2px] animate-mode-snap`. Klik di luar area modal atau tekan `Escape` menutup modal.
   - *Container:* `bg-zinc-950 border border-emerald-500/60 shadow-[0_0_30px_rgba(16,185,129,0.25)] p-6 max-w-sm w-full mx-4 relative`. Dekorasi 4 siku taktis (`border-t-2 border-l-2 border-emerald-400 w-3 h-3`) di keempat pojok.
   - *QR Code:* `<QRCodeSVG value={joinUrl} size={200} level="M" includeMargin={true} bgColor="#F4F4F5" fgColor="#09090B" />`. Pastikan latar terang dan titik gelap agar kamera iOS/Android dapat memindai instan.
   - *Footer Info:* Tampilkan label `TARGET_NODE: {roomToken}` dan URL singkat di bawah QR.
   - *Sumber:* `npm package qrcode.react`.
6. **`ConfirmExitModal` (Tactical Exit Confirmation Modal):**
   - *Props:* `{ isOpen: boolean; onClose: () => void; onConfirm: () => void; t: TranslationSchema['confirmExitModal'] }`
   - *Kondisi Render:* Menggantikan dialog native `window.confirm()` yang diblokir oleh browser mobile WebKit Safari/Chrome selama event navigasi `popstate` (tombol Back / swipe-back), reload shortcut (`F5`, `Ctrl+R`, `Cmd+R`), serta tombol `[ DISCONNECT ]` di UI.
   - *Visual:* `bg-zinc-950 border border-red-500/60 shadow-[0_0_30px_rgba(239,68,68,0.25)]` dengan 4 siku retikulum merah militer, ikon `ShieldAlert` dan `AlertTriangle`, tombol bahaya merah `[ DISCONNECT & EXIT ]`, dan tombol sekunder `[ RESUME SESSION ]`.
7. **`SessionInfoStrip` (Mode B Active Strip):**
   - *Spesifikasi:* Terletak di bagian bawah panel kanan pada Mode B (`CONNECTED`).
   - *Elemen:* Menampilkan teks Room ID aktif (`ZP-XXXX`), indikator status enkripsi (`TLS 1.3 DIRECT` dengan ikon `Lock`), badge peran (`TRANSMITTER` / `RECEIVER`), dan tombol taktis `[ DISCONNECT / PUTUSKAN JALUR ]` berikon `Unplug`.
   - *Larangan:* Tombol `[ COPY LINK ]` dan `[ QR ]` DIHAPUS TOTAL dari strip ini untuk menjaga integritas kapasitas ruangan 1-on-1.
8. **`ReceiverDeepLinkBanner` (Mode A Inbound Highlight):**
   - *Spesifikasi:* Banner taktis berlatar `bg-emerald-50 dark:bg-emerald-950/30` dengan border aksen hijau menyala `border-emerald-600/50 dark:border-emerald-500/50` dan animasi *pulse*, memuat ikon `Zap` dan pesan `LINK DETECTED — TAP BUTTON BELOW TO CONNECT` (atau `TAUTAN TERDETEKSI — KETUK TOMBOL DI BAWAH UNTUK MASUK`).
   - *Pemicu:* Muncul seketika saat halaman dibuka dengan parameter `?room=ZP-XXXX` atau `?join=ZP-XXXX`, mengarahkan fokus visual pengguna untuk melakukan 1x User Gesture pada tombol `[ ESTABLISH LINK ]`.

## 5. Accessibility (A11y)
- **Rasio Kontras:** Teks utama (`#F4F4F5`) di atas latar (`#09090B`) memiliki rasio kontras **18.1:1** (melampaui standar AAA). Teks hijau (`#10B981`) di atas latar gelap memiliki rasio **8.4:1** (lulus AAA).
- **Focus Order (Urutan Fokus Tab):** Kiri-ke-kanan, atas-ke-bawah: (1) Tombol Initialize / Copy Token -> (2) Area Pilih File -> (3) Input Room Token / Input Chat -> (4) Tombol Establish Link / Send Chat.
- **Navigasi Keyboard:** Tombol `Enter` pada kolom *input* token wajib langsung memicu `Establish Link`. Tombol `Enter` pada kolom *input chat* wajib langsung mengirim pesan.
- **Atribut ARIA:**
  - Indikator status koneksi wajib menggunakan `aria-live="polite"` agar perubahan status (`AWAITING_PEER` -> `NODE_SYNCED`) terbaca oleh *screen reader*.
  - *Progress bar* pengiriman *file* wajib menyertakan `role="progressbar"`, `aria-valuenow`, `aria-valuemin="0"`, dan `aria-valuemax="100"`.

## 6. Terminal Localization System (EN | ID) & Dynamic Disconnect
- **Tactical Language Toggle `[ EN | ID ]`:**
  - **Penempatan:** Top System Bar / Header sejajar dengan `NET_STATUS` dan `TLS 1.3 DIRECT`.
  - **Aestetika:** Monospace polos tanpa ikon bendera negara (`[ EN | ID ]`).
  - **Visual State:** Bahasa aktif: `text-emerald-400 font-bold`. Bahasa tidak aktif: `text-zinc-500 hover:text-zinc-300 cursor-pointer`. Delimiter kurung siku & pemisah: `text-zinc-600` / `text-zinc-700`.
  - **Persistensi State:** Disimpan di `localStorage.setItem('zp_lang', lang)` dengan inisialisasi awal membaca `localStorage.getItem('zp_lang')` (default: `'EN'`).
- **Kunci Skema TypeScript Ketat (Zero Hardcoded Strings):**
  - Seluruh teks UI, label tombol, role badge, instruksi dropzone, pesan chat default, hingga template error sistem disimpan di `src/locales/dictionary.ts`.
  - Skema tipe dikunci via `export type TranslationSchema = typeof EN;` dan `export const ID: TranslationSchema = { ... }`.
  - Menjamin kepatuhan 1:1 saat kompilasi (`npm run build` langsung gagal jika ada kunci kamus yang tertinggal atau tidak sinkron).
  - Pesan error disimpan dalam bentuk reaktif `ErrorDescriptor` (`{ key: ErrorKey; param?: string } | { raw: string }`) sehingga banner error yang sedang aktif langsung berganti bahasa secara instan saat toggle `[ EN | ID ]` ditekan.
- **Sinkronisasi Pemutusan Koneksi (Dynamic Auto-Exit):**
  - Saat salah satu peer menekan tombol disconnect / terminate session, sinyal instan `PEER_ABORT` dikirim via DataChannel dan `LEAVE_ROOM` dikirim via WebSocket ke signaling server.
  - Peer lawan yang mendeteksi `PEER_ABORT`, `PEER_DISCONNECTED`, `dataChannel.onclose`, atau `pc.onconnectionstatechange` (`'failed' | 'disconnected' | 'closed'`) otomatis me-reset seluruh state WebRTC dan kembali ke Mode A secara dinamis tanpa refresh halaman, disertai banner notifikasi error yang terlokalisasi.

## 7. Tactical Daylight (E-Ink) Mode & Visual HUD Toggle
- **Tactical Theme Toggle `[ LIGHT | DARK ]` / `[ TERANG | GELAP ]`:**
  - **Penempatan:** Header bar bagian kanan atas, berdampingan rapi dengan toggle bahasa `[ EN | ID ]` dan indikator status jaringan.
  - **Interaksi:** Mengubah state tema `'dark' | 'light'` tanpa me-reload halaman atau mengganggu jalur pipa WebRTC.
  - **Sinkronisasi DOM:** Dikendalikan melalui class `.dark` pada `document.documentElement` (`<html class="dark">`). Pada Tailwind v4, direktif `@custom-variant dark (&:where(.dark, .dark *));` di `src/index.css` memastikan seluruh varian `dark:` aktif secara deterministik.
  - **Persistensi State:** Disimpan di `localStorage ('zp_theme')` dengan default `'dark'` untuk pengguna baru, memastikan identitas utama Cyberpunk tetap terjaga saat pertama kali membuka aplikasi.
- **Rasio Kontras & Tipografi di Light Mode:**
  - Latar kanvas menggunakan abu-abu instrumen `#F4F4F5` (`bg-zinc-100`) dan kontainer panel putih solid `#FFFFFF` (`bg-white`) dengan garis pemisah industrial `#E4E4E7` (`border-zinc-200`) dan `#D4D4D8` (`border-zinc-300`).
  - Teks primer menggunakan `#09090B` (`text-zinc-900`) memberikan rasio kontras **18.1:1** (melebihi standar WCAG AAA).
  - Teks aksen hijau fungsional beralih dari `text-emerald-400` ke `text-emerald-700` (`#047857`) pada latar terang untuk menjamin keterbacaan tajam dan rasio kontras > 4.5:1.
  - Teks peringatan menggunakan `text-amber-700` dan teks bahaya menggunakan `text-red-700` dengan latar permukaan alert lembut `bg-red-50 border-red-300`.
- **Adaptasi Scrollbar & Elemen Taktis:**
  - Utility `.industrial-scrollbar` secara dinamis menyesuaikan warna track (`#F4F4F5` di Light Mode, `#09090B` di Dark Mode) dan warna thumb (`#D4D4D8` dengan border `#059669` di Light Mode, `#27272A` dengan border `#10B981` di Dark Mode).
  - Bayangan panel beralih dari neon glow berat menjadi bayangan industrial tipis (`shadow-sm` / `shadow-xs`) untuk menjaga estetika E-Ink yang bersih dan tidak silau di siang hari.

## 8. Universal Mobile-First Viewport Matrix (320px - Desktop) & Anti-Clipping Tokens
Untuk memastikan antarmuka 100% responsif dan siap pakai pada seluruh spektrum perangkat mobile (dari layar kecil 320px–375px seperti iPhone SE dan Galaxy Fold, Android standar 390px–412px, hingga desktop layar lebar), ditetapkan aturan token responsif mutlak:

### A. Viewport & Overflow Guard (Native Mobile Scroll Architecture)
- **Root Enclosure Hierarchy (Unblocked Hardware Scroll):**
  - `html`: `width: 100%; min-height: 100%; overflow-x: hidden; overflow-x: clip; overscroll-behavior-y: contain; -webkit-text-size-adjust: 100%;` — mematikan tarikan *pull-to-refresh* Chrome Android secara efektif di tingkat root viewport tanpa mematikan scrolling alami dokumen, dan mencegah *horizontal overflow* via `clip` tanpa menciptakan *nested scroll trap*.
  - `body`: `width: 100%; min-height: 100dvh; margin: 0; padding: 0;` — sepenuhnya bebas dari `overflow-x: hidden`, `touch-action`, maupun `overscroll-behavior`, sehingga event sentuh (*touch panning*) dapat langsung dialirkan ke *native window scroller* browser perangkat tanpa freeze.
  - `#root`: `width: 100%; min-height: 100dvh; display: flex; flex-direction: column;` — bebas dari penguncian overflow berlapis.
- **Natural Vertical Flow:** Kontainer utama kartu kontrol panel (`w-full max-w-4xl`) tidak menggunakan `overflow-hidden` pembatas yang mematikan scroll. Wrapper menggunakan `min-h-dvh w-full flex flex-col justify-start lg:justify-center items-center pb-12 sm:pb-8` sehingga seluruh area hingga telemetry footer dapat di-scroll secara mulus di layar ponsel sekecil 320px.
- **Grid & Flex Child Guard:** Setiap elemen anak dalam kontainer CSS Grid dan Flexbox wajib menyertakan kelas `min-w-0` untuk meniadakan perilaku bawaan CSS di mana elemen flex/grid menolak menyusut melebihi konten instrinsiknya (*flex item min-width: auto*).

### B. Anti Auto-Zoom iOS Safari & Input Ergonomics
- **Ukuran Font Input Minimal 16px (`text-base sm:text-sm`):** iOS Safari secara otomatis memperbesar (*auto-zoom*) halaman ketika elemen `<input>` dengan font < 16px menerima fokus keyboard, yang merusak layout instrumen taktis. Seluruh input teks (`TokenInput`, `ChatTerminalBox`) wajib menggunakan `text-base sm:text-sm` (16px di layar sentuh mobile, 14px di desktop) dan `w-full min-w-0`.

### C. Touch Target Ergonomics & Centered Tactical PIN Architecture
- **Area Sentuh Minimal (`min-h-[42px]`):** Semua tombol interaktif utama (`ActionButton`, tombol Trinitas Akses `Copy Link`, `Show QR`, tombol kirim chat, dan tombol modal konfirmasi) memiliki tinggi area sentuh minimal `42px` agar nyaman disentuh jari tanpa salah tekan (*fat-finger prevention*).
- **Text Wrapping & Containment:** Teks tombol wajib menggunakan `text-center leading-tight break-words px-3 py-2.5 sm:px-4` untuk mencegah teks menembus batas tombol pada layar 320px.
- **Proporsi & Keselarasan Kartu PIN Taktis (Mobile & Desktop):**
  - Menggunakan format vertikal simetris `flex flex-col items-center justify-center text-center p-3.5 sm:p-4 rounded-sm`.
  - Teks token PIN `ZP-XXXX` menggunakan ukuran proporsional `text-2xl sm:text-3xl font-black text-emerald-700 dark:text-emerald-400 tracking-wider font-mono select-all whitespace-nowrap` (bebas dari `break-all` dan bebas dari font raksasa `lg:text-4xl`).
  - Label instruksi salin `[ CLICK_TO_COPY_PIN ]` / `[ KLIK_UNTUK_SALIN_PIN ]` diletakkan di bawah PIN dengan lebar penuh sehingga teks panjang bahasa Indonesia tidak berdesakan atau terpotong pada layar ponsel, dan berubah menjadi badge hijau `✓ PIN_COPIED` / `✓ PIN_TERSALIN` saat ditekan.

### D. Modal Safe Bounds
- **Backdrop & Container Padding:** Seluruh modal (`QrModal`, `ConfirmExitModal`) menggunakan padding backdrop `p-3 sm:p-4` dengan batas kontainer `w-full max-w-[92vw] sm:max-w-md max-h-[90dvh] overflow-y-auto p-4 sm:p-6 min-w-0`.
- **Responsive QR Frame:** Bingkai QR Code dikunci proporsional dengan `w-full max-w-[200px] sm:max-w-[224px] aspect-square mx-auto flex items-center justify-center` dengan SVG QR yang dapat diskalakan (`className="w-full h-full max-w-full max-h-full"`). URL deep link di bawah QR menggunakan `break-all text-[11px]`.
- **Modal Action Stacking:** Tombol aksi pada modal diatur bertumpuk vertikal pada mobile (`flex-col-reverse sm:flex-row gap-2 w-full min-w-0`) dengan tombol batalkan/resume mudah dijangkau satu tangan.