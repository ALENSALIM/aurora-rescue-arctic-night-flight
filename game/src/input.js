// input.js — keyboard + mouse controls for Aurora Rescue.
// Shift/W throttle up, Ctrl/S down, arrows/A/D pitch & roll, Q/E rudder,
// C camera, P/Esc pause, M mute, R restart, Enter start. Mouse drag steers,
// wheel trims throttle.

export class Input {
  constructor(canvas, hooks) {
    this.keys = new Set();
    this.mousePitch = 0;
    this.mouseRoll = 0;
    this.dragging = false;
    this.hooks = hooks;
    window.addEventListener('keydown', e => {
      const k = e.key.toLowerCase();
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
      if (!e.repeat) hooks.onKey(k);
      this.keys.add(k);
    });
    window.addEventListener('keyup', e => this.keys.delete(e.key.toLowerCase()));
    canvas.addEventListener('pointerdown', e => {
      this.dragging = true;
      this.dragX = e.clientX; this.dragY = e.clientY;
      hooks.onPointer(e.clientX / window.innerWidth, e.clientY / window.innerHeight);
    });
    window.addEventListener('pointerup', () => {
      this.dragging = false; this.mousePitch = 0; this.mouseRoll = 0;
    });
    window.addEventListener('pointermove', e => {
      if (!this.dragging) return;
      this.mouseRoll = clampUnit((e.clientX - this.dragX) / 160);
      this.mousePitch = clampUnit((this.dragY - e.clientY) / 160);
    });
    canvas.addEventListener('wheel', e => {
      e.preventDefault();
      hooks.onWheel(e.deltaY < 0 ? 0.08 : -0.08);
    }, { passive: false });
  }
  snapshot() {
    const k = this.keys;
    return {
      throttleUp: k.has('shift') || k.has('w'),
      throttleDown: k.has('control') || k.has('s'),
      pitchUp: k.has('arrowup'),
      pitchDown: k.has('arrowdown'),
      rollLeft: k.has('arrowleft') || k.has('a'),
      rollRight: k.has('arrowright') || k.has('d'),
      rudderLeft: k.has('q'),
      rudderRight: k.has('e'),
      mousePitch: this.mousePitch,
      mouseRoll: this.mouseRoll,
    };
  }
}

function clampUnit(v) { return Math.min(1, Math.max(-1, v)); }
