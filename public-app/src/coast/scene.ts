// The 3D coast: seafloor, water, tide gauge columns and glider curtains. It draws only when something changed,
// so a page left open costs no battery. Labels are HTML, placed by CoastView through `onFrame`.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { MapField } from '@nanoos/shared';
import type { Crossing, Placed } from '../analysis';
import { differenceColor, levelColor, temperatureColor } from '../colors';
import { AREAS, type Area } from './areas';
import { BLOCKS, CENTER, DEGREE, FLOOR, LAND, LEVEL, SQUEEZE, STRETCH_GLSL, toLat, toLon, toX, toY, toZ } from './geo';

THREE.ColorManagement.enabled = false; // the colors here are the same sRGB values the page uses

export type View = 'sea' | 'above' | 'below';
export type Project = (lon: number, lat: number, y: number) => { x: number; y: number } | null;
export interface Column { id: string; lon: number; lat: number; value: number | null }

const vec = (lon: number, lat: number, y = 0) => new THREE.Vector3(toX(lon), y, toZ(lat));

const glsl = `
  uniform sampler2D heights;
  uniform vec4 bounds; // west, east, north, south
  varying vec2 at;
  varying vec2 place;
  vec3 placed(float y) {
    return vec3((place.x - (${CENTER.lon.toFixed(4)})) * ${(DEGREE * SQUEEZE).toFixed(6)}, y, (${CENTER.lat.toFixed(4)} - place.y) * ${DEGREE.toFixed(6)});
  }
  float high(vec2 p) { return texture2D(heights, p).r; }
`;

async function loadHeights(url: string) {
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = document.createElement('canvas');
  const { width, height } = image;
  canvas.width = width;
  canvas.height = height;
  const pen = canvas.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' })!;
  pen.drawImage(image, 0, 0);
  const pixels = pen.getImageData(0, 0, width, height).data;
  const metres = new Float32Array(width * height);
  const half = new Uint16Array(width * height);
  for (let i = 0; i < metres.length; i++) {
    metres[i] = pixels[i * 4]! * 256 + pixels[i * 4 + 1]! - 8000;
    half[i] = THREE.DataUtils.toHalfFloat(metres[i]!);
  }
  const texture = new THREE.DataTexture(half, width, height, THREE.RedFormat, THREE.HalfFloatType);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return { width, height, metres, texture };
}
type Heights = Awaited<ReturnType<typeof loadHeights>>;
/** One block of ground once it is on the screen. */
interface Block {
  heights: Heights;
  /** Which part of the map layer lies over this block. */
  window: { value: THREE.Vector4 };
  /** The water's cut face where the next block goes, hidden once that one is there. */
  seams: { with: number; faces: THREE.Object3D[] }[];
}

// What a held key does, as [sideways, forward, zoom]. With Shift the arrows turn instead of move.
const KEYS: Record<string, [number, number, number]> = {
  ArrowLeft: [-1, 0, 0], ArrowRight: [1, 0, 0], ArrowUp: [0, 1, 0], ArrowDown: [0, -1, 0],
  '+': [0, 0, -1], '=': [0, 0, -1], '-': [0, 0, 1], _: [0, 0, 1],
};

export class CoastScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(28, 1, 0.1, 100);
  private controls: OrbitControls;
  private columns = new Map<string, THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>>();
  private curtains = new Map<string, THREE.Group>();
  private vessels = new Map<string, THREE.Mesh>();
  private view: View = 'sea';
  private frame = 0;
  private flight: { from: THREE.Vector3; to: THREE.Vector3; fromTarget: THREE.Vector3; toTarget: THREE.Vector3; start: number; last: number; lift: number } | null = null;
  private moved = false;
  private grown = 0;
  private born = 0;
  private blocks = new Map<number, Block>();
  private loads = new Map<number, Promise<void>>();
  private field: MapField | null = null;
  private area = AREAS[0]!;
  private lastColumns: Column[] = [];
  private groups = { gauges: new THREE.Group(), gliders: new THREE.Group(), mooring: new THREE.Group() };
  private sea = {
    field: { value: null as THREE.Texture | null },
    ramp: { value: null as THREE.Texture | null },
    limit: { value: 1 },
    lift: { value: 0 },
    on: { value: 0 },
    grid: { value: 1 },
    contours: { value: 1 },
  };
  private held = new Set<string>();
  private turning = false;
  private heldAt = 0;
  private stop = new AbortController();
  private disposed = false;

  /** `covered`: how many pixels at the right of a wide view something else lies over. `high`: how far above the sea
   *  the view from the sea has to reach, when that is more than the area asks for. */
  constructor(private canvas: HTMLCanvasElement, private onFrame: (project: Project) => void, private still: boolean, private covered = 280, private high?: number) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.listen(canvas.parentElement!); // before OrbitControls, so that these listeners run first
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.minDistance = 2.5;
    this.controls.maxDistance = 45;
    this.controls.screenSpacePanning = false; // move over the sea, not up and down the screen
    this.controls.zoomToCursor = true;
    this.controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    this.controls.maxPolarAngle = 1.62;
    this.scene.add(...Object.values(this.groups));
    canvas.style.touchAction = 'pan-y'; // a finger moving up or down still scrolls the page
    this.controls.addEventListener('start', () => {
      this.moved = true;
      this.flight = null;
    });
    this.controls.addEventListener('change', () => this.draw());
  }

  /** Dragging, wheel and keys. The labels lie over the canvas, so a drag or a pinch may start on one of them too. */
  private listen(stage: HTMLElement) {
    const { signal } = this.stop;
    const canvas = this.canvas;
    const onPanel = (e: Event) => !!(e.target as Element).closest('.layers, .zoom');

    // The wheel scrolls the page. It zooms only with Ctrl or Cmd held, which is also what a trackpad pinch sends.
    stage.addEventListener('wheel', (e) => {
      if (onPanel(e)) return;
      if (!e.ctrlKey && !e.metaKey) return e.stopPropagation();
      if (e.target === canvas) return;
      e.preventDefault();
      canvas.dispatchEvent(new WheelEvent('wheel', e));
    }, { capture: true, passive: false, signal });

    // Two fingers move and zoom the map. Without this the browser would scroll the page with them.
    for (const type of ['touchstart', 'touchmove'] as const) {
      stage.addEventListener(type, (e) => { if (e.touches.length > 1 && e.cancelable && !onPanel(e)) e.preventDefault(); }, { passive: false, signal });
    }

    // One finger on a label is a tap. With a second finger down it is a gesture, so the canvas gets both.
    const fingers = new Map<number, { event: PointerEvent; sent: boolean }>();
    const touch = (e: PointerEvent) => {
      if (fingers.has(e.pointerId)) return; // sent from below
      fingers.set(e.pointerId, { event: e, sent: e.target === canvas });
      if (fingers.size < 2) return;
      for (const finger of fingers.values()) {
        if (finger.sent) continue;
        finger.sent = true;
        canvas.dispatchEvent(new PointerEvent('pointerdown', finger.event));
      }
    };

    let last: { id: number; x: number; y: number; turn: boolean } | null = null;
    let dragged = false;
    stage.addEventListener('pointerdown', (e) => {
      if (onPanel(e)) return;
      if (e.pointerType === 'touch') return touch(e); // OrbitControls has touch, and the wheel button
      if (e.target === canvas) canvas.focus({ preventScroll: true });
      if (e.button === 1) return;
      e.stopPropagation();
      last = { id: e.pointerId, x: e.clientX, y: e.clientY, turn: e.button === 2 || e.shiftKey || e.ctrlKey || e.metaKey };
      dragged = false;
    }, { capture: true, signal });
    window.addEventListener('pointermove', (e) => {
      if (!last || e.pointerId !== last.id) return;
      const [dx, dy] = [e.clientX - last.x, e.clientY - last.y];
      if (!dragged && Math.hypot(dx, dy) < 4) return;
      dragged = true;
      last = { ...last, x: e.clientX, y: e.clientY };
      if (last.turn) this.turn((-dx * 2 * Math.PI) / canvas.clientHeight, (-dy * 2 * Math.PI) / canvas.clientHeight);
      else this.pan(dx, dy);
    }, { signal });
    for (const type of ['pointerup', 'pointercancel'] as const) {
      window.addEventListener(type, (e) => { fingers.delete(e.pointerId); last = null; }, { signal });
    }
    // A drag that began on a label is not a click on it. Clicks made with the keyboard have no detail.
    stage.addEventListener('click', (e) => {
      if (!dragged || !e.detail || onPanel(e)) return;
      e.preventDefault();
      e.stopPropagation();
    }, { capture: true, signal });
    stage.addEventListener('contextmenu', (e) => { if (!onPanel(e)) e.preventDefault(); }, { signal });
    stage.addEventListener('dragstart', (e) => e.preventDefault(), { signal });

    stage.addEventListener('keydown', (e) => {
      if (!KEYS[e.key] || e.ctrlKey || e.metaKey || e.altKey || (e.target as Element).closest('.layers')) return;
      e.preventDefault();
      this.turning = e.shiftKey;
      if (this.held.has(e.key)) return;
      if (!this.held.size) this.heldAt = performance.now();
      this.held.add(e.key);
      this.steer(0.06); // so that the shortest tap still does something
      this.draw();
    }, { signal });
    stage.addEventListener('keyup', (e) => {
      this.turning = e.shiftKey;
      // The + key gives another name when Shift is let go first.
      if (KEYS[e.key]?.[2]) for (const key of this.held) { if (KEYS[key]![2]) this.held.delete(key); }
      this.held.delete(e.key);
    }, { signal });
    stage.addEventListener('focusout', () => this.held.clear(), { signal });
  }

  /** Do what the held keys ask, for this many seconds. */
  private steer(seconds: number) {
    let [x, y, zoom] = [0, 0, 0];
    for (const key of this.held) {
      x += KEYS[key]![0];
      y += KEYS[key]![1];
      zoom += KEYS[key]![2];
    }
    this.moved = true;
    this.flight = null;
    const { target } = this.controls;
    if (x || y) {
      if (this.turning) this.turn(x * seconds, -y * seconds * 0.7);
      else {
        const speed = this.canvas.clientHeight * 0.8 * seconds;
        this.pan(-x * speed, y * speed);
      }
    }
    if (zoom) this.camera.position.sub(target).multiplyScalar(Math.exp(zoom * seconds)).add(target);
    this.controls.update();
  }

  /** Go around the middle of the picture, and up or down, by these angles. */
  private turn(around: number, down: number) {
    this.moved = true;
    this.flight = null;
    const { target } = this.controls;
    const at = new THREE.Spherical().setFromVector3(this.camera.position.clone().sub(target));
    at.theta += around;
    at.phi = Math.min(Math.max(at.phi + down, 0.001), this.controls.maxPolarAngle);
    this.camera.position.setFromSpherical(at).add(target);
    this.controls.update();
    this.draw();
  }

  /** Move over the sea by this many pixels of dragging, so that what is in the middle keeps up with the pointer. */
  private pan(dx: number, dy: number) {
    this.moved = true;
    this.flight = null;
    const pixel = (2 * this.controls.getDistance() * Math.tan((this.camera.fov * Math.PI) / 360)) / this.canvas.clientHeight;
    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
    const ahead = new THREE.Vector3(0, 1, 0).cross(right);
    // Seen at a low angle the sea is squeezed up and down the screen, so the same drag covers more of it.
    const squeeze = Math.max(Math.cos(this.controls.getPolarAngle()), 0.3);
    const by = right.multiplyScalar(-dx * pixel).addScaledVector(ahead, (dy * pixel) / squeeze);
    this.camera.position.add(by);
    this.controls.target.add(by);
    this.draw();
  }

  /** Keep the middle of the picture near the coast, so nobody loses the map. */
  private stay() {
    const { target } = this.controls;
    const kept = target.clone();
    const { west, east, north, south } = this.area.box;
    kept.x = Math.min(Math.max(kept.x, toX(west) - 1.5), toX(east) + 1.5);
    kept.z = Math.min(Math.max(kept.z, toZ(north) - 1), toZ(south) + 1);
    if (kept.equals(target)) return;
    this.camera.position.add(kept).sub(target);
    target.copy(kept);
  }

  /** The area to open with, before anything is drawn. */
  start(area: Area) {
    this.area = area;
  }

  /** The ground this area needs. The columns rise once it is there. */
  async load() {
    await Promise.all(this.area.blocks.map((block) => this.lay(block)));
    if (this.disposed) return;
    this.born ||= performance.now();
    this.draw();
  }

  /** Go to another part of the coast. The camera flies there while whatever ground is missing arrives. */
  async setArea(area: Area) {
    if (area === this.area) return;
    this.area = area;
    this.held.clear();
    this.grown = 0;
    this.born = 0;
    this.setView(this.view);
    const flying = this.flight;
    await this.load();
    // The columns wait for the camera.
    if (this.area === area && flying && this.flight === flying) this.born = Math.max(this.born, flying.start + flying.last * 0.7);
  }

  /** Load one block of ground, once. */
  lay(block: number): Promise<void> {
    const load = this.loads.get(block) ?? loadHeights(BLOCKS[block]!.url).then((heights) => {
      if (this.disposed) return heights.texture.dispose();
      this.ground(block, heights);
      this.draw();
    });
    this.loads.set(block, load);
    load.catch(() => this.loads.delete(block)); // so that it can be tried again
    return load;
  }

  private ground(index: number, heights: Heights) {
    const { width, height, metres, texture } = heights;
    const bounds = BLOCKS[index]!;
    const west = toX(bounds.west), east = toX(bounds.east), north = toZ(bounds.north), south = toZ(bounds.south);
    const block: Block = { heights, window: { value: new THREE.Vector4(0, 0, 1, 1) }, seams: [] };
    const uniforms = {
      ...this.sea, window: block.window, heights: { value: texture }, texel: { value: new THREE.Vector2(1 / width, 1 / height) },
      bounds: { value: new THREE.Vector4(bounds.west, bounds.east, bounds.north, bounds.south) },
    };
    // Row 0 of the grid is the north edge, and so is v = 0 here.
    const grid = new THREE.PlaneGeometry(1, 1, Math.floor(width / 2) - 1, Math.floor(height / 2) - 1);
    const seafloor = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: `${glsl}
        void main() {
          at = vec2(uv.x, 1.0 - uv.y);
          place = vec2(mix(bounds.x, bounds.y, at.x), mix(bounds.z, bounds.w, at.y));
          float h = high(at);
          float y = h < 0.0 ? -${STRETCH_GLSL} : h / 1000.0 * ${LAND.toFixed(3)};
          gl_Position = projectionMatrix * viewMatrix * vec4(placed(y), 1.0);
        }`,
      fragmentShader: `${glsl}
        uniform vec2 texel;
        uniform float contours;
        float contour(float h, float level) {
          float d = abs(h - level) / max(fwidth(h), 0.001);
          return 1.0 - smoothstep(0.4, 1.3, d);
        }
        void main() {
          float h = high(at);
          vec2 slope = vec2(high(at + vec2(texel.x, 0.0)) - high(at - vec2(texel.x, 0.0)), high(at + vec2(0.0, texel.y)) - high(at - vec2(0.0, texel.y)));
          float light = dot(normalize(vec3(-slope.x, 620.0, -slope.y)), normalize(vec3(-0.55, 0.75, -0.45)));
          vec3 color;
          if (h > 0.0) {
            color = mix(vec3(0.44, 0.47, 0.44), vec3(0.80, 0.79, 0.73), smoothstep(0.0, 2200.0, h)) * (0.35 + 0.85 * light);
          } else {
            float d = -h;
            color = mix(vec3(0.20, 0.55, 0.66), vec3(0.09, 0.36, 0.50), smoothstep(0.0, 200.0, d));
            color = mix(color, vec3(0.05, 0.22, 0.35), smoothstep(200.0, 1500.0, d));
            color = mix(color, vec3(0.03, 0.12, 0.22), smoothstep(1500.0, 3500.0, d));
            color *= 0.25 + 1.0 * light;
            float lines = max(contour(h, -200.0), 0.55 * max(contour(h, -1000.0), max(contour(h, -2000.0), contour(h, -3000.0))));
            color = mix(color, vec3(0.45, 0.78, 0.88), 0.38 * lines * contours);
          }
          color = mix(color, vec3(0.92, 0.96, 0.95), 0.75 * contour(h, 0.0));
          gl_FragColor = vec4(color, 1.0);
        }`,
    });
    const ground = new THREE.Mesh(grid, seafloor);
    ground.frustumCulled = false;
    this.scene.add(ground);

    // The cut faces of the block: rock below the seafloor, and water between it and the surface.
    const rock: number[] = [];
    // Water, and the line along the top of it, kept apart by the block that will touch it there. -1: none will.
    const water = new Map<number, { faces: number[]; line: number[] }>();
    const touching = (lon: number, side: 'north' | 'south') =>
      BLOCKS.findIndex((other) => other[side === 'north' ? 'south' : 'north'] === bounds[side] && lon >= other.west && lon <= other.east);
    const edge = (count: number, place: (i: number) => [number, number, number], side?: 'north' | 'south') => {
      for (let i = 0; i + 1 < count; i++) {
        const [ax, az, ah] = place(i);
        const [bx, bz, bh] = place(i + 1);
        const [ay, by] = [toY(ah), toY(bh)];
        rock.push(ax, ay, az, ax, FLOOR, az, bx, by, bz, bx, by, bz, ax, FLOOR, az, bx, FLOOR, bz);
        const next = side ? touching(toLon((ax + bx) / 2), side) : -1;
        const part = water.get(next) ?? { faces: [], line: [] };
        water.set(next, part);
        part.line.push(ax, 0, az, bx, 0, bz);
        if (ay < 0 || by < 0) part.faces.push(ax, 0, az, ax, Math.min(ay, 0), az, bx, 0, bz, bx, 0, bz, ax, Math.min(ay, 0), az, bx, Math.min(by, 0), bz);
      }
    };
    const row = (r: number) => (i: number): [number, number, number] => [west + ((east - west) * i) / (width - 1), r ? south : north, metres[r * width + i]!];
    const side = (c: number) => (i: number): [number, number, number] => [c ? east : west, north + ((south - north) * i) / (height - 1), metres[i * width + c]!];
    edge(width, row(0), 'north');
    edge(width, row(height - 1), 'south');
    edge(height, side(0));
    edge(height, side(width - 1));
    const points = (at: number[]) => new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    this.scene.add(new THREE.Mesh(points(rock), new THREE.MeshBasicMaterial({ color: '#0b2234', side: THREE.DoubleSide })));
    for (const [next, part] of water) {
      const face = new THREE.Mesh(points(part.faces), new THREE.MeshBasicMaterial({ color: '#3d9cc0', transparent: true, opacity: 0.13, side: THREE.DoubleSide, depthWrite: false }));
      face.renderOrder = 3;
      const rim = new THREE.LineSegments(points(part.line), new THREE.LineBasicMaterial({ color: '#8fc6dc', transparent: true, opacity: 0.55 }));
      this.scene.add(face, rim);
      if (next >= 0) block.seams.push({ with: next, faces: [face, rim] });
    }

    // The sea surface: a faint pane with a grid of degrees, or a map layer laid over it. A layer of heights also
    // lifts the surface, on the same scale as the tide gauge columns.
    const surface = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 124, Math.round((bounds.north - bounds.south) * 20)), new THREE.ShaderMaterial({
      uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: `${glsl}
        uniform sampler2D field; uniform vec4 window; uniform float lift;
        void main() {
          at = vec2(uv.x, 1.0 - uv.y);
          place = vec2(mix(bounds.x, bounds.y, at.x), mix(bounds.z, bounds.w, at.y));
          float y = 0.0;
          if (lift > 0.0) { vec4 f = texture2D(field, (at - window.xy) / window.zw); y = f.g > 0.01 ? f.r / f.g * lift : 0.0; }
          gl_Position = projectionMatrix * viewMatrix * vec4(placed(y), 1.0);
        }`,
      fragmentShader: `${glsl}
        uniform sampler2D field; uniform sampler2D ramp; uniform vec4 window; uniform float limit; uniform float on; uniform float grid;
        float line(float degrees) { float d = abs(fract(degrees + 0.5) - 0.5) / fwidth(degrees); return 1.0 - smoothstep(0.3, 1.2, d); }
        void main() {
          if (high(at) > 0.0) discard;
          vec4 color = vec4(0.45, 0.78, 0.9, 0.08);
          if (on > 0.0) {
            vec4 f = texture2D(field, (at - window.xy) / window.zw);
            vec2 q = (at - window.xy) / window.zw;
            if (f.g > 0.4 && q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0) color = vec4(texture2D(ramp, vec2(clamp(f.r / f.g / limit * 0.5 + 0.5, 0.0, 1.0), 0.5)).rgb, 0.9);
          }
          float lines = max(line(place.x), line(place.y));
          gl_FragColor = mix(color, vec4(0.85, 0.95, 1.0, max(color.a, 0.5)), 0.4 * lines * grid);
        }`,
    }));
    surface.frustumCulled = false;
    surface.renderOrder = 4;
    this.scene.add(surface);
    this.blocks.set(index, block);
    for (const { seams } of this.blocks.values()) {
      for (const seam of seams) for (const face of seam.faces) face.visible = !this.blocks.has(seam.with);
    }
    this.spread();
  }

  /** Put the map layer in its place over each block. */
  private spread() {
    if (!this.field) return;
    const { west, north, step, width, height } = this.field;
    this.blocks.forEach(({ window }, index) => {
      const block = BLOCKS[index]!;
      const [wide, tall] = [block.east - block.west, block.north - block.south];
      window.value.set((west - step / 2 - block.west) / wide, (block.north - north - step / 2) / tall, (width * step) / wide, (height * step) / tall);
    });
  }

  /**
   * Lay one day of a map layer over the sea, or take it off. Differences run from -limit to limit in blue and red, and
   * a difference in height lifts the sea. With `color`, values run from 0 to limit in those colors.
   */
  setField(field: MapField | null, limit: number, color: ((value: number) => [number, number, number]) | null = null) {
    this.sea.field.value?.dispose();
    this.sea.ramp.value?.dispose();
    this.field = field;
    this.sea.on.value = field ? 1 : 0;
    this.sea.lift.value = field?.unit === 'm' && !color ? LEVEL : 0;
    if (!field) {
      this.sea.field.value = this.sea.ramp.value = null;
      return this.draw();
    }
    // Red is the value, green says whether there is one. Dividing them in the shader keeps gaps out of the smoothing.
    const half = new Uint16Array(field.width * field.height * 2);
    const one = THREE.DataUtils.toHalfFloat(1);
    field.values.forEach((value, i) => {
      if (value === null) return;
      half[i * 2] = THREE.DataUtils.toHalfFloat(value);
      half[i * 2 + 1] = one;
    });
    const texture = new THREE.DataTexture(half, field.width, field.height, THREE.RGFormat, THREE.HalfFloatType);
    texture.minFilter = texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    this.sea.field.value = texture;
    const paint = color ? (at: number) => color(Math.max(at, 0) * limit) : differenceColor(1);
    const ramp = new THREE.DataTexture(new Uint8Array(Array.from({ length: 256 }, (_, i) => [...paint(i / 127.5 - 1), 255]).flat()), 256, 1);
    ramp.minFilter = ramp.magFilter = THREE.LinearFilter;
    ramp.needsUpdate = true;
    this.sea.ramp.value = ramp;
    this.spread();
    this.sea.limit.value = limit;
    this.draw();
  }

  show(what: { grid: boolean; contours: boolean; gauges: boolean; gliders: boolean; mooring: boolean }) {
    this.sea.grid.value = what.grid ? 1 : 0;
    this.sea.contours.value = what.contours ? 1 : 0;
    this.groups.gauges.visible = what.gauges;
    this.groups.gliders.visible = what.gliders;
    this.groups.mooring.visible = what.mooring;
    this.draw();
  }

  zoom(by: number) {
    this.moved = true;
    const { target } = this.controls;
    const to = target.clone().add(this.camera.position.clone().sub(target).multiplyScalar(by));
    if (this.still) {
      this.camera.position.copy(to);
      this.controls.update();
    } else {
      this.flight = { from: this.camera.position.clone(), to, fromTarget: target.clone(), toTarget: target.clone(), start: performance.now() - 600, last: 1100, lift: 0 };
    }
    this.draw();
  }

  /** What is under the pointer: the place, and the height of the seafloor or land there. */
  probe(x: number, y: number): { lon: number; lat: number; metres: number } | null {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2((x / this.canvas.clientWidth) * 2 - 1, 1 - (y / this.canvas.clientHeight) * 2), this.camera);
    const { origin, direction } = ray.ray;
    const reach = this.controls.getDistance() + 12;
    for (let d = Math.max(reach - 24, 0.1); d < reach; d += 0.02) {
      const [px, py, pz] = [origin.x + direction.x * d, origin.y + direction.y * d, origin.z + direction.z * d];
      const [lon, lat] = [toLon(px), toLat(pz)];
      const ground = this.groundAt(lon, lat);
      if (ground === null) continue;
      // With a map layer on, the surface is what is being pointed at; without one, the seafloor is.
      if (py <= (this.sea.on.value && ground < 0 ? 0 : toY(ground))) return { lon, lat, metres: ground };
    }
    return null;
  }

  private groundAt(lon: number, lat: number): number | null {
    for (const [index, { heights: { width, height, metres } }] of this.blocks) {
      const { west, east, north, south } = BLOCKS[index]!;
      if (lon < west || lon > east || lat > north || lat < south) continue;
      return metres[Math.round(((north - lat) / (north - south)) * (height - 1)) * width + Math.round(((lon - west) / (east - west)) * (width - 1))]!;
    }
    return null;
  }

  /** The gauges to show. Any other is taken down. */
  setColumns(columns: Column[]) {
    this.lastColumns = columns;
    for (const [id, mesh] of this.columns) if (!columns.some((c) => c.id === id)) mesh.visible = false;
    for (const { id, lon, lat, value } of columns) {
      let mesh = this.columns.get(id);
      if (!mesh) {
        mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 1, 20), new THREE.MeshBasicMaterial());
        this.columns.set(id, mesh);
        this.groups.gauges.add(mesh);
      }
      mesh.visible = value !== null;
      if (value === null) continue;
      const tall = Math.max(Math.abs(value) * LEVEL * this.grown, 0.012);
      mesh.scale.y = tall;
      mesh.position.copy(vec(lon, lat, (Math.sign(value) * tall) / 2 + 0.01));
      mesh.material.color.setRGB(...(levelColor(value).map((c) => c / 255) as [number, number, number]));
    }
    this.draw();
  }

  /** Only these glider lines are drawn. */
  keepLines(ids: string[]) {
    for (const shown of [this.curtains, this.vessels]) for (const [id, object] of shown) if (!ids.includes(id)) object.visible = false;
  }

  /** One crossing as a curtain hanging from the surface, colored by temperature. */
  setCurtain(id: string, track: Placed[], crossing: Crossing | undefined, step: number) {
    const old = this.curtains.get(id);
    if (old) {
      this.groups.gliders.remove(old);
      free(old);
    }
    const group = new THREE.Group();
    this.curtains.set(id, group);
    this.groups.gliders.add(group);
    const path = new THREE.BufferGeometry().setFromPoints(track.map((c) => vec(c.lon, c.lat, 0.006)));
    group.add(new THREE.Line(path, new THREE.LineBasicMaterial({ color: '#bfe6f5', transparent: true, opacity: 0.4 })));
    if (crossing) {
      const rows = crossing.columns[0]!.temperature.length;
      const position: number[] = [];
      const color: number[] = [];
      const index: number[] = [];
      crossing.columns.forEach((column, c) => {
        for (let r = 0; r < rows; r++) {
          const value = column.temperature[r] ?? null;
          position.push(toX(column.lon), toY(r === 0 ? -0.01 : -(r + 0.5) * step), toZ(column.lat));
          color.push(...(value === null ? [0, 0, 0] : temperatureColor(value).map((v) => v / 255)));
          const next = crossing.columns[c + 1];
          if (!next || r + 1 >= rows) continue;
          if ([value, column.temperature[r + 1], next.temperature[r], next.temperature[r + 1]].some((v) => v == null)) continue;
          const [a, b] = [c * rows + r, (c + 1) * rows + r];
          index.push(a, a + 1, b, b, a + 1, b + 1);
        }
      });
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
      geometry.setIndex(index);
      group.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })));
    }
    this.draw();
  }

  /** The glider itself, at the time on the slider. null: it was not at sea, or had not reported. */
  setVessel(id: string, place: { lon: number; lat: number } | null) {
    let mesh = this.vessels.get(id);
    if (!mesh) {
      mesh = new THREE.Mesh(new THREE.SphereGeometry(0.035, 20, 14), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
      this.vessels.set(id, mesh);
      this.groups.gliders.add(mesh);
    }
    mesh.visible = !!place;
    if (place) mesh.position.copy(vec(place.lon, place.lat, 0.02));
    this.draw();
  }

  setMooring(at: { lon: number; lat: number } | null) {
    this.groups.mooring.clear();
    if (!at) return this.draw();
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.32, 10), new THREE.MeshBasicMaterial({ color: '#e8e3d3' }));
    mast.position.copy(vec(at.lon, at.lat, 0.03));
    this.groups.mooring.add(mast);
    this.draw();
  }

  resize(width: number, height: number) {
    if (!width || !height) return;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    if (!this.moved) this.setView(this.view, false);
    this.draw();
  }

  setView(view: View, fly = true) {
    this.view = view;
    this.moved = false;
    const tall = this.camera.aspect < 1.1;
    const look = this.area.looks[view === 'sea' && tall ? 'tall' : view];
    const from = new THREE.Vector3(...look.from);
    const high = view === 'sea' && !tall ? this.high ?? look.high : look.high;
    const fit = [look.fit.west, look.fit.east].flatMap((lon) => [look.fit.south, look.fit.north].flatMap((lat) => [look.low, high].map((y) => vec(lon, lat, y))));
    from.normalize();
    const target = fit.reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(fit.length);
    // On a wide screen the layer list covers the right-hand side, so the coast goes in what is left.
    const width = this.canvas.clientWidth;
    const free = width > 860 ? (width - this.covered) / width : 1;
    const probe = this.camera.clone();
    let distance = 40;
    for (let step = 20; step > 0.02; step /= 2) {
      probe.position.copy(target).addScaledVector(from, distance);
      probe.lookAt(target);
      probe.updateMatrixWorld();
      const seen = fit.map((p) => p.clone().project(probe));
      const [xs, ys] = [seen.map((p) => p.x), seen.map((p) => p.y)];
      const fits = Math.max(...xs) - Math.min(...xs) < 1.92 * free && Math.max(...ys) - Math.min(...ys) < 1.9;
      distance += fits ? -step : step;
    }
    // Perspective puts the middle of the block off the middle of the picture: slide the target until it is centered.
    for (let i = 0; i < 4; i++) {
      probe.position.copy(target).addScaledVector(from, distance);
      probe.lookAt(target);
      probe.updateMatrixWorld();
      const seen = fit.map((p) => p.clone().project(probe));
      const [xs, ys] = [seen.map((p) => p.x), seen.map((p) => p.y)];
      const half = distance * Math.tan((probe.fov * Math.PI) / 360);
      target.addScaledVector(new THREE.Vector3().setFromMatrixColumn(probe.matrixWorld, 0), ((Math.max(...xs) + Math.min(...xs)) / 2 + 1 - free) * half * probe.aspect);
      target.addScaledVector(new THREE.Vector3().setFromMatrixColumn(probe.matrixWorld, 1), ((Math.max(...ys) + Math.min(...ys)) / 2) * half);
    }
    const position = target.clone().addScaledVector(from, distance);
    if (fly && !this.still) {
      // Far flights take longer and rise on the way, so the coast can be seen passing.
      const far = Math.min(this.controls.target.distanceTo(target) / 8, 1);
      this.flight = { from: this.camera.position.clone(), to: position, fromTarget: this.controls.target.clone(), toTarget: target, start: performance.now(), last: 1100 + 1100 * far, lift: 3 * far };
    } else {
      this.flight = null;
      this.camera.position.copy(position);
      this.controls.target.copy(target);
      this.controls.update();
    }
    this.draw();
  }

  draw() {
    if (this.frame || this.disposed) return;
    this.frame = requestAnimationFrame((now) => {
      this.frame = 0;
      if (this.flight) {
        const { from, to, fromTarget, toTarget, start, last, lift } = this.flight;
        const t = Math.min(Math.max((now - start) / last, 0), 1);
        const ease = t * t * (3 - 2 * t);
        this.controls.target.lerpVectors(fromTarget, toTarget, ease);
        this.camera.position.lerpVectors(from, to, ease);
        this.camera.position.y += lift * Math.sin(Math.PI * ease);
        if (t === 1) this.flight = null;
        this.controls.update();
        this.draw();
      }
      if (this.held.size) {
        this.steer(Math.min((now - this.heldAt) / 1000, 0.05));
        this.heldAt = now;
        this.draw();
      }
      if (this.moved && !this.flight) this.stay();
      if (this.born && this.grown < 1) {
        // The columns rise once, when the coast first appears.
        this.grown = this.still ? 1 : 1 - (1 - Math.min(Math.max((now - this.born) / 1400, 0), 1)) ** 3;
        this.setColumns(this.lastColumns);
      }
      this.renderer.render(this.scene, this.camera);
      const { clientWidth, clientHeight } = this.canvas;
      this.onFrame((lon, lat, y) => {
        const p = vec(lon, lat, y * this.grown).project(this.camera);
        return p.z > 1 ? null : { x: ((p.x + 1) / 2) * clientWidth, y: ((1 - p.y) / 2) * clientHeight };
      });
    });
  }

  dispose() {
    this.disposed = true;
    this.stop.abort();
    cancelAnimationFrame(this.frame);
    this.controls.dispose();
    free(this.scene);
    this.renderer.dispose();
  }
}

function free(root: THREE.Object3D) {
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    mesh.geometry?.dispose();
    for (const material of [mesh.material ?? []].flat()) {
      (material as THREE.ShaderMaterial).uniforms?.heights?.value?.dispose();
      material.dispose();
    }
  });
}
