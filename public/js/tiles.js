// Mapas: cuentas de teselas (piezas de mapa), plan de descarga sin conexión y
// simplificación de trazos hechos con el dedo. Módulo puro (se prueba con Node).

import { haversine, makeProjection, clamp } from './geo.js';

const RAD = Math.PI / 180;

// Proveedor de mapas: OpenTopoMap (mapa topográfico libre con relieve y calles).
// - Es gratuito y no pide clave.
// - Su página pide no hacer descargas masivas: por eso Tramo descarga de a una
//   pieza y solo la zona pequeña del tramo (ver PACK.maxTiles).
// - El mapa se muestra con la atribución que exige su licencia (CC-BY-SA).
export const MAP_TILE = {
  host: 'tile.opentopomap.org',
  minZoom: 13, // Tramo no pide niveles más lejanos que este
  maxZoom: 17, // último nivel que dibuja OpenTopoMap
  attribution: '© OpenStreetMap · SRTM · OpenTopoMap (CC-BY-SA)',
};

export function tileUrl(z, x, y) {
  return `https://${MAP_TILE.host}/${z}/${x}/${y}.png`;
}

export function tileKey(z, x, y) {
  return `${z}/${x}/${y}`;
}

// Límites de la descarga sin conexión (zona pequeña alrededor del tramo).
export const PACK = {
  zooms: [14, 15, 16, 17], // niveles de acercamiento que se descargan
  padM: 250, // metros alrededor de la ruta
  maxTiles: 130, // máximo de piezas por descarga (para cuidar el servidor)
  avgBytes: 26000, // tamaño típico de una pieza (para estimar antes de descargar)
};

export function lonToTileX(lon, z) {
  return ((lon + 180) / 360) * 2 ** z;
}

export function latToTileY(lat, z) {
  const s = Math.sin(clamp(lat, -85.0511, 85.0511) * RAD);
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** z;
}

export function tileXToLon(x, z) {
  return (x / 2 ** z) * 360 - 180;
}

export function tileYToLat(y, z) {
  const n = Math.PI - (2 * Math.PI * y) / 2 ** z;
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}

/** Metros por píxel del mapa en una latitud y un nivel de acercamiento. */
export function metersPerPixel(lat, z) {
  return (156543.03392 * Math.cos(lat * RAD)) / 2 ** z;
}

function latLonOf(p) {
  if (Array.isArray(p)) return [p[0], p[1]];
  return p ? [p.lat, p.lon] : [NaN, NaN];
}

export function bboxOf(points) {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  let n = 0;
  for (const p of points || []) {
    const [lat, lon] = latLonOf(p);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    n++;
  }
  return n ? { minLat, maxLat, minLon, maxLon } : null;
}

export function padBBox(bbox, padM) {
  const latM = 110540;
  const lonM = 111320 * Math.cos(((bbox.minLat + bbox.maxLat) / 2) * RAD);
  const dLat = padM / latM;
  const dLon = padM / Math.max(1000, lonM);
  return {
    minLat: Math.max(-85, bbox.minLat - dLat),
    maxLat: Math.min(85, bbox.maxLat + dLat),
    minLon: Math.max(-180, bbox.minLon - dLon),
    maxLon: Math.min(180, bbox.maxLon + dLon),
  };
}

/** Piezas (teselas) de un nivel que cubren un recuadro. */
export function tileRangeForBBox(bbox, z) {
  const n = 2 ** z;
  const x0 = clamp(Math.floor(lonToTileX(bbox.minLon, z)), 0, n - 1);
  const x1 = clamp(Math.floor(lonToTileX(bbox.maxLon, z)), 0, n - 1);
  // La y crece hacia el sur: el norte (maxLat) es la y menor.
  const y0 = clamp(Math.floor(latToTileY(bbox.maxLat, z)), 0, n - 1);
  const y1 = clamp(Math.floor(latToTileY(bbox.minLat, z)), 0, n - 1);
  return { x0, x1, y0, y1 };
}

function countTiles(bbox, zooms) {
  let c = 0;
  for (const z of zooms) {
    const r = tileRangeForBBox(bbox, z);
    c += (r.x1 - r.x0 + 1) * (r.y1 - r.y0 + 1);
  }
  return c;
}

/**
 * Plan de descarga del mapa de una ruta: la zona pequeña alrededor de la ruta
 * (con margen) en los niveles de acercamiento pedidos. Si la ruta es tan larga
 * que pasaría el límite de piezas, se quita el nivel más detallado; si aun así
 * no cabe, no se permite (para no descargar zonas grandes).
 */
export function planPack(points, opts = {}) {
  const zooms = opts.zooms || PACK.zooms;
  const padM = opts.padM ?? PACK.padM;
  const maxTiles = opts.maxTiles ?? PACK.maxTiles;
  const bb = bboxOf(points);
  if (!bb) return { ok: false, reason: 'empty' };
  const bbox = padBBox(bb, padM);
  const needAll = countTiles(bbox, zooms);
  for (let keep = zooms.length; keep >= 1; keep--) {
    const zs = zooms.slice(0, keep);
    const n = countTiles(bbox, zs);
    if (n > maxTiles) continue;
    const tiles = [];
    for (const z of zs) {
      const r = tileRangeForBBox(bbox, z);
      for (let x = r.x0; x <= r.x1; x++) {
        for (let y = r.y0; y <= r.y1; y++) tiles.push({ z, x, y, k: tileKey(z, x, y) });
      }
    }
    return {
      ok: true,
      zooms: zs,
      bbox,
      tiles,
      count: tiles.length,
      estBytes: tiles.length * PACK.avgBytes,
      reduced: keep < zooms.length,
      needAll,
      maxTiles,
    };
  }
  return { ok: false, reason: 'too-big', needAll, maxTiles, zooms };
}

/** Firma corta y estable del conjunto de piezas (para saber si la ruta cambió). */
export function packSignature(tiles) {
  const keys = (tiles || [])
    .map((t) => (typeof t === 'string' ? t : t.k || tileKey(t.z, t.x, t.y)))
    .sort();
  let h = 2166136261;
  for (const k of keys) {
    for (let i = 0; i < k.length; i++) {
      h ^= k.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
  }
  return `${keys.length}-${h.toString(36)}`;
}

/** Largo de la ruta uniendo los puntos en línea recta (metros). */
export function pathLengthM(points) {
  let d = 0;
  let prev = null;
  for (const p of points || []) {
    const [lat, lon] = latLonOf(p);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    if (prev) d += haversine(prev.lat, prev.lon, lat, lon);
    prev = { lat, lon };
  }
  return d;
}

/** Quita puntos consecutivos que estén a menos de `minM` metros. */
export function dropClosePoints(points, minM = 3) {
  const out = [];
  for (const p of points || []) {
    const [lat, lon] = latLonOf(p);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const last = out[out.length - 1];
    if (last && haversine(last.lat, last.lon, lat, lon) < minM) continue;
    out.push({ lat, lon });
  }
  return out;
}

/**
 * Simplifica un trazo (por ejemplo, el que se dibuja con el dedo) con el
 * algoritmo de Douglas–Peucker, midiendo en metros. Conserva la forma y deja
 * solo los puntos que hacen falta.
 */
export function simplifyDrawn(points, tolM = 8) {
  const pts = [];
  for (const p of points || []) {
    const [lat, lon] = latLonOf(p);
    if (Number.isFinite(lat) && Number.isFinite(lon)) pts.push({ lat, lon });
  }
  if (pts.length <= 2) return pts;
  const proj = makeProjection(pts[0].lat, pts[0].lon);
  const xy = pts.map((p) => proj.toXY(p.lat, p.lon));
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const ax = xy[a][0];
    const ay = xy[a][1];
    const dx = xy[b][0] - ax;
    const dy = xy[b][1] - ay;
    const len2 = dx * dx + dy * dy;
    let worst = -1;
    let wi = -1;
    for (let i = a + 1; i < b; i++) {
      const px = xy[i][0] - ax;
      const py = xy[i][1] - ay;
      let t = len2 > 0 ? (px * dx + py * dy) / len2 : 0;
      t = clamp(t, 0, 1);
      const qx = px - t * dx;
      const qy = py - t * dy;
      const d = Math.sqrt(qx * qx + qy * qy);
      if (d > worst) {
        worst = d;
        wi = i;
      }
    }
    if (wi > 0 && worst > tolM) {
      keep[wi] = 1;
      stack.push([a, wi], [wi, b]);
    }
  }
  const out = [];
  for (let i = 0; i < pts.length; i++) if (keep[i]) out.push(pts[i]);
  return out;
}
