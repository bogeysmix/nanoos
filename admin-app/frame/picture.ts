// A small picture of the dashboard, for its card on the overview. A browser gives a page no way to photograph itself,
// so this draws what can be seen on a canvas: boxes, pictures, charts and words, each where it stands. It has to be
// recognizable at the size of a card, not exact.
const [WIDTH, HEIGHT] = [640, 512];
const LEFT_OUT = '.page-head, .controls, .sea .layers, .sea .zoom, .sea .views, .sea .readout';
const MOST_MARKS = 8000; // in one chart: more would take longer than a picture is worth
const DRAWN = ['fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin',
  'opacity', 'font-size', 'font-weight', 'text-anchor', 'dominant-baseline', 'visibility', 'display', 'clip-path', 'mix-blend-mode'];

function loaded(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = src;
  });
}

/** A chart as a picture of its own. It has no style sheet there, so every mark takes its looks along. */
async function chart(svg: SVGSVGElement, at: DOMRect) {
  const from = [svg, ...svg.querySelectorAll<SVGElement>('*')];
  if (from.length > MOST_MARKS) return null;
  const copy = svg.cloneNode(true) as SVGSVGElement;
  const to = [copy, ...copy.querySelectorAll<SVGElement>('*')];
  from.forEach((el, n) => {
    const looks = getComputedStyle(el);
    to[n]!.setAttribute('style', DRAWN.map((name) => `${name}:${looks.getPropertyValue(name)}`).join(';').replace(/"/g, "'") + ';font-family:sans-serif');
  });
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  copy.setAttribute('width', String(at.width));
  copy.setAttribute('height', String(at.height));
  return loaded(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`);
}

/** The 3D coast has to be read in the moment it draws (coast3d.tsx answers this). Any other canvas can be read as it is. */
function readCanvas(canvas: HTMLCanvasElement, draw: (canvas: HTMLCanvasElement) => void) {
  return new Promise<void>((resolve) => {
    const done = () => { draw(canvas); resolve(); };
    if (canvas.dispatchEvent(new CustomEvent('picture', { detail: done, cancelable: true }))) done();
    else setTimeout(resolve, 1500); // it was asked for and never came
  });
}

function words(pen: CanvasRenderingContext2D, node: Text, bottom: number) {
  const looks = getComputedStyle(node.parentElement!);
  pen.font = `${looks.fontWeight} ${looks.fontSize} ${looks.fontFamily}`;
  pen.fillStyle = looks.color;
  pen.textBaseline = 'middle';
  const range = document.createRange();
  for (const word of node.data.matchAll(/\S+/g)) {
    range.setStart(node, word.index);
    range.setEnd(node, word.index + word[0].length);
    const at = range.getBoundingClientRect();
    if (at.top > bottom) return;
    if (at.width) pen.fillText(word[0], at.left, at.top + at.height / 2);
  }
}

export async function picture() {
  const page = document.querySelector('.page');
  if (!page || !innerWidth) return null;
  const canvas = Object.assign(document.createElement('canvas'), { width: WIDTH, height: HEIGHT });
  const pen = canvas.getContext('2d')!;
  const scale = WIDTH / innerWidth;
  // From the first thing under the title and its controls, wherever the person has scrolled to. The card has the title.
  const first = page.querySelector('.hero, .grid, .page > .panel');
  const down = -(first?.getBoundingClientRect().top ?? -scrollY) + (first?.matches('.hero') ? 0 : 12);
  const bottom = HEIGHT / scale - down;
  const ground = pen.createLinearGradient(0, 0, 0, HEIGHT);
  ground.addColorStop(0, '#0c324e');
  ground.addColorStop(1, '#06182a');
  pen.fillStyle = ground;
  pen.fillRect(0, 0, WIDTH, HEIGHT);
  pen.setTransform(scale, 0, 0, scale, 0, down * scale);

  const walk = document.createTreeWalker(page, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (node) =>
    node instanceof Element && (node.parentElement?.closest('svg') || node.matches(LEFT_OUT)) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT);
  while (walk.nextNode()) {
    const node = walk.currentNode;
    if (node instanceof Text) {
      const holder = node.parentElement!;
      if (node.data.trim() && !holder.closest('svg, style, select') && getComputedStyle(holder).visibility === 'visible') words(pen, node, bottom);
      continue;
    }
    const el = node as HTMLElement | SVGSVGElement;
    const at = el.getBoundingClientRect();
    const looks = getComputedStyle(el);
    if (!at.width || !at.height || at.top > bottom || at.bottom < -down || looks.visibility !== 'visible' || looks.display === 'none') continue;
    pen.globalAlpha = Number(looks.opacity);
    pen.beginPath();
    pen.roundRect(at.left, at.top, at.width, at.height, parseFloat(looks.borderTopLeftRadius) || 0);
    if (!/, 0\)$|transparent/.test(looks.backgroundColor)) {
      pen.fillStyle = looks.backgroundColor;
      pen.fill();
    }
    if (parseFloat(looks.borderTopWidth) && parseFloat(looks.borderLeftWidth)) {
      pen.strokeStyle = looks.borderTopColor;
      pen.stroke();
    }
    const draw = (image: CanvasImageSource) => pen.drawImage(image, at.left, at.top, at.width, at.height);
    try {
      if (el instanceof HTMLCanvasElement) await readCanvas(el, draw);
      else if (el instanceof HTMLImageElement) draw(el);
      else if (el instanceof SVGSVGElement) {
        const drawn = await chart(el, at);
        if (drawn) draw(drawn);
      }
    } catch { /* the rest of the picture is still worth having */ }
    pen.globalAlpha = 1;
  }
  return canvas.toDataURL('image/jpeg', 0.82);
}
