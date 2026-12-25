import '@google/model-viewer';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import QRCode from 'qrcode';
import { buildBox } from './box.js';
import { startAr, webXrArSupported } from './ar.js';

// Dev only: `?emulate` fakes a WebXR AR device (and a room to find the floor in) so the
// AR mode can run on a desktop and in the Playwright tests. Not part of the build.
if (import.meta.env.DEV && new URLSearchParams(location.search).has('emulate')) {
  await import('./emulate.js');
}

// Overall open dimensions in cm (width × length × height) of manual chairs sold in Brazil,
// taken from retailer spec sheets. `approx` lists the values the listings did not give.
const PRESETS = [
  { name: 'Dobrável simples (aço)', model: 'Jaguaribe 1009', w: 64, l: 103, h: 96,
    url: 'https://www.paguemenos.com.br/cadeira-de-rodas-1009-jaguaribe-dobravel-com-pneu-macico-1yf69843p4356854/p' },
  { name: 'Dobrável estreita', model: 'Ortobras AVD, assento 40', w: 60, l: 100, h: 90, approx: ['l', 'h'],
    url: 'https://www.paguemenos.com.br/cadeira-de-rodas-avd-aluminio-ortobras-vermelha-40cm-16984lx5469246r8/p' },
  { name: 'Dobrável alumínio', model: 'Jaguaribe Agile, assento 44', w: 68, l: 100, h: 92, approx: ['h'],
    url: 'https://www.paguemenos.com.br/cadeira-de-rodas-agile-jaguaribe-com-elevacao-de-pernas-vermelha-44cm-z17374u065712k33/p' },
  { name: 'Reclinável', model: 'Jaguaribe Fit, assento 44', w: 68, l: 121, h: 120, approx: ['h'],
    url: 'https://www.drogaraia.com.br/cadeira-de-rodas-fit-reclinavel-jaguaribe-44cm-716862.html' },
  { name: 'Para obeso (até 180 kg)', model: 'Dellamed D500', w: 82, l: 105, h: 91, approx: ['l'],
    url: 'https://www.drogasil.com.br/cadeira-de-rodas-dobravel-para-obeso-180-kg-assento-60-cm-d500-dellamed-1344589.html' },
];
const HAND_MARGIN_CM = 5;

const viewer = document.getElementById('viewer');
const inputs = { w: document.getElementById('w'), l: document.getElementById('l'), h: document.getElementById('h') };
const hands = document.getElementById('hands');
const summary = document.getElementById('summary');
const presetBox = document.getElementById('presets');

const presetButtons = PRESETS.map((p) => {
  const b = document.createElement('button');
  b.type = 'button';
  const fmt = (k) => (p.approx?.includes(k) ? '~' : '') + p[k];
  b.innerHTML = `${p.name}<small>ex.: ${p.model}</small><small>${fmt('w')} × ${fmt('l')} × ${fmt('h')} cm</small>`;
  b.addEventListener('click', () => { setDims(p); render(); });
  presetBox.append(b);
  return b;
});

document.getElementById('model-links').append(...PRESETS.map((p) => {
  const li = document.createElement('li');
  li.innerHTML = `${p.name}: <a href="${p.url}" target="_blank" rel="noopener">${p.model}</a>`;
  return li;
}));

function setDims({ w, l, h }) { inputs.w.value = w; inputs.l.value = l; inputs.h.value = h; }
function readDims() {
  return { w: Number(inputs.w.value), l: Number(inputs.l.value), h: Number(inputs.h.value) };
}

let currentUrl;
let boxCm = null; // what the AR view shows, width including the hand margin; null while the sizes are invalid
let arRunning = false;
const arButton = document.getElementById('ar-button');
const simpleButton = document.getElementById('ar-simple');
function updateArButtons() {
  arButton.disabled = !boxCm || arRunning;
  simpleButton.disabled = !boxCm;
}

async function render() {
  const d = readDims();
  if (![d.w, d.l, d.h].every((v) => v >= 10 && v <= 300)) {
    summary.textContent = 'Digite medidas entre 10 e 300 cm.';
    boxCm = null;
    updateArButtons();
    return;
  }
  const extra = hands.checked ? HAND_MARGIN_CM * 2 : 0;
  const w = d.w + extra;
  boxCm = { w, l: d.l, h: d.h };
  updateArButtons();

  presetButtons.forEach((b, i) => {
    const p = PRESETS[i];
    b.setAttribute('aria-pressed', String(p.w === d.w && p.l === d.l && p.h === d.h));
  });
  summary.innerHTML = `Caixa: <b>${w} × ${d.l} × ${d.h} cm</b> (largura × comprimento × altura)` +
    (extra ? `<br>A porta precisa ter pelo menos <b>${w} cm</b> de vão livre.` : `<br>A porta precisa ter pelo menos <b>${w} cm</b> de vão livre, mais folga para as mãos.`);

  const glb = await new GLTFExporter().parseAsync(buildBox(w / 100, d.l / 100, d.h / 100), { binary: true });
  const url = URL.createObjectURL(new Blob([glb], { type: 'model/gltf-binary' }));
  viewer.src = url;
  if (currentUrl) URL.revokeObjectURL(currentUrl);
  currentUrl = url;
}

// Android Chrome: our WebXR mode (follow / fixed, with controls). iPhone Safari: AR Quick Look.
// Anything else: say so, with a QR code to open the page on a phone.
const overlay = document.getElementById('ar-overlay');
const quickLook = document.createElement('a').relList.supports('ar');
webXrArSupported().then(async (webXr) => {
  if (webXr) {
    arButton.hidden = false;
    // Fallback: model-viewer's own WebXR mode (no follow mode or controls).
    simpleButton.hidden = false;
    simpleButton.addEventListener('click', () => viewer.activateAR());
    arButton.addEventListener('click', async () => {
      arRunning = true;
      updateArButtons();
      try {
        await startAr({ w: boxCm.w / 100, l: boxCm.l / 100, h: boxCm.h / 100, overlay });
      } catch (err) {
        alert(`Não foi possível abrir a câmera: ${err.message}`);
      } finally {
        arRunning = false;
        updateArButtons();
      }
    });
  } else if (quickLook) {
    arButton.hidden = false;
    arButton.addEventListener('click', () => viewer.activateAR());
  } else {
    document.getElementById('ar-unsupported').hidden = false;
    document.getElementById('qr').src = await QRCode.toDataURL(location.href.split('#')[0], { margin: 1, width: 224 });
  }
});

for (const el of [...Object.values(inputs), hands]) el.addEventListener('input', render);
setDims(PRESETS[0]);
render();
