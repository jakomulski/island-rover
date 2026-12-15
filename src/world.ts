/** The island: terrain, sea, sky, plants, crates, ramps, crystals, light and the quality settings. */
import * as B from './babylon';
import kitUrl from './kit.glb?bytes';

export type Quality = 'low' | 'medium' | 'high';
export const SETTINGS = {
  low: { pixelRatio: 1, shadow: 0, post: false, msaa: 1, plants: .4 },
  medium: { pixelRatio: 1.5, shadow: 1024, post: false, msaa: 1, plants: .7 },
  high: { pixelRatio: 2, shadow: 2048, post: true, msaa: 4, plants: 1 },
} as const;
const SIZE = 260, GRID = 130;

export function bytes(base64: string): Uint8Array {
  const s = atob(base64), a = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
  return a;
}
export function rng(seed: number) {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Height of the ground. The middle is flat so the start is easy. */
export function heightAt(x: number, z: number): number {
  const r = Math.hypot(x, z), a = Math.atan2(z, x);
  const edge = 96 + 9 * Math.sin(a * 3 + 1) + 6 * Math.sin(a * 5 + 2.4);
  const hills = 2.6 * Math.sin(x * .055 + 1.2) * Math.cos(z * .048) + 1.5 * Math.sin(x * .11 + z * .07) + .5 * Math.sin(z * .19 - x * .13);
  const peak = 11 * Math.exp(-((x + 46) ** 2 + (z - 40) ** 2) / 520);
  return (2.2 + (hills + 1.6) * smooth(16, 42, r) * .8 + peak) * smooth(edge, edge - 34, r) - 7 * smooth(edge - 12, edge + 18, r);
}
export function normalAt(x: number, z: number): B.Vector3 {
  const e = .6;
  return new B.Vector3(heightAt(x - e, z) - heightAt(x + e, z), 2 * e, heightAt(x, z - e) - heightAt(x, z + e)).normalize();
}

export class World {
  kit: Record<string, B.Mesh> = {};
  root: B.TransformNode;
  sun: B.DirectionalLight;
  shadows: B.ShadowGenerator | null = null;
  pipeline: B.DefaultRenderingPipeline | null = null;
  crates: { mesh: B.InstancedMesh; body: B.PhysicsBody; home: B.Vector3 }[] = [];
  crystals: B.InstancedMesh[] = [];
  casters: B.AbstractMesh[] = [];
  private plants: B.InstancedMesh[] = [];
  private clouds: B.InstancedMesh[] = [];
  quality: Quality = 'high';

  constructor(public scene: B.Scene) {
    this.root = new B.TransformNode('world', scene);
    scene.clearColor = new B.Color4(.45, .78, .86, 1);
    scene.ambientColor = new B.Color3(1, 1, 1);
    scene.fogMode = B.Scene.FOGMODE_LINEAR;
    scene.fogColor = new B.Color3(.52, .81, .87); scene.fogStart = 90; scene.fogEnd = 420;
    const ip = scene.imageProcessingConfiguration;
    ip.toneMappingEnabled = true; ip.toneMappingType = B.ImageProcessingConfiguration.TONEMAPPING_KHR_PBR_NEUTRAL;
    ip.exposure = 1.05; ip.contrast = 1.12;
    const sky = new B.HemisphericLight('sky', new B.Vector3(0, 1, 0), scene);
    sky.intensity = 1.35; sky.diffuse = new B.Color3(.78, .93, 1); sky.groundColor = new B.Color3(.62, .5, .36); sky.specular = B.Color3.Black();
    this.sun = new B.DirectionalLight('sun', new B.Vector3(-.55, -.8, .42).normalize(), scene);
    this.sun.intensity = 4.2; this.sun.diffuse = new B.Color3(1, .9, .72);
    this.sun.autoUpdateExtends = false; this.sun.autoCalcShadowZBounds = false;
    const S = 46;
    this.sun.orthoLeft = -S; this.sun.orthoRight = S; this.sun.orthoTop = S; this.sun.orthoBottom = -S;
    this.sun.shadowMinZ = 1; this.sun.shadowMaxZ = 190;
  }

  async load() {
    const c = await B.LoadAssetContainerAsync(bytes(kitUrl), this.scene, { pluginExtension: '.glb' });
    c.addAllToScene();
    for (const m of c.meshes) if (m instanceof B.Mesh && m.getTotalVertices()) {
      m.setParent(null); m.position.setAll(0); m.isVisible = false; m.isPickable = false; this.kit[m.name] = m;
    }
    const gem = (this.kit.crystal.material as B.PBRMaterial).clone('gem')!;
    gem.emissiveColor = new B.Color3(0, .42, .4); gem.roughness = .12; this.kit.crystal.material = gem;
    this.kit.cloud.material = (this.kit.cloud.material as B.PBRMaterial).clone('cloud');
    (this.kit.cloud.material as B.PBRMaterial).emissiveColor = new B.Color3(.32, .36, .4);
    this.kit.cloud.applyFog = false;
    this.terrain(); this.seaAndSky(); this.scatter();
  }

  private terrain() {
    const n = GRID + 1, pos = new Float32Array(n * n * 3), nor = new Float32Array(n * n * 3), col = new Float32Array(n * n * 4), idx: number[] = [];
    const sand = [.83, .62, .34], wet = [.5, .36, .2], grass = [.2, .42, .1], lush = [.1, .3, .075], rock = [.3, .26, .23];
    const mix = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i] - v) * t);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const k = j * n + i, x = (i / GRID - .5) * SIZE, z = (j / GRID - .5) * SIZE, y = heightAt(x, z), N = normalAt(x, z);
      pos.set([x, y, z], k * 3); nor.set([N.x, N.y, N.z], k * 3);
      const patch = .5 + .5 * Math.sin(x * .16 + 2 * Math.sin(z * .09)) * Math.cos(z * .13);
      let c = mix([.012, .16, .19], mix(wet, sand, smooth(-.6, .7, y)), smooth(-4.5, -.4, y)); // deep water hides the edge
      c = mix(c, mix(grass, lush, patch), smooth(1.5, 2.6, y + patch * .7));
      c = mix(c, rock, Math.max(smooth(.9, .8, N.y), smooth(9.5, 12, y)));
      col.set([c[0], c[1], c[2], 1], k * 4);
      if (i < GRID && j < GRID) idx.push(k, k + 1, k + n, k + 1, k + n + 1, k + n);
    }
    const m = new B.Mesh('ground', this.scene), d = new B.VertexData();
    d.positions = pos; d.normals = nor; d.colors = col; d.indices = idx; d.applyToMesh(m);
    const mat = new B.PBRMaterial('ground', this.scene);
    mat.metallic = 0; mat.roughness = .95; mat.backFaceCulling = false; m.material = mat;
    m.receiveShadows = true; m.parent = this.root; m.freezeWorldMatrix();
    const body = new B.PhysicsBody(m, B.PhysicsMotionType.STATIC, false, this.scene);
    const shape = new B.PhysicsShapeMesh(m, this.scene); shape.material = { friction: .9, restitution: .05 }; body.shape = shape;
  }

  private seaAndSky() {
    const s = this.scene;
    const sea = B.CreateDisc('sea', { radius: 900, tessellation: 48 }, s);
    sea.rotation.x = -Math.PI / 2; sea.parent = this.root;
    const mat = new B.PBRMaterial('sea', s);
    mat.albedoColor = new B.Color3(.015, .3, .36); mat.metallic = 0; mat.roughness = .22; mat.alpha = .82; mat.backFaceCulling = false;
    sea.material = mat;
    const dome = B.CreateSphere('dome', { diameter: 1700, segments: 12, sideOrientation: B.Mesh.DOUBLESIDE }, s);
    const p = dome.getVerticesData(B.VertexBuffer.PositionKind)!, c: number[] = [];
    for (let i = 0; i < p.length; i += 3) { const t = smooth(-.02, .62, p[i + 1] / 850); c.push(.5 - .38 * t, .8 - .36 * t, .87 - .12 * t, 1); }
    dome.setVerticesData(B.VertexBuffer.ColorKind, c);
    const dm = new B.StandardMaterial('dome', s);
    dm.disableLighting = true; dm.emissiveColor = B.Color3.White(); dm.fogEnabled = false; dm.backFaceCulling = false;
    dome.material = dm; dome.applyFog = false; dome.infiniteDistance = true; dome.isPickable = false;
    const R = rng(8);
    for (let i = 0; i < 14; i++) {
      const a = i / 14 * Math.PI * 2 + R(), d = 190 + R() * 190, m = this.put('cloud', d * Math.cos(a), d * Math.sin(a), 48 + R() * 45, 5 + R() * 8, R() * 6);
      this.clouds.push(m);
    }
  }

  private put(name: string, x: number, z: number, y: number, scale: number, yaw: number) {
    const m = this.kit[name].createInstance(name);
    m.position.set(x, y, z); m.scaling.setAll(scale); m.rotation.y = yaw; m.parent = this.root; m.isPickable = false;
    return m;
  }

  private fixed(m: B.AbstractMesh, shape: B.PhysicsShape) {
    const b = new B.PhysicsBody(m, B.PhysicsMotionType.STATIC, false, this.scene); b.shape = shape; return b;
  }

  private scatter() {
    const R = rng(21), s = this.scene, taken: [number, number, number][] = [[0, 0, 13]];
    const free = (x: number, z: number, r: number) => taken.every(t => Math.hypot(t[0] - x, t[1] - z) > t[2] + r);
    const spot = (min: number, max: number, lo: number, hi: number, gap: number, flat = .9): [number, number] | null => {
      for (let i = 0; i < 300; i++) {
        const a = R() * Math.PI * 2, d = min + (max - min) * Math.sqrt(R()), x = d * Math.cos(a), z = d * Math.sin(a), h = heightAt(x, z);
        if (h > lo && h < hi && normalAt(x, z).y > flat && free(x, z, gap)) { taken.push([x, z, gap]); return [x, z]; }
      }
      return null;
    };
    // ramps first, so that nothing stands in front of them
    const rampShape = new B.PhysicsShapeMesh(this.kit.ramp, s); rampShape.material = { friction: .9 };
    for (const [x, z, yaw] of [[0, 24, 0], [-34, -18, 2.2], [40, 12, -1.1], [14, -52, 2.9]] as const) {
      const y = Math.min(...[-1, 1].map(i => heightAt(x - Math.sin(yaw) * 3.1 + i * 2 * Math.cos(yaw), z - Math.cos(yaw) * 3.1 - i * 2 * Math.sin(yaw))));
      const m = this.put('ramp', x, z, y - .12, 1, yaw); this.fixed(m, rampShape); this.casters.push(m);
      for (const d of [-9, 0, 10, 18]) taken.push([x + Math.sin(yaw) * d, z + Math.cos(yaw) * d, 5]);
    }
    for (let i = 0; i < 12; i++) {
      const p = spot(18 + i * 4, 34 + i * 5, 1.2, 13, 3); if (!p) continue;
      const m = this.put('crystal', p[0], p[1], heightAt(p[0], p[1]) + 1.5, 1.15, 0); this.crystals.push(m); this.casters.push(m);
    }
    // crate stacks
    const box = new B.PhysicsShapeBox(B.Vector3.Zero(), B.Quaternion.Identity(), new B.Vector3(1.2, 1.2, 1.2), s); box.material = { friction: .6, restitution: .1 };
    for (let k = 0; k < 6; k++) {
      const p = k === 0 ? [9, 7] : spot(20, 80, 1.2, 9, 5, .993); if (!p) continue;
      const base = Math.max(...[-1.3, 0, 1.3].map(d => heightAt(p[0] + d, p[1]))) + .64;
      for (const [dx, dy] of [[-1.25, 0], [0, 0], [1.25, 0], [-.62, 1.21], [.62, 1.21], [0, 2.42]]) {
        const m = this.kit.crate.createInstance('crate'); m.position.set(p[0] + dx, base + dy, p[1]); m.rotationQuaternion = B.Quaternion.Identity(); m.isPickable = false;
        const b = new B.PhysicsBody(m, B.PhysicsMotionType.DYNAMIC, true, s); b.shape = box; b.setMassProperties({ mass: 14 });
        this.crates.push({ mesh: m, body: b, home: m.position.clone() }); this.casters.push(m);
      }
    }
    const trunk = new B.PhysicsShapeCylinder(new B.Vector3(0, -1, 0), new B.Vector3(0, 3.5, 0), .3, s);
    for (let i = 0; i < 120; i++) {
      const p = spot(16, 98, .7, 6.5, 2); if (!p) continue;
      const m = this.put(i % 2 ? 'palm_a' : 'palm_b', p[0], p[1], heightAt(p[0], p[1]) - .1, .95 + R() * .5, R() * 6.28);
      this.fixed(m, trunk); this.plants.push(m); this.casters.push(m);
    }
    const stone = new B.PhysicsShapeSphere(new B.Vector3(0, .25, 0), 1, s);
    for (let i = 0; i < 46; i++) {
      const p = spot(18, 104, -1, 13, 1.8); if (!p) continue;
      const k = .7 + R() * 1.1, m = this.put('rock', p[0], p[1], heightAt(p[0], p[1]) - .15, 1, R() * 6.28);
      m.scaling.setAll(k); this.fixed(m, k === 1 ? stone : new B.PhysicsShapeSphere(new B.Vector3(0, .25 * k, 0), k, s)); this.casters.push(m);
    }
    for (let i = 0; i < 170; i++) { // bushes are only decoration: you can drive through them
      const p = spot(14, 92, 1.7, 9, .9); if (!p) continue;
      const m = this.put('bush', p[0], p[1], heightAt(p[0], p[1]), .7 + R() * .9, R() * 6.28); this.plants.push(m); this.casters.push(m);
    }
    for (const m of [...this.plants, ...this.clouds]) m.freezeWorldMatrix();
  }

  resetCrates() {
    for (const c of this.crates) {
      c.body.disablePreStep = false; c.mesh.position.copyFrom(c.home); c.mesh.rotationQuaternion!.copyFromFloats(0, 0, 0, 1);
      c.body.setLinearVelocity(B.Vector3.Zero()); c.body.setAngularVelocity(B.Vector3.Zero());
    }
    this.scene.onAfterPhysicsObservable.addOnce(() => this.crates.forEach(c => { c.body.disablePreStep = true; }));
  }

  /** Keeps the shadow area around the target, moving in whole steps so shadow edges do not crawl. */
  follow(target: B.Vector3) { const k = 4; this.sun.position.set(Math.round(target.x / k) * k, Math.round(target.y / k) * k, Math.round(target.z / k) * k).subtractInPlace(this.sun.direction.scale(95)); }

  setPixels(total: number | null) {
    const e = this.scene.getEngine(), c = e.getRenderingCanvas()!;
    const css = Math.max(1, c.clientWidth * c.clientHeight);
    e.setHardwareScalingLevel(total ? Math.sqrt(css / total) : 1 / Math.min(devicePixelRatio || 1, SETTINGS[this.quality].pixelRatio));
  }

  setQuality(q: Quality) {
    const o = SETTINGS[q], s = this.scene; this.quality = q;
    this.setPixels(null);
    this.shadows?.dispose(); this.shadows = null;
    if (o.shadow) {
      const g = this.shadows = new B.ShadowGenerator(o.shadow, this.sun);
      g.usePercentageCloserFiltering = true; g.filteringQuality = q === 'high' ? B.ShadowGenerator.QUALITY_HIGH : B.ShadowGenerator.QUALITY_LOW;
      g.bias = .004; g.normalBias = .03;
      g.getShadowMap()!.renderList = this.casters;
      for (const n of ['ramp', 'crate', 'buggy', 'rock', 'palm_a', 'palm_b', 'bush']) if (this.kit[n]) this.kit[n].receiveShadows = true;
    }
    this.pipeline?.dispose(); this.pipeline = null;
    if (o.post) {
      const p = this.pipeline = new B.DefaultRenderingPipeline('post', true, s, s.cameras);
      p.samples = o.msaa; p.fxaaEnabled = true;
      p.bloomEnabled = true; p.bloomThreshold = .85; p.bloomWeight = .25; p.bloomKernel = 48; p.bloomScale = .5;
      p.imageProcessing.vignetteEnabled = true; p.imageProcessing.vignetteWeight = 1.2;
    } else s.imageProcessingConfiguration.vignetteEnabled = false;
    this.plants.forEach((m, i) => m.setEnabled(i % 10 < o.plants * 10 || m.name.startsWith('palm')));
  }
}
