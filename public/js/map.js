// Mapa de Tramo: dibuja el mapa (teselas de OpenTopoMap), la ruta, los puntos
// editables y la posición del carro. También guarda y borra las teselas
// descargadas para usarlas sin internet.

import { clamp } from './geo.js';
import {
  MAP_TILE,
  tileUrl,
  lonToTileX,
  latToTileY,
  tileXToLon,
  tileYToLat,
  metersPerPixel,
  dropClosePoints,
  simplifyDrawn,
} from './tiles.js';

export const CACHE_AUTO = 'tramo-tiles-auto-v1'; // mapa visto con internet (se va llenando solo)
export const CACHE_PACK = 'tramo-tiles-pack-v1'; // mapas descargados para sin conexión
const AUTO_MAX = 350; // piezas máximas guardadas por la vista normal

export function cacheApiOk() {
  return typeof caches !== 'undefined' && typeof fetch === 'function';
}

// ---------------------------------------------------------------------------
// Almacén de teselas (imágenes de mapa)
// ---------------------------------------------------------------------------

const mem = new Map(); // url -> imagen ya cargada (memoria)
const loading = new Map(); // url -> promesa en curso
const MAX_MEM = 180;

function putMem(url, img) {
  if (mem.has(url)) mem.delete(url);
  mem.set(url, img);
  while (mem.size > MAX_MEM) {
    const first = mem.keys().next().value;
    mem.delete(first);
  }
}

function dropMem(url) {
  mem.delete(url);
}

async function matchCached(url) {
  if (!cacheApiOk()) return null;
  for (const name of [CACHE_PACK, CACHE_AUTO]) {
    try {
      const c = await caches.open(name);
      const r = await c.match(url);
      if (r) return r;
    } catch {
      /* sin caché: seguimos */
    }
  }
  return null;
}

function imageFromBlob(blob) {
  return new Promise((resolve, reject) => {
    const u = URL.createObjectURL(blob);
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      setTimeout(() => URL.revokeObjectURL(u), 2000);
      resolve(img);
    };
    img.onerror = () => {
      setTimeout(() => URL.revokeObjectURL(u), 2000);
      reject(new Error('imagen de mapa dañada'));
    };
    img.src = u;
  });
}

async function trimAutoCache() {
  try {
    const c = await caches.open(CACHE_AUTO);
    const keys = await c.keys();
    for (let i = 0; i < keys.length - AUTO_MAX; i++) await c.delete(keys[i]);
  } catch {
    /* nada */
  }
}

/** Trae una imagen de mapa: primero de lo guardado, si no de internet. */
export function loadTile(tile) {
  const url = tile.url || tileUrl(tile.z, tile.x, tile.y);
  const hit = mem.get(url);
  if (hit) {
    putMem(url, hit);
    return Promise.resolve(hit);
  }
  if (loading.has(url)) return loading.get(url);
  const p = (async () => {
    try {
      const res = await matchCached(url);
      if (res) {
        const img = await imageFromBlob(await res.blob());
        putMem(url, img);
        return img;
      }
      if (navigator.onLine === false) return null;
      const r = await fetch(url, { mode: 'cors', credentials: 'omit' });
      if (!r || !r.ok) return null;
      const blob = await r.blob();
      if (!blob || blob.size < 80) return null;
      const img = await imageFromBlob(blob);
      putMem(url, img);
      // Guardar para volver a ver la zona sin internet (si hay espacio).
      if (cacheApiOk()) {
        try {
          const c = await caches.open(CACHE_AUTO);
          await c.put(url, new Response(blob, { headers: { 'Content-Type': 'image/png' } }));
          trimAutoCache();
        } catch {
          /* sin espacio: se sigue mostrando igual */
        }
      }
      return img;
    } catch {
      return null;
    } finally {
      loading.delete(url);
    }
  })();
  loading.set(url, p);
  return p;
}

/** Descarga una pieza de mapa desde internet (para el mapa sin conexión). */
export async function downloadTileBlob(url) {
  const r = await fetch(url, { mode: 'cors', credentials: 'omit' });
  if (!r || !r.ok) throw new Error(`mapa: respuesta ${r ? r.status : '?'}`);
  const blob = await r.blob();
  if (!blob || blob.size < 80) throw new Error('mapa: pieza vacía');
  return blob;
}

/** Guarda una pieza en la caché del mapa sin conexión. */
export async function savePackTile(url, blob) {
  if (!cacheApiOk()) throw new Error('Este navegador no deja guardar mapas');
  const c = await caches.open(CACHE_PACK);
  await c.put(url, new Response(blob, { headers: { 'Content-Type': 'image/png' } }));
  // Si estaba en la caché normal, se quita para no repetirla.
  try {
    const auto = await caches.open(CACHE_AUTO);
    await auto.delete(url);
  } catch {
    /* nada */
  }
  putMem(url, await imageFromBlob(blob));
}

/** Borra piezas guardadas (al borrar o actualizar un mapa descargado). */
export async function deletePackTiles(urls) {
  if (!cacheApiOk() || !urls || !urls.length) return;
  const c = await caches.open(CACHE_PACK);
  const auto = await caches.open(CACHE_AUTO);
  for (const url of urls) {
    try {
      await c.delete(url);
      await auto.delete(url);
    } catch {
      /* nada */
    }
    dropMem(url);
  }
}

// ---------------------------------------------------------------------------
// Lista de mapas descargados (en este celular)
// ---------------------------------------------------------------------------

const PACKS_KEY = 'tramo.packs.v1';

export const packStore = {
  all() {
    try {
      const v = JSON.parse(localStorage.getItem(PACKS_KEY) || '{}');
      return v && typeof v === 'object' ? v : {};
    } catch {
      return {};
    }
  },
  get(stageId) {
    const a = this.all();
    return a[stageId] || null;
  },
  set(stageId, info) {
    const a = this.all();
    a[stageId] = info;
    try {
      localStorage.setItem(PACKS_KEY, JSON.stringify(a));
    } catch {
      /* sin espacio para la lista */
    }
  },
  remove(stageId) {
    const a = this.all();
    delete a[stageId];
    try {
      localStorage.setItem(PACKS_KEY, JSON.stringify(a));
    } catch {
      /* nada */
    }
  },
  /** URLs de piezas que usan los demás tramos (para no borrarlas por error). */
  urlsInUse(exceptStageId) {
    const out = new Set();
    const a = this.all();
    for (const id of Object.keys(a)) {
      if (id === exceptStageId) continue;
      for (const u of a[id].urls || []) out.add(u);
    }
    return out;
  },
};

// ---------------------------------------------------------------------------
// Widget de mapa sobre <canvas>
// ---------------------------------------------------------------------------

function normPts(points) {
  const out = [];
  for (const p of points || []) {
    const lat = Array.isArray(p) ? p[0] : p && p.lat;
    const lon = Array.isArray(p) ? p[1] : p && p.lon;
    if (Number.isFinite(lat) && Number.isFinite(lon)) out.push({ lat, lon });
  }
  return out;
}

const ZOOM_MIN = MAP_TILE.minZoom;
const ZOOM_MAX = MAP_TILE.maxZoom + 0.5;

export class TramoMap {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.opts = opts;
    this.interactive = opts.interactive === true;
    this.vertices = !!opts.vertices;
    this.mode = 'points';
    this.route = [];
    this.track = [];
    this.car = null;
    this.selected = -1;
    this.center = { lat: 4.65, lon: -74.08 };
    this.zoom = 15;
    this.w = 0;
    this.h = 0;
    this.dpr = 1;
    this.finger = null;
    this._fingerId = null;
    this.drag = null;
    this.pointers = new Map();
    this.pinch = null;
    this._raf = 0;
    this._pendingFit = null;
    this._tileKeys = new Map();
    this._trackFitted = false;
    this._handlers = [];
    if (this.interactive) {
      this.canvas.classList.add('map-touch');
      this._bind();
    }
    this.resize();
  }

  // --- Vista ---------------------------------------------------------------

  _view() {
    const z = clamp(this.zoom, ZOOM_MIN, ZOOM_MAX);
    const tz = clamp(Math.floor(z + 1e-6), ZOOM_MIN, MAP_TILE.maxZoom);
    const scale = 2 ** (z - tz);
    const cx = lonToTileX(this.center.lon, tz) * 256;
    const cy = latToTileY(this.center.lat, tz) * 256;
    return { z, tz, scale, cx, cy };
  }

  toScreen(lat, lon) {
    const v = this._view();
    const wx = lonToTileX(lon, v.tz) * 256;
    const wy = latToTileY(lat, v.tz) * 256;
    return [(wx - v.cx) * v.scale + this.w / 2, (wy - v.cy) * v.scale + this.h / 2];
  }

  toLatLon(sx, sy) {
    const v = this._view();
    const wx = (sx - this.w / 2) / v.scale + v.cx;
    const wy = (sy - this.h / 2) / v.scale + v.cy;
    return { lat: tileYToLat(wy / 256, v.tz), lon: tileXToLon(wx / 256, v.tz) };
  }

  _centerOnScreen(ll, sx, sy) {
    const v = this._view();
    const wx = lonToTileX(ll.lon, v.tz) * 256;
    const wy = latToTileY(ll.lat, v.tz) * 256;
    const cx = wx - (sx - this.w / 2) / v.scale;
    const cy = wy - (sy - this.h / 2) / v.scale;
    this.center = { lat: tileYToLat(cy / 256, v.tz), lon: tileXToLon(cx / 256, v.tz) };
  }

  _panBy(dx, dy) {
    const v = this._view();
    const cx = v.cx - dx / v.scale;
    const cy = v.cy - dy / v.scale;
    this.center = { lat: tileYToLat(cy / 256, v.tz), lon: tileXToLon(cx / 256, v.tz) };
  }

  resize() {
    const c = this.canvas;
    if (!c) return false;
    const w = c.clientWidth;
    const h = c.clientHeight;
    if (!w || !h) return false;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    const cw = Math.round(w * dpr);
    const ch = Math.round(h * dpr);
    if (c.width !== cw || c.height !== ch) {
      c.width = cw;
      c.height = ch;
    }
    this.requestDraw();
    return true;
  }

  // --- Datos que muestra ----------------------------------------------------

  /** Centra y acerca el mapa para que se vea toda la ruta. */
  fit(points, opts = {}) {
    const pts = normPts(points);
    if (!pts.length) return false;
    const pad = opts.pad ?? this.opts.fitPad ?? 34;
    const maxZoom = opts.maxZoom ?? this.opts.fitMaxZoom ?? 16.4;
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLon = Infinity;
    let maxLon = -Infinity;
    for (const p of pts) {
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
      if (p.lon < minLon) minLon = p.lon;
      if (p.lon > maxLon) maxLon = p.lon;
    }
    this.center = { lat: (minLat + maxLat) / 2, lon: (minLon + maxLon) / 2 };
    const w = this.w || this.canvas.clientWidth;
    const h = this.h || this.canvas.clientHeight;
    if (!w || !h) {
      this._pendingFit = { points: pts, opts: { pad, maxZoom } };
      return false;
    }
    this._pendingFit = null;
    const availW = Math.max(40, w - pad * 2);
    const availH = Math.max(40, h - pad * 2);
    const top = 2 ** MAP_TILE.maxZoom;
    const dxW = Math.max(1e-6, (lonToTileX(maxLon, 0) - lonToTileX(minLon, 0)) * 256 * top);
    const dyW = Math.max(1e-6, (latToTileY(minLat, 0) - latToTileY(maxLat, 0)) * 256 * top);
    const zFit = MAP_TILE.maxZoom + Math.min(Math.log2(availW / dxW), Math.log2(availH / dyW));
    this.zoom = clamp(Math.min(zFit, maxZoom), ZOOM_MIN, ZOOM_MAX);
    this._trackFitted = true;
    this.requestDraw();
    return true;
  }

  /** Ruta que se dibuja (en pantalla de tramo, editor y copiloto). */
  setRoute(points, { fit = false } = {}) {
    this.route = normPts(points);
    if (fit) this.fit(this.route);
    this.requestDraw();
  }

  /** Trazo que se va grabando (se reencuadra solo mientras crece). */
  setTrack(points) {
    this.track = normPts(points);
    if (this.track.length < 2) {
      this._trackFitted = false;
    } else if (!this._trackFitted) {
      this.fit(this.track, { pad: this.opts.fitPad ?? 30, maxZoom: this.opts.fitMaxZoom ?? 16.4 });
    } else if (this._trackOutOfView()) {
      this.fit(this.track, { pad: this.opts.fitPad ?? 30, maxZoom: this.opts.fitMaxZoom ?? 16.4 });
    }
    this.requestDraw();
  }

  _trackOutOfView() {
    const m = 0.12;
    const ends = [this.track[0], this.track[this.track.length - 1]];
    for (const p of ends) {
      const [x, y] = this.toScreen(p.lat, p.lon);
      if (x < this.w * m || x > this.w * (1 - m) || y < this.h * m || y > this.h * (1 - m)) return true;
    }
    return false;
  }

  setCar(lat, lon) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      this.car = null;
    } else {
      this.car = { lat, lon };
    }
    this.requestDraw();
  }

  setMode(mode) {
    this.mode = mode === 'finger' ? 'finger' : 'points';
    this.finger = null;
    this._fingerId = null;
    this.drag = null;
  }

  setSelected(i) {
    this.selected = Number.isInteger(i) ? i : -1;
    this.requestDraw();
  }

  // --- Teselas --------------------------------------------------------------

  _tileAt(z, x, y) {
    const k = `${z}/${x}/${y}`;
    if (this._tileKeys.size > 700) this._tileKeys.clear();
    const e = this._tileKeys.get(k);
    if (e) {
      if (e.state === 'ok') return e.img;
      if (e.state === 'loading') return null;
      if (Date.now() - e.at < 12000) return null;
    }
    this._tileKeys.set(k, { state: 'loading', img: null });
    loadTile({ z, x, y }).then((img) => {
      if (!img) {
        this._tileKeys.set(k, { state: 'fail', at: Date.now() });
        return;
      }
      this._tileKeys.set(k, { state: 'ok', img });
      this.requestDraw();
    });
    return null;
  }

  // --- Dibujo ---------------------------------------------------------------

  requestDraw() {
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => {
      this._raf = 0;
      this.draw();
    });
  }

  draw() {
    const ctx = this.ctx;
    const w = this.w;
    const h = this.h;
    if (!ctx || !w || !h) return;
    if (this._pendingFit) {
      const pf = this._pendingFit;
      this._pendingFit = null;
      this.fit(pf.points, pf.opts);
    }
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#101820';
    ctx.fillRect(0, 0, w, h);

    // Mapa (teselas).
    const v = this._view();
    const n = 2 ** v.tz;
    const halfW = w / (2 * v.scale);
    const halfH = h / (2 * v.scale);
    const tx0 = clamp(Math.floor((v.cx - halfW) / 256), 0, n - 1);
    const tx1 = clamp(Math.floor((v.cx + halfW) / 256), 0, n - 1);
    const ty0 = clamp(Math.floor((v.cy - halfH) / 256), 0, n - 1);
    const ty1 = clamp(Math.floor((v.cy + halfH) / 256), 0, n - 1);
    const size = Math.ceil(256 * v.scale) + 1;
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const sx = Math.round((tx * 256 - v.cx) * v.scale + w / 2);
        const sy = Math.round((ty * 256 - v.cy) * v.scale + h / 2);
        const img = this._tileAt(v.tz, tx, ty);
        if (img) {
          ctx.drawImage(img, sx, sy, size, size);
        } else {
          ctx.fillStyle = '#16222e';
          ctx.fillRect(sx + 1, sy + 1, size - 2, size - 2);
        }
      }
    }

    // Trazo de la grabación en curso.
    if (this.track.length > 1) this._poly(this.track, '#ffc83d', 4);

    // Ruta.
    if (this.route.length > 1) {
      this._poly(this.route, this.opts.routeColor || '#ffc83d', this.opts.routeWidth || (this.opts.thin ? 3.5 : 4));
    }

    // Puntos editables.
    if (this.vertices && this.route.length) {
      for (let i = 0; i < this.route.length; i++) {
        const [x, y] = this.toScreen(this.route[i].lat, this.route[i].lon);
        const sel = i === this.selected;
        ctx.beginPath();
        ctx.arc(x, y, sel ? 9 : 5.5, 0, Math.PI * 2);
        ctx.fillStyle = sel ? '#ffffff' : '#ffc83d';
        ctx.fill();
        ctx.lineWidth = sel ? 3 : 2;
        ctx.strokeStyle = sel ? '#ffc83d' : '#0b0f14';
        ctx.stroke();
      }
    } else if (this.route.length) {
      const [sx, sy] = this.toScreen(this.route[0].lat, this.route[0].lon);
      ctx.beginPath();
      ctx.arc(sx, sy, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = '#35d07f';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#0b0f14';
      ctx.stroke();
      if (this.route.length > 1) {
        const [ex, ey] = this.toScreen(this.route[this.route.length - 1].lat, this.route[this.route.length - 1].lon);
        ctx.beginPath();
        ctx.arc(ex, ey, 5.5, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#0b0f14';
        ctx.stroke();
      }
    }

    // Trazo con el dedo mientras se dibuja.
    if (this.finger && this.finger.length > 1) {
      ctx.beginPath();
      ctx.moveTo(this.finger[0].x, this.finger[0].y);
      for (let i = 1; i < this.finger.length; i++) ctx.lineTo(this.finger[i].x, this.finger[i].y);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(5,8,12,0.75)';
      ctx.lineWidth = 8;
      ctx.stroke();
      ctx.strokeStyle = '#5fe3ff';
      ctx.lineWidth = 4;
      ctx.stroke();
    }

    // Carro (posición actual).
    if (this.car) {
      const [x, y] = this.toScreen(this.car.lat, this.car.lon);
      ctx.beginPath();
      ctx.arc(x, y, 8.5, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#ffc83d';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, 2.4, 0, Math.PI * 2);
      ctx.fillStyle = '#0b0f14';
      ctx.fill();
    }
  }

  _poly(points, color, width) {
    const ctx = this.ctx;
    const path = () => {
      ctx.beginPath();
      let first = true;
      for (const p of points) {
        const [x, y] = this.toScreen(p.lat, p.lon);
        if (first) {
          ctx.moveTo(x, y);
          first = false;
        } else {
          ctx.lineTo(x, y);
        }
      }
    };
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    path();
    ctx.strokeStyle = 'rgba(5,8,12,0.7)';
    ctx.lineWidth = width + 5;
    ctx.stroke();
    path();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  // --- Toques y gestos (solo si interactive: editor de ruta) ----------------

  _on(target, type, fn, opts) {
    target.addEventListener(type, fn, opts);
    this._handlers.push([target, type, fn, opts]);
  }

  destroy() {
    for (const [t, type, fn, opts] of this._handlers) t.removeEventListener(type, fn, opts);
    this._handlers = [];
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = 0;
  }

  _local(e) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  hitPoint(x, y) {
    let best = -1;
    let bestD = 24;
    for (let i = 0; i < this.route.length; i++) {
      const [px, py] = this.toScreen(this.route[i].lat, this.route[i].lon);
      const d = Math.hypot(px - x, py - y);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  _pinchState() {
    const ids = [...this.pointers.keys()].slice(0, 2);
    const a = this.pointers.get(ids[0]);
    const b = this.pointers.get(ids[1]);
    return {
      dist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
      mx: (a.x + b.x) / 2,
      my: (a.y + b.y) / 2,
    };
  }

  _bind() {
    const c = this.canvas;
    this._on(c, 'pointerdown', (e) => this._down(e));
    this._on(c, 'pointermove', (e) => this._move(e));
    this._on(c, 'pointerup', (e) => this._up(e, false));
    this._on(c, 'pointercancel', (e) => this._up(e, true));
    this._on(c, 'wheel', (e) => this._wheel(e), { passive: false });
    this._on(c, 'contextmenu', (e) => e.preventDefault());
  }

  _down(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      /* nada */
    }
    const pt = this._local(e);
    this.pointers.set(e.pointerId, { x: pt.x, y: pt.y, sx: pt.x, sy: pt.y, moved: 0, t: Date.now() });
    if (this.pointers.size === 1) {
      if (this.mode === 'finger') {
        this.finger = [{ x: pt.x, y: pt.y }];
        this._fingerId = e.pointerId;
        this.requestDraw();
      } else {
        const hit = this.hitPoint(pt.x, pt.y);
        if (hit >= 0) this.drag = { index: hit, id: e.pointerId, moved: 0, armed: false };
      }
    } else if (this.pointers.size === 2) {
      // Dos dedos: pinza para acercar/alejar y mover. Se cancela el trazo o arrastre.
      this.drag = null;
      this.finger = null;
      this._fingerId = null;
      this.pinch = this._pinchState();
      this.requestDraw();
    }
  }

  _move(e) {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    const pt = this._local(e);
    const dx = pt.x - p.x;
    const dy = pt.y - p.y;
    const step = Math.hypot(dx, dy);
    if (this.pointers.size >= 2) {
      const before = this.pinch || this._pinchState();
      p.x = pt.x;
      p.y = pt.y;
      p.moved += step;
      const after = this._pinchState();
      const anchor = this.toLatLon(before.mx, before.my);
      this.zoom = clamp(this.zoom + Math.log2(after.dist / before.dist), ZOOM_MIN, ZOOM_MAX);
      this._centerOnScreen(anchor, after.mx, after.my);
      this.pinch = after;
      this.requestDraw();
      return;
    }
    p.x = pt.x;
    p.y = pt.y;
    p.moved += step;
    if (this._fingerId === e.pointerId && this.finger) {
      const last = this.finger[this.finger.length - 1];
      if (Math.hypot(pt.x - last.x, pt.y - last.y) >= 2.5 && this.finger.length < 6000) {
        this.finger.push({ x: pt.x, y: pt.y });
        this.requestDraw();
      }
      return;
    }
    if (this.drag && this.drag.id === e.pointerId) {
      this.drag.moved += step;
      if (!this.drag.armed && this.drag.moved > 4) this.drag.armed = true;
      if (this.drag.armed) {
        const ll = this.toLatLon(pt.x, pt.y);
        this._dragLL = { lat: ll.lat, lon: ll.lon };
        if (this.opts.onMarkerGrab && this.drag.moved - step <= 4) this.opts.onMarkerGrab(this.drag.index);
        if (this.opts.onMarkerDrag) this.opts.onMarkerDrag(this.drag.index, { lat: ll.lat, lon: ll.lon });
        else if (this.route[this.drag.index]) {
          this.route[this.drag.index] = { lat: ll.lat, lon: ll.lon };
        }
        this.requestDraw();
      }
      return;
    }
    if (p.moved > 0) {
      this._panBy(dx, dy);
    }
  }

  _up(e, cancelled) {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    const pt = this._local(e);
    const total = Math.hypot(pt.x - p.sx, pt.y - p.sy);
    this.pointers.delete(e.pointerId);
    try {
      this.canvas.releasePointerCapture(e.pointerId);
    } catch {
      /* nada */
    }
    if (this.pointers.size < 2) this.pinch = null;

    if (this._fingerId === e.pointerId) {
      const stroke = this.finger || [];
      this.finger = null;
      this._fingerId = null;
      if (!cancelled && this.pointers.size === 0 && stroke.length >= 2) this._finishStroke(stroke);
      this.requestDraw();
      return;
    }
    if (this.drag && this.drag.id === e.pointerId) {
      const d = this.drag;
      this.drag = null;
      if (!cancelled) {
        if (d.armed && this.opts.onMarkerDrop) {
          const ll = this.toLatLon(pt.x, pt.y);
          this.opts.onMarkerDrop(d.index, { lat: ll.lat, lon: ll.lon });
        } else if (!d.armed && this.opts.onTap) {
          this.opts.onTap(this.toLatLon(pt.x, pt.y), d.index);
        }
      }
      this.requestDraw();
      return;
    }
    if (!cancelled && total < 8 && this.pointers.size === 0 && this.mode === 'points') {
      const ll = this.toLatLon(pt.x, pt.y);
      const hit = this.hitPoint(pt.x, pt.y);
      if (this.opts.onTap) this.opts.onTap(ll, hit);
    }
  }

  _finishStroke(stroke) {
    const ll = stroke.map((p) => this.toLatLon(p.x, p.y));
    const mpp = metersPerPixel(this.center.lat, this.zoom);
    const minM = Math.max(1.5, mpp * 2);
    const tolM = clamp(mpp * 3, 3, 10);
    let pts = dropClosePoints(ll, minM);
    pts = simplifyDrawn(pts, tolM);
    if (pts.length >= 2 && this.opts.onDraw) {
      this.opts.onDraw(pts.map((p) => ({ lat: +p.lat.toFixed(6), lon: +p.lon.toFixed(6) })));
    }
    this.requestDraw();
  }

  _wheel(e) {
    e.preventDefault();
    const pt = this._local(e);
    const anchor = this.toLatLon(pt.x, pt.y);
    const dz = e.deltaY > 0 ? -0.35 : 0.35;
    this.zoom = clamp(this.zoom + dz, ZOOM_MIN, ZOOM_MAX);
    this._centerOnScreen(anchor, pt.x, pt.y);
    this.requestDraw();
  }
}
