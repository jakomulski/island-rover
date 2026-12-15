/** The one-minute device test. Every part uses fixed pixels and content, so results compare between devices. */
import * as B from './babylon';
import { Perf } from './perf';
import type { Quality, World } from './world';

export interface Result { when: string; api: string; gpu: string; screen: string; input: string; cap: number; quality: Record<Quality, { fps: number; low: number }>; pixels: string; triangles: number; draws: number; bodies: number; verdict: string }
export interface Progress { (name: string, value: string, part: number): void }
export class Stopped extends Error {}
const HD = 1920 * 1080, Y = 400;

export async function runBench(world: World, perf: Perf, cam: B.UniversalCamera, orbit: (t: number) => void, say: Progress, stopped: () => boolean): Promise<Omit<Result, 'input'>> {
  const scene = world.scene, engine = scene.getEngine();
  const frame = () => new Promise<number>((ok, no) => scene.onAfterRenderObservable.addOnce(() => stopped() ? no(new Stopped()) : ok(performance.now())));
  /** Mean and 1% low fps over `ms`, after letting the change settle. */
  const measure = async (ms: number, settle = 250, each?: (t: number) => void) => {
    let t0 = await frame(); while (performance.now() - t0 < settle) { each?.(0); await frame(); }
    const f: number[] = []; t0 = await frame(); let last = t0;
    while (last - t0 < ms || f.length < 8) { each?.((last - t0) / ms); const n = await frame(); f.push(n - last); last = n; }
    const calm = [...f].sort((a, b) => a - b).slice(0, Math.ceil(f.length * .92)); // without the odd hitch
    return { ...Perf.summary(f), steady: Perf.summary(calm).fps };
  };
  let target = 50;
  /** Raises the load until the frame rate drops below the target; returns the last level that held. */
  const climb = async (name: string, levels: number[], show: (n: number) => string, set: (n: number) => void, from: number, to: number, each?: () => void) => {
    let best = 0;
    for (let i = 0; i < levels.length; i++) {
      say(name, show(levels[i]), from + (to - from) * i / levels.length);
      set(levels[i]);
      // a level fails only when it is too slow twice in a row
      if ((await measure(800, 350, each)).steady < target && (await measure(800, 200, each)).steady < target) break;
      best = levels[i];
    }
    return best;
  };
  const steps = (a: number, k: number, max: number) => { const o: number[] = []; for (let n = a; n <= max; n *= k) o.push(Math.round(n)); return o; };
  const short = (n: number) => n >= 1e6 ? `${(n / 1e6).toFixed(1)} million` : n >= 1e4 ? `${Math.round(n / 1e3)} thousand` : String(n);
  const before = world.quality, junk: { dispose(): void }[] = [];
  const toss = () => { for (const j of junk.splice(0).reverse()) j.dispose(); };
  try {
    // 1. the real game view at each quality, always 1080p worth of pixels
    const quality = {} as Result['quality']; let cap = 60, n = 0;
    for (const q of ['low', 'medium', 'high'] as const) {
      say('Game scene at 1080p', q, n++ * .07);
      world.setQuality(q); world.setPixels(HD);
      const { fps, low } = await measure(3000, 900, orbit); quality[q] = { fps, low };
      if (q === 'low') { cap = quality.low.fps; target = cap > 24 && cap < 33 && quality.low.low > 22 ? 25 : 50; }
    }
    // 2. resolution, on High
    const sizes: [number, string][] = [[1280 * 720, '720p'], [1600 * 900, '900p'], [HD, '1080p'], [2560 * 1440, '1440p'], [3840 * 2160, '4K']];
    const px = await climb('Resolution on High', sizes.map(s => s[0]), v => sizes.find(s => s[0] === v)![1], v => world.setPixels(v), .21, .32);
    // the rest runs in an empty place above the island at 720p with effects off
    world.setQuality('low'); world.setPixels(1280 * 720); world.root.setEnabled(false);
    cam.position.set(0, Y, -30); cam.setTarget(new B.Vector3(0, Y, 0));
    const mat = new B.PBRMaterial('test', scene); mat.albedoColor = new B.Color3(.9, .3, .08); mat.metallic = 0; mat.roughness = .6; junk.push(mat);

    // 3. triangles: many copies of a 5,000-triangle ball in few draw calls
    const ball = B.CreateSphere('t', { diameter: .62, segments: 24 }, scene); ball.material = mat; ball.alwaysSelectAsActiveMesh = true; junk.push(ball);
    const per = ball.getTotalIndices() / 3, most = Math.ceil(60e6 / per), m = new Float32Array(most * 16);
    for (let i = 0; i < most; i++) {
      const x = i % 46, y = Math.floor(i / 46) % 24, z = Math.floor(i / 1104);
      B.Matrix.TranslationToRef((x - 22.5) * .95 * (1 + z * .04), Y + (y - 11.5) * .95 * (1 + z * .04), z * 1.4, TMP); TMP.copyToArray(m, i * 16);
    }
    ball.thinInstanceSetBuffer('matrix', m, 16, true); ball.thinInstanceCount = 1;
    const triangles = await climb('Triangles', steps(5e5, 1.45, 5e7), short, v => { ball.thinInstanceCount = Math.ceil(v / per); }, .32, .55);
    toss();

    // 4. separate objects, each with its own draw call
    const mat2 = new B.PBRMaterial('test2', scene); mat2.albedoColor = new B.Color3(.05, .5, .55); mat2.metallic = 0; mat2.roughness = .6; junk.push(mat2);
    const cube = B.CreateBox('d', { size: .3 }, scene); cube.material = mat2; cube.isVisible = false; junk.push(cube);
    const many: B.Mesh[] = []; junk.push({ dispose: () => many.forEach(x => x.dispose()) });
    const draws = await climb('Separate objects', steps(300, 1.45, 12000), short, v => {
      while (many.length < v) { const i = many.length, c = cube.clone('d'); c.isVisible = true; c.isPickable = false; c.position.set((i % 60 - 29.5) * .6, Y + (Math.floor(i / 60) % 36 - 17.5) * .6, Math.floor(i / 2160) * 2); c.freezeWorldMatrix(); many.push(c); }
    }, .55, .76);
    toss();

    // 5. physics: boxes tumbling in a pit
    const crate = world.kit.crate, pit = new B.TransformNode('pit', scene); junk.push(pit);
    const walls = new B.PhysicsShapeContainer(scene); junk.push(walls);
    const wall = (x: number, y: number, z: number, sx: number, sy: number, sz: number) => { const s = new B.PhysicsShapeBox(new B.Vector3(x, y, z), B.Quaternion.Identity(), new B.Vector3(sx, sy, sz), scene); walls.addChild(s); junk.push(s); };
    wall(0, -.5, 0, 34, 1, 34); wall(16, 40, 0, 1, 80, 34); wall(-16, 40, 0, 1, 80, 34); wall(0, 40, 16, 34, 80, 1); wall(0, 40, -16, 34, 80, 1);
    pit.position.set(0, Y - 10, 0);
    const pb = new B.PhysicsBody(pit, B.PhysicsMotionType.STATIC, false, scene); pb.shape = walls; junk.push(pb);
    const shape = new B.PhysicsShapeBox(B.Vector3.Zero(), B.Quaternion.Identity(), new B.Vector3(1.2, 1.2, 1.2), scene); junk.push(shape);
    cam.position.set(0, Y + 24, -40); cam.setTarget(new B.Vector3(0, Y - 4, 0));
    const pile: { mesh: B.InstancedMesh; body: B.PhysicsBody }[] = []; junk.push({ dispose: () => pile.forEach(p => { p.body.dispose(); p.mesh.dispose(); }) });
    let k = 0;
    const bodies = await climb('Physics objects', steps(100, 1.45, 6000), short, v => {
      const top = Y - 8 + pile.length / 420 * 1.3;
      for (let j = 0; pile.length < v; j++) {
        const mesh = crate.createInstance('p'); mesh.position.set((j % 18 - 8.5) * 1.6, top + Math.floor(j / 324) * 1.7 + 3, (Math.floor(j / 18) % 18 - 8.5) * 1.6);
        mesh.rotationQuaternion = B.Quaternion.RotationYawPitchRoll(j, j * .7, 0);
        const body = new B.PhysicsBody(mesh, B.PhysicsMotionType.DYNAMIC, false, scene); body.shape = shape; body.setMassProperties({ mass: 10 }); pile.push({ mesh, body });
      }
    }, .76, 1, () => { for (let j = 0; j < 12 && pile.length; j++) { const p = pile[(k += 37) % pile.length]; p.body.applyImpulse(new B.Vector3((k % 7 - 3) * 14, 45, (k % 5 - 2) * 18), p.mesh.position); } });
    toss();
    const ok = (q: Quality) => quality[q].fps >= target;
    const verdict = target === 25 ? 'This browser is limited to 30 fps. On a phone, turn off low power mode and test again.'
      : ok('high') ? `High quality runs smoothly${px >= sizes[3][0] ? ', even above 1080p' : ''}.`
      : ok('medium') ? 'Medium quality runs smoothly at 1080p. High is too slow.'
      : ok('low') ? 'Low quality runs smoothly at 1080p. Simple shadows and effects only.'
      : 'Too slow at 1080p even on Low. It needs a lower resolution or a simpler scene.';
    return { when: new Date().toLocaleString(), api: perf.api, gpu: perf.gpu, screen: `${screen.width}×${screen.height} @${devicePixelRatio}x`, cap, quality, pixels: sizes.find(s => s[0] === px)?.[1] ?? 'below 720p', triangles, draws, bodies, verdict };
  } finally {
    toss(); world.root.setEnabled(true); world.setQuality(before);
  }
}
const TMP = new B.Matrix();
