// Use normal HTML buttons on a screen-space layer. No SVG paint or stroke can
// turn the hit targets into visible geometry when the section view is zoomed.
export function installSectionCorners(svg) {
  const viewport = svg.parentElement;
  const layer = document.createElement('div');
  layer.className = 'section-corner-layer';
  const controls = new Map();
  for (const [key, side] of [['maleChamfer', 1], ['femaleChamfer', -1]]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'section-corner';
    button.dataset.threadDim = key;
    button.dataset.dimAxis = 'chamfer';
    button.dataset.side = side;
    button.hidden = true;
    layer.append(button);
    controls.set(key, button);
  }
  viewport.append(layer);
  let corners = [];
  function place() {
    if (!corners.length) return;
    const matrix = svg.getScreenCTM();
    const frame = layer.getBoundingClientRect();
    const clip = svg.getBoundingClientRect();
    const scaleX = frame.width / layer.clientWidth, scaleY = frame.height / layer.clientHeight;
    for (const {key, x, y} of corners) {
      const button = controls.get(key);
      const p = matrix && new DOMPoint(x,y).matrixTransform(matrix);
      button.hidden = !p || !scaleX || !scaleY || p.x < clip.left || p.x > clip.right || p.y < clip.top || p.y > clip.bottom;
      if (button.hidden) continue;
      button.style.left = (p.x - frame.left) / scaleX + 'px';
      button.style.top = (p.y - frame.top) / scaleY + 'px';
    }
  }
  const resize = new ResizeObserver(place);
  resize.observe(svg);
  const camera = new MutationObserver(place);
  camera.observe(svg, {attributes: true, attributeFilter: ['viewBox']});
  return {layer, render(next) {
    corners = next;
    for (const {key, label, active} of next) {
      const button = controls.get(key);
      button.setAttribute('aria-label', label);
      button.classList.toggle('active', active);
    }
    place();
  }};
}
