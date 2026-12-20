# Cabe a cadeira?

**Live:** https://francisko-rezende.github.io/cadeira-vr/ — open it on the phone.

A one-page web AR tool. It places a wheelchair-sized box, at real scale, on the floor through the phone's camera, so you can walk it to a doorway and see whether the chair fits.

- **Android:** Chrome, using our own WebXR mode (`ar.js`): the box starts 1.2 m ahead, snaps to the floor once hit-testing finds it (with a soft shadow under it), and is placed by hand: it can follow the phone or be fixed in place, and hold-to-repeat buttons move, rotate and fine-tune its height.
- **iPhone:** Safari, using AR Quick Look (no custom controls: Safari has no WebXR).
- The camera only works over **HTTPS**, so the page has to be hosted. It's on GitHub Pages, which redeploys from `main` on every push. `localhost` works on desktop but has no AR.
- There is no build step: `index.html` loads `<model-viewer>` (preview, Quick Look) and three.js from a CDN. `box.js` builds the box for both the preview and the AR mode.

Preset sizes are typical overall dimensions (width × length × height). Always check the specs of the exact model before buying.

Local preview: `python3 -m http.server` → http://localhost:8000
