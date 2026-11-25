# Contributing to Zer0Pass

Thank you for your interest in improving Zer0Pass. This document describes the contribution workflow and quality requirements for both `zer0pass-client` and `zer0pass-server`.

---

## Development Workflow

1. Fork the repository and create a topic branch from `main`:
   ```bash
   git checkout -b feat/your-change
   ```
2. Keep changes focused and modular. Avoid mixing unrelated refactors with bug fixes or features.
3. Follow the bilingual UI mandate: any user-facing strings in `zer0pass-client` must be registered in `src/locales/dictionary.ts` under both `EN` and `ID` without hardcoded copy in components.
4. Keep documentation, code comments, and commit messages free of emojis.
5. Never commit real `.env` files, private keys (`*.pem`, `*.key`), certificates, or build artifacts (`dist/`, `dist-test/`, `node_modules/`).

---

## Conventional Commits

All commits must follow the [Conventional Commits](https://www.conventionalcommits.org/) specification:

- `feat(client): ...` — New client feature
- `fix(server): ...` — Bug or security fix in signaling server
- `fix(client): ...` — Bug fix in frontend or WebRTC protocol
- `test: ...` — Adding or updating automated tests
- `ci: ...` — CI workflow or repository automation changes
- `chore: ...` — Configuration, build scripts, or hygiene updates
- `docs: ...` — Documentation updates

---

## Required Verification Before Opening a Pull Request

Every pull request must pass all checks locally and in CI:

### Client (`zer0pass-client`)

```bash
cd zer0pass-client
npm ci
npx tsc --noEmit
npm run lint
npm test
npm run build
```

### Server (`zer0pass-server`)

```bash
cd zer0pass-server
npm ci
node --check server.js
npm test
```

See [SECURITY.md](./SECURITY.md) if you are reporting a security vulnerability instead of submitting a regular pull request.
