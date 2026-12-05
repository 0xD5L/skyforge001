// Controller haptics mixer. Continuous layers (engine, afterburner, G buffet,
// cannon, stall/transonic shake) are mixed with decaying impulses (hits,
// kills, bomb release, crash) into one dual-rumble command. Commands are only
// re-sent when the mix changes or the previous effect is about to expire, so
// pads are not flooded with preempted effects.


const EFFECT_MS = 260;   // length of each command
const REFRESH_MS = 160;  // re-issue before it runs out

function actuatorOf(pad) {
  return pad?.vibrationActuator ?? pad?.hapticActuators?.[0] ?? null;
}

function supports(motor, effect) {
  if (!motor) return false;
  if (Array.isArray(motor.effects)) return motor.effects.includes(effect);
  if (motor.type) return motor.type === effect || (effect === 'dual-rumble' && motor.type === 'vibration');
  return effect === 'dual-rumble' && !!motor.playEffect;
}

export class ControllerRumble {
  constructor(onStatus) {
    this.motor = null;
    this.padIndex = -1;
    this.impulses = [];
    this.last = { strong: 0, weak: 0, left: 0, right: 0, t: 0 };
    this.onStatus = onStatus;
    this.light = [0, 60, 255];
    addEventListener('blur', () => this.silence());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.silence(); });
    addEventListener('gamepadconnected', (e) => {
      const motor = actuatorOf(e.gamepad);
      const ok = supports(motor, 'dual-rumble') || !!motor?.pulse;
      this.onStatus?.(ok ? 'Controller connected - rumble on' : 'Controller connected - this browser exposes no rumble for it');
      if (ok) this.send(motor, 0.6, 0.6, 0, 0, 220, true);   // confirmation buzz
    });
    addEventListener('gamepaddisconnected', (e) => { if (e.gamepad.index === this.padIndex) this.reset(); });
  }

  // One-shot kick that decays over `ms`.
  impulse(strong, weak, ms) {
    this.impulses.push({ strong, weak, ms, t: performance.now() });
  }

  silence() {
    const L = this.last;
    if ((L.strong || L.weak || L.left || L.right) && this.motor?.reset) this.motor.reset().catch(() => {});
    this.last = { strong: 0, weak: 0, left: 0, right: 0, t: 0 };
  }

  reset() {
    this.silence();
    this.motor = null;
    this.padIndex = -1;
    this.impulses.length = 0;
  }

  // Back-compat name used by main.js on respawn / pause.
  stop() { this.silence(); this.impulses.length = 0; }

  send(motor, strong, weak, left, right, duration, force = false) {
    if (!motor) return;
    const now = performance.now(), L = this.last;
    const changed = Math.abs(strong - L.strong) > 0.04 || Math.abs(weak - L.weak) > 0.04 ||
      Math.abs(left - L.left) > 0.05 || Math.abs(right - L.right) > 0.05;
    const idle = strong < 0.01 && weak < 0.01 && left < 0.01 && right < 0.01;
    if (!force) {
      if (idle) {
        if (L.strong || L.weak || L.left || L.right) this.silence();
        return;
      }
      if (!changed && now - L.t < REFRESH_MS) return;
    }
    this.last = { strong, weak, left, right, t: now };
    try {
      let p;
      if (motor.playEffect && supports(motor, 'trigger-rumble') && (left > 0.01 || right > 0.01)) {
        p = motor.playEffect('trigger-rumble', {
          duration, strongMagnitude: strong, weakMagnitude: weak, leftTrigger: left, rightTrigger: right,
        });
      } else if (motor.playEffect && supports(motor, 'dual-rumble')) {
        p = motor.playEffect('dual-rumble', { duration, strongMagnitude: strong, weakMagnitude: weak });
      } else if (motor.pulse) {
        p = motor.pulse(Math.max(strong, weak), duration);
      }
      p?.catch?.(() => {});   // 'preempted' rejections are expected
    } catch { /* pad lost between poll and playback */ }
  }

  // s = { throttle, ab, g, mach, stall, firing, hit }
  update(pad, s) {
    const motor = actuatorOf(pad);
    if (!motor || document.hidden || !document.hasFocus()) { if (this.motor) this.reset(); return; }
    if (pad.index !== this.padIndex) { this.silence(); this.padIndex = pad.index; }
    this.motor = motor;

    if (s.hit === 'bullet') this.impulse(0.35, 0.9, 140);
    if (s.hit === 'rocket') this.impulse(1, 0.7, 450);

    let strong = 0, weak = 0, left = 0, right = 0;
    // engine: no idle hum (it would mask everything else); afterburner roar
    strong += 0.55 * s.ab;
    weak += 0.15 * s.ab;
    // airframe buffet at high G, transonic shake, stall shudder
    const gb = Math.max(0, Math.min(1, (s.g - 4) / 5));
    weak += 0.35 * gb;
    const trans = Math.max(0, 1 - Math.abs(s.mach - 1) / 0.06);
    weak += 0.2 * trans;
    if (s.stall) { strong += 0.3; weak += 0.25; }
    // cannon: fast high-frequency buzz + right trigger kick
    if (s.firing) { weak += 0.55; strong += 0.12; right = 0.7; }
    if (s.airbrake) left = 0.25 * s.airbrake;

    const now = performance.now();
    this.impulses = this.impulses.filter((i) => now - i.t < i.ms);
    for (const i of this.impulses) {
      const k = 1 - (now - i.t) / i.ms;
      strong += i.strong * k;
      weak += i.weak * k;
    }
    // Pad motors (DualShock 4 especially) do not spin below ~20-25 %, so lift
    // every non-zero level above that threshold.
    const c = (v) => (v < 0.02 ? 0 : Math.min(1, 0.3 + 0.7 * v));
    this.send(motor, c(strong), c(weak), c(left), c(right), EFFECT_MS);
  }
}
