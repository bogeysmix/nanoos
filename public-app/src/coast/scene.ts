// The 3D coast: seafloor, water, tide gauge columns and glider curtains. It draws only when something changed,
// so a page left open costs no battery. Labels are HTML, placed by CoastView through `onFrame`.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { Crossing, Placed } from '../analysis';
import { differenceColor, levelColor, temperatureColor } from '../colors';
import { BOUNDS, FLOOR, LAND, LEVEL, STRETCH_GLSL, toLat, toLon, toX, toY, toZ } from './geo';
import seafloorUrl from './seafloor.png';

THREE.ColorManagement.enabled = false; // the colors here are the same sRGB values the page uses

export type View = 'sea' | 'above' | 'below';
export type Project = (lon: number, lat: number, y: number) => { x: number; y: number } | null;
/** One day of a map layer, as /public/maps/{layer}/{date} sends it. */
export interface Field { unit: string; west: number; north: number; step: number; width: number; height: number; values: (number | null)[] }
export interface Column { id: string; lon: number; lat: number; value: number | null }

const vec = (lon: number, lat: number, y = 0) => new THREE.Vector3(toX(lon), y, toZ(lat));
const west = toX(BOUNDS.west), east = toX(BOUNDS.east), north = toZ(BOUNDS.north), south = toZ(BOUNDS.south);

const glsl = `
  uniform sampler2D heights;
  varying vec2 at;
  float high(vec2 p) { return texture2D(heights, p).r; }
`;

async function loadHeights() {
  const image = new Image();
  image.src = seafloorUrl;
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
  private flight: { from: THREE.Vector3; to: THREE.Vector3; fromTarget: THREE.Vector3; toTarget: THREE.Vector3; start: number } | null = null;
  private moved = false;
  private grown = 0;
  private born = 0;
  private heights: Heights | null = null;
  private lastColumns: Column[] = [];
  private groups = { gauges: new THREE.Group(), gliders: new THREE.Group(), mooring: new THREE.Group() };
  private sea = {
    field: { value: null as THREE.Texture | null },
    ramp: { value: null as THREE.Texture | null },
    window: { value: new THREE.Vector4(0, 0, 1, 1) },
    limit: { value: 1 },
    lift: { value: 0 },
    on: { value: 0 },
    grid: { value: 1 },
    contours: { value: 1 },
  };
  private disposed = false;

  constructor(private canvas: HTMLCanvasElement, private onFrame: (project: Project) => void, private still: boolean) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    // The wheel scrolls the page. It zooms only with Ctrl or Cmd held, which is also what a trackpad pinch sends.
    canvas.addEventListener('wheel', (e) => { if (!e.ctrlKey && !e.metaKey) e.stopImmediatePropagation(); }, { capture: true });
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.minDistance = 2.5;
    this.controls.maxDistance = 45;
    this.controls.enablePan = false;
    this.controls.maxPolarAngle = 1.62;
    this.scene.add(...Object.values(this.groups));
    canvas.style.touchAction = 'pan-y'; // a finger moving up or down still scrolls the page
    this.controls.addEventListener('start', () => {
      this.moved = true;
      this.flight = null;
    });
    this.controls.addEventListener('change', () => this.draw());
  }

  async load() {
    const heights = await loadHeights();
    if (this.disposed) return heights.texture.dispose();
    this.heights = heights;
    this.ground(heights);
    this.born = performance.now();
    this.draw();
  }

  private ground({ width, height, metres, texture }: Heights) {
    const uniforms = { ...this.sea, heights: { value: texture }, texel: { value: new THREE.Vector2(1 / width, 1 / height) } };
    // Row 0 of the grid is the north edge, and so is v = 0 here.
    const grid = new THREE.PlaneGeometry(1, 1, 239, 479);
    const seafloor = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: `${glsl}
        void main() {
          at = vec2(uv.x, 1.0 - uv.y);
          float h = high(at);
          float y = h < 0.0 ? -${STRETCH_GLSL} : h / 1000.0 * ${LAND.toFixed(3)};
          vec3 place = vec3(mix(${west.toFixed(4)}, ${east.toFixed(4)}, at.x), y, mix(${north.toFixed(4)}, ${south.toFixed(4)}, at.y));
          gl_Position = projectionMatrix * viewMatrix * vec4(place, 1.0);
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
    const water: number[] = [];
    const edge = (count: number, place: (i: number) => [number, number, number]) => {
      for (let i = 0; i + 1 < count; i++) {
        const [ax, az, ah] = place(i);
        const [bx, bz, bh] = place(i + 1);
        const [ay, by] = [toY(ah), toY(bh)];
        rock.push(ax, ay, az, ax, FLOOR, az, bx, by, bz, bx, by, bz, ax, FLOOR, az, bx, FLOOR, bz);
        if (ay < 0 || by < 0) water.push(ax, 0, az, ax, Math.min(ay, 0), az, bx, 0, bz, bx, 0, bz, ax, Math.min(ay, 0), az, bx, Math.min(by, 0), bz);
      }
    };
    const row = (r: number) => (i: number): [number, number, number] => [west + ((east - west) * i) / (width - 1), r ? south : north, metres[r * width + i]!];
    const side = (c: number) => (i: number): [number, number, number] => [c ? east : west, north + ((south - north) * i) / (height - 1), metres[i * width + c]!];
    edge(width, row(0));
    edge(width, row(height - 1));
    edge(height, side(0));
    edge(height, side(width - 1));
    const faces = (points: number[], material: THREE.Material) => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
      const mesh = new THREE.Mesh(geometry, material);
      this.scene.add(mesh);
      return mesh;
    };
    faces(rock, new THREE.MeshBasicMaterial({ color: '#0b2234', side: THREE.DoubleSide }));
    faces(water, new THREE.MeshBasicMaterial({ color: '#3d9cc0', transparent: true, opacity: 0.13, side: THREE.DoubleSide, depthWrite: false })).renderOrder = 3;

    // The sea surface: a faint pane with a grid of degrees, or a map layer laid over it. A layer of heights also
    // lifts the surface, on the same scale as the tide gauge columns.
    const surface = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 124, 180), new THREE.ShaderMaterial({
      uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: `${glsl}
        uniform sampler2D field; uniform vec4 window; uniform float lift;
        void main() {
          at = vec2(uv.x, 1.0 - uv.y);
          float y = 0.0;
          if (lift > 0.0) { vec4 f = texture2D(field, (at - window.xy) / window.zw); y = f.g > 0.01 ? f.r / f.g * lift : 0.0; }
          vec3 place = vec3(mix(${west.toFixed(4)}, ${east.toFixed(4)}, at.x), y, mix(${north.toFixed(4)}, ${south.toFixed(4)}, at.y));
          gl_Position = projectionMatrix * viewMatrix * vec4(place, 1.0);
        }`,
      fragmentShader: `${glsl}
        uniform sampler2D field; uniform sampler2D ramp; uniform vec4 window; uniform float limit; uniform float on; uniform float grid;
        float line(float degrees) { float d = abs(fract(degrees + 0.5) - 0.5) / fwidth(degrees); return 1.0 - smoothstep(0.3, 1.2, d); }
        void main() {
          if (high(at) > 0.0) discard;
          vec4 color = vec4(0.45, 0.78, 0.9, 0.08);
          if (on > 0.0) {
            vec4 f = texture2D(field, (at - window.xy) / window.zw);
            if (f.g > 0.4) color = vec4(texture2D(ramp, vec2(clamp(f.r / f.g / limit * 0.5 + 0.5, 0.0, 1.0), 0.5)).rgb, 0.9);
          }
          float lines = max(line(mix(${BOUNDS.west.toFixed(1)}, ${BOUNDS.east.toFixed(1)}, at.x)), line(mix(${BOUNDS.north.toFixed(1)}, ${BOUNDS.south.toFixed(1)}, at.y)));
          gl_FragColor = mix(color, vec4(0.85, 0.95, 1.0, max(color.a, 0.5)), 0.4 * lines * grid);
        }`,
    }));
    this.scene.add(new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints([[west, north], [east, north], [east, south], [west, south]].map(([x, z]) => new THREE.Vector3(x, 0, z))),
      new THREE.LineBasicMaterial({ color: '#8fc6dc', transparent: true, opacity: 0.55 }),
    ));
    surface.frustumCulled = false;
    surface.renderOrder = 4;
    this.scene.add(surface);
  }

  /** Lay one day of a map layer over the sea, or take it off. */
  setField(field: Field | null, limit: number) {
    this.sea.field.value?.dispose();
    this.sea.ramp.value?.dispose();
    this.sea.on.value = field ? 1 : 0;
    this.sea.lift.value = field?.unit === 'm' ? LEVEL : 0;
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
    const color = differenceColor(1);
    const ramp = new THREE.DataTexture(new Uint8Array(Array.from({ length: 256 }, (_, i) => [...color(i / 127.5 - 1), 255]).flat()), 256, 1);
    ramp.minFilter = ramp.magFilter = THREE.LinearFilter;
    ramp.needsUpdate = true;
    this.sea.ramp.value = ramp;
    const [wide, tall] = [BOUNDS.east - BOUNDS.west, BOUNDS.north - BOUNDS.south];
    this.sea.window.value.set(
      (field.west - field.step / 2 - BOUNDS.west) / wide, (BOUNDS.north - field.north - field.step / 2) / tall,
      (field.width * field.step) / wide, (field.height * field.step) / tall,
    );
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
      this.flight = { from: this.camera.position.clone(), to, fromTarget: target.clone(), toTarget: target.clone(), start: performance.now() - 600 };
    }
    this.draw();
  }

  /** What is under the pointer: the place, and the height of the seafloor or land there. */
  probe(x: number, y: number): { lon: number; lat: number; metres: number } | null {
    if (!this.heights) return null;
    const { width, height, metres } = this.heights;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2((x / this.canvas.clientWidth) * 2 - 1, 1 - (y / this.canvas.clientHeight) * 2), this.camera);
    const { origin, direction } = ray.ray;
    const reach = this.controls.getDistance() + 12;
    for (let d = Math.max(reach - 24, 0.1); d < reach; d += 0.02) {
      const [px, py, pz] = [origin.x + direction.x * d, origin.y + direction.y * d, origin.z + direction.z * d];
      if (px < west || px > east || pz < north || pz > south) continue;
      const ground = metres[Math.round(((pz - north) / (south - north)) * (height - 1)) * width + Math.round(((px - west) / (east - west)) * (width - 1))]!;
      // With a map layer on, the surface is what is being pointed at; without one, the seafloor is.
      if (py <= (this.sea.on.value && ground < 0 ? 0 : toY(ground))) return { lon: toLon(px), lat: toLat(pz), metres: ground };
    }
    return null;
  }

  setColumns(columns: Column[]) {
    this.lastColumns = columns;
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
      mesh = new THREE.Mesh(new THREE.SphereGeometry(0.055, 20, 14), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
      this.vessels.set(id, mesh);
      this.groups.gliders.add(mesh);
    }
    mesh.visible = !!place;
    if (place) mesh.position.copy(vec(place.lon, place.lat, 0.02));
    this.draw();
  }

  setMooring(lon: number, lat: number) {
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.32, 10), new THREE.MeshBasicMaterial({ color: '#e8e3d3' }));
    mast.position.copy(vec(lon, lat, 0.03));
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
    const corners = (w: number, e: number, s: number, n: number, low: number, high: number) =>
      [w, e].flatMap((lon) => [s, n].flatMap((lat) => [low, high].map((y) => vec(lon, lat, y))));
    // Where to look from, and what has to fit.
    const [from, fit] =
      view === 'above' ? [new THREE.Vector3(0, 1, 0.001), corners(-128, -121.8, 40.4, 49.4, 0, 0)]
      : view === 'below' ? [new THREE.Vector3(-0.62, 0.2, 0.9), corners(-127.2, -123.6, 40.8, 44.5, -1, 0.5)]
      : tall ? [new THREE.Vector3(-0.3, 1.05, 0.7), corners(-127.9, -122.1, 40.4, 49.3, 0, 0.3)]
      : [new THREE.Vector3(-1, 0.52, 0.26), corners(-127.7, -123.2, 40.5, 49.2, -0.8, 0.6)];
    from.normalize();
    const target = fit.reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(fit.length);
    // On a wide screen the layer list covers the right-hand side, so the coast goes in what is left.
    const width = this.canvas.clientWidth;
    const free = width > 860 ? (width - 280) / width : 1;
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
      this.flight = { from: this.camera.position.clone(), to: position, fromTarget: this.controls.target.clone(), toTarget: target, start: performance.now() };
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
        const { from, to, fromTarget, toTarget, start } = this.flight;
        const t = Math.min(Math.max((now - start) / 1100, 0), 1);
        const ease = t * t * (3 - 2 * t);
        this.controls.target.lerpVectors(fromTarget, toTarget, ease);
        this.camera.position.lerpVectors(from, to, ease);
        if (t === 1) this.flight = null;
        this.controls.update();
        this.draw();
      }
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
