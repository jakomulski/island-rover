/** Frame statistics and the on-screen panel. */
import * as B from './babylon';
const $ = (id: string) => document.getElementById(id)!;

export class Perf {
  frames: number[] = [];
  sceneStats: B.SceneInstrumentation; engineStats: B.EngineInstrumentation | null = null;
  gpu = ''; api = ''; mini = false;
  private last = 0; private shown = 0;
  private g = ($('graph') as HTMLCanvasElement).getContext('2d')!;

  constructor(public engine: B.AbstractEngine, public scene: B.Scene) {
    this.sceneStats = new B.SceneInstrumentation(scene);
    this.sceneStats.capturePhysicsTime = true; this.sceneStats.captureFrameTime = true;
    try { if (engine.getCaps().timerQuery) { this.engineStats = new B.EngineInstrumentation(engine); this.engineStats.captureGPUFrameTime = true; } } catch { this.engineStats = null; }
    this.api = engine.isWebGPU ? 'WebGPU' : `WebGL ${(engine as B.Engine).webGLVersion}`;
    const i = (engine as unknown as { getInfo(): { vendor: string; renderer: string } }).getInfo();
    const raw = (engine.isWebGPU ? `${i.vendor} ${i.renderer}` : i.renderer || 'hidden by browser').replace(/^ANGLE \((.*)\)$/, '$1').replace(/\s+/g, ' ').trim() || 'hidden by browser';
    this.gpu = raw.replace(/^(AMD|NVIDIA|Intel|Google|Microsoft Corporation|Apple|Qualcomm)( Inc\.)?, /i, '').replace(/,? ?(\(0x[0-9A-F]+\)|Direct3D.*|OpenGL.*|vs_5.*)/gi, '').replace(/ANGLE Metal Renderer: /, '').replace(/\((TM|R)\)/g, '').trim() || raw;
  }

  /** Call once per animation frame with its timestamp. */
  tick(now: number) {
    const dt = now - this.last; this.last = now;
    if (dt > 0 && dt < 1000) { this.frames.push(dt); if (this.frames.length > 300) this.frames.shift(); }
    if (now - this.shown > 250) { this.shown = now; this.draw(); }
  }

  static summary(f: number[]) {
    if (!f.length) return { fps: 0, low: 0 };
    const sum = f.reduce((a, b) => a + b, 0), worst = [...f].sort((a, b) => b - a).slice(0, Math.max(1, Math.ceil(f.length / 100)));
    return { fps: 1000 * f.length / sum, low: 1000 * worst.length / worst.reduce((a, b) => a + b, 0) };
  }
  get triangles() { return this.scene.getActiveIndices() / 3; }
  get gpuMs() { const v = this.engineStats?.gpuFrameTimeCounter.lastSecAverage ?? 0; return v > 0 ? v / 1e6 : 0; }

  draw() {
    const { fps } = Perf.summary(this.frames.slice(-60)), { low } = Perf.summary(this.frames);
    $('fps').textContent = fps.toFixed(0); $('low').textContent = `1% low ${low.toFixed(0)}`;
    if (this.mini) return;
    const e = this.engine, t = this.triangles, s = this.sceneStats;
    const rows: [string, string][] = [
      ['Graphics', this.api], ['GPU', this.gpu],
      ['Drawn at', `${e.getRenderWidth()} × ${e.getRenderHeight()}`],
      ['Triangles', t > 1e6 ? `${(t / 1e6).toFixed(2)} M` : `${(t / 1e3).toFixed(0)} k`],
      ['Draw calls', String(s.drawCallsCounter.current)],
      ['Main thread', `${s.frameTimeCounter.lastSecAverage.toFixed(1)} ms`],
      ['Physics', `${s.physicsTimeCounter.lastSecAverage.toFixed(1)} ms`],
      ['GPU time', this.gpuMs ? `${this.gpuMs.toFixed(1)} ms` : 'not available'],
    ];
    $('stats').replaceChildren(...rows.flatMap(([k, v]) => { const a = document.createElement('dt'), b = document.createElement('dd'); a.textContent = k; b.textContent = v; return [a, b]; }));
    const g = this.g, W = 208, H = 34, f = this.frames.slice(-W / 2);
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(0, H - 16.7 / 50 * H, W, 1);
    f.forEach((ms, i) => { g.fillStyle = ms < 20 ? '#7fe3c4' : ms < 35 ? '#ffd166' : '#ff7a5c'; const h = Math.min(H, ms / 50 * H); g.fillRect(i * 2, H - h, 2, h); });
  }
}
