import './section-grid.css';

const SPACINGS = [0.1, 0.25, 0.5, 1, 2];
const KEY = 'thread-forge.section-grid.v1';
const installed = new WeakMap();
function initial() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY));
    return { spacing: SPACINGS.includes(d?.spacing) ? d.spacing : .5, enabled: d?.enabled !== false };
  } catch { return { spacing:.5, enabled:true }; }
}
const tidy = n => String(Number(n.toFixed(4)));

/** Section coordinates are radii and axial lengths in millimetres.
 * snap accepts a diameter when axis='diameter'; never pass a radius as a diameter.
 * Insert markup() FIRST, inside the drawing's coordinate space, behind geometry.
 * Camera-only changes repaint just the grid (not the geometry or focused controls).
 */
export function installSectionGrid(svg, {onChange} = {}) {
  if (installed.has(svg)) return installed.get(svg);
  const stage = svg.closest('.viewport');
  if (!stage) throw Error('Section grid requires a viewport.');
  const prefs = initial();
  let last = null, cachedPaths = '', scheduled = 0;
  const bar = document.createElement('div');
  bar.className = 'section-grid-bar';
  bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', '剖面网格与吸附');
  bar.innerHTML = '<label class="section-grid-spacing"><span>格距</span><select aria-label="剖面空间网格间距"></select></label><button class="section-grid-snap" type="button"><svg aria-hidden="true" viewBox="0 0 18 18"><path d="M3.3 3.2v6a5.7 5.7 0 0 0 11.4 0v-6h-3.1v6a2.6 2.6 0 0 1-5.2 0v-6zM3.3 6.1h3.1m5.2 0h3.1"/></svg><span></span></button>';
  const menu = bar.querySelector('select'), toggle = bar.querySelector('button');
  for (const step of SPACINGS) menu.add(new Option(step+' mm', String(step)));
  stage.append(bar); stage.classList.add('has-section-grid');
  function sync() {
    menu.value = String(prefs.spacing);
    toggle.setAttribute('aria-pressed', String(prefs.enabled));
    toggle.setAttribute('aria-label', '网格吸附');
    toggle.title = prefs.enabled ? '关闭网格吸附，自由拖动轮廓' : '开启网格吸附，拖动时对齐网格';
    toggle.lastElementChild.textContent = prefs.enabled ? '吸附 开' : '吸附 关';
  }
  function change() {
    sync();
    try { localStorage.setItem(KEY,JSON.stringify(prefs)); } catch { /* Private or restricted storage */ }
    repaint(); onChange?.({...prefs});
  }
  menu.addEventListener('change',() => {
    const v = Number(menu.value);
    if (SPACINGS.includes(v)) { prefs.spacing = v; change(); }
  });
  toggle.addEventListener('click',() => { prefs.enabled = !prefs.enabled; change(); });
  sync();

  // Use actual visible bounds, including the letterboxed area of preserveAspectRatio.
  // SVG CTM accounts for both camera zoom and responsive viewport CSS sizing.
  function paths({scale,cx,base}) {
    const matrix = svg.getScreenCTM(), rect = svg.getBoundingClientRect();
    if (!(scale > 0 && matrix?.a > 0 && matrix?.d > 0 && rect.width > 0 && rect.height > 0)) return '';
    const minX = (rect.left - matrix.e) / matrix.a, maxX = (rect.right - matrix.e) / matrix.a;
    const minY = (rect.top - matrix.f) / matrix.d, maxY = (rect.bottom - matrix.f) / matrix.d;
    const pixelStep = prefs.spacing * scale * Math.min(matrix.a, matrix.d);
    // Thin crowded lines in the 1,2,5 series without changing the snap lattice.
    const need = Math.max(1, 8 / pixelStep), decade = 10 ** Math.floor(Math.log10(need));
    const stride = [1,2,5,10].find(n => n * decade >= need) * decade;
    const gap = scale * prefs.spacing * stride;
    const hint = '空间格距 '+prefs.spacing+' mm；直径每格变化 '+tidy(2*prefs.spacing)+' mm'+(stride>1?'。当前缩放每 '+stride+' 格显示一线；放大可见细格。':'。');
    if (menu.title !== hint) menu.title = hint;
    const d = [[],[]];
    // Keep model-space coordinates intact. The only CSS-pixel constants here
    // are visual stroke widths and the minimum legibility spacing above.
    for (let i=Math.ceil((minX-cx)/gap);i<=Math.floor((maxX-cx)/gap);i++)
      d[Number(i%5===0)].push('M'+tidy(cx+i*gap)+' '+tidy(minY)+'V'+tidy(maxY));
    for (let j=Math.ceil((minY-base)/gap);j<=Math.floor((maxY-base)/gap);j++)
      d[Number(j%5===0)].push('M'+tidy(minX)+' '+tidy(base+j*gap)+'H'+tidy(maxX));
    return d.map((commands,i)=>'<path class="grid-'+(i?'major':'minor')+'" d="'+commands.join('')+'"/>').join('');
  }
  function repaint() {
    const layer = svg.querySelector('[data-section-grid]');
    if (last) { cachedPaths = paths(last); if (layer) layer.innerHTML = cachedPaths; }
  }
  function enqueue() {
    if (!scheduled) scheduled = requestAnimationFrame(() => { scheduled=0; repaint(); });
  }
  const observer = new MutationObserver(enqueue);
  observer.observe(svg,{attributes:true, attributeFilter:['viewBox','hidden']});
  const size = new ResizeObserver(enqueue); size.observe(svg);
  const api = {
    snap(value, axis='length') {
      if (!prefs.enabled || !Number.isFinite(value)) return value;
      const step = prefs.spacing * (axis === 'diameter' ? 2 : 1);
      const units = Math.abs(value) / step;
      // Decimal half-ticks (e.g. 0.35 / 0.1) can be one ulp below their tie.
      const tick = Math.round(units + Number.EPSILON * Math.max(units, 1));
      return Number((Math.sign(value)*tick*step).toFixed(8)) || 0;
    },
    markup({scale,cx,base}) {
      // During thread animation only the model moves; don't force a layout read
      // on every frame. Camera/size observers and preference changes refresh this cache.
      if (!last || last.scale !== scale || last.cx !== cx || last.base !== base) {
        last = {scale,cx,base}; cachedPaths = paths(last);
      }
      return '<g data-section-grid="" aria-hidden="true" pointer-events="none">'+cachedPaths+'</g>';
    },
    get settings() { return {...prefs}; },
    reset() { prefs.spacing=.5; prefs.enabled=true; change(); },
    dispose() {
      if (scheduled) cancelAnimationFrame(scheduled);
      observer.disconnect(); size.disconnect(); bar.remove(); stage.classList.remove('has-section-grid');
      svg.querySelector('[data-section-grid]')?.remove(); installed.delete(svg);
    }
  };
  installed.set(svg,api); return api;
}
