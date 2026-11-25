## Summary

Describe what this pull request changes and why.

- Related issue (if applicable):

## Type of Change

- [ ] Bug fix (`fix`)
- [ ] New feature (`feat`)
- [ ] Security hardening (`fix` / `security`)
- [ ] Tests (`test`)
- [ ] CI / tooling / hygiene (`ci` / `chore`)
- [ ] Documentation (`docs`)

## Verification Checklist

### Client (`zer0pass-client`)
- [ ] `npx tsc --noEmit` passes with 0 errors
- [ ] `npm run lint` passes with 0 errors/warnings
- [ ] `npm test` passes 100%
- [ ] `npm run build` succeeds cleanly

### Server (`zer0pass-server`)
- [ ] `node --check server.js` passes
- [ ] `npm test` passes 100%

### Hygiene & Security
- [ ] No real `.env`, API keys, private keys, or `node_modules/` staged or committed
- [ ] Zero emojis in modified code, documentation, or config files
- [ ] Any new user-facing strings are added to both `EN` and `ID` in `zer0pass-client/src/locales/dictionary.ts`
- [ ] Relevant docs (`README.md`, `SECURITY.md`, or `docs/`) updated if behavior changed
