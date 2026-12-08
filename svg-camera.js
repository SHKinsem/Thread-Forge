import './svg-camera.css';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const isHandle = node => node?.closest?.('[data-thread-dim],[data-tooth-field]');
const instances = new WeakMap();

/** Independent, model-neutral cameras. Geometry is never scaled in model space. */
export function installSvgCamera(svg, { onClearInteraction, wheelOverlay } = {}) {
  if (instances.has(svg)) return instances.get(svg);
  const home = Array.from(svg.getAttribute('viewBox').trim().split(/[ ,]+/), Number);
  const [x0, y0, W, H] = home;
  const stage = svg.closest('.viewport');
  if (!stage || !(W > 0 && H > 0)) throw Error('An SVG viewport with a valid viewBox is required.');
  const mode = svg.id.replace(/-svg$/, '');
  const abort = new AbortController();
  const on = (el, event, handler, opts = {}) =>
    el.addEventListener(event, handler, { ...opts, signal: abort.signal });
  const oldTab = svg.getAttribute('tabindex');
  svg.classList.add('svg-camera-surface');
  svg.setAttribute('tabindex', '0');

  const bar = document.createElement('div');
  bar.className = 'svg-camera-controls';
  bar.dataset.camera = mode;
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', mode === 'tooth' ? '单牙视图缩放' : '剖面视图缩放');
  bar.title = '滚轮缩放 · 拖动画布平移 · 双击复位';
  const button = (glyph, label, action) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = glyph; b.title = label;
    b.setAttribute('aria-label', label); b.setAttribute('aria-controls', svg.id);
    on(b, 'click', action); bar.append(b); return b;
  };
  let box = home.slice();
  let written = home.join(' ');
  const min = 0.5, max = 12;
  const scale = () => W / box[2];
  const pct = document.createElement('span');
  pct.className = 'svg-camera-percent';
  pct.setAttribute('aria-hidden', 'true');
  const minus = button('−','缩小（−）', () => step(1 / 1.25));
  bar.append(pct);
  const plus = button('+','放大（+）', () => step(1.25));
  const fit = button('适配','适配图纸（F 或 0）', () => reset());
  fit.className = 'svg-camera-fit';
  stage.append(bar);

  function write() {
    if (svg.getAttribute('viewBox') !== written) svg.setAttribute('viewBox', written);
  }
  function paint() {
    // The drawing's centre can be moved to any portion of the sheet, but never lost.
    box[0] = clamp(box[0], x0 - box[2] / 2, x0 + W - box[2] / 2);
    box[1] = clamp(box[1], y0 - box[3] / 2, y0 + H - box[3] / 2);
    written = box.join(' ');
    write();
    const z = scale();
    pct.textContent = Math.round(z * 100) + '%';
    minus.disabled = z <= min + 1e-7;
    plus.disabled = z >= max - 1e-7;
  }
  // The detail renderer may re-emit its nominal viewBox during animation or edits.
  // Camera state lives outside the generated SVG markup and is restored before paint.
  const observer = new MutationObserver(write);
  observer.observe(svg, { attributes: true, attributeFilter: ['viewBox'] });
  const clear = () => { onClearInteraction?.(); write(); };
  function reset() { clear(); box = home.slice(); paint(); }
  const coords = (clientX, clientY) => {
    const m = svg.getScreenCTM(); if (!m) return null;
    const p = new DOMPoint(clientX, clientY).matrixTransform(m.inverse());
    return Number.isFinite(p.x + p.y) ? p : null;
  };
  function zoom(factor, anchor, dest = anchor) {
    const old = scale(), next = clamp(old * factor, min, max), q = old / next;
    box = [anchor.x - (dest.x - box[0]) * q, anchor.y - (dest.y - box[1]) * q,
      W / next, H / next];
    paint();
  }
  function step(factor) {
    clear(); zoom(factor, {x: box[0] + box[2] / 2, y: box[1] + box[3] / 2});
  }
  const touches = new Map();
  let moved = false;
  const wheel = e => {
    e.preventDefault();
    if (touches.size) return;
    const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? svg.clientHeight : 1);
    if (!delta) return;
    clear(); const anchor = coords(e.clientX, e.clientY); if (!anchor) return;
    zoom(Math.exp(-clamp(delta, -600, 600) * 0.002), anchor);
  };
  on(svg, 'wheel', wheel, { passive: false });
  if (wheelOverlay) on(wheelOverlay, 'wheel', wheel, { passive: false });

  on(svg, 'pointerdown', e => {
    if (isHandle(e.target) || ![0,1].includes(e.button) || touches.size >= 2) return;
    e.preventDefault();
    if (!touches.size) { moved = false; svg.focus({ preventScroll: true }); }
    touches.set(e.pointerId, [e.clientX,e.clientY]); svg.setPointerCapture(e.pointerId);
    svg.classList.add('svg-camera-grabbing');
  });
  function gesture() {
    const [a,b] = [...touches.values()];
    return b ? [(a[0]+b[0])/2,(a[1]+b[1])/2,Math.hypot(a[0]-b[0],a[1]-b[1])]
             : [a[0],a[1],0];
  }
  on(svg, 'pointermove', e => {
    if (!touches.has(e.pointerId)) return;
    const prev = gesture();
    touches.set(e.pointerId, [e.clientX,e.clientY]);
    const curr = gesture();
    if (prev.every((v,i) => v === curr[i])) return;
    if (!moved) { clear(); moved = true; }
    const from = coords(prev[0],prev[1]), to = coords(curr[0],curr[1]);
    if (!from || !to) return;
    zoom(prev[2] > 1 && curr[2] > 1 ? curr[2]/prev[2] : 1, from, to);
  });
  function release(e) {
    if (!touches.delete(e.pointerId)) return;
    if (svg.hasPointerCapture(e.pointerId)) svg.releasePointerCapture(e.pointerId);
    if (!touches.size) svg.classList.remove('svg-camera-grabbing');
  }
  for (const type of ['pointercancel','pointerup','lostpointercapture']) on(svg, type, release);
  on(svg, 'dblclick', e => { if (!isHandle(e.target)) { e.preventDefault(); reset(); } });
  on(svg, 'keydown', e => {
    if (e.target !== svg || e.ctrlKey || e.altKey || e.metaKey) return;
    if (['+','='].includes(e.key)) step(1.25);
    else if (e.key === '-') step(1/1.25);
    else if (['f','F','0','Home'].includes(e.key)) reset();
    else {
      const delta = {ArrowLeft:[-.1,0],ArrowRight:[.1,0],ArrowUp:[0,-.1],ArrowDown:[0,.1]}[e.key];
      if (!delta) return;
      clear(); box[0] += delta[0]*box[2]; box[1] += delta[1]*box[3]; paint();
    }
    e.preventDefault();
  });
  paint();
  const api = { reset, dispose() {
    observer.disconnect(); abort.abort(); bar.remove(); instances.delete(svg);
    svg.classList.remove('svg-camera-surface','svg-camera-grabbing');
    svg.setAttribute('viewBox',home.join(' '));
    if (oldTab == null) svg.removeAttribute('tabindex'); else svg.setAttribute('tabindex',oldTab);
  } };
  instances.set(svg,api); return api;
}
