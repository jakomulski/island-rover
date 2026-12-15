import * as B from './babylon';
import HavokPhysics from '@babylonjs/havok';
import havokUrl from '@babylonjs/havok/lib/esm/HavokPhysics.wasm?bytes';
import { Stopped, runBench, type Result } from './bench';
import { Car } from './car';
import { lastInput, onButton, padName, readControls, type Controls } from './input';
import { Perf } from './perf';
import { bytes, heightAt, World, type Quality } from './world';

const $ = (id: string) => document.getElementById(id)!;
const show = (id: string, on: boolean) => { $(id).hidden = !on; };
const store = { get(k: string) { try { return localStorage.getItem('rover.' + k); } catch { return null; } }, set(k: string, v: string) { try { localStorage.setItem('rover.' + k, v); } catch { /* private mode */ } } };
const IDLE: Controls = { steer: 0, gas: 0, brake: 0, boost: false, handbrake: false };

async function makeEngine(): Promise<B.AbstractEngine> {
  const canvas = $('view') as HTMLCanvasElement;
  if (!/webgl/.test(location.hash) && navigator.gpu) {
    try {
      if (await B.WebGPUEngine.IsSupportedAsync) {
        const e = new B.WebGPUEngine(canvas, { antialias: true, enableAllFeatures: true, powerPreference: 'high-performance' });
        await e.initAsync(); return e;
      }
    } catch (err) { console.warn('WebGPU failed, using WebGL', err); }
    const fresh = canvas.cloneNode() as HTMLCanvasElement; canvas.replaceWith(fresh); // a canvas keeps its first context type
    return new B.Engine(fresh, true, { powerPreference: 'high-performance' });
  }
  return new B.Engine(canvas, true, { powerPreference: 'high-performance' });
}

async function start() {
  const t0 = performance.now();
  const engine = await makeEngine();
  engine.enableOfflineSupport = false;
  const scene = new B.Scene(engine); scene.useRightHandedSystem = true; scene.skipPointerMovePicking = true;
  scene.autoClear = true; B.Scene.MaxDeltaTime = 50;
  const hk = await HavokPhysics({ wasmBinary: bytes(havokUrl).buffer as ArrayBuffer });
  scene.enablePhysics(new B.Vector3(0, -16, 0), new B.HavokPlugin(true, hk));
  const cam = new B.UniversalCamera('cam', new B.Vector3(0, 8, -14), scene); cam.inputs.clear(); cam.minZ = .3; cam.maxZ = 1200; cam.fov = .95;
  const world = new World(scene); await world.load();
  const car = new Car(world), perf = new Perf(engine, scene);

  const mobile = matchMedia('(pointer: coarse)').matches || /PlayStation/.test(navigator.userAgent);
  const saved = store.get('quality') as Quality | null;
  const quality: Quality = saved && ['low', 'medium', 'high'].includes(saved) ? saved : mobile ? 'medium' : 'high';
  ($('quality') as HTMLSelectElement).value = quality; world.setQuality(quality);

  let mode: 'menu' | 'drive' | 'bench' = 'menu', clock = 0, found = 0, running = false, stop = false, msgUntil = 0, angle = .6;
  const say = (t: string, ms = 1800) => { $('msg').textContent = t; msgUntil = performance.now() + ms; };
  const best = () => { const b = Number(store.get('best')); $('best').textContent = b ? `Your best time is ${b.toFixed(1)} seconds.` : 'Beat the clock, then beat your friends.'; };
  const controlsUi = () => { const t = mode === 'drive' && lastInput === 'touch'; show('steer', t); show('pedals', t); $('speed').classList.toggle('t', t); };
  const setMode = (m: typeof mode) => {
    mode = m;
    show('menu', m === 'menu'); show('score', m === 'drive'); show('speed', m === 'drive'); show('run', m === 'bench'); show('home', m === 'drive'); show('stat', m !== 'menu'); show('result', false); show('perf', true); show('bar', true);
    $('perf').classList.toggle('mini', perf.mini || m === 'menu'); controlsUi(); best(); if (m !== 'drive') $('msg').textContent = '';
    (document.activeElement as HTMLElement | null)?.blur();
  };
  const drive = () => {
    clock = 0; found = 0; running = false; car.boost = 1;
    world.crystals.forEach(c => c.setEnabled(true)); world.resetCrates(); car.place(0, 0, 0); snap = true;
    setMode('drive'); say('Go!');
  };
  let snap = true;
  const look = new B.Vector3(), eye = new B.Vector3();
  const chase = (dt: number) => {
    const p = car.node.position, y = car.yaw, portrait = engine.getAspectRatio(cam) < 1, back = (portrait ? 9.5 : 7.2) + Math.abs(car.speed) * .06;
    const want = new B.Vector3(p.x - Math.sin(y) * back, p.y + (portrait ? 4.4 : 3), p.z - Math.cos(y) * back);
    want.y = Math.max(want.y, heightAt(want.x, want.z) + 1.2, 1);
    const at = new B.Vector3(p.x + Math.sin(y) * 2.5, p.y + 1, p.z + Math.cos(y) * 2.5);
    if (snap) { eye.copyFrom(want); look.copyFrom(at); snap = false; }
    B.Vector3.LerpToRef(eye, want, 1 - Math.exp(-dt * 6), eye); B.Vector3.LerpToRef(look, at, 1 - Math.exp(-dt * 14), look);
    cam.position.copyFrom(eye); cam.setTarget(look);
    cam.fov = .92 + Math.min(.3, Math.max(0, car.speed) * .009) + (portrait ? .2 : 0);
  };
  /** Fixed camera flight, the same on every device. */
  const orbit = (t: number) => { const a = .6 + t * 1.6; cam.fov = .95; cam.position.set(Math.sin(a) * 17, 8.5, Math.cos(a) * 17); cam.setTarget(new B.Vector3(0, 3, 0)); world.follow(B.Vector3.Zero()); };

  scene.onBeforePhysicsObservable.add(() => {
    const dt = Math.min(50, Math.max(1, engine.getDeltaTime())) / 1000;
    car.step(mode === 'drive' ? controls : { ...IDLE, handbrake: true }, dt);
  });
  let controls = IDLE, spin = 0;
  scene.onBeforeRenderObservable.add(() => {
    const dt = Math.min(50, engine.getDeltaTime()) / 1000;
    spin += dt; world.crystals.forEach((c, i) => { c.rotation.y = spin * 1.6 + i; c.position.y += Math.sin(spin * 2 + i) * .18 * dt; });
    if (mode === 'menu') { // the buggy sits to the right of the menu card
      angle += dt * .12; const wide = engine.getAspectRatio(cam) > 1.2, p = car.node.position, r = wide ? 8.5 : 11;
      cam.fov = .95; cam.position.set(p.x + Math.sin(angle) * r, p.y + (wide ? 2.6 : 4.5), p.z + Math.cos(angle) * r);
      const side = wide ? 2.6 : 0; // screen-left of the buggy
      cam.setTarget(new B.Vector3(p.x - Math.cos(angle) * side, p.y + (wide ? .6 : -2.4), p.z + Math.sin(angle) * side)); world.follow(p);
    } else if (mode === 'drive') {
      chase(dt); world.follow(car.node.position);
      if (!running && (controls.gas || controls.brake)) running = true;
      if (running) clock += dt;
      for (const c of world.crystals) if (c.isEnabled() && B.Vector3.DistanceSquared(c.position, car.node.position) < 7.5) {
        c.setEnabled(false); found++; car.boost = 1;
        if (found < world.crystals.length) say(`${found} of ${world.crystals.length}`, 900);
        else {
          running = false; const old = Number(store.get('best')), record = !old || clock < old;
          if (record) store.set('best', String(clock));
          say(`${record ? 'New best: ' : ''}${clock.toFixed(1)} seconds`, 6000); const run = clock; setTimeout(() => { if (mode === 'drive' && clock === run) setMode('menu'); }, 6000);
        }
      }
      $('time').textContent = clock.toFixed(1); $('got').textContent = `${found} of ${world.crystals.length} crystals`;
      $('kmh').textContent = String(Math.round(Math.abs(car.speed) * 3.6));
    }
    if (msgUntil && performance.now() > msgUntil) { $('msg').textContent = ''; msgUntil = 0; }
  });

  let lastKind = '';
  const bench = async () => {
    if (mode === 'bench') return;
    car.place(0, 0, 0); world.resetCrates(); world.crystals.forEach(c => c.setEnabled(true));
    setMode('bench'); stop = false;
    try {
      const r = await runBench(world, perf, cam, orbit, (n, v, p) => { $('rname').textContent = n; $('rval').textContent = v; ($('rbar') as HTMLProgressElement).value = p; }, () => stop);
      finish({ ...r, input: padName ? `controller (${padName})` : lastInput });
    } catch (e) { if (!(e instanceof Stopped)) throw e; setMode('menu'); if (document.hidden) say('Test stopped: the page was hidden', 4000); }
    snap = true;
  };
  let text = '';
  const finish = (r: Result) => {
    setMode('menu'); show('menu', false); show('result', true); show('perf', false); show('bar', false);
    const f = (x: { fps: number; low: number }) => `${x.fps.toFixed(0)} fps, 1% low ${x.low.toFixed(0)}`, n = (x: number) => x ? x.toLocaleString('en') : 'below the lowest step';
    const rows = [['Low, 1080p', f(r.quality.low)], ['Medium, 1080p', f(r.quality.medium)], ['High, 1080p', f(r.quality.high)], ['Highest smooth resolution on High', r.pixels],
      ['Triangles at once', n(r.triangles)], ['Separate objects at once', n(r.draws)], ['Physics objects at once', n(r.bodies)]];
    $('verdict').textContent = r.verdict;
    $('rows').replaceChildren(...rows.map(x => { const tr = document.createElement('tr'); for (const y of x) { const td = document.createElement('td'); td.textContent = y; tr.append(td); } return tr; }));
    const dev = `${r.api} · ${r.gpu} · screen ${r.screen} · loaded in ${load.toFixed(1)} s`; $('dev').textContent = dev;
    text = [`Island Rover test, ${r.when}`, r.verdict, ...rows.map(x => x.join(': ')), dev, `input: ${r.input}`, navigator.userAgent].join('\n');
    (window as any).__result = { ...r, load, ua: navigator.userAgent };
  };

  $('drive').onclick = drive; $('bench').onclick = $('again').onclick = bench; $('stop').onclick = () => { stop = true; };
  $('home').onclick = $('back').onclick = () => setMode('menu');
  $('quality').onchange = e => { const q = (e.target as HTMLSelectElement).value as Quality; store.set('quality', q); world.setQuality(q); };
  $('stat').onclick = () => { perf.mini = !perf.mini; $('perf').classList.toggle('mini', perf.mini); if (!perf.mini) perf.draw(); };
  const doc = document as any, root = document.documentElement as any;
  if (!root.requestFullscreen && !root.webkitRequestFullscreen) show('full', false);
  $('full').onclick = async () => { try { if (doc.fullscreenElement || doc.webkitFullscreenElement) await (doc.exitFullscreen?.() ?? doc.webkitExitFullscreen()); else await (root.requestFullscreen?.() ?? root.webkitRequestFullscreen()); } catch { say('Full screen is blocked here'); } };
  $('copy').onclick = async () => { try { await navigator.clipboard.writeText(text); $('copy').textContent = 'Copied'; } catch { $('copy').textContent = 'Take a screenshot instead'; } setTimeout(() => { $('copy').textContent = 'Copy results'; }, 2500); };
  const gl = /webgl/.test(location.hash); $('api').textContent = gl ? 'Try WebGPU' : 'Use WebGL'; show('api', !!navigator.gpu);
  $('api').onclick = () => { location.hash = gl ? '' : 'webgl'; location.reload(); };
  onButton('reset', () => { if (mode === 'drive') { car.rescue(); snap = true; } });
  onButton('a', () => { if (mode === 'menu' && $('result').hidden) drive(); else if (!$('result').hidden) setMode('menu'); });
  onButton('y', () => { if (mode === 'menu') bench(); });
  onButton('menu', () => { if (mode === 'drive') setMode('menu'); else if (mode === 'bench') stop = true; });
  document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'bench') stop = true; });
  const size = () => { if (mode !== 'bench') world.setPixels(null); engine.resize(); };
  addEventListener('resize', size); addEventListener('orientationchange', () => setTimeout(size, 300));
  if (mobile && innerWidth < 900) $('stat').click();

  await scene.whenReadyAsync();
  let load = 0;
  engine.runRenderLoop(() => {
    const before = lastKind; controls = readControls(); lastKind = lastInput; if (before !== lastKind) controlsUi();
    scene.render(); perf.tick(performance.now());
    if (!load) { load = (performance.now()) / 1000; console.info(`ready in ${load.toFixed(1)} s, engine start to first frame ${((performance.now() - t0) / 1000).toFixed(1)} s`); }
  });
  (window as any).__started = true; show('boot', false); show('perf', true); show('bar', true); setMode('menu');
  if (import.meta.env.DEV || /debug/.test(location.hash)) (window as any).__game = { car, world, scene, engine, perf, drive, bench, get mode() { return mode; }, get found() { return found; } };
}
start().catch(e => { console.error(e); (window as any).__fail(`Error: ${e?.message ?? e}.`); });
