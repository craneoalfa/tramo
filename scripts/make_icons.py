#!/usr/bin/env python3
"""Genera los íconos PNG de Tramo sin dependencias externas.

Dibuja la marca (placa naranja con giro a la derecha y una marca de ruta) con supermuestreo
para suavizar los bordes. Uso: python3 scripts/make_icons.py
"""
import math
import os
import struct
import zlib

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'icons')
AMBER = (255, 106, 31)
DARK = (16, 17, 19)


def write_png(path, w, h, rgba):
    raw = bytearray()
    stride = w * 4
    for y in range(h):
        raw.append(0)
        raw += rgba[y * stride:(y + 1) * stride]

    def chunk(tag, data):
        body = tag + data
        return struct.pack('>I', len(data)) + body + struct.pack('>I', zlib.crc32(body) & 0xffffffff)

    ihdr = struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)
    png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', ihdr) + chunk(b'IDAT', zlib.compress(bytes(raw), 9)) + chunk(b'IEND', b'')
    with open(path, 'wb') as f:
        f.write(png)


def in_capsule(px, py, ax, ay, bx, by, r):
    dx, dy = bx - ax, by - ay
    l2 = dx * dx + dy * dy
    t = 0.0 if l2 == 0 else max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / l2))
    cx, cy = ax + t * dx, ay + t * dy
    return (px - cx) ** 2 + (py - cy) ** 2 <= r * r


def in_arc(px, py, cx, cy, radius, half_w, a0, a1):
    dx, dy = px - cx, py - cy
    d = math.hypot(dx, dy)
    if abs(d - radius) > half_w:
        return False
    ang = math.degrees(math.atan2(dy, dx)) % 360
    return a0 <= ang <= a1


def in_tri(px, py, pts):
    (x1, y1), (x2, y2), (x3, y3) = pts
    d1 = (px - x2) * (y1 - y2) - (x1 - x2) * (py - y2)
    d2 = (px - x3) * (y2 - y3) - (x2 - x3) * (py - y3)
    d3 = (px - x1) * (y3 - y1) - (x3 - x1) * (py - y1)
    neg = d1 < 0 or d2 < 0 or d3 < 0
    pos = d1 > 0 or d2 > 0 or d3 > 0
    return not (neg and pos)


def in_rounded_rect(px, py, half, radius):
    qx = abs(px - 32) - (half - radius)
    qy = abs(py - 32) - (half - radius)
    ox = qx if qx > 0 else 0.0
    oy = qy if qy > 0 else 0.0
    return ox * ox + oy * oy <= radius * radius


def render(size, maskable=False, rounded=True, ss=2):
    # El dibujo vive en un lienzo de 64x64. En maskable se encoge al 72 %.
    gs = 0.72 if maskable else 1.0

    def to_design(u, v):
        return 32 + (u - 32) / gs, 32 + (v - 31) / gs

    out = bytearray(size * size * 4)
    step = 64.0 / size
    sub = 1.0 / ss
    radius = 8.0
    for y in range(size):
        for x in range(size):
            bg = 0
            fg = 0
            for sy in range(ss):
                v = (y + (sy + 0.5) * sub) * step
                for sx in range(ss):
                    u = (x + (sx + 0.5) * sub) * step
                    if rounded and not maskable:
                        if not in_rounded_rect(u, v, 32.0, radius):
                            continue
                    bg += 1
                    du, dv = to_design(u, v)
                    hit = (
                        # poste vertical
                        in_capsule(du, dv, 25, 55, 25, 36, 3.75)
                        # curva de 90 grados (centro 36,43  radio 11)
                        or in_arc(du, dv, 36, 43, 11, 3.75, 180, 270)
                        # tramo horizontal
                        or in_capsule(du, dv, 36, 32, 42, 32, 3.75)
                        # punta de flecha
                        or in_tri(du, dv, ((38, 20.5), (54, 32.4), (38, 44.3)))
                        # marca corta de ruta (abajo a la izquierda)
                        or in_capsule(du, dv, 11, 55, 19, 55, 2.0)
                    )
                    if hit:
                        fg += 1
            n = ss * ss
            a = bg / n
            g = fg / n
            idx = (y * size + x) * 4
            if a <= 0:
                out[idx:idx + 4] = b'\x00\x00\x00\x00'
            else:
                # color = ámbar de fondo mezclado con el trazo oscuro
                cov = g / a
                r = round(AMBER[0] + (DARK[0] - AMBER[0]) * cov)
                gg = round(AMBER[1] + (DARK[1] - AMBER[1]) * cov)
                b = round(AMBER[2] + (DARK[2] - AMBER[2]) * cov)
                out[idx:idx + 4] = bytes((r, gg, b, round(a * 255)))
    return out


def main():
    os.makedirs(ROOT, exist_ok=True)
    jobs = [
        ('icon-512.png', 512, False, True, 2),
        ('icon-192.png', 192, False, True, 4),
        ('apple-touch-icon.png', 180, False, False, 4),
        ('icon-maskable-512.png', 512, True, False, 2),
    ]
    for name, size, maskable, rounded, ss in jobs:
        data = render(size, maskable=maskable, rounded=rounded, ss=ss)
        write_png(os.path.join(ROOT, name), size, size, data)
        print('ok', name)


if __name__ == '__main__':
    main()
