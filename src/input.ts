/** Keyboard, touch and gamepad merged into one control state. */
export interface Controls { steer: number; gas: number; brake: number; boost: boolean; handbrake: boolean }

const $ = (id: string) => document.getElementById(id)!;
const keys = new Set<string>();
const touch = { steer: 0, gas: 0, brake: 0, boost: false };
let padBefore: boolean[] = [];
export let lastInput: 'keyboard' | 'touch' | 'controller' = matchMedia('(pointer: coarse)').matches ? 'touch' : 'keyboard';
export let padName = '';
const handlers: Record<string, () => void> = {};
export const onButton = (name: 'reset' | 'a' | 'y' | 'menu', fn: () => void) => { handlers[name] = fn; };

addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (/^(Arrow|Space)/.test(e.code) && !(e.target instanceof HTMLElement && /BUTTON|SELECT/.test(e.target.tagName))) e.preventDefault();
  if (!e.repeat && e.code === 'KeyR') handlers.reset?.();
  if (!e.repeat && e.code === 'Escape') handlers.menu?.();
  keys.add(e.code); lastInput = 'keyboard';
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => { keys.clear(); Object.assign(touch, { steer: 0, gas: 0, brake: 0, boost: false }); });

const steer = $('steer'), knob = steer.firstElementChild as HTMLElement;
const onSteer = (e: PointerEvent) => {
  const r = steer.getBoundingClientRect(), half = r.width / 2 - 38;
  touch.steer = Math.max(-1, Math.min(1, (e.clientX - r.left - r.width / 2) / half));
  knob.style.transform = `translateX(${touch.steer * half}px)`;
};
steer.addEventListener('pointerdown', e => { steer.setPointerCapture(e.pointerId); lastInput = 'touch'; onSteer(e); });
steer.addEventListener('pointermove', e => { if (steer.hasPointerCapture(e.pointerId)) onSteer(e); });
for (const t of ['pointerup', 'pointercancel']) steer.addEventListener(t, () => { touch.steer = 0; knob.style.transform = ''; });
const pedal = (id: string, set: (on: boolean) => void) => {
  const el = $(id);
  el.addEventListener('pointerdown', e => { el.setPointerCapture(e.pointerId); lastInput = 'touch'; el.classList.add('on'); set(true); });
  for (const t of ['pointerup', 'pointercancel']) el.addEventListener(t, () => { el.classList.remove('on'); set(false); });
};
pedal('pgo', on => { touch.gas = on ? 1 : 0; });
pedal('pback', on => { touch.brake = on ? 1 : 0; });
pedal('pboost', on => { touch.boost = on; touch.gas = on ? 1 : 0; });
addEventListener('contextmenu', e => e.preventDefault());

function pad(): Gamepad | null {
  try { return [...navigator.getGamepads()].find(g => g && g.connected && g.buttons.length > 7) ?? null; } catch { return null; }
}

/** Positive steer means right. */
export function readControls(): Controls {
  const k = (...c: string[]) => c.some(x => keys.has(x));
  const c: Controls = {
    steer: (k('ArrowRight', 'KeyD') ? 1 : 0) - (k('ArrowLeft', 'KeyA') ? 1 : 0) || touch.steer,
    gas: k('ArrowUp', 'KeyW') ? 1 : touch.gas,
    brake: k('ArrowDown', 'KeyS') ? 1 : touch.brake,
    boost: k('ShiftLeft', 'ShiftRight') || touch.boost,
    handbrake: k('Space'),
  };
  const g = pad();
  if (g) {
    padName = g.id;
    const b = g.buttons.map(x => x.pressed), x = g.axes[0] ?? 0;
    const hit = (i: number) => b[i] && !padBefore[i];
    if (hit(0)) handlers.a?.();
    if (hit(3)) { handlers.y?.(); handlers.reset?.(); }
    if (hit(9)) handlers.menu?.();
    padBefore = b;
    if (b.some(Boolean) || Math.abs(x) > .2) lastInput = 'controller';
    const dead = Math.abs(x) < .12 ? 0 : (x - Math.sign(x) * .12) / .88;
    c.steer ||= dead || (b[15] ? 1 : 0) - (b[14] ? 1 : 0);
    c.gas = Math.max(c.gas, g.buttons[7].value); c.brake = Math.max(c.brake, g.buttons[6].value);
    c.boost ||= b[0]; c.handbrake ||= b[2];
  }
  return c;
}
