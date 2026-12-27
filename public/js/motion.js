// Acelerómetro del teléfono (DeviceMotion) para las fuerzas G.
// En iPhone (iOS 13+) hay que pedir permiso con un toque del usuario.

const G0 = 9.80665;

export class Motion {
  static supported() {
    return typeof window !== 'undefined' && 'DeviceMotionEvent' in window;
  }

  static needsPermission() {
    return Motion.supported() && typeof window.DeviceMotionEvent.requestPermission === 'function';
  }

  constructor() {
    this.listening = false;
    this.events = 0;
    this.g = null;
    this.lastEventAt = 0;
    this._grav = null;
    this._onG = null;
    this._handler = (e) => this._handle(e);
  }

  /** Devuelve 'granted', 'denied' o 'unsupported'. Llamar desde un toque. */
  async requestPermission() {
    if (!Motion.supported()) return 'unsupported';
    if (Motion.needsPermission()) {
      try {
        const r = await window.DeviceMotionEvent.requestPermission();
        return r === 'granted' ? 'granted' : 'denied';
      } catch {
        return 'denied';
      }
    }
    return 'granted';
  }

  start(onG) {
    if (!Motion.supported() || this.listening) return;
    this._onG = onG;
    this.events = 0;
    this.lastEventAt = 0;
    this._grav = null;
    this.g = null;
    this.listening = true;
    window.addEventListener('devicemotion', this._handler);
  }

  stop() {
    if (!this.listening) return;
    window.removeEventListener('devicemotion', this._handler);
    this.listening = false;
    this._onG = null;
  }

  get active() {
    return this.listening && Date.now() - this.lastEventAt < 1500;
  }

  _handle(e) {
    this.lastEventAt = Date.now();
    let x;
    let y;
    let z;
    const a = e.acceleration;
    if (a && Number.isFinite(a.x) && Number.isFinite(a.y) && Number.isFinite(a.z)) {
      // Aceleración sin gravedad (la mayoría de iPhone y Android modernos).
      x = a.x;
      y = a.y;
      z = a.z;
    } else {
      const ag = e.accelerationIncludingGravity;
      if (!ag || !Number.isFinite(ag.x) || !Number.isFinite(ag.y) || !Number.isFinite(ag.z)) return;
      // Sin fusión de sensores: se le resta la gravedad con un filtro lento.
      if (!this._grav) this._grav = { x: ag.x, y: ag.y, z: ag.z };
      const k = 0.04;
      this._grav.x += k * (ag.x - this._grav.x);
      this._grav.y += k * (ag.y - this._grav.y);
      this._grav.z += k * (ag.z - this._grav.z);
      x = ag.x - this._grav.x;
      y = ag.y - this._grav.y;
      z = ag.z - this._grav.z;
    }
    const g = Math.sqrt(x * x + y * y + z * z) / G0;
    if (!Number.isFinite(g) || g > 6) return; // picos imposibles (golpes al celular)
    this.events++;
    this.g = g;
    if (this._onG) this._onG(g);
  }
}
