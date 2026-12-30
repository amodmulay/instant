'use strict';
// Everything happens locally on <canvas>. No network calls are made by this code.
const $ = (s) => document.querySelector(s);

// Card geometry in mm (common instant-film card dimensions); rendered at PX px per mm.
const PX = 20;
const FORMATS = {
  mini:   { card: [54, 86],  photo: [46, 62], top: 5, side: 4 },
  square: { card: [72, 86],  photo: [62, 62], top: 5, side: 5 },
  wide:   { card: [108, 86], photo: [99, 62], top: 5, side: 4.5 },
  igv:    { card: [72, 98],  photo: [64, 80], top: 4, side: 4 },    // Instagram 4:5 portrait photo inside the instant frame
  igh:    { card: [94, 61],  photo: [86, 45], top: 4, side: 4 },    // Instagram 1.91:1 landscape photo inside the instant frame
};

const PARAMS = [
  ['exposure', 'Exposure', -1, 1, 0.01],
  ['contrast', 'Contrast', -0.5, 0.8, 0.01],
  ['saturation', 'Saturation', -1, 1, 0.01],
  ['warmth', 'Warmth', -1, 1, 0.01],
  ['fade', 'Fade', 0, 1, 0.01],
  ['glow', 'Glow', 0, 1, 0.01],
  ['grain', 'Grain', 0, 1, 0.01],
  ['vignette', 'Vignette', 0, 1, 0.01],
  ['cross', 'Cross-process', 0, 1, 0.01],
];
const PRESETS = {
  Classic:  { exposure: .08, contrast: .18, saturation: .10, warmth: .25, fade: .35, glow: .35, grain: .35, vignette: .40 },
  Sunny:    { exposure: .15, contrast: .10, saturation: .30, warmth: .60, fade: .25, glow: .45, grain: .30, vignette: .30 },
  Cool:     { exposure: .05, contrast: .12, saturation: -.05, warmth: -.45, fade: .40, glow: .30, grain: .35, vignette: .45 },
  Dreamy:   { exposure: .22, contrast: -.05, saturation: .05, warmth: .15, fade: .55, glow: .85, grain: .25, vignette: .25 },
  Punchy:   { exposure: 0, contrast: .45, saturation: .45, warmth: .10, fade: .15, glow: .20, grain: .30, vignette: .50 },
  'B&W':    { exposure: .05, contrast: .30, saturation: -1, warmth: .10, fade: .30, glow: .30, grain: .55, vignette: .45 },
};

PRESETS.Lomo = { exposure: .05, contrast: .45, saturation: .45, warmth: .15, fade: .12, glow: .2, grain: .5, vignette: .95, cross: .7 };   // saturated, hard contrast, dark corners, colour-shifted
Object.values(PRESETS).forEach((p) => { p.cross = p.cross || 0; });
// Film-camera presets: a look plus its typical retro effects. Generic names on purpose (no camera or film trademarks).
const CAMERAS = {
  'Disposable':  { p: { exposure: .18, contrast: .22, saturation: .18, warmth: .22, fade: .18, glow: .28, grain: .55, vignette: .7 }, fx: { leak: .25, burn: 0, dust: .1 } },
  '35mm Warm':   { p: { exposure: .06, contrast: .14, saturation: .16, warmth: .42, fade: .14, glow: .15, grain: .32, vignette: .25 }, fx: { leak: 0, burn: 0, dust: 0 } },
  '70s Vintage': { p: { exposure: .05, contrast: -.08, saturation: -.2, warmth: .6, fade: .55, glow: .25, grain: .5, vignette: .5 }, fx: { leak: .2, burn: 0, dust: .25 } },
  'Cine Night':  { p: { exposure: -.04, contrast: .18, saturation: .05, warmth: -.4, fade: .2, glow: .65, grain: .6, vignette: .45, cross: .25 }, fx: { leak: 0, burn: 0, dust: 0 } },
  'Toy Camera':  { p: { exposure: .05, contrast: .35, saturation: .35, warmth: .1, fade: .1, glow: .35, grain: .4, vignette: 1, cross: .35 }, fx: { leak: .55, burn: .2, dust: 0 } },
  'Noir 400':    { p: { exposure: 0, contrast: .5, saturation: -1, warmth: .05, fade: .08, glow: .12, grain: .75, vignette: .6 }, fx: { leak: 0, burn: 0, dust: .15 } },
};
Object.entries(CAMERAS).forEach(([n, cam]) => { PRESETS[n] = { cross: 0, ...cam.p }; });
const state = { frame: true, fx: { leak: 0, burn: 0, dust: 0 }, img: null, fmt: 'mini', preset: 'Classic', p: { ...PRESETS.Classic }, zoom: 1, px: .5, py: .5, rot: 0, angle: 0, grid: false, gpu: (() => { try { return localStorage.getItem('instant.gpu') !== '0'; } catch { return true; } })(), caption: '', date: false, dateVal: '' };
const card = $('#card'), cctx = card.getContext('2d');
const photo = document.createElement('canvas'), pctx = photo.getContext('2d', { willReadFrequently: true });
const small = document.createElement('canvas'), sctx = small.getContext('2d');

// ---------- UI wiring ----------
const sliders = $('#sliders');
PARAMS.forEach(([k, label, min, max, step]) => {
  const l = document.createElement('label'); l.className = 'sl';
  l.innerHTML = `${label}<input type="range" min="${min}" max="${max}" step="${step}" data-k="${k}"><output></output>`;
  sliders.append(l);
});
const FX = [['leak', 'Light leak'], ['burn', 'Film burn'], ['dust', 'Dust & scratches']];
FX.forEach(([k, label]) => {
  const l = document.createElement('label'); l.className = 'sl';
  l.innerHTML = `${label}<input type="range" min="0" max="1" step="0.01" data-k="${k}"><output></output>`;
  $('#fx').append(l);
});
$('#fx').addEventListener('input', (e) => { state.fx[e.target.dataset.k] = +e.target.value; syncUI(); schedule(); });
$('#frame').addEventListener('change', (e) => { state.frame = e.target.checked; schedule(); pulse(); });
Object.keys(PRESETS).forEach((n) => {
  const b = document.createElement('button'); b.textContent = n; b.dataset.p = n; $(CAMERAS[n] ? '#cameras' : '#presets').append(b);
});

function syncUI() {
  sliders.querySelectorAll('input').forEach((i) => { i.value = state.p[i.dataset.k]; i.nextElementSibling.textContent = Math.round(state.p[i.dataset.k] * 100); });
  $('#fx').querySelectorAll('input').forEach((i) => { i.value = state.fx[i.dataset.k]; i.nextElementSibling.textContent = Math.round(state.fx[i.dataset.k] * 100); });
  $('#frame').checked = state.frame;
  $('#angle').value = state.angle; $('#angle').nextElementSibling.textContent = state.angle.toFixed(1) + '°';
  $('#zoom').value = state.zoom; $('#zoom').nextElementSibling.textContent = state.zoom.toFixed(1) + '×';
  document.querySelectorAll('button[data-p]').forEach((b) => b.classList.toggle('on', b.dataset.p === state.preset));
  document.querySelectorAll('#formats button').forEach((b) => b.classList.toggle('on', b.dataset.f === state.fmt));
}
sliders.addEventListener('input', (e) => { state.p[e.target.dataset.k] = +e.target.value; state.preset = ''; syncUI(); schedule(); });
const pickLook = (e) => { const n = e.target.dataset.p; if (!n) return;
  // a camera brings its own effects; leaving a camera for a plain look takes them off again (hand-set effects are kept)
  if (CAMERAS[n]) state.fx = { ...CAMERAS[n].fx }; else if (CAMERAS[state.preset]) state.fx = { leak: 0, burn: 0, dust: 0 };
  state.preset = n; syncUI(); tweenP(PRESETS[n]); };
$('#presets').addEventListener('click', pickLook); $('#cameras').addEventListener('click', pickLook);
$('#formats').addEventListener('click', (e) => { const f = e.target.dataset.f; if (!f) return; state.fmt = f; state.px = state.py = .5; syncUI(); schedule(); });
$('#zoom').addEventListener('input', (e) => { state.zoom = +e.target.value; syncUI(); schedule(); });
$('#caption').addEventListener('input', (e) => { state.caption = e.target.value; schedule(); });
const syncDate = () => { const i = $('#datevalue'); i.hidden = !state.date; i.value = state.dateVal || new Date().toLocaleDateString('en-CA'); $('#datestamp').checked = state.date; };
$('#datestamp').addEventListener('change', (e) => { state.date = e.target.checked; syncDate(); schedule(); });
$('#datevalue').addEventListener('input', (e) => { state.dateVal = e.target.value; schedule(); });

// ---------- loading images ----------
const MAX_BYTES = 80 * 1024 * 1024, MAX_PIXELS = 200e6;
const decodeViaImg = (file) => new Promise((res, rej) => { const u = URL.createObjectURL(file), i = new Image(); i.onload = () => { URL.revokeObjectURL(u); res(i); }; i.onerror = () => { URL.revokeObjectURL(u); rej(); }; i.src = u; });
async function loadFile(file) {
  if (!file) return; const busy = $('#busy'); busy.hidden = false;
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30)));       // let the indicator paint before heavy work
  try { await loadFileInner(file); } finally { busy.hidden = true; }
}
async function loadFileInner(file) {
  if (!consentOK()) return;
  const isHeic = /hei[cf]/i.test(file.type + file.name);
  if (file.type && !file.type.startsWith('image/')) return msg('That file isn’t a photo. Please choose a JPG, PNG, WebP or HEIC image.');
  if (file.size > MAX_BYTES) return msg('This photo is too large (over 80 MB). Please choose a smaller one.');
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { try { bmp = await decodeViaImg(file); } catch {
    return msg(isHeic ? 'This browser can’t open HEIC photos. Please use a JPEG instead (iPhone: Settings → Camera → Formats → Most Compatible).' : 'We couldn’t read this photo. It may be damaged or in an unsupported format.'); } }
  if (!bmp.width || !bmp.height) return msg('We couldn’t read this photo. It may be damaged or in an unsupported format.');
  if (bmp.width * bmp.height > MAX_PIXELS) return msg('This photo’s resolution is too high for a phone browser. Please choose a smaller version.');
  setImage(bmp); track('photo_loaded'); if (state.img) persistPhoto(file);
}
function setImageUnsafe(src) {
  resetAll();                                            // every new photo starts from defaults
  // Downscale huge photos to keep memory sane.
  const w = src.width, h = src.height, k = Math.min(1, 2800 / Math.max(w, h));
  const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, c.width, c.height);
  state.img = c; state.zoom = 1; state.px = state.py = .5; state.rot = 0; state.angle = 0;
  $('#drop').hidden = true; $('#panel').hidden = false; card.style.display = 'block'; showBand();
  syncUI(); render(); develop();
  if (sCover() > 1.6) msg('This photo is low resolution for this frame, so it may look a little soft.', 'info');
}
function setImage(src) {
  const prev = state.img;
  try { setImageUnsafe(src); }
  catch (e) { state.img = prev; if (!prev) $('#newphoto').click(); msg('This photo is too big for this device to process. Try a smaller photo or close other apps.'); }
}
$('#file').addEventListener('change', (e) => { loadFile(e.target.files[0]); e.target.value = ''; });
$('#cam').addEventListener('change', (e) => { loadFile(e.target.files[0]); e.target.value = ''; });
$('#newphoto').addEventListener('click', () => { state.img = null; card.style.display = 'none'; $('#drop').hidden = false; $('#panel').hidden = true; });
const stage = $('#stage');
['dragenter', 'dragover'].forEach((t) => stage.addEventListener(t, (e) => { e.preventDefault(); stage.classList.add('over'); }));
['dragleave', 'drop'].forEach((t) => stage.addEventListener(t, (e) => { e.preventDefault(); stage.classList.remove('over'); }));
stage.addEventListener('drop', (e) => loadFile(e.dataTransfer.files[0]));
window.addEventListener('paste', (e) => { if ($('#splash').open) return; const f = [...(e.clipboardData?.files || [])][0]; if (f) loadFile(f); });

$('#sample').addEventListener('click', () => {
  const c = document.createElement('canvas'); c.width = 1600; c.height = 1200; const x = c.getContext('2d');
  let g = x.createLinearGradient(0, 0, 0, 800); g.addColorStop(0, '#3b5fa8'); g.addColorStop(.6, '#f2a65a'); g.addColorStop(1, '#ffd9a0');
  x.fillStyle = g; x.fillRect(0, 0, 1600, 1200);
  g = x.createRadialGradient(1050, 640, 10, 1050, 640, 220); g.addColorStop(0, '#fff7d6'); g.addColorStop(1, 'rgba(255,230,160,0)');
  x.fillStyle = g; x.beginPath(); x.arc(1050, 640, 220, 0, 7); x.fill();
  [['#5b4a6a', 760, 120], ['#3d3550', 860, 90], ['#241f33', 980, 60]].forEach(([col, y, a], i) => {
    x.fillStyle = col; x.beginPath(); x.moveTo(0, 1200);
    for (let X = 0; X <= 1600; X += 20) x.lineTo(X, y + Math.sin(X / (180 - i * 30) + i * 2) * a * .5);
    x.lineTo(1600, 1200); x.fill();
  });
  setImage(c);
});

// ---------- pan / zoom ----------
let drag = null; const ptrs = new Map(); let pinch = 0;
const pdist = () => { const [p, q] = [...ptrs.values()]; return Math.hypot(p.x - q.x, p.y - q.y); };
card.addEventListener('pointerdown', (e) => {
  if (!state.img) return; ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); card.setPointerCapture(e.pointerId); card.classList.add('dragging');
  if (ptrs.size === 2) { drag = null; pinch = pdist(); } else drag = { x: e.clientX, y: e.clientY };
});
card.addEventListener('pointermove', (e) => {
  if (!ptrs.has(e.pointerId)) return; ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (ptrs.size === 2 && pinch) { const d = pdist(); state.zoom = Math.min(4, Math.max(1, state.zoom * d / pinch)); pinch = d; syncUI(); schedule(); return; }
  if (!drag) return;
  const r = card.getBoundingClientRect(), s = card.width / r.width;
  const v = view(), fx = (e.clientX - drag.x) * s, fy = (e.clientY - drag.y) * s, C = Math.cos(v.t), S = Math.sin(v.t);
  state.px -= (fx * C + fy * S) / v.s / v.r.width; state.py -= (-fx * S + fy * C) / v.s / v.r.height;
  drag = { x: e.clientX, y: e.clientY }; schedule();
});
const endDrag = (e) => { ptrs.delete(e.pointerId); pinch = 0; drag = ptrs.size === 1 ? { ...[...ptrs.values()][0] } : null; if (!ptrs.size) card.classList.remove('dragging'); };
card.addEventListener('pointerup', endDrag); card.addEventListener('pointercancel', endDrag);
card.addEventListener('wheel', (e) => { if (!state.img) return; e.preventDefault(); state.zoom = Math.min(4, Math.max(1, state.zoom * (e.deltaY < 0 ? 1.06 : .94))); syncUI(); schedule(); }, { passive: false });

// ---------- rendering ----------
let queued = false;
var draft = false, fullT, tw;
function schedule() {                                    // quick half-res frame now, full quality once you pause
  if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; draft = true; render(); }); }
  clearTimeout(fullT); fullT = setTimeout(() => { draft = false; render(); }, 180);
}
let _nt; function noiseTile() { if (_nt) return _nt; const r = rng(1234); _nt = new Float32Array(512 * 512); for (let i = 0; i < _nt.length; i++) _nt[i] = (r() + r() + r()) / 3 - .5; return _nt; }
function tweenP(target) {                                // ease slider values toward a preset
  const from = { ...state.p }, t0 = performance.now(), D = 320; cancelAnimationFrame(tw);
  const step = (now) => { const k = Math.min(1, (now - t0) / D), e = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    for (const key in target) state.p[key] = from[key] + (target[key] - from[key]) * e;
    syncUI(); schedule(); if (k < 1) tw = requestAnimationFrame(step); };
  tw = requestAnimationFrame(step);
}
const pulse = () => card.animate([{ opacity: .35 }, { opacity: 1 }], { duration: 280, easing: 'ease-out' });
function geom() {
  const f = FORMATS[state.fmt];
  const R = Math.round, pw = R(f.photo[0] * PX), ph = R(f.photo[1] * PX);
  return state.frame ? { cw: R(f.card[0] * PX), ch: R(f.card[1] * PX), pw, ph, ox: R(f.side * PX), oy: R(f.top * PX) } : { cw: pw, ch: ph, pw, ph, ox: 0, oy: 0 };   // frame off: the photo only
}
let rsrc = null;
function rotSrc() {                       // source after 90° rotations
  const im = state.img; if (rsrc && rsrc._i === im && rsrc._r === state.rot) return rsrc;
  const o = state.rot % 2, c = document.createElement('canvas'); c.width = o ? im.height : im.width; c.height = o ? im.width : im.height;
  const x = c.getContext('2d'); x.translate(c.width / 2, c.height / 2); x.rotate(state.rot * Math.PI / 2); x.drawImage(im, -im.width / 2, -im.height / 2);
  c._i = im; c._r = state.rot; return (rsrc = c);
}
const rad = () => state.angle * Math.PI / 180;
// Smallest scale at which the straightened image still fully covers the frame (this IS the auto-crop).
function sCover() {
  const { pw, ph } = geom(), r = rotSrc(), t = rad(), C = Math.abs(Math.cos(t)), S = Math.abs(Math.sin(t));
  return Math.max((pw * C + ph * S) / r.width, (pw * S + ph * C) / r.height);
}
function view() {
  const { pw, ph } = geom(), r = rotSrc(), t = rad(), C = Math.abs(Math.cos(t)), S = Math.abs(Math.sin(t)), s = sCover() * state.zoom;
  const hx = (pw * C + ph * S) / 2 / s, hy = (pw * S + ph * C) / 2 / s;
  const cx = Math.min(r.width - hx, Math.max(hx, state.px * r.width)), cy = Math.min(r.height - hy, Math.max(hy, state.py * r.height));
  state.px = cx / r.width; state.py = cy / r.height;
  return { s, cx, cy, r, t };
}
function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const clamp = (v) => v < 0 ? 0 : v > 255 ? 255 : v;

function renderPhoto() {
  const g0 = geom(), Q = draft && !glOn() ? .5 : 1, pw = Math.round(g0.pw * Q), ph = Math.round(g0.ph * Q), P = state.p;   // draft = half-res preview while interacting
  photo.width = pw; photo.height = ph;
  const v = view();
  if (glOn() && renderGL(pw, ph, Q, v, P)) { photoSrc = glc; return; }    // GPU path
  photoSrc = photo; pctx.imageSmoothingQuality = 'high';
  pctx.save(); pctx.translate(pw / 2, ph / 2); pctx.rotate(v.t); pctx.scale(v.s * Q, v.s * Q); pctx.drawImage(v.r, -v.cx, -v.cy); pctx.restore();

  // 1) tone & colour grade
  const d = pctx.getImageData(0, 0, pw, ph), a = d.data;
  const ex = Math.pow(2, P.exposure * 1.2), ct = 1 + P.contrast, fade = P.fade * .11, crs = P.cross || 0, ssf = (v) => { v = v < 0 ? 0 : v > 1 ? 1 : v; return v * v * (3 - 2 * v); };
  const w = P.warmth, sat = 1 + P.saturation;
  for (let i = 0; i < a.length; i += 4) {
    let r = a[i] / 255 * ex, g = a[i + 1] / 255 * ex, b = a[i + 2] / 255 * ex;
    // S-curve-ish contrast around mid grey
    r = (r - .5) * ct + .5; g = (g - .5) * ct + .5; b = (b - .5) * ct + .5;
    // soft shoulder to roll highlights like chemical film
    r = r > .8 ? .8 + (1 - Math.exp(-(r - .8) * 5)) * .2 : r; g = g > .8 ? .8 + (1 - Math.exp(-(g - .8) * 5)) * .2 : g; b = b > .8 ? .8 + (1 - Math.exp(-(b - .8) * 5)) * .2 : b;
    // white balance
    r *= 1 + w * .12; g *= 1 + w * .02; b *= 1 - w * .14;
    // Instant-film cast: teal-green shadows, warm highlights
    const L = .299 * r + .587 * g + .114 * b, sh = (1 - Math.min(1, Math.max(0, L))) ** 2;
    r -= .018 * sh; g += .012 * sh; b += .02 * sh;
    r += .012 * L * L; b -= .01 * L * L;
    // saturation
    const L2 = .299 * r + .587 * g + .114 * b;
    r = L2 + (r - L2) * sat; g = L2 + (g - L2) * sat; b = L2 + (b - L2) * sat;
    if (crs) {                                            // cross-process: steeper red, teal/blue shadows, warm highlights
      const x = L2 < 0 ? 0 : L2 > 1 ? 1 : L2, sh2 = (1 - x) * (1 - x);
      r += crs * (.35 * (ssf(r) - r) + .06 * x * x - .05 * sh2); g += crs * (.15 * (ssf(g) - g) + .03 * x * x + .02 * sh2); b += crs * (.08 * sh2 - .07 * x * x);
    }
    // faded/lifted blacks, slightly milky
    r = fade * 1.0 + r * (1 - fade); g = fade * 1.02 + g * (1 - fade); b = fade * 1.08 + b * (1 - fade * .9);
    a[i] = clamp(r * 255); a[i + 1] = clamp(g * 255); a[i + 2] = clamp(b * 255);
  }
  pctx.putImageData(d, 0, 0);

  // 2) glow / halation (cheap blur by repeated downscale, then screen-blended back)
  if (P.glow > .01) {
    let w1 = Math.max(8, pw >> 3), h1 = Math.max(8, ph >> 3);
    small.width = w1; small.height = h1; sctx.imageSmoothingQuality = 'high'; sctx.drawImage(photo, 0, 0, w1, h1);
    const w2 = Math.max(4, w1 >> 2), h2 = Math.max(4, h1 >> 2);
    const t = document.createElement('canvas'); t.width = w2; t.height = h2; const tx = t.getContext('2d'); tx.imageSmoothingQuality = 'high'; tx.drawImage(small, 0, 0, w2, h2);
    sctx.clearRect(0, 0, w1, h1); sctx.drawImage(t, 0, 0, w1, h1);
    pctx.save(); pctx.globalCompositeOperation = 'screen'; pctx.globalAlpha = P.glow * .38; pctx.imageSmoothingQuality = 'high';
    pctx.drawImage(small, 0, 0, pw, ph);
    pctx.globalAlpha = P.glow * .18; pctx.drawImage(t, 0, 0, pw, ph);
    pctx.restore();
  }

  // 3) vignette (uneven, like a real lens + chemistry edge falloff)
  if (P.vignette > .01) {
    const g = pctx.createRadialGradient(pw / 2, ph / 2, Math.min(pw, ph) * .3, pw / 2, ph / 2, Math.hypot(pw, ph) * .56);
    g.addColorStop(0, 'rgba(20,10,0,0)'); g.addColorStop(1, `rgba(20,10,5,${P.vignette * .62})`);
    pctx.fillStyle = g; pctx.fillRect(0, 0, pw, ph);
  }

  // 4) grain (deterministic so it doesn't shimmer while editing)
  if (P.grain > .01) {
    const e = pctx.getImageData(0, 0, pw, ph), b = e.data, nt = noiseTile(), amp = P.grain * 34;
    for (let i = 0, x = 0, y = 0; i < b.length; i += 4) {
      const lum = (b[i] + b[i + 1] + b[i + 2]) / 765, n = nt[((((y / Q) | 0) & 511) << 9) | (((x / Q) | 0) & 511)] * amp * (1.1 - Math.abs(lum - .5));
      b[i] = clamp(b[i] + n); b[i + 1] = clamp(b[i + 1] + n); b[i + 2] = clamp(b[i + 2] + n * 1.05);
      if (++x === pw) { x = 0; y++; }
    }
    pctx.putImageData(e, 0, 0);
  }
}

// Optional retro overlays, drawn over the photo (same on GPU and CPU). Seeded, so they stay put while editing and in the export.
function retroFx(c, G) {
  const { leak, burn, dust } = state.fx, { ox: x, oy: y, pw: w, ph: h } = G, m = Math.max(w, h);
  if (!leak && !burn && !dust) return;
  c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip(); c.globalCompositeOperation = 'screen';
  const blob = (cx, cy, r, rgb, al) => { const g = c.createRadialGradient(cx, cy, 0, cx, cy, r); g.addColorStop(0, `rgba(${rgb},${al})`); g.addColorStop(1, `rgba(${rgb},0)`); c.fillStyle = g; c.fillRect(x, y, w, h); };
  if (leak) { blob(x, y + h * .28, m * .65, '255,80,30', leak * .85); blob(x + w * .08, y, m * .5, '255,190,60', leak * .7); blob(x + w, y + h * .85, m * .4, '255,40,110', leak * .5); }
  if (burn) {
    const g = c.createLinearGradient(x + w, y, x + w * .55, y); g.addColorStop(0, `rgba(255,245,205,${burn})`); g.addColorStop(.25, `rgba(255,140,30,${burn * .85})`); g.addColorStop(.6, `rgba(200,30,0,${burn * .45})`); g.addColorStop(1, 'rgba(160,0,0,0)');
    c.fillStyle = g; c.fillRect(x, y, w, h);
  }
  if (dust) {
    const r = rng(7); c.globalCompositeOperation = 'source-over';
    for (let i = 0, n = Math.round(dust * 260); i < n; i++) { c.fillStyle = r() > .3 ? `rgba(255,250,235,${.35 + r() * .5})` : `rgba(15,10,5,${.3 + r() * .45})`; c.beginPath(); c.arc(x + r() * w, y + r() * h, m * (.0006 + r() ** 3 * .0036), 0, 7); c.fill(); }
    c.lineCap = 'round';
    for (let i = 0, n = Math.round(dust * 14); i < n; i++) { const sx = x + r() * w, sy = y + r() * h, len = h * (.08 + r() * .4);
      c.strokeStyle = `rgba(255,250,235,${.2 + r() * .4})`; c.lineWidth = m * (.0006 + r() * .0012); c.beginPath(); c.moveTo(sx, sy); c.quadraticCurveTo(sx + (r() - .5) * w * .05, sy + len / 2, sx + (r() - .5) * w * .03, sy + len); c.stroke(); }
  }
  c.restore();
}

function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h); }

function render() {
  if (!state.img) return;
  const G = geom(); renderPhoto();
  card.width = G.cw; card.height = G.ch; const c = cctx;
  c.clearRect(0, 0, G.cw, G.ch);
  // paper
  const bare = !state.frame;                             // frame off: no paper border
  c.save(); if (!bare) { rr(c, 0, 0, G.cw, G.ch, 26); c.clip(); }
  if (!bare) {
  const pg = c.createLinearGradient(0, 0, G.cw, G.ch); pg.addColorStop(0, '#fbf8f0'); pg.addColorStop(1, '#f1ece0');
  c.fillStyle = pg; c.fillRect(0, 0, G.cw, G.ch);
  const nr = rng(99); c.globalAlpha = .05; for (let i = 0; i < 2500; i++) { c.fillStyle = nr() > .5 ? '#000' : '#fff'; c.fillRect(nr() * G.cw, nr() * G.ch, 2, 2); } c.globalAlpha = 1;
  // slight paper edge shading
  const eg = c.createLinearGradient(0, G.ch * .82, 0, G.ch); eg.addColorStop(0, 'rgba(0,0,0,0)'); eg.addColorStop(1, 'rgba(120,100,70,.07)'); c.fillStyle = eg; c.fillRect(0, G.ch * .82, G.cw, G.ch * .18);
  // photo window with recessed edge
  c.save(); c.shadowColor = 'rgba(0,0,0,.35)'; c.shadowBlur = 8; c.shadowOffsetY = 1; c.fillStyle = '#222'; c.fillRect(G.ox - 1, G.oy - 1, G.pw + 2, G.ph + 2); c.restore();
  }
  c.drawImage(photoSrc, G.ox, G.oy, G.pw, G.ph);
  retroFx(c, G);
  // inner border shading
  c.save(); c.beginPath(); c.rect(G.ox, G.oy, G.pw, G.ph); c.clip();
  if (!bare) { c.strokeStyle = 'rgba(0,0,0,.28)'; c.lineWidth = 6; c.strokeRect(G.ox, G.oy, G.pw, G.ph); }
  // gentle gloss
  const gl = c.createLinearGradient(G.ox, G.oy, G.ox + G.pw, G.oy + G.ph);
  gl.addColorStop(0, 'rgba(255,255,255,.14)'); gl.addColorStop(.35, 'rgba(255,255,255,0)'); gl.addColorStop(1, 'rgba(255,255,255,.05)');
  if (!bare) { c.fillStyle = gl; c.fillRect(G.ox, G.oy, G.pw, G.ph); }
  if (state.grid) { c.strokeStyle = 'rgba(255,255,255,.55)'; c.lineWidth = 2; c.beginPath();
    for (let i = 1; i < 6; i++) { c.moveTo(G.ox + G.pw * i / 6, G.oy); c.lineTo(G.ox + G.pw * i / 6, G.oy + G.ph); c.moveTo(G.ox, G.oy + G.ph * i / 6); c.lineTo(G.ox + G.pw, G.oy + G.ph * i / 6); } c.stroke(); }
  c.restore();
  // caption
  const bh = bare ? Math.round(G.ch * .14) : G.ch - (G.oy + G.ph), by = bare ? G.ch - bh - 10 : G.oy + G.ph;
  if (state.caption) {
    c.fillStyle = bare ? '#fff' : '#3b3a44'; c.textAlign = 'center'; c.textBaseline = 'middle';
    let size = bh * .34; const font = (s) => `${s}px "Segoe Print","Bradley Hand","Noteworthy","Marker Felt","Comic Sans MS",cursive`;
    c.font = font(size); while (c.measureText(state.caption).width > G.cw * .84 && size > 14) { size -= 2; c.font = font(size); }
    c.save(); c.translate(G.cw / 2, by + bh * .5); c.rotate(-.012); c.globalAlpha = .88; if (bare) { c.shadowColor = 'rgba(0,0,0,.65)'; c.shadowBlur = 10; } c.fillText(state.caption, 0, 0); c.restore();
  }
  if (state.date) {
    const dt = state.dateVal ? new Date(state.dateVal + 'T12:00:00') : new Date(), s = `'${String(dt.getFullYear()).slice(2)} ${dt.getMonth() + 1} ${dt.getDate()}`;
    c.font = `${G.pw * .045}px "Courier New",monospace`; c.textAlign = 'right'; c.textBaseline = 'alphabetic';
    c.fillStyle = '#ff8a2a'; c.shadowColor = 'rgba(255,120,0,.9)'; c.shadowBlur = 8; c.fillText(s, G.ox + G.pw - 22, G.oy + G.ph - 22); c.shadowBlur = 0;
  }
  c.restore();
}

function develop() { card.classList.remove('develop'); void card.offsetWidth; card.classList.add('develop'); }
$('#redevelop').addEventListener('click', develop);

// ---------- export ----------
const toBlob = () => { clearTimeout(fullT); draft = false; render(); return new Promise((r) => card.toBlob(r, 'image/png')); };   // exports are always full quality
$('#save').addEventListener('click', async () => {
  const b = await toBlob(), a = document.createElement('a');
  a.href = URL.createObjectURL(b); const n = a.download = fileName(); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  msg('Photo saved to your Downloads folder as ' + n, 'info');   // direct save, no dialogs
});
if (navigator.canShare && navigator.canShare({ files: [new File([''], 'x.png', { type: 'image/png' })] })) {
  const doShare = async () => {
    const f = new File([await toBlob()], fileName(), { type: 'image/png' });
    try { await navigator.share({ files: [f] }); } catch (e) { if (e && e.name !== 'AbortError') $('#save').click(); }
  };
  $('#share').hidden = false; $('#share').addEventListener('click', doShare);                // Share: always kept
}

// ---------- PWA ----------
let deferred;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; $('#install').hidden = false; });
$('#install').addEventListener('click', async () => { if (!deferred) return; deferred.prompt(); await deferred.userChoice; deferred = null; $('#install').hidden = true; });
if ('serviceWorker' in navigator) {
  let had = !!navigator.serviceWorker.controller, reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {       // a newer version has taken over
    if (!had) { had = true; return; } if (reloading) return;
    if (!state.img) { reloading = true; location.reload(); }               // nothing to lose: update silently
    else msg('A new version of Kiesel Instant is ready.', 'info', { label: 'Update', fn: () => location.reload() });
  });
  navigator.serviceWorker.register('sw.js').then((reg) => {
    setTimeout(() => reg.update().catch(() => {}), 1500);                   // check ~1.5 s after launch
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
  }).catch(() => {});
}
syncUI();

// ---------- splash + install nudges ----------
(function () {
  const cfg = window.SPLASH || { seconds: 4, sponsors: [] }, sp = $('#splash');
  const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (cfg.position === 'top') sp.classList.add('top');
  const shown = sponsorGrid($('#sp'), false);
  const ua = navigator.userAgent, ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const android = /Android/.test(ua), mac = !ios && /Mac/.test(ua) && /^((?!chrome|android|crios|edg).)*safari/i.test(ua);
  const me = ios ? 'ios' : android ? 'android' : mac ? 'mac' : 'desktop';
  document.querySelectorAll('#installcard li').forEach((l) => l.classList.toggle('me', l.dataset.d === me));
  if (installed) $('#installcard').hidden = true;
  $('#install2').addEventListener('click', () => $('#install').click());
  window.addEventListener('beforeinstallprompt', () => { $('#install2').hidden = false; });
  window.addEventListener('appinstalled', () => { $('#installcard').hidden = true; });
  // Sponsor counting only: the screen itself stays until Start. Leaving sooner than this counts as "skipped".
  const ms = Math.max(2, cfg.seconds || 4) * 1000;
  const t0 = performance.now(); let sent = false, started = false;
  const report = (skipped) => { if (sent || !shown.length) return; sent = true; anon('splash', { s: shown, ms: Math.round(performance.now() - t0), sk: skipped }); };
  const t = setTimeout(() => report(false), ms);
  $('#splashgo').addEventListener('click', () => { started = true; clearTimeout(t); report(true); sp.close(); legalIfNeeded(); });
  sp.addEventListener('cancel', (e) => e.preventDefault());
  sp.addEventListener('close', () => { if (!started) sp.showModal(); });   // browsers let a repeated Escape through
  ['dragover', 'drop'].forEach((n) => sp.addEventListener(n, (e) => e.preventDefault()));   // a dropped file must not replace the page
  sp.removeAttribute('open'); sp.showModal(); sp.focus();                  // open in the HTML for the first paint; only a modal keeps focus inside
  addEventListener('pagehide', () => report(true));
})();

// ---------- rotate / straighten / crop ----------
const resetView = () => { state.zoom = 1; state.px = state.py = .5; };
$('#rotl').addEventListener('click', () => { state.rot = (state.rot + 3) % 4; resetView(); syncUI(); schedule(); });
$('#rotr').addEventListener('click', () => { state.rot = (state.rot + 1) % 4; resetView(); syncUI(); schedule(); });
$('#angle').addEventListener('input', (e) => { state.angle = +e.target.value; state.grid = true; syncUI(); schedule(); });
$('#angle').addEventListener('change', () => { state.grid = false; schedule(); });
$('#resetgeo').addEventListener('click', () => { state.rot = 0; state.angle = 0; resetView(); syncUI(); schedule(); });

const cd = $('#cropdlg'), cc = $('#cropc'), kx = cc.getContext('2d');
let cr = null, cdrag = null, K = 1, MW = 0, MH = 0;
const ratio = () => geom().ph / geom().pw;
$('#cropbtn').addEventListener('click', () => {
  const v = view(), { pw, ph } = geom(), t = v.t, C = Math.abs(Math.cos(t)), S = Math.abs(Math.sin(t));
  const bw = v.r.width * C + v.r.height * S, bh = v.r.width * S + v.r.height * C;
  K = Math.min(Math.min(560, innerWidth - 90) / bw, Math.min(460, innerHeight - 260) / bh);
  MW = Math.round(bw * K); MH = Math.round(bh * K); cc.width = MW; cc.height = MH; cd.showModal();
  const dx = v.cx - v.r.width / 2, dy = v.cy - v.r.height / 2, c = Math.cos(t), s = Math.sin(t);
  const mx = MW / 2 + (dx * c - dy * s) * K, my = MH / 2 + (dx * s + dy * c) * K, w = pw / v.s * K;
  cr = { x: mx - w / 2, y: my - w * ratio() / 2, w }; drawCrop();
});
function drawCrop() {
  const r = rotSrc(), h = cr.w * ratio();
  kx.clearRect(0, 0, MW, MH); kx.save(); kx.translate(MW / 2, MH / 2); kx.rotate(rad()); kx.scale(K, K); kx.drawImage(r, -r.width / 2, -r.height / 2); kx.restore();
  kx.fillStyle = 'rgba(0,0,0,.62)'; kx.beginPath(); kx.rect(0, 0, MW, MH); kx.rect(cr.x, cr.y, cr.w, h); kx.fill('evenodd');
  kx.strokeStyle = '#fff'; kx.lineWidth = 2; kx.strokeRect(cr.x, cr.y, cr.w, h);
  kx.strokeStyle = 'rgba(255,255,255,.35)'; kx.lineWidth = 1; kx.beginPath();
  for (let i = 1; i < 3; i++) { kx.moveTo(cr.x + cr.w * i / 3, cr.y); kx.lineTo(cr.x + cr.w * i / 3, cr.y + h); kx.moveTo(cr.x, cr.y + h * i / 3); kx.lineTo(cr.x + cr.w, cr.y + h * i / 3); } kx.stroke();
  kx.fillStyle = '#fff'; [[cr.x, cr.y], [cr.x + cr.w, cr.y], [cr.x, cr.y + h], [cr.x + cr.w, cr.y + h]].forEach(([x, y]) => kx.fillRect(x - 6, y - 6, 12, 12));
}
const cpos = (e) => { const b = cc.getBoundingClientRect(); return [(e.clientX - b.left) * MW / b.width, (e.clientY - b.top) * MH / b.height]; };
cc.addEventListener('pointerdown', (e) => {
  const [x, y] = cpos(e), h = cr.w * ratio(), cs = [[cr.x, cr.y], [cr.x + cr.w, cr.y], [cr.x, cr.y + h], [cr.x + cr.w, cr.y + h]];
  const ci = cs.findIndex(([a, b]) => Math.hypot(a - x, b - y) < 28);
  if (ci >= 0) cdrag = { m: 's', ci, ax: cs[3 - ci][0], ay: cs[3 - ci][1] };
  else if (x >= cr.x && x <= cr.x + cr.w && y >= cr.y && y <= cr.y + h) cdrag = { m: 'm', ox: x - cr.x, oy: y - cr.y };
  if (cdrag) cc.setPointerCapture(e.pointerId);
});
cc.addEventListener('pointermove', (e) => {
  if (!cdrag) return; const [x, y] = cpos(e), q = ratio();
  if (cdrag.m === 'm') { const h = cr.w * q; cr.x = Math.min(MW - cr.w, Math.max(0, x - cdrag.ox)); cr.y = Math.min(MH - h, Math.max(0, y - cdrag.oy)); }
  else { const w = Math.min(MW, Math.max(40, Math.abs(x - cdrag.ax), Math.abs(y - cdrag.ay) / q)), h = w * q;
    cr = { w, x: cdrag.ci % 2 === 0 ? cdrag.ax - w : cdrag.ax, y: cdrag.ci < 2 ? cdrag.ay - h : cdrag.ay }; }
  drawCrop();
});
cc.addEventListener('pointerup', () => { cdrag = null; }); cc.addEventListener('pointercancel', () => { cdrag = null; });
$('#cropx').addEventListener('click', () => cd.close());
$('#cropok').addEventListener('click', () => {
  const r = rotSrc(), t = rad(), c = Math.cos(t), s = Math.sin(t), h = cr.w * ratio();
  const dx = (cr.x + cr.w / 2 - MW / 2) / K, dy = (cr.y + h / 2 - MH / 2) / K;
  state.zoom = Math.min(4, Math.max(1, (geom().pw * K / cr.w) / sCover()));
  state.px = (dx * c + dy * s + r.width / 2) / r.width; state.py = (-dx * s + dy * c + r.height / 2) / r.height;
  cd.close(); syncUI(); render();
});

// ---------- messages ----------
let toastT;
function msg(text, kind = 'error', action) {
  const t = $('#toast'); t.className = kind === 'info' ? 'info' : ''; $('#tmsg').textContent = text; t.hidden = false;
  const b = $('#tact'); b.hidden = !action; if (action) { b.textContent = action.label; b.onclick = action.fn; }
  clearTimeout(toastT); if (!action) toastT = setTimeout(() => (t.hidden = true), 7000);
}
$('#tx').addEventListener('click', () => ($('#toast').hidden = true));
$('#ver').textContent = window.APP_VERSION || '';

// ---------- legal acceptance + optional anonymous stats ----------
const TERMS_V = 1, KEY = 'instant.consent';
const store = { get() { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } }, set(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch {} } };
let mem = store.get(); const consent = () => (mem && mem.v === TERMS_V ? mem : null);
function consentOK() { return !!consent(); }
const rid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now());
const legal = $('#legal'); let firstRun = false;
function openLegal(first) {
  firstRun = first; $('#lclose').hidden = first; $('#ldec').hidden = !first; $('#decmsg').hidden = true;
  $('#legalintro').textContent = first ? 'Please review and accept to continue.' : 'Your current choice: ' + (consent()?.stats ? 'terms + anonymous stats.' : 'terms only, no stats.');
  const c = window.APP_CONFIG || {}; $('#legalwho').textContent = [c.operator && 'Operated by ' + c.operator, c.contact && 'Contact: ' + c.contact].filter(Boolean).join(' · ');
  $('#lall').hidden = !(c.analyticsUrl); $('#less').textContent = c.analyticsUrl ? 'Accept terms only (no stats)' : 'Accept and continue';
  if (!legal.open) legal.showModal();
}
function legalIfNeeded() { if (!consentOK()) openLegal(true); else { track('app_open'); checkRestore(); } }
legal.addEventListener('cancel', (e) => { if (!consentOK()) e.preventDefault(); });
const accept = (stats) => { mem = { v: TERMS_V, stats, cid: (mem && mem.cid) || (stats ? rid() : ''), at: Date.now() }; if (stats && !mem.cid) mem.cid = rid(); store.set(mem); legal.close(); if (firstRun) track('app_open'); };
$('#lall').addEventListener('click', () => accept(true));
$('#less').addEventListener('click', () => accept(false));
$('#ldec').addEventListener('click', () => { $('#decmsg').hidden = false; });
$('#lclose').addEventListener('click', () => legal.close());
$('#privlink').addEventListener('click', (e) => { e.preventDefault(); openLegal(!consentOK()); });

const platform = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'ios' : /Android/.test(navigator.userAgent) ? 'android' : 'desktop';
const standalone = matchMedia('(display-mode: standalone)').matches || !!navigator.standalone;
function track(name, props) {
  const c = consent(), url = (window.APP_CONFIG || {}).analyticsUrl; if (!c || !c.stats || !url) return;
  try { navigator.sendBeacon(url, new Blob([JSON.stringify({ e: name, cid: c.cid, v: window.APP_VERSION, pf: platform, sa: standalone, p: props || {} })], { type: 'text/plain' })); } catch {}
}
const once = new Set(); const trackOnce = (n, p) => { if (!once.has(n)) { once.add(n); track(n, p); } };
sliders.addEventListener('input', (e) => trackOnce('adjust_' + e.target.dataset.k));
['#presets', '#cameras'].forEach((s) => $(s).addEventListener('click', (e) => e.target.dataset.p && track('preset', { n: e.target.dataset.p })));
$('#formats').addEventListener('click', (e) => e.target.dataset.f && track('format', { n: e.target.dataset.f }));
$('#caption').addEventListener('input', () => trackOnce('caption')); $('#datestamp').addEventListener('change', () => track('datestamp'));
['rotl', 'rotr'].forEach((i) => $('#' + i).addEventListener('click', () => track('rotate')));
$('#angle').addEventListener('change', () => track('straighten')); $('#cropok').addEventListener('click', () => track('crop'));
$('#save').addEventListener('click', () => track('save')); $('#share').addEventListener('click', () => track('share'));
$('#sample').addEventListener('click', () => track('sample')); window.addEventListener('appinstalled', () => track('install'));

// ---------- sponsors: shared grid, persistent band, anonymous reach counters ----------
var picked;
function pickSponsors() {
  if (picked) return picked;
  const all = ((window.SPLASH || {}).sponsors || []).slice();
  for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; }
  return (picked = all.slice(0, 4));
}
function sponsorGrid(box, links) {                   // returns the ids shown
  const list = pickSponsors(); if (!list.length) return [];
  box.innerHTML = '<small>Made possible by</small><div class="grid"></div>';
  list.forEach((s) => {
    const c = document.createElement(links && s.link ? 'a' : 'div'); c.className = 'cell';
    if (c.tagName === 'A') { c.href = '/api/c?s=' + encodeURIComponent(s.id); c.target = '_blank'; c.rel = 'noopener sponsored'; c.setAttribute('aria-label', s.name); }
    if (s.logo) { const i = document.createElement('img'); i.src = s.logo; i.alt = s.name; c.append(i); } else c.textContent = s.name;
    box.lastChild.append(c);
  });
  return list.map((s) => s.id);
}
let bandDone = false;
function showBand() {
  document.body.classList.add('hasimg');
  const band = $('#band'); if (!pickSponsors().length) return;
  if (!bandDone) { bandDone = true; const ids = sponsorGrid($('#bandgrid'), true); anon('band', { s: ids }); }
  band.hidden = false; document.body.classList.add('hasband');
}
$('#newphoto').addEventListener('click', () => { document.body.classList.remove('hasimg'); $('#band').hidden = true; document.body.classList.remove('hasband'); });
// Anonymous aggregate counters: no ID, no cookie, nothing stored on the device. Country is derived server-side.
function anon(t, extra) {
  const u = (window.APP_CONFIG || {}).analyticsUrl; if (!u) return;
  try { navigator.sendBeacon(u, new Blob([JSON.stringify({ t, v: window.APP_VERSION, pf: platform, sa: standalone, ...extra })], { type: 'text/plain' })); } catch {}
}

// mobile: page scrolls by default; 'Move / zoom photo' turns on drag + pinch on the photo
$('#movebtn').addEventListener('click', () => { const on = card.classList.toggle('move'); $('#movebtn').classList.toggle('on', on); $('#movebtn').textContent = on ? '✓ Done moving' : '✥ Move / zoom photo'; });
$('#gotoctl').addEventListener('click', () => { card.classList.remove('move'); $('#movebtn').classList.remove('on'); $('#movebtn').textContent = '✥ Move / zoom photo'; $('#panel').scrollIntoView({ behavior: 'smooth', block: 'start' }); });

// ---------- autosave / restore (IndexedDB on this device only) ----------
const idb = {
  db: null,
  open() { return new Promise((res, rej) => { const r = indexedDB.open('instant', 1); r.onupgradeneeded = () => r.result.createObjectStore('s'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); },
  async tx(mode, fn) { this.db = this.db || await this.open(); return new Promise((res, rej) => { const t = this.db.transaction('s', mode), out = fn(t.objectStore('s')); t.oncomplete = () => res(out && out.result); t.onerror = t.onabort = () => rej(t.error); }); },
  get(k) { return this.tx('readonly', (s) => s.get(k)); },
  set(k, v) { return this.tx('readwrite', (s) => s.put(v, k)); },
  del(...ks) { return this.tx('readwrite', (s) => { ks.forEach((k) => s.delete(k)); }); },
};
const snap = () => ({ fmt: state.fmt, preset: state.preset, p: { ...state.p }, zoom: state.zoom, px: state.px, py: state.py, rot: state.rot, angle: state.angle, caption: state.caption, date: state.date, dateVal: state.dateVal, frame: state.frame, fx: { ...state.fx }, t: Date.now() });
let dirty = false, saveT;
async function persistPhoto(file) {
  if (!consentOK() || !state.img) return;
  try {
    let b = file; if (!b || b.size > 30 * 1024 * 1024) b = await new Promise((r) => state.img.toBlob(r, 'image/jpeg', .92));   // very large originals: keep the working copy instead
    await idb.set('photo', b); await idb.set('settings', snap()); navigator.storage && navigator.storage.persist && navigator.storage.persist();
  } catch {}
}
async function flush() { if (!dirty || !state.img || !consentOK()) return; dirty = false; try { await idb.set('settings', snap()); } catch {} }
function markDirty() { if (!state.img) return; dirty = true; clearTimeout(saveT); saveT = setTimeout(flush, 1500); }
{ const r0 = render; render = function () { r0(); markDirty(); }; }
setInterval(flush, 10000);
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); }); addEventListener('pagehide', flush);
$('#sample').addEventListener('click', () => persistPhoto(null));
$('#newphoto').addEventListener('click', () => { dirty = false; clearTimeout(saveT); idb.del('photo', 'settings').catch(() => {}); });

let saved = null;
async function checkRestore() {
  if (state.img || !consentOK() || !window.indexedDB) return;
  try { const b = await idb.get('photo'); if (!b) return; saved = { b, s: await idb.get('settings') }; $('#restore').hidden = false; } catch {}
}
$('#restorebtn').addEventListener('click', async () => {
  if (!saved) return; let bmp;
  try { bmp = await createImageBitmap(saved.b, { imageOrientation: 'from-image' }); } catch { try { bmp = await decodeViaImg(saved.b); } catch { return msg('We couldn’t restore your last photo.'); } }
  setImage(bmp); const s = saved.s;
  if (s) { Object.assign(state, { fmt: s.fmt, preset: s.preset, p: { ...PRESETS.Classic, ...s.p }, zoom: s.zoom, px: s.px, py: s.py, rot: s.rot, angle: s.angle, caption: s.caption || '', date: !!s.date, dateVal: s.dateVal || '', frame: s.frame !== false, fx: { leak: 0, burn: 0, dust: 0, ...s.fx } });
    $('#caption').value = state.caption; syncDate(); syncUI(); render(); }
  $('#restore').hidden = true;
});
$('#restoredel').addEventListener('click', () => { idb.del('photo', 'settings').catch(() => {}); saved = null; $('#restore').hidden = true; });

$('#formats').addEventListener('click', (e) => e.target.dataset.f && pulse());
['rotl', 'rotr'].forEach((i) => $('#' + i).addEventListener('click', pulse));

// ---------- optional GPU rendering (WebGL2); the canvas code above is the fallback ----------
var photoSrc = photo;
const glc = document.createElement('canvas'); let GL = null, glFail = false, srcTex = null, srcFor = null, fboTex = null, fbo = null, fboW = 0, fboH = 0, noiseTex = null;
const VS = `#version 300 es
void main(){ vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2. - 1., 0., 1.); }`;
const FS_GRADE = `#version 300 es
precision highp float;
uniform sampler2D uSrc; uniform vec2 uCenter, uSrcSize, uOutSize, uRot; uniform float uScale, uEx, uCt, uFade, uWarm, uSat, uCross;
out vec4 o;
void main(){
  vec2 p = vec2(gl_FragCoord.x, uOutSize.y - gl_FragCoord.y) - uOutSize * .5;
  vec2 s = uCenter + vec2(p.x * uRot.x + p.y * uRot.y, -p.x * uRot.y + p.y * uRot.x) * uScale;
  vec3 c = texture(uSrc, s / uSrcSize).rgb * uEx;
  c = (c - .5) * uCt + .5;
  vec3 hi = .8 + (1. - exp(-(c - .8) * 5.)) * .2; c = mix(c, hi, step(.8, c));
  c *= vec3(1. + uWarm * .12, 1. + uWarm * .02, 1. - uWarm * .14);
  float L = dot(c, vec3(.299, .587, .114)), sh = pow(1. - clamp(L, 0., 1.), 2.);
  c += vec3(-.018, .012, .02) * sh + vec3(.012, 0., -.01) * L * L;
  float L2 = dot(c, vec3(.299, .587, .114)); c = L2 + (c - L2) * uSat;
  if (uCross > 0.) { float x = clamp(L2, 0., 1.), sh2 = (1. - x) * (1. - x); vec3 cc = clamp(c, 0., 1.), ss = cc * cc * (3. - 2. * cc);
    c += uCross * (vec3(.35, .15, 0.) * (ss - c) + vec3(.06, .03, -.07) * x * x + vec3(-.05, .02, .08) * sh2); }
  c = vec3(uFade, uFade * 1.02, uFade * 1.08) + c * vec3(1. - uFade, 1. - uFade, 1. - uFade * .9);
  o = vec4(clamp(c, 0., 1.), 1.);
}`;
const FS_POST = `#version 300 es
precision highp float;
uniform sampler2D uA, uNoise; uniform vec2 uOutSize; uniform float uGlow, uVig, uGrain, uQ;
out vec4 o;
void main(){
  vec2 uv = gl_FragCoord.xy / uOutSize; vec3 c = texture(uA, uv).rgb;
  if (uGlow > .01) {
    float lb = log2(uQ);
    vec3 b1 = textureLod(uA, uv, max(0., 3. + lb)).rgb, b2 = textureLod(uA, uv, max(0., 5. + lb)).rgb;
    c = mix(c, 1. - (1. - c) * (1. - b1), uGlow * .38);
    c = mix(c, 1. - (1. - c) * (1. - b2), uGlow * .18);
  }
  vec2 px = vec2(gl_FragCoord.x, uOutSize.y - gl_FragCoord.y);
  if (uVig > .01) {
    float r0 = min(uOutSize.x, uOutSize.y) * .3, r1 = length(uOutSize) * .56;
    float t = clamp((length(px - uOutSize * .5) - r0) / (r1 - r0), 0., 1.);
    c = mix(c, vec3(20., 10., 5.) / 255., uVig * .62 * t);
  }
  if (uGrain > .01) {
    ivec2 q = ivec2(floor(px / uQ)) & ivec2(511);
    float n = (texelFetch(uNoise, q, 0).r - .5) * uGrain * 34. / 255. * (1.1 - abs((c.r + c.g + c.b) / 3. - .5));
    c += vec3(n, n, n * 1.05);
  }
  o = vec4(clamp(c, 0., 1.), 1.);
}`;
function glProg(gl, fs) {
  const mk = (t, s) => { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(h)); return h; };
  const p = gl.createProgram(); gl.attachShader(p, mk(gl.VERTEX_SHADER, VS)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const loc = {}; return { p, u: (n) => (loc[n] ??= gl.getUniformLocation(p, n)) };
}
function glInit() {
  if (GL || glFail) return GL;
  try {
    const gl = glc.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true }); if (!gl) throw new Error('no webgl2');
    GL = { gl, grade: glProg(gl, FS_GRADE), post: glProg(gl, FS_POST) };
    const nt = noiseTile(), bytes = new Uint8Array(nt.length); for (let i = 0; i < nt.length; i++) bytes[i] = Math.round((nt[i] + .5) * 255);
    noiseTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, noiseTex); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 512, 512, 0, gl.RED, gl.UNSIGNED_BYTE, bytes);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    srcTex = gl.createTexture(); fboTex = gl.createTexture(); fbo = gl.createFramebuffer();
    glc.addEventListener('webglcontextlost', (e) => { e.preventDefault(); glFail = true; GL = null; schedule(); });
  } catch (e) { console.warn('GPU unavailable, using CPU renderer:', e.message); glFail = true; GL = null; }
  return GL;
}
const glOn = () => state.gpu && !!glInit();
function renderGL(pw, ph, Q, v, P) {
  try {
    const { gl, grade, post } = GL, r = v.r;
    if (Math.max(r.width, r.height) > gl.getParameter(gl.MAX_TEXTURE_SIZE)) return false;
    if (glc.width !== pw || glc.height !== ph) { glc.width = pw; glc.height = ph; }
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, srcTex);
    if (srcFor !== r) {
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, r); gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); srcFor = r;
    }
    if (fboW !== pw || fboH !== ph) {
      gl.bindTexture(gl.TEXTURE_2D, fboTex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, pw, ph, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fboTex, 0); fboW = pw; fboH = ph;
    }
    // pass 1: geometry + colour grade into the offscreen texture
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.viewport(0, 0, pw, ph); gl.useProgram(grade.p);
    gl.bindTexture(gl.TEXTURE_2D, srcTex); gl.uniform1i(grade.u('uSrc'), 0);
    gl.uniform2f(grade.u('uCenter'), v.cx, v.cy); gl.uniform2f(grade.u('uSrcSize'), r.width, r.height); gl.uniform2f(grade.u('uOutSize'), pw, ph);
    gl.uniform2f(grade.u('uRot'), Math.cos(v.t), Math.sin(v.t)); gl.uniform1f(grade.u('uScale'), 1 / (v.s * Q));
    gl.uniform1f(grade.u('uEx'), Math.pow(2, P.exposure * 1.2)); gl.uniform1f(grade.u('uCt'), 1 + P.contrast); gl.uniform1f(grade.u('uFade'), P.fade * .11);
    gl.uniform1f(grade.u('uWarm'), P.warmth); gl.uniform1f(grade.u('uSat'), 1 + P.saturation); gl.uniform1f(grade.u('uCross'), P.cross || 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindTexture(gl.TEXTURE_2D, fboTex); gl.generateMipmap(gl.TEXTURE_2D);
    // pass 2: glow + vignette + grain to the canvas
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, pw, ph); gl.useProgram(post.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, fboTex); gl.uniform1i(post.u('uA'), 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, noiseTex); gl.uniform1i(post.u('uNoise'), 1);
    gl.uniform2f(post.u('uOutSize'), pw, ph); gl.uniform1f(post.u('uGlow'), P.glow); gl.uniform1f(post.u('uVig'), P.vignette); gl.uniform1f(post.u('uGrain'), P.grain); gl.uniform1f(post.u('uQ'), Q);
    gl.drawArrays(gl.TRIANGLES, 0, 3); gl.activeTexture(gl.TEXTURE0);
    return true;
  } catch (e) { console.warn('GPU render failed, falling back:', e.message); glFail = true; GL = null; return false; }
}
// user switch
const gpuBox = $('#gpu');
function syncGpu() { const ok = !!glInit(); const gb = $('#gpubtn'); gb.textContent = ok ? (state.gpu ? '⚡ GPU: On' : '⚡ GPU: Off') : '⚡ GPU: n/a'; gb.classList.toggle('on', ok && state.gpu); gb.setAttribute('aria-pressed', String(ok && state.gpu)); gpuBox.disabled = !ok; gpuBox.checked = ok && state.gpu; $('#gpulabel').textContent = ok ? 'Use GPU acceleration (faster)' : 'GPU acceleration isn’t available on this device'; }
gpuBox.addEventListener('change', () => { state.gpu = gpuBox.checked; try { localStorage.setItem('instant.gpu', state.gpu ? '1' : '0'); } catch {} rsrcReset(); render(); syncGpu(); });
function rsrcReset() { srcFor = null; }
syncGpu();

function fileName() { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `KieselInstant_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.png`; }
function resetAll() {                                    // defaults for a new photo (GPU choice and consent are kept)
  cancelAnimationFrame(tw);
  Object.assign(state, { fmt: 'mini', preset: 'Classic', p: { ...PRESETS.Classic }, zoom: 1, px: .5, py: .5, rot: 0, angle: 0, grid: false, caption: '', date: false, dateVal: '', frame: true, fx: { leak: 0, burn: 0, dust: 0 } });
  $('#caption').value = ''; syncDate(); syncUI(); $('#panel').scrollTop = 0;
}

$('#gpubtn').addEventListener('click', () => {           // header switch; mirrors the checkbox in Film look
  if (gpuBox.disabled) return msg('GPU acceleration isn’t available on this device.', 'info');
  gpuBox.checked = !gpuBox.checked; gpuBox.dispatchEvent(new Event('change'));
});
