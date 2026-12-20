# Cabe a cadeira?

**Live:** https://francisko-rezende.github.io/cadeira-vr/ — open it on the phone.

A one-page web AR tool. It places a wheelchair-sized box, at real scale, on the floor through the phone's camera, so you can walk it to a doorway and see whether the chair fits.

- **Android:** Chrome, using our own WebXR mode (`src/ar.js`): the box starts 1.2 m ahead, snaps to the floor once hit-testing finds it (with a soft shadow under it), and is placed by hand: it can follow the phone or be fixed in place, and hold-to-repeat buttons move, rotate and fine-tune its height. A "modo simples" link opens `<model-viewer>`'s own AR instead.
- **iPhone:** Safari, using AR Quick Look (no custom controls: Safari has no WebXR).
- The camera only works over **HTTPS**, so AR needs the deployed site; `localhost` shows the preview only.

Preset sizes are typical overall dimensions (width × length × height) from Brazilian retailers, linked on the page. Always check the specs of the exact model before buying.

## Development

```bash
pnpm install
pnpm dev                 # http://localhost:5173/cadeira-vr/
pnpm dev  →  /?emulate   # fake AR device in a synthetic room (Meta's IWER), for desktop testing
pnpm test                # Playwright: AR mode against the emulator
pnpm build               # → dist/
```

`pnpm test` uses Playwright's Chromium; to use the system one instead, set `CHROMIUM_PATH` (e.g. `CHROMIUM_PATH=/usr/bin/chromium pnpm test`).

Every push to `main` runs the tests, builds, and publishes `dist/` to GitHub Pages (`.github/workflows/deploy.yml`). That needs the repo's Pages source set to **GitHub Actions**.
