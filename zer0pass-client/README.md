# Zer0Pass — Client Frontend (`zer0pass-client`)

> Ephemeral WebRTC P2P Client built with React 19, TypeScript, Vite, and Tailwind CSS v4.

For complete monorepo architecture, security audit, and protocol specifications, see the [Root README.md](../README.md).

---

## Tech Stack & Dependencies

- **Framework:** [React 19](https://react.dev/) (`react`, `react-dom`)
- **Language:** [TypeScript](https://www.typescriptlang.org/) (strict mode)
- **Bundler:** [Vite](https://vitejs.dev/) with `@tailwindcss/vite`
- **Styling:** [Tailwind CSS v4](https://tailwindcss.com/)
- **Icons:** [lucide-react](https://lucide.dev/)
- **QR Code:** `qrcode.react` (SVG renderer)

---

## Source Code Organization

```text
src/
├── App.tsx                  # Master state controller, Multi-Peer Mesh, DataChannel & socket manager
├── index.css                # Tailwind v4 import & custom scrollbar utilities
├── components/
│   ├── ActionButton.tsx     # Primary/secondary/danger action button with loading state
│   ├── BurnVaultModal.tsx   # RAM-only Burn-After-Read viewer with zeroing & focus shield
│   ├── ChatTerminalBox.tsx  # Ephemeral chat with Secret Beam one-time read messages
│   ├── ClearQueueModal.tsx  # Selective queue cleanup confirmation modal
│   ├── ConfirmExitModal.tsx # In-app navigation & disconnect confirmation modal
│   ├── FileQueueRow.tsx     # Transfer progress row with pause/resume & CRC32 audit details
│   ├── QrModal.tsx          # QR code modal for quick LAN pairing (Mode A)
│   └── TokenInput.tsx       # Monospace room token input
├── utils/
│   ├── folderArchive.ts     # Uncompressed ZIP (STORE) folder bundler
│   ├── integrity.ts         # Streaming IEEE 802.3 CRC32 & executable detector
│   └── protocol.ts          # Multiplexed framing helpers, token validation & byte formatting
└── locales/
    └── dictionary.ts        # Strictly typed 1:1 bilingual dictionary (EN & ID)
tests/
└── utils.test.ts            # Unit tests (integrity, protocol framing, folder archive)
```

---

## Configuration

Copy `.env.example` to `.env` if deploying behind a custom signaling endpoint:

```env
VITE_SIGNALING_URL=wss://signal.your-domain.com
```

Leave empty during local development to auto-detect `ws://<hostname>:8888`.

---

## Available Scripts

```bash
# Start local development server with LAN host exposure
npm run dev

# Run TypeScript type checks
npx tsc --noEmit

# Run ESLint validation
npm run lint

# Run unit tests (CRC32, binary framing, token validation, ZIP STORE)
npm test

# Compile TypeScript and bundle production assets
npm run build

# Preview production build locally
npm run preview
```

---

## Strict Architectural Rules

As defined in [`04-AI-RULES.md`](../docs/04-AI-RULES.md):
- **Tailwind v4 Lock:** Do not downgrade or add `tailwind.config.js`. Styling is governed by `@import "tailwindcss";` in `src/index.css`.
- **Localization Guard:** Do not hardcode UI strings in components. All strings must be registered in `src/locales/dictionary.ts` under both `EN` and `ID`.
- **Iconography Guard:** Use only official components from `lucide-react`. No raw unicode emojis or inline manual SVGs.
