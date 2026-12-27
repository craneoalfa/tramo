// Formatos para mostrar números en español de Colombia.

export function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Distancia: "850 m" o "2,41 km". */
export function fmtKm(m) {
  if (!Number.isFinite(m)) return '—';
  if (m < 1000) return `${Math.round(m)} m`;
  return `${(m / 1000).toFixed(2).replace('.', ',')} km`;
}

/** Metros redondeados: "1.240 m" (o "1,2 km" si es mucho). */
export function fmtMeters(m) {
  if (!Number.isFinite(m)) return '—';
  const r = Math.round(m);
  if (r >= 1000) return `${(r / 1000).toFixed(1).replace('.', ',')} km`;
  return `${r} m`;
}

/** Distancia para la voz/HUD: múltiplos de 10 m. */
export function round10(m) {
  return Math.max(10, Math.round(m / 10) * 10);
}

/** "en 80 m" / "en 1,2 km". */
export function enDist(m) {
  const d = round10(m);
  if (d >= 1000) return `en ${(d / 1000).toFixed(1).replace('.', ',')} km`;
  return `en ${d} m`;
}

/** Tiempo: "3:12" o "1:02:05". */
export function fmtTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${ss}`;
  return `${m}:${ss}`;
}

/** Tiempo con décimas para el resumen: "3:12,4". */
export function fmtTimeTenths(sec) {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const tenths = Math.floor(sec * 10 + 1e-6) % 10;
  const base = fmtTime(Math.floor(sec + 1e-6));
  return `${base},${tenths}`;
}

/** Fecha corta: "hoy", "ayer" o "12 dic". */
export function fmtDate(ts) {
  const d = new Date(ts);
  const now = new Date();
  const day0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const day = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((day0 - day) / 86400000);
  if (diff === 0) return 'hoy';
  if (diff === 1) return 'ayer';
  try {
    return new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short' }).format(d).replace('.', '');
  } catch {
    return `${d.getDate()}/${d.getMonth() + 1}`;
  }
}

/** "hace 3 días" para las tarjetas. */
export function fmtAgo(ts) {
  const diff = Date.now() - ts;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'hace un momento';
  if (mins < 60) return `hace ${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'ayer';
  if (days < 30) return `hace ${days} días`;
  return `el ${fmtDate(ts)}`;
}
