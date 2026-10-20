# Zer0Pass — Client Frontend (`zer0pass-client`)

> Tactical Industrial Minimalist WebRTC Client built with React 19, TypeScript, Vite, and Tailwind CSS v4.

For complete monorepo architecture, security audit, and protocol specifications, see the [Root README.md](../README.md).

---

## 🛠️ Tech Stack & Dependencies

- **Framework:** [React 19](https://react.dev/) (`react`, `react-dom`)
- **Language:** [TypeScript](https://www.typescriptlang.org/) (strict mode)
- **Bundler:** [Vite 6](https://vitejs.dev/) with `@tailwindcss/vite`
- **Styling:** [Tailwind CSS v4](https://tailwindcss.com/)
- **Icons:** [lucide-react](https://lucide.dev/) (Strict SVG components)
- **QR Code:** `qrcode.react` (SVG renderer)

---

## 📁 Source Code Organization

```text
src/
├── App.tsx                # Master state controller, WebRTC DataChannel & socket manager
├── index.css              # Tailwind v4 import, custom industrial-scrollbar & tactical tokens
├── components/
│   ├── ActionButton.tsx   # Mechanical tactile action button with variants & loading state
│   ├── TokenInput.tsx     # Monospace room token input with focus reticle
│   ├── FileQueueRow.tsx   # Per-item transfer progress bar with directional indicators
│   ├── ChatTerminalBox.tsx# Ephemeral encrypted live terminal with auto-scroll
│   ├── QrModal.tsx        # High-contrast tactical HUD QR code modal (Mode A only)
│   └── ConfirmExitModal.tsx# In-app navigation & disconnect confirmation modal
└── locales/
    └── dictionary.ts      # Strictly typed 1:1 bilingual dictionary (EN & ID)
```

---

## 🚀 Available Scripts

In this directory, you can run:

```bash
# Start local development server with LAN host exposure
npm run dev

# Run ESLint validation
npm run lint

# Compile TypeScript and bundle production assets
npm run build

# Preview production build locally
npm run preview
```

---

## 🛡️ Strict Architectural Rules

As defined in [`04-AI-RULES.md`](../docs/04-AI-RULES.md):
- **Tailwind v4 Lock:** Do not downgrade or add `tailwind.config.js`. Styling is governed by `@import "tailwindcss";` in `src/index.css`.
- **Localization Guard:** Do not hardcode UI strings in components. All strings must be registered in `src/locales/dictionary.ts` under both `EN` and `ID`.
- **Iconography Guard:** Use only official components from `lucide-react`. No raw unicode or inline manual SVGs.
