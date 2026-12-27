// Datos guardados en el propio teléfono (localStorage). Sin internet, sin cuentas.

const K_STAGES = 'tramo.stages.v1';
const K_SETTINGS = 'tramo.settings.v1';
const K_RUNS = 'tramo.runs.v1';

function read(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const value = JSON.parse(raw);
    return value == null ? fallback : value;
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export const store = {
  available() {
    try {
      const k = '__tramo_probe__';
      window.localStorage.setItem(k, '1');
      window.localStorage.removeItem(k);
      return true;
    } catch {
      return false;
    }
  },

  loadStages() {
    const stages = read(K_STAGES, []);
    if (!Array.isArray(stages)) return [];
    return stages.filter((s) => s && typeof s.id === 'string' && Array.isArray(s.points));
  },

  saveStages(stages) {
    return write(K_STAGES, stages);
  },

  loadSettings() {
    const s = read(K_SETTINGS, {});
    return { voiceOn: s.voiceOn !== false };
  },

  saveSettings(settings) {
    return write(K_SETTINGS, settings);
  },

  loadRuns() {
    const runs = read(K_RUNS, []);
    return Array.isArray(runs) ? runs : [];
  },

  addRun(run) {
    const runs = this.loadRuns();
    runs.unshift(run);
    if (runs.length > 40) runs.length = 40;
    return write(K_RUNS, runs);
  },
};
