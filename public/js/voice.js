// Voz del copiloto con la síntesis de voz del navegador (speechSynthesis).
// - Cola con prioridades: las alertas (prioridad 2) se adelantan a las notas.
// - Los mensajes viejos se vencen para que no se acumulen.
// - Si el navegador no tiene voces en español, igual intenta hablar.

const LANG_PREF = ['es-co', 'es-419', 'es-mx', 'es-us', 'es-419', 'es-ar', 'es-cl', 'es-pe', 'es-ve', 'es-ec', 'es-cu', 'es-do', 'es-gt', 'es-hn', 'es-ni', 'es-pa', 'es-pr', 'es-sv', 'es-uy', 'es-bo', 'es-cr', 'es-es'];

export class Voice {
  constructor() {
    this.enabled = true;
    this.supported =
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      typeof window.SpeechSynthesisUtterance === 'function';
    this.voice = null;
    this.voiceName = '';
    this.hasSpanishVoice = false;
    this.queue = [];
    this.current = null;
    this.seq = 0;
    if (this.supported) {
      this._loadVoices();
      try {
        window.speechSynthesis.addEventListener('voiceschanged', () => this._loadVoices());
      } catch {
        /* algunos navegadores viejos no tienen addEventListener aquí */
      }
    }
  }

  _loadVoices() {
    let list = [];
    try {
      list = window.speechSynthesis.getVoices() || [];
    } catch {
      list = [];
    }
    if (!list.length) return;
    const es = list.filter((v) => /^es([-_]|$)/i.test(v.lang || ''));
    const norm = (v) => (v.lang || '').toLowerCase().replace('_', '-');
    let chosen = null;
    for (const pref of LANG_PREF) {
      const cands = es.filter((v) => norm(v) === pref || norm(v).startsWith(pref + '-'));
      if (cands.length) {
        // Preferir voces locales (funcionan sin internet).
        cands.sort((a, b) => Number(!!b.localService) - Number(!!a.localService));
        chosen = cands[0];
        break;
      }
    }
    if (!chosen && es.length) chosen = es[0];
    this.voice = chosen || null;
    this.hasSpanishVoice = !!chosen;
    this.voiceName = chosen ? `${chosen.name} (${chosen.lang})` : 'Sin voz en español';
  }

  setEnabled(on) {
    this.enabled = !!on;
    if (!this.enabled) this.stop();
  }

  /** Habla. prioridad 2 = alerta (se adelanta y puede cortar una nota). */
  speak(text, priority = 1, ttl = 6000) {
    if (!this.supported || !this.enabled || !text) return;
    const now = Date.now();
    this.queue = this.queue.filter((i) => i.expires > now);
    const item = { id: ++this.seq, text: String(text), priority, expires: now + ttl };
    if (priority >= 2) {
      // Las notas pendientes ya no sirven si viene una alerta.
      this.queue = this.queue.filter((i) => i.priority >= 2);
      this.queue.push(item);
      if (this.current && this.current.priority < 2 && now - this.current.startedAt > 200) {
        this._cancelCurrent();
      }
    } else {
      this.queue.push(item);
    }
    this._pump();
  }

  _cancelCurrent() {
    const rec = this.current;
    if (!rec) return;
    this.current = null;
    clearTimeout(rec.timer);
    try {
      window.speechSynthesis.cancel();
    } catch {
      /* nada */
    }
  }

  _pump() {
    if (this.current || !this.queue.length || !this.supported) return;
    const now = Date.now();
    this.queue = this.queue.filter((i) => i.expires > now);
    if (!this.queue.length) return;
    let bi = 0;
    for (let i = 1; i < this.queue.length; i++) {
      if (this.queue[i].priority > this.queue[bi].priority) bi = i;
    }
    const item = this.queue.splice(bi, 1)[0];
    const synth = window.speechSynthesis;
    const utt = new window.SpeechSynthesisUtterance(item.text);
    utt.lang = this.voice ? this.voice.lang : 'es-CO';
    try {
      if (this.voice) utt.voice = this.voice;
    } catch {
      /* Si el navegador no acepta la voz elegida, se queda la del idioma. */
    }
    utt.rate = 1.05;
    utt.pitch = 1;
    utt.volume = 1;
    const rec = { item, utt, priority: item.priority, startedAt: Date.now(), timer: null };
    this.current = rec;
    const finish = () => {
      if (this.current !== rec) return;
      clearTimeout(rec.timer);
      this.current = null;
      this._pump();
    };
    utt.onend = finish;
    utt.onerror = finish;
    // Red de seguridad: si onend nunca llega, la cola no se traba.
    rec.timer = setTimeout(finish, Math.max(2000, item.text.length * 95 + 1300));
    try {
      if (synth.paused) synth.resume();
      synth.speak(utt);
    } catch {
      finish();
    }
  }

  /** Corta todo (al terminar una pasada o apagar la voz). */
  stop() {
    this.queue = [];
    this._cancelCurrent();
    if (this.supported) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        /* nada */
      }
    }
  }

  test() {
    this.speak('Así suena tu copiloto. Izquierda 3 en 80 metros. Ahora.', 2, 12000);
  }
}
