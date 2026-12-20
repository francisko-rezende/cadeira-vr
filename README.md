# Cabe a cadeira?

**Live:** https://francisko-rezende.github.io/cadeira-vr/ — open it on the phone.

A one-page web AR tool. It places a wheelchair-sized box, at real scale, on the floor through the phone's camera, so you can walk it to a doorway and see whether the chair fits.

- **Android:** Chrome (WebXR). **iPhone:** Safari (AR Quick Look).
- The camera only works over **HTTPS**, so the page has to be hosted. It's on GitHub Pages, which redeploys from `main` on every push. `localhost` works on desktop but has no AR.
- There is no build step: `index.html` loads `<model-viewer>` and three.js from a CDN and generates the box as a GLB in the browser.

Preset sizes are typical overall dimensions (width × length × height). Always check the specs of the exact model before buying.

Local preview: `python3 -m http.server` → http://localhost:8000
