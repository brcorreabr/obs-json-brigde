import math
import os
import sys
import time

import numpy as np

from common import (W, H, TAU, BT, YY, XX, hexc, lerp, gradient, layer, arr, over, dq, fog, box, glow, blob,
                    px, make_particles, path, wander, ridge, spike, tree, render, finish)

SCENES = {}
F = hexc

def scene(slug, T=480):
    def deco(fn):
        SCENES[slug] = (fn, T)
        return fn
    return deco

def C(h, a=255):
    c = hexc(h).astype(int)
    return (int(c[0]), int(c[1]), int(c[2]), a)

HOLE = (0, 0, 0, 0)

def slide(x0, t, T, k=1, m=40):
    span = W + 2 * m
    return (x0 + span * k * t / T) % span - m

def make_stars(rng, n, ymax, avoid=()):
    out = []
    while len(out) < n:
        x, y = rng.uniform(0, W), rng.uniform(0, ymax)
        if any((x - cx) ** 2 + (y - cy) ** 2 < r * r for cx, cy, r in avoid):
            continue
        out.append((x, y, rng.random(), int(rng.integers(1, 4)), rng.random()))
    return out

def draw_stars(img, stars, t, T, color):
    for x, y, ph, k, b in stars:
        a = (0.55 + 0.45 * math.sin(TAU * (k * t / T + ph))) * (0.35 + 0.65 * b)
        px(img, x, y, color, a)
        if b > 0.93:
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                px(img, x + dx, y + dy, color, a * 0.45)

def sphere(img, cx, cy, r, light, dark, levels=4):
    x0, x1, y0, y1 = box(cx, cy, r, r)
    dx = (XX[y0:y1, x0:x1] - cx) / r
    dy = (YY[y0:y1, x0:x1] - cy) / r
    d2 = dx * dx + dy * dy
    m = d2 <= 1
    z = np.sqrt(np.clip(1 - d2, 0, 1))
    lam = np.clip(0.3 + 0.5 * z - 0.4 * (dx + dy), 0, 1)
    q = np.clip(dq(lam, levels, BT[y0:y1, x0:x1]), 0, 1)
    col = lerp(F(dark), F(light), q[..., None])
    sub = img[y0:y1, x0:x1]
    sub[m] = col[m]

def heat(img, y0, y1, t, T, amp, k=2):
    for y in range(y0, y1):
        s = int(round(amp * math.sin(TAU * (k * t / T + y / 11.0))))
        if s:
            img[y] = np.roll(img[y], s, axis=0)

def reflect(img, wy, t, T, water, alpha=0.55):
    for y in range(wy, H):
        src = 2 * wy - y - 1
        if src < 0:
            break
        s = int(round(1.6 * math.sin(TAU * (2 * t / T + y / 4.0))))
        row = np.roll(img[src], s, axis=0)
        fade = alpha * (1 - (y - wy) / (H - wy)) ** 0.8
        img[y] = lerp(water[y], row, fade)

def clouds(img, cl, t, T):
    for x0, y, rx, ry, k, col, st in cl:
        x = slide(x0, t, T, k, m=rx * 2)
        blob(img, x, y, rx, ry, col, st)
        blob(img, x + rx * 0.55, y - ry * 0.45, rx * 0.6, ry * 0.85, col, st)

def ridge_top(d, base, hmin, hmax, step, fill, seed):
    r = np.random.default_rng(seed)
    pts, x = [(-8, 0)], -8
    while x <= W + 8:
        pts.append((x, base + r.uniform(hmin, hmax)))
        x += int(r.integers(max(1, step // 2), step + 1))
    pts.append((x, 0))
    d.polygon(pts, fill=fill)

def rect(img, x, y, w, h, c, a=1.0):
    x, y = int(round(x)), int(round(y))
    x0, x1, y0, y1 = max(0, x), min(W, x + w), max(0, y), min(H, y + h)
    if x0 < x1 and y0 < y1:
        sub = img[y0:y1, x0:x1]
        sub += (np.asarray(c, np.float32) - sub) * a

def ruin(d, x, base, w, h, fill, seed, win=None):
    r = np.random.default_rng(seed)
    n = max(2, w // 3)
    top = []
    for i in range(n + 1):
        drop = int(r.integers(0, max(2, h // 3))) if r.random() < 0.45 else 0
        top.append((x + w * i / n, base - h + drop))
    d.polygon([(x, base)] + top + [(x + w, base)], fill=fill)
    if win is not None and w >= 12:
        cols = [x + w * 0.3, x + w * 0.7] if w >= 24 else [x + w / 2]
        for wy in range(int(base - h + 12), int(base - 10), 16):
            for cx in cols:
                d.rectangle([cx - 2, wy + 2, cx + 2, wy + 8], fill=win)
                d.rectangle([cx - 1, wy + 1, cx + 1, wy + 1], fill=win)

def shard(d, x, base, w, h, lean, fill, hi):
    tip = (x + lean, base - h)
    d.polygon([(x - w / 2, base), tip, (x + w / 2, base)], fill=fill)
    d.line([(x - w / 2 + 1, base), (tip[0], tip[1] + 1)], fill=hi)
    return tip

def tomb(d, x, base, w, h, fill):
    d.rectangle([x - w / 2, base - h + w / 2, x + w / 2, base], fill=fill)
    d.ellipse([x - w / 2, base - h, x + w / 2, base - h + w], fill=fill)

def cross(d, x, base, h, fill):
    d.rectangle([x - 1, base - h, x + 1, base], fill=fill)
    d.rectangle([x - h * 0.3, base - h * 0.75, x + h * 0.3, base - h * 0.75 + 2], fill=fill)

def mushtree(d, x, base, h, cw, trunk, cap, spot, seed):
    r = np.random.default_rng(seed)
    bend = r.uniform(-6, 6)
    for i in range(int(h)):
        k = i / h
        xx = x + bend * math.sin(math.pi * k * 0.8)
        w = max(1, 3 - 2 * k) + (2 if i < 4 else 0)
        d.line([(xx - w, base - i), (xx + w, base - i)], fill=trunk)
    tx, ty = x + bend * math.sin(math.pi * 0.8), base - h
    d.chord([tx - cw / 2, ty - cw * 0.4, tx + cw / 2, ty + cw * 0.4], 180, 360, fill=cap)
    d.line([(tx - cw / 2, ty), (tx + cw / 2, ty)], fill=trunk)
    pts = []
    for _ in range(int(cw // 6)):
        a = r.uniform(math.pi * 1.15, math.pi * 1.85)
        rr = r.uniform(0.3, 0.8)
        sx, sy = tx + math.cos(a) * cw / 2 * rr, ty + math.sin(a) * cw * 0.4 * rr
        d.rectangle([sx, sy, sx + 1, sy + 1], fill=spot)
        pts.append((sx, sy))
    return pts

def tent(d, x, base, w, h, c1, c2, dark):
    ax, ay = x + w / 2, base - h
    ey = base - h * 0.45
    for i in range(6):
        d.polygon([(ax, ay), (x + w * i / 6, ey), (x + w * (i + 1) / 6, ey)], fill=c1 if i % 2 == 0 else c2)
    for i in range(6):
        d.rectangle([x + 3 + (w - 6) * i / 6, ey, x + 3 + (w - 6) * (i + 1) / 6, base], fill=c2 if i % 2 == 0 else c1)
    for i in range(6):
        cx = x + w * (i + 0.5) / 6
        d.pieslice([cx - w / 12, ey - 3, cx + w / 12, ey + 3], 0, 180, fill=c1 if i % 2 == 0 else c2)
    d.polygon([(ax - w * 0.12, base), (ax, base - h * 0.35), (ax + w * 0.12, base)], fill=dark)
    d.line([(ax, ay), (ax, ay - 7)], fill=dark)
    return (ax, ay - 7)

def pagoda(d, cx, base, body, roof):
    wins, y = [], base
    for i in range(3):
        bw, th = 22 - i * 5, 16 - i * 2
        d.rectangle([cx - bw, y - th, cx + bw, y], fill=body)
        wins += [(cx - bw * 0.5, y - th * 0.65), (cx + bw * 0.5, y - th * 0.65)]
        rw, ry = bw + 10, y - th
        d.polygon([(cx - rw, ry + 1), (cx - rw - 3, ry - 3), (cx - bw * 0.6, ry - 6), (cx + bw * 0.6, ry - 6),
                   (cx + rw + 3, ry - 3), (cx + rw, ry + 1)], fill=roof)
        y = ry - 5
    d.line([(cx, y), (cx, y - 14)], fill=roof)
    for j in range(3):
        d.line([(cx - 2, y - 4 - j * 3), (cx + 2, y - 4 - j * 3)], fill=roof)
    return wins

def torii(d, cx, base, h, red, dark):
    d.rectangle([cx - 16, base - h, cx - 13, base], fill=red)
    d.rectangle([cx + 13, base - h, cx + 16, base], fill=red)
    d.rectangle([cx - 20, base - h + 8, cx + 20, base - h + 10], fill=red)
    d.polygon([(cx - 26, base - h - 2), (cx - 24, base - h - 5), (cx + 24, base - h - 5), (cx + 26, base - h - 2),
               (cx + 22, base - h + 1), (cx - 22, base - h + 1)], fill=red)
    d.line([(cx - 24, base - h - 5), (cx + 24, base - h - 5)], fill=dark)
    d.rectangle([cx - 1, base - h + 1, cx + 1, base - h + 8], fill=red)
    d.rectangle([cx - 17, base - 3, cx - 12, base], fill=dark)
    d.rectangle([cx + 12, base - 3, cx + 17, base], fill=dark)

def mountain(d, x, base, w, h, fill, snow, seed):
    r = np.random.default_rng(seed)
    pk = x + w / 2 + r.uniform(-w * 0.1, w * 0.1)
    top = base - h
    d.polygon([(x, base), (pk, top), (x + w, base)], fill=fill)
    k = 0.28
    ly, lx, rx = top + h * k, pk - (pk - x) * k, pk + (x + w - pk) * k
    pts, n = [(pk, top), (rx, ly)], 6
    for i in range(1, n):
        xx = rx - (rx - lx) * i / n
        pts.append((xx, ly - r.uniform(0, h * 0.1) if i % 2 else ly + r.uniform(0, h * 0.06)))
    pts.append((lx, ly))
    d.polygon(pts, fill=snow)

def cherry(d, x, base, h, trunk, pink, light, seed):
    r = np.random.default_rng(seed)
    tree(d, x, base, h, trunk, seed, width=3, depth=3, spread=0.6)
    for _ in range(14):
        bx, by, rr = x + r.uniform(-h * 0.45, h * 0.45), base - h * r.uniform(0.45, 0.95), r.uniform(4, 9)
        d.ellipse([bx - rr, by - rr * 0.7, bx + rr, by + rr * 0.7], fill=pink)
        d.ellipse([bx - rr * 0.5, by - rr * 0.6, bx + rr * 0.3, by - rr * 0.1], fill=light)

def lantern(d, x, base, stone, lit):
    d.rectangle([x - 4, base - 3, x + 4, base], fill=stone)
    d.rectangle([x - 1, base - 14, x + 1, base - 3], fill=stone)
    d.rectangle([x - 4, base - 20, x + 4, base - 14], fill=stone)
    d.rectangle([x - 2, base - 19, x + 2, base - 15], fill=lit)
    d.polygon([(x - 7, base - 20), (x, base - 25), (x + 7, base - 20)], fill=stone)
    return (x, base - 17)

def airship(d, x, y, s, dirn):
    rx, ry = 22 * s, 8 * s
    tail = x - dirn * rx
    d.polygon([(tail + dirn * 3, y), (x - dirn * (rx + 5 * s), y - ry * 0.9), (x - dirn * (rx + 5 * s), y + ry * 0.9)],
              fill=C('#5a3420'))
    d.ellipse([x - rx, y - ry, x + rx, y + ry], fill=C('#7a4a30'))
    d.ellipse([x - rx * 0.75, y - ry * 0.8, x + rx * 0.55, y - ry * 0.15], fill=C('#a06a40'))
    for k in (-0.5, 0, 0.5):
        d.line([(x + rx * k, y - ry + 1), (x + rx * k, y + ry - 1)], fill=C('#5a3420'))
    d.line([(x - rx * 0.25, y + ry), (x - rx * 0.25, y + ry + 2 * s)], fill=C('#3a2416'))
    d.line([(x + rx * 0.25, y + ry), (x + rx * 0.25, y + ry + 2 * s)], fill=C('#3a2416'))
    d.rectangle([x - rx * 0.32, y + ry + 2 * s, x + rx * 0.32, y + ry + 5 * s], fill=C('#3a2416'))

@scene('ruinas')
def ruinas(T):
    rng = np.random.default_rng(11)
    base = gradient([(0, '#1f1a33'), (70, '#4a2f4a'), (130, '#a0524a'), (168, '#e8925a')])
    glow(base, 290, 152, 90, (70, 35, 15), 0.9)
    sun, d = layer()
    d.ellipse([272, 134, 308, 170], fill=C('#ffc080'))
    d.ellipse([277, 139, 303, 165], fill=C('#ffe2b0'))
    base = over(base, arr(sun))
    far, d = layer()
    ridge(d, 186, 2, 10, 12, C('#5c4a66'), 1)
    for i, x in enumerate(range(10, 400, 46)):
        ruin(d, x + int(rng.integers(-8, 8)), 184, int(rng.integers(14, 26)), int(rng.integers(24, 60)),
             C('#5c4a66'), 100 + i)
    mid, d = layer()
    ridge(d, 202, 2, 8, 10, C('#38304a'), 2)
    for i, (x, w, h) in enumerate([(-6, 48, 96), (70, 30, 62), (150, 56, 88), (236, 26, 50), (330, 64, 104)]):
        ruin(d, x, 200, w, h, C('#38304a'), 200 + i, win=HOLE)
    fg, d = layer()
    ridge(d, 222, 2, 12, 9, C('#18141f'), 3)
    for x, h in [(18, 120), (46, 70), (358, 140), (386, 90)]:
        d.rectangle([x - 6, 224 - h, x + 6, 224], fill=C('#18141f'))
        d.rectangle([x - 9, 224 - h - 5, x + 9, 224 - h], fill=C('#18141f'))
        d.line([(x - 3, 224 - h), (x - 3, 224)], fill=C('#2a2232'))
        d.polygon([(x - 9, 224 - h - 5), (x - 4, 224 - h - 11), (x + 2, 224 - h - 6), (x + 9, 224 - h - 5)],
                  fill=C('#18141f'))
    FAR, MID, FG = arr(far), arr(mid), arr(fg)
    cl = [(40, 40, 40, 8, 1, (110, 60, 90), 0.5), (230, 62, 55, 9, 1, (150, 74, 84), 0.45),
          (340, 26, 34, 6, 1, (90, 50, 90), 0.5)]
    embers = make_particles(rng, 45, (205, 230), (40, 150), k=(1, 2), amp=(2, 7), drift=(-40, 10))
    ash = make_particles(rng, 30, (-10, 0), (230, 240), k=(1,), amp=(4, 12), drift=(20, 60))

    def frame(t):
        img = base.copy()
        clouds(img, cl, t, T)
        img = over(img, FAR)
        fog(img, t, T, 160, 200, 0.45, 140, (190, 110, 100), seed=1)
        img = over(img, MID)
        fog(img, t, T, 195, 224, 0.4, 90, (120, 70, 80), seed=3, k=-1)
        for p in embers:
            x, y, u = path(p, t, T)
            px(img, x, y, (255, 200, 100) if p['r'] > 0.5 else (255, 120, 50), math.sin(math.pi * u))
        img = over(img, FG)
        for p in ash:
            x, y, u = path(p, t, T)
            px(img, x, y, (150, 140, 150), 0.6 * math.sin(math.pi * u))
        return finish(img)
    return frame

def crag(d, x, base, w, h, fill, shade=None, hi=None, down=False, seed=0):
    """Espeto de rocha assimétrico, em degraus irregulares de 2-3 px; lado direito na cor de sombra."""
    r = np.random.default_rng(seed)
    h = int(h)
    lw, rw = w / 2 * r.uniform(0.6, 1.3), w / 2 * r.uniform(0.6, 1.3)
    pl, pr = r.uniform(0.6, 1.4), r.uniform(0.6, 1.4)
    lean = r.uniform(-0.3, 0.3) * w
    i, cx = 0, x
    while i < h:
        k = i / h
        L = max(0.0, lw * (1 - k) ** pl + r.uniform(-1, 1) * (1 - k))
        R = max(0.0, rw * (1 - k) ** pr + r.uniform(-1, 1) * (1 - k))
        cx = x + lean * k
        for _ in range(int(r.integers(2, 4))):
            if i >= h:
                break
            y = base + i if down else base - i
            xl, xr = round(cx - L), round(cx + R)
            d.line([(xl, y), (xr, y)], fill=fill)
            if shade and xr - xl >= 2:
                d.line([(round(cx + 1), y), (xr, y)], fill=shade)
            if hi:
                d.point((xl, y), fill=hi)
            i += 1
    return round(cx), (base + h if down else base - h)

def rock_shade(rgb, a, deep, mid_y=112, span=16, mx=0.75):
    """Hue shift das sombras: quanto mais para dentro da rocha, mais puxa para roxo/vinho (com dither)."""
    solid = a[..., 0] > 0.5
    run = np.zeros((H, W), np.float32)
    for y in range(1, H):                       # chão: distância a partir da borda de cima
        run[y] = np.where(solid[y], run[y - 1] + 1, 0)
    up = np.zeros((H, W), np.float32)
    for y in range(H - 2, -1, -1):              # teto: distância a partir da borda de baixo
        up[y] = np.where(solid[y], up[y + 1] + 1, 0)
    depth = np.where(YY > mid_y, run, up)
    k = dq(np.clip((depth - 2) / span, 0, 1) * mx, 4) * solid
    return rgb + (np.asarray(hexc(deep)) - rgb) * k[..., None]

def pillar(img, cx, w, color, seed):
    """Pilar escuro do teto ao chão, mais fino no meio, bordas com dither."""
    r = np.random.default_rng(seed)
    ph = r.uniform(0, TAU)
    y = np.arange(H, dtype=np.float32)
    c = cx + 3 * np.sin(y / 23 + ph) + 2 * np.sin(y / 9 + ph * 2)
    hw = w * (0.55 + 0.6 * (np.abs(y - 118) / 118) ** 1.6) + np.sin(y / 5 + ph) * 0.8
    al = np.clip((hw[:, None] - np.abs(XX - c[:, None])) / 3, 0, 1)
    m = (al > BT)[..., None]
    img[:] = np.where(m, np.asarray(hexc(color)), img)

@scene('cavernas')
def cavernas(T):
    rng = np.random.default_rng(22)
    ROCK, ROCK_SH, ROCK_HI = C('#2a1e16'), C('#24131c'), C('#4a3828')
    BACK, BACK_SH = C('#3c2c22'), C('#33212b')
    base = gradient([(0, '#120c09'), (110, '#2a1d15'), (224, '#1a120d')])
    # profundidade: pilares bem escuros, quase no tom do fundo
    for cx, w, col, sd in [(104, 11, '#1d1410', 91), (232, 7, '#211712', 92), (316, 13, '#1c130f', 93)]:
        pillar(base, cx, w, col, sd)
    back, d = layer()
    ridge(d, 196, 8, 40, 14, BACK, 31)
    ridge_top(d, 26, 0, 26, 14, BACK, 32)
    for i, x in enumerate(range(8, 400, 22)):
        crag(d, x + int(rng.integers(-5, 5)), 20, int(rng.integers(6, 12)), int(rng.integers(10, 34)),
             BACK, BACK_SH, down=True, seed=40 + i)
    brgb, ba = arr(back)
    brgb = rock_shade(brgb, ba, '#2c1a26', span=20, mx=0.55)
    base = over(base, (brgb, ba))
    mid, d = layer()
    ridge_top(d, 8, 0, 10, 10, ROCK, 33)
    tips = []
    for i, x in enumerate([24, 60, 98, 150, 182, 236, 270, 318, 352, 384]):
        tips.append(crag(d, x, 6, int(rng.integers(10, 18)), int(rng.integers(22, 64)), ROCK, ROCK_SH, ROCK_HI,
                         down=True, seed=60 + i))
    for i, x in enumerate([40, 120, 205, 300, 372]):
        crag(d, x, 212, int(rng.integers(12, 22)), int(rng.integers(20, 50)), ROCK, ROCK_SH, ROCK_HI, seed=80 + i)
    ridge(d, 214, 0, 6, 8, ROCK, 34)
    mrgb, ma = arr(mid)
    mrgb = rock_shade(mrgb, ma, '#1e0f19')
    solid = ma[..., 0] > 0.5
    groups = [(70, 210, 4), (262, 207, 5), (346, 212, 3)]
    # veios cristalinos azul-escuros no chão e no teto perto dos cristais
    veins, d = layer()
    for gi, (cx, by, _) in enumerate(groups):
        for vi in range(5):
            r = np.random.default_rng(300 + gi * 10 + vi)
            ceil = vi >= 3
            x, y = cx + r.uniform(-14, 14), (r.uniform(6, 16) if ceil else by + r.uniform(-4, 4))
            dx = r.choice([-1, 1])
            for _ in range(int(r.integers(10, 26))):
                c = C('#2c5a8e') if r.random() < 0.25 else C('#1b3658')
                d.point((round(x), round(y)), fill=c)
                x += dx
                if r.random() < 0.45:
                    y += r.choice([-1, 1])
                if r.random() < 0.12:
                    dx = -dx if r.random() < 0.3 else dx
    vrgb, va = arr(veins)
    va = va * solid[..., None]
    mrgb = over(mrgb, (vrgb, va))
    MID = (mrgb, ma)
    # halo azul difuso (dither esparso) nas faces de rocha perto de cada grupo
    halo = np.zeros((H, W), np.float32)
    for cx, by, _ in groups:
        dd = np.sqrt((XX - cx) ** 2 + ((YY - by + 10) * 1.3) ** 2)
        halo = np.maximum(halo, np.clip(1 - dd / 58, 0, 1) ** 1.6)
    halo *= solid
    cr, d = layer()
    cglow, sparks = [], []
    for cx, by, n in groups:
        cglow.append((cx, by - 12))
        for _ in range(n):
            x = cx + int(rng.integers(-12, 12))
            sparks.append(shard(d, x, by, int(rng.integers(5, 9)), int(rng.integers(12, 30)),
                                int(rng.integers(-6, 6)), C('#2f7ad0'), C('#7ac8ff')))
    fg, d = layer()
    d.polygon([(0, 0), (34, 0), (22, 40), (28, 90), (12, 150), (18, 224), (0, 224)], fill=C('#140e0b'))
    d.polygon([(400, 0), (360, 0), (372, 30), (366, 80), (384, 130), (378, 224), (400, 224)], fill=C('#140e0b'))
    ridge(d, 224, 0, 7, 6, C('#140e0b'), 35)
    CR, FG = arr(cr), arr(fg)
    solid_all = solid | (CR[1][..., 0] > 0.5)
    sparks = [(x, y, rng.random(), int(rng.integers(1, 4))) for x, y in sparks]
    # pontas de estalactite logo acima de cada grupo de cristais
    lit = [min(tips, key=lambda tp: abs(tp[0] - cx)) for cx, _, _ in groups]
    # só 2 estalactites pingam, a cada ~5,3 s (k=3 em 16 s), desencontradas

    def floor_at(x, y0):
        col = solid_all[:, int(x)]
        for y in range(int(y0) + 4, H):
            if col[y]:
                return y - 1
        return H - 4
    drips = [(tx, ty + 1, floor_at(tx, ty), off) for (tx, ty), off in zip([lit[0], lit[1]], [0.1, 0.6])]
    dust = make_particles(rng, 16, (30, 200), (30, 200), k=(1, 2), wob=(1, 2))
    spores = []
    for gi, (cx, by, _) in enumerate(groups):
        for j in range(6):
            spores.append(dict(x=cx + rng.uniform(-14, 14), y=by - 10, rise=rng.uniform(40, 80),
                               k=int(rng.choice([1, 2])), off=rng.random(), sw=rng.uniform(2, 6),
                               col=(150, 215, 255) if (gi + j) % 2 else (235, 248, 255)))
    BAT_UP = ['X.....X', '.XX.XX.', '...X...']
    BAT_DN = ['...X...', '.XXXXX.', 'X.....X']

    def eyes(img, x, y, col, u, a0, a1, blinks, gap=4):
        if not a0 <= u < a1:
            return
        f = min(1.0, (u - a0) / 0.02, (a1 - u) / 0.02)
        if any(abs(u - b) < 0.006 for b in blinks):
            return
        px(img, x, y, col, f)
        px(img, x + gap, y, col, f)

    def frame(t):
        u = t / T
        img = base.copy()
        # morcego: cruza o fundo uma vez por loop (atrás das rochas do meio)
        bu = (u - 0.70) / 0.16
        if 0 <= bu <= 1:
            bx = W + 12 - bu * (W + 24)
            by = 54 + 10 * math.sin(bu * TAU * 1.5) + (2 if (t // 3) % 2 else 0)
            spr = BAT_UP if (t // 3) % 2 else BAT_DN
            for ry, row in enumerate(spr):
                for rx, ch in enumerate(row):
                    if ch == 'X':
                        px(img, bx + rx - 3, by + ry - 1, (12, 8, 8))
        img = over(img, MID)
        pulse = [0.5 + 0.25 * math.sin(TAU * (u + i / 3)) for i in range(3)]
        hs = dq(halo * (0.32 + 0.12 * pulse[0]), 8, BT ** 0.7)
        img += hs[..., None] * np.array([18, 55, 120], np.float32)
        for i, (cx, cy) in enumerate(cglow):
            glow(img, cx, cy, 44, (20, 70, 140), pulse[i])
        for i, (tx, ty) in enumerate(lit):
            glow(img, tx, ty - 3, 9, (30, 80, 150), 0.35 + 0.2 * pulse[i])
            px(img, tx, ty, (110, 170, 230), 0.45 + 0.3 * pulse[i])
        img = over(img, CR)
        for x, y, ph, k in sparks:
            a = max(0.0, math.sin(TAU * (k * u + ph))) ** 8
            if a > 0.05:
                px(img, x, y, (230, 250, 255), a)
                px(img, x - 1, y, (160, 220, 255), a * 0.5)
                px(img, x + 1, y, (160, 220, 255), a * 0.5)
        for x, ty, fy, off in drips:
            v = (3 * u + off) % 1.0
            if v < 0.55:
                px(img, x, ty, (120, 190, 230), v / 0.55)
            elif v < 0.72:
                s = (v - 0.55) / 0.17
                y = ty + (fy - ty) * s * s
                px(img, x, y, (170, 225, 250))
                px(img, x, y - 1, (100, 160, 210), 0.5)
            elif v < 0.9:
                s = (v - 0.72) / 0.18
                for sgn, sp in ((-1, 1.0), (1, 1.0), (-1, 0.5), (1, 0.5)):
                    col = (235, 248, 255) if sp == 1.0 else (130, 200, 245)
                    px(img, x + sgn * (1 + s * 4 * sp), fy - math.sin(math.pi * s) * 4 * sp, col, 1 - s)
                if s < 0.4:
                    px(img, x - 1, fy, (120, 190, 240), 0.6)
                    px(img, x + 1, fy, (120, 190, 240), 0.6)
        for p in spores:
            v = (p['k'] * u + p['off']) % 1.0
            a = min(1.0, v / 0.15) * (1 - v) * 0.85
            px(img, p['x'] + p['sw'] * math.sin(TAU * (v * 1.5 + p['off'])), p['y'] - v * p['rise'], p['col'], a)
        for p in dust:
            x, y = wander(p, t, T, 14, 8)
            px(img, x, y, (170, 140, 100), 0.35)
        img = over(img, FG)
        # olhos: brancos na base (esquerda) e um par âmbar no canto superior direito
        eyes(img, 6, 197, (235, 235, 225), u, 0.56, 0.74, (0.63, 0.70), gap=3)
        eyes(img, 383, 15, (255, 170, 60), u, 0.12, 0.36, (0.19, 0.29), gap=4)
        return finish(img)
    return frame

@scene('cripta')
def cripta(T):
    rng = np.random.default_rng(33)
    base = gradient([(0, '#05081a'), (120, '#141c46'), (224, '#1c2550')])
    glow(base, 312, 48, 60, (30, 36, 70), 0.9)
    sphere(base, 312, 48, 17, '#e8ecff', '#6a74a0')
    for cx, cy, r in [(306, 42, 3), (318, 54, 2), (317, 40, 1.5), (304, 54, 2)]:
        base[(XX - cx) ** 2 + (YY - cy) ** 2 <= r * r] *= 0.82
    stars = make_stars(rng, 90, 130, avoid=[(312, 48, 26)])
    cl = [(0, 44, 46, 7, 1, (26, 34, 80), 0.7), (200, 30, 36, 6, 1, (30, 40, 90), 0.6),
          (330, 66, 50, 8, 1, (22, 30, 70), 0.6)]
    far, d = layer()
    ridge(d, 192, 6, 26, 18, C('#141b3c'), 36)
    for i, x in enumerate([30, 90, 150, 250, 340]):
        tree(d, x, 180, int(rng.integers(24, 40)), C('#141b3c'), 70 + i, width=2, depth=4)
    mid, d = layer()
    M = C('#0e1330')
    ridge(d, 210, 2, 8, 14, M, 37)
    d.rectangle([236, 170, 294, 206], fill=M)
    d.polygon([(230, 170), (265, 150), (300, 170)], fill=M)
    d.rectangle([228, 168, 302, 172], fill=M)
    for x in (242, 254, 276, 288):
        d.line([(x, 175), (x, 204)], fill=C('#1a2148'))
    d.rectangle([259, 182, 271, 206], fill=C('#05070f'))
    d.rectangle([263, 138, 267, 152], fill=M)
    d.rectangle([259, 142, 271, 145], fill=M)
    for x, w, h in [(60, 10, 14), (96, 8, 18), (140, 12, 12), (180, 9, 16), (330, 10, 15), (362, 8, 12)]:
        tomb(d, x, 208, w, h, M)
    cross(d, 118, 208, 20, M)
    cross(d, 312, 208, 24, M)
    fg, d = layer()
    B = C('#060914')
    ridge(d, 222, 0, 5, 10, B, 38)
    d.line([(0, 198), (150, 202)], fill=B, width=2)
    d.line([(0, 210), (150, 214)], fill=B)
    for x in range(2, 150, 6):
        y = 198 + x * 4 / 150
        d.line([(x, y - 8), (x, 222)], fill=B)
        d.polygon([(x - 1, y - 8), (x, y - 12), (x + 1, y - 8)], fill=B)
    tree(d, 30, 222, 90, B, 90, width=4, depth=5)
    tree(d, 372, 222, 110, B, 91, width=4, depth=5)
    tomb(d, 210, 222, 14, 22, B)
    cross(d, 250, 222, 30, B)
    tomb(d, 322, 222, 12, 18, B)
    FAR, MID, FG = arr(far), arr(mid), arr(fg)
    wisps = make_particles(rng, 4, (150, 200), (0, 1), k=(1, 2), wob=(1, 2))

    def frame(t):
        img = base.copy()
        draw_stars(img, stars, t, T, (200, 210, 255))
        clouds(img, cl, t, T)
        img = over(img, FAR)
        fog(img, t, T, 168, 212, 0.55, 140, (60, 80, 130), seed=1)
        img = over(img, MID)
        for p in wisps:
            for j, a in ((8, 0.15), (4, 0.35), (0, 1.0)):
                x, y = wander(p, t - j, T, 24, 8)
                if j == 0:
                    glow(img, x, y, 12, (20, 110, 90), 0.8)
                px(img, x, y, (170, 255, 220), a)
        img = over(img, FG)
        fog(img, t, T, 196, 224, 0.5, 90, (50, 64, 110), seed=2, k=-1)
        return finish(img)
    return frame

@scene('fornalha')
def fornalha(T):
    rng = np.random.default_rng(44)
    base = gradient([(0, '#140404'), (90, '#3a0a06'), (160, '#8a2410'), (190, '#d0501a')])
    far, d = layer()
    ridge(d, 192, 4, 16, 10, C('#3c0e0a'), 41)
    for i, x in enumerate(range(6, 400, 26)):
        spike(d, x + int(rng.integers(-6, 6)), 190, int(rng.integers(10, 20)), int(rng.integers(30, 90)),
              C('#3c0e0a'), seed=100 + i)
    mid, d = layer()
    for i, (x, w, h) in enumerate([(20, 40, 150), (70, 26, 90), (120, 20, 60), (290, 22, 70), (340, 30, 110),
                                   (385, 44, 160)]):
        spike(d, x, 200, w, h, C('#220606'), hi=C('#4a1008'), seed=120 + i)
    ridge(d, 200, 0, 8, 10, C('#220606'), 42)
    fg, d = layer()
    R = C('#0e0202')
    ridge(d, 226, 6, 18, 12, R, 43)
    d.polygon([(0, 224), (0, 120), (14, 140), (26, 180), (44, 200), (60, 224)], fill=R)
    d.polygon([(400, 224), (400, 100), (386, 130), (378, 170), (356, 204), (340, 224)], fill=R)
    FAR, MID, FG = arr(far), arr(mid), arr(fg)
    top = 184 + 3 * np.sin(XX / 23.0) + 2 * np.sin(XX / 9.0)
    lm = (YY >= top) & (YY < 214)
    crust = lm & (YY < top + 1)
    LP = np.array([F(c) for c in ['#4a0800', '#8a1a00', '#d04000', '#ff7a10', '#ffc040', '#fff4b0']])
    xs, ys = XX.astype(np.float32), YY.astype(np.float32)
    cl = [(0, 40, 50, 10, 1, (42, 6, 6), 0.6), (180, 70, 60, 9, 1, (50, 10, 8), 0.5),
          (300, 24, 40, 7, 1, (36, 6, 6), 0.6)]
    hot = [(60, 196), (150, 198), (240, 194), (330, 198)]
    embers = make_particles(rng, 60, (200, 214), (20, 150), k=(1, 2, 3), amp=(2, 8), drift=(-20, 20))

    def frame(t):
        img = base.copy()
        clouds(img, cl, t, T)
        img = over(img, FAR)
        img = over(img, MID)
        heat(img, 0, 182, t, T, 1, 3)
        v = 0.5 + 0.25 * np.sin(TAU * (xs / 37 - 2 * t / T + ys / 9)) + 0.25 * np.sin(TAU * (xs / 19 + 3 * t / T) + ys / 5)
        idx = np.clip(np.floor(v * 5.99 + BT - 0.5), 0, 5).astype(int)
        img[lm] = LP[idx[lm]]
        img[crust] = LP[4]
        for i, (x, y) in enumerate(hot):
            glow(img, x, y, 50, (90, 30, 0), 0.35 + 0.15 * math.sin(TAU * (2 * t / T + i / 4)))
        img = over(img, FG)
        for p in embers:
            x, y, u = path(p, t, T)
            px(img, x, y, (255, 220, 120) if p['r'] > 0.6 else (255, 110, 30), math.sin(math.pi * u))
        return finish(img)
    return frame

@scene('pantano')
def pantano(T):
    rng = np.random.default_rng(55)
    WY = 150
    base = gradient([(0, '#08140e'), (100, '#1c3324'), (150, '#3a5236')])
    water = gradient([(0, '#0a1a14'), (150, '#1e3a2c'), (224, '#06100b')])
    glow(base, 90, 45, 50, (30, 40, 25), 0.9)
    sphere(base, 90, 45, 14, '#eef4cc', '#7a9070')
    far, d = layer()
    ridge(d, WY, 2, 10, 8, C('#11241a'), 51)
    for i, x in enumerate(range(0, 400, 18)):
        spike(d, x + int(rng.integers(-4, 4)), WY - 4, int(rng.integers(6, 10)), int(rng.integers(16, 40)),
              C('#11241a'), seed=130 + i)
    mid, d = layer()
    spots = []
    for i, (x, h, cw) in enumerate([(150, 60, 40), (230, 44, 30), (320, 70, 50)]):
        spots += mushtree(d, x, WY + 2, h, cw, C('#1a3022'), C('#24402c'), C('#c8f070'), 140 + i)
    fg, d = layer()
    B = C('#07110b')
    for i in range(26):
        x = rng.uniform(4, 110) if i < 14 else rng.uniform(280, 396)
        h, lean = rng.uniform(26, 50), rng.uniform(-5, 5)
        d.line([(x, 205), (x + lean, 205 - h)], fill=B)
        if rng.random() < 0.5:
            d.rectangle([x + lean - 1, 205 - h, x + lean + 1, 205 - h + 5], fill=B)
    d.polygon([(0, 224), (0, 176), (30, 172), (70, 180), (110, 196), (140, 224)], fill=B)
    d.polygon([(400, 224), (400, 168), (360, 170), (320, 184), (290, 204), (270, 224)], fill=B)
    shrooms = [(24, 174), (50, 174), (338, 174), (372, 170)]
    for x, y in shrooms:
        d.line([(x, y), (x, y - 3)], fill=C('#9ab070'))
        d.ellipse([x - 3, y - 6, x + 3, y - 2], fill=C('#c8e860'))
    FAR, MID, FG = arr(far), arr(mid), arr(fg)
    spots = [(x, y, rng.random()) for x, y in spots]
    flies = make_particles(rng, 18, (90, 200), (0, 1), k=(1, 2, 3), wob=(1, 3))
    bubbles = [(rng.uniform(150, 270), rng.uniform(160, 214), rng.random(), int(rng.integers(1, 4))) for _ in range(8)]

    def frame(t):
        img = base.copy()
        img = over(img, FAR)
        img = over(img, MID)
        reflect(img, WY, t, T, water)
        fog(img, t, T, 134, 170, 0.5, 130, (90, 120, 90), seed=1)
        for x, y, ph in spots:
            a = 0.6 + 0.4 * math.sin(TAU * (t / T + ph))
            glow(img, x, y, 5, (40, 60, 10), a)
            px(img, x, y, (220, 255, 140), a)
        for x, y, off, k in bubbles:
            u = (k * t / T + off) % 1.0
            if u < 0.3:
                r, a = u / 0.3 * 3, 1 - u / 0.3
                for dx, dy in ((r, 0), (-r, 0), (0, r * 0.5), (0, -r * 0.5)):
                    px(img, x + dx, y + dy, (120, 160, 120), a)
        img = over(img, FG)
        for i, (x, y) in enumerate(shrooms):
            glow(img, x, y - 4, 12, (50, 70, 10), 0.6 + 0.3 * math.sin(TAU * (t / T + i / 4)))
        for p in flies:
            x, y = wander(p, t, T, 20, 10)
            a = max(0.0, math.sin(TAU * (p['k'] * t / T + p['off'])))
            if a > 0.05:
                glow(img, x, y, 6, (40, 60, 10), a)
                px(img, x, y, (220, 255, 120), a)
        fog(img, t, T, 192, 224, 0.4, 90, (60, 90, 60), seed=4, k=-1)
        return finish(img)
    return frame

@scene('recife')
def recife(T):
    rng = np.random.default_rng(66)
    base = gradient([(0, '#3fb0a8'), (90, '#1a6e7a'), (224, '#06283a')])
    diag = XX + YY * 0.45
    fade = np.clip(1 - YY / 180, 0, 1)
    far, d = layer()
    Fc = C('#1c5c68')
    ridge(d, 200, 2, 8, 16, Fc, 61)
    d.rectangle([60, 140, 150, 198], fill=Fc)
    d.polygon([(54, 141), (105, 118), (156, 141)], fill=Fc)
    d.rectangle([92, 176, 118, 198], fill=HOLE)
    d.ellipse([92, 164, 118, 188], fill=HOLE)
    for x in (66, 78, 132, 144):
        d.rectangle([x, 148, x + 4, 170], fill=HOLE)
    for x, h in [(200, 50), (222, 36), (260, 64), (300, 30), (340, 56), (372, 44)]:
        d.rectangle([x - 4, 198 - h, x + 4, 198], fill=Fc)
        d.polygon([(x - 6, 198 - h), (x - 2, 198 - h - 4), (x + 3, 198 - h - 1), (x + 6, 198 - h)], fill=Fc)
    mid, d = layer()
    Mc = C('#134652')
    for x, h, lean in [(24, 86, 0), (176, 54, 6), (318, 70, -4), (388, 100, 0)]:
        d.polygon([(x - 7, 214), (x - 7 + lean, 214 - h), (x + 7 + lean, 214 - h + 4), (x + 7, 214)], fill=Mc)
        d.rectangle([x - 10, 206, x + 10, 214], fill=Mc)
        d.line([(x - 3, 214), (x - 3 + lean, 214 - h + 2)], fill=C('#1e5a66'))
    sand, d = layer()
    ridge(d, 216, 2, 10, 14, C('#2e6a62'), 62)
    for i, x in enumerate([60, 140, 250, 350]):
        tree(d, x, 214, int(rng.integers(28, 44)), C('#d8ccb0'), 150 + i, width=3, depth=3, spread=0.75)
    for _ in range(10):
        x, y = rng.uniform(10, 390), rng.uniform(213, 221)
        d.ellipse([x, y, x + 3, y + 2], fill=C('#f0a060') if rng.random() < 0.5 else C('#f0a0b8'))
    FAR, MID, SAND = arr(far), arr(mid), arr(sand)
    weeds = [(rng.uniform(0, 400), int(rng.integers(20, 50)), rng.random()) for _ in range(14)]
    school = [(rng.uniform(-24, 24), rng.uniform(-10, 10), rng.random()) for _ in range(9)]
    bubbles = make_particles(rng, 24, (214, 220), (-8, -4), k=(1, 2, 3), amp=(1, 3), drift=(-6, 6), wob=(2, 4))
    snow = make_particles(rng, 40, (-6, -2), (226, 232), k=(1,), amp=(3, 8), drift=(-10, 10))
    FISH, FISH2 = (240, 176, 64), (200, 120, 40)

    def frame(t):
        img = base.copy()
        ray = (np.sin(TAU * (diag / 70 - t / T)) * 0.5 + 0.5) ** 3 * fade * 0.5
        img += dq(ray, 4)[..., None] * np.array([30, 60, 55], np.float32)
        img = over(img, FAR)
        for p in snow:
            x, y, u = path(p, t, T)
            px(img, x, y, (200, 230, 225), 0.45)
        cx, cy = slide(0, t, T, 1, m=60), 74 + 6 * math.sin(TAU * 2 * t / T)
        for dx, dy, ph in school:
            x = cx + dx + 2 * math.sin(TAU * (3 * t / T + ph))
            y = cy + dy + 1.5 * math.sin(TAU * (4 * t / T + ph))
            for j in range(4):
                px(img, x - j, y, FISH)
            px(img, x - 1, y + 1, FISH2)
            px(img, x - 2, y + 1, FISH2)
            px(img, x - 4, y - 1, FISH)
            px(img, x - 4, y + 1, FISH)
            px(img, x, y, (30, 30, 30))
        img = over(img, MID)
        for wx, h, ph in weeds:
            for i in range(h):
                k = i / h
                ox = 4 * k * math.sin(TAU * (t / T + ph) + k * 2.5)
                c = (47, 138, 90) if i % 4 else (79, 176, 112)
                px(img, wx + ox, 218 - i, c)
                px(img, wx + ox + 1, 218 - i, (36, 110, 72))
        img = over(img, SAND)
        for p in bubbles:
            x, y, u = path(p, t, T)
            px(img, x, y, (200, 245, 240), 0.9)
            if p['r'] > 0.6:
                px(img, x + 1, y, (160, 220, 220), 0.6)
                px(img, x, y - 1, (160, 220, 220), 0.6)
        return finish(img)
    return frame

@scene('galaxia')
def galaxia(T):
    rng = np.random.default_rng(77)
    base = gradient([(0, '#07041a'), (140, '#1a0e3a'), (224, '#2c1650')])
    blob(base, 110, 70, 100, 34, (70, 30, 110), 0.5)
    blob(base, 300, 140, 120, 40, (30, 50, 120), 0.45)
    blob(base, 200, 40, 60, 20, (110, 40, 100), 0.3)
    stars = make_stars(rng, 160, 200, avoid=[(290, 72, 50), (70, 46, 14)])
    cx, cy, r = 290, 72, 24
    dx, dy = XX - cx, YY - cy
    e = (dx / 46.0) ** 2 + (dy / 9.0) ** 2
    ring = (e <= 1) & (e >= 0.55)
    shade = dq(0.5 + 0.5 * np.sin(e * 22), 3)
    rc = lerp(F('#6a4a8a'), F('#e0b8e8'), np.clip(shade, 0, 1)[..., None])
    back = ring & (dy < 0)
    base[back] = rc[back]
    sphere(base, cx, cy, r, '#f0b080', '#5a2a40')
    pm = dx * dx + dy * dy <= r * r
    base[pm & (((YY - cy + 30) // 5) % 3 == 0)] *= 0.85
    front = ring & (dy >= 0)
    base[front] = rc[front]
    sphere(base, 70, 46, 9, '#90e0f0', '#203860')
    gr, d = layer()
    G, D = C('#1e1440'), C('#3a2a6a')
    ridge(d, 224, 0, 10, 20, G, 71)
    wins, ants = [], []
    for x, rw, rh in [(60, 36, 26), (150, 22, 16), (250, 46, 32), (350, 30, 22)]:
        by = 214
        d.pieslice([x - rw, by - rh, x + rw, by + rh], 180, 360, fill=D)
        d.rectangle([x - rw - 2, by, x + rw + 2, by + 3], fill=C('#2a1c52'))
        d.arc([x - rw + 3, by - rh + 3, x + rw - 3, by + rh - 3], 200, 250, fill=C('#6a5aaa'))
        n = int(rw // 8)
        for j in range(n):
            wins.append((x + (j - n / 2 + 0.5) * 8, by - rh * 0.35, rng.random(), int(rng.integers(1, 4))))
        ax, top = x + rw * 0.3, by - rh * 0.95
        d.line([(ax, top), (ax, top - 12)], fill=D)
        ants.append((ax, top - 12))
    GR = arr(gr)
    rocks = []
    for _ in range(5):
        verts = [(TAU * i / 7, rng.uniform(0.6, 1.0)) for i in range(7)]
        rocks.append((rng.uniform(0, W), rng.uniform(20, 160), rng.uniform(3, 7), int(rng.choice([-1, 1])),
                      int(rng.choice([-1, 1])), rng.random(), verts))

    def frame(t):
        img = base.copy()
        draw_stars(img, stars, t, T, (230, 220, 255))
        if 120 <= t < 184:
            s = (t - 120) / 64
            hx, hy = 40 + 220 * s, 18 + 50 * s
            for j in range(14):
                px(img, hx - j * 2.2, hy - j * 0.5, (255, 240, 220), (1 - j / 14) * math.sin(math.pi * s))
        lay, d = layer()
        for x0, y, sz, kr, km, ph, verts in rocks:
            x = slide(x0, t, T, km, m=20)
            ang = TAU * (kr * t / T + ph)
            pts = [(x + math.cos(a + ang) * sz * rr, y + math.sin(a + ang) * sz * rr) for a, rr in verts]
            d.polygon(pts, fill=C('#4a3a5a'))
            d.line(pts[5:7], fill=C('#7a6a8a'))
        img = over(img, arr(lay))
        img = over(img, GR)
        for x, y, ph, k in wins:
            lit = math.sin(TAU * (k * t / T + ph)) > -0.3
            rect(img, x, y, 2, 2, (255, 210, 120) if lit else (70, 50, 90))
        for i, (x, y) in enumerate(ants):
            if (t // 20 + i) % 3 == 0:
                glow(img, x, y, 5, (120, 20, 20), 0.9)
                px(img, x, y, (255, 80, 80))
        return finish(img)
    return frame

@scene('circo')
def circo(T):
    rng = np.random.default_rng(88)
    base = gradient([(0, '#140610'), (120, '#4a1830'), (200, '#b04a3a')])
    stars = make_stars(rng, 60, 90, avoid=[(300, 92, 64)])
    CX, CY, R = 300, 92, 56
    S = C('#2a0c1a')
    st, d = layer()
    d.line([(CX, CY), (CX - 34, 208)], fill=S, width=3)
    d.line([(CX, CY), (CX + 34, 208)], fill=S, width=3)
    d.line([(CX - 22, 160), (CX + 22, 160)], fill=S, width=2)
    tl, d = layer()
    dark = C('#2a0c1a')
    poles = []
    for x, by, w, h, c1, c2 in [(8, 210, 66, 64, '#c0303a', '#f0e0c8'), (84, 210, 50, 48, '#e0a030', '#5a1830'),
                                (150, 212, 44, 40, '#3a70b0', '#f0e0c8'), (356, 212, 44, 42, '#c0303a', '#f0e0c8')]:
        poles.append(tent(d, x, by, w, h, C(c1), C(c2), dark))
    d.rectangle([200, 186, 236, 212], fill=C('#5a1830'))
    d.rectangle([204, 192, 232, 200], fill=C('#ffcf80'))
    for i in range(6):
        d.polygon([(198 + i * 6.66, 186), (204.6 + i * 6.66, 186), (201.3 + i * 6.66, 192)],
                  fill=C('#c0303a') if i % 2 == 0 else C('#f0e0c8'))
    d.rectangle([198, 180, 238, 186], fill=C('#c0303a'))
    strings = []
    for a, b in [(poles[0], poles[1]), (poles[1], poles[2]), (poles[2], (238, 178))]:
        pts = []
        for j in range(25):
            s = j / 24
            pts.append((lerp(a[0], b[0], s), lerp(a[1], b[1], s) + 10 * 4 * s * (1 - s)))
        d.line(pts, fill=dark)
        strings += pts[1:-1:2]
    fg, d = layer()
    ridge(d, 224, 2, 8, 6, C('#1e0810'), 81)
    ST, TL, FG = arr(st), arr(tl), arr(fg)
    gcol = [C('#e04040'), C('#f0c040'), C('#40a0e0')]
    conf = make_particles(rng, 40, (-10, 0), (230, 240), k=(1, 2), amp=(3, 9), drift=(-20, 20), wob=(2, 4))
    pal = [(240, 80, 80), (250, 210, 80), (90, 180, 240), (140, 230, 120), (240, 140, 220)]

    def frame(t):
        img = base.copy()
        draw_stars(img, stars, t, T, (255, 220, 230))
        img = over(img, ST)
        rot = TAU / 4 * t / T
        lay, d = layer()
        d.ellipse([CX - R, CY - R, CX + R, CY + R], outline=S, width=2)
        d.ellipse([CX - R * 0.6, CY - R * 0.6, CX + R * 0.6, CY + R * 0.6], outline=S)
        for i in range(12):
            a = TAU * i / 12 + rot
            ex, ey = CX + math.cos(a) * R, CY + math.sin(a) * R
            d.line([(CX, CY), (ex, ey)], fill=S)
            d.rectangle([ex - 3, ey + 1, ex + 3, ey + 6], fill=gcol[i % 3])
            d.line([(ex - 3, ey + 1), (ex + 3, ey + 1)], fill=S)
        d.ellipse([CX - 4, CY - 4, CX + 4, CY + 4], fill=S)
        img = over(img, arr(lay))
        c = int(t / T * 48)
        for j in range(24):
            a = TAU * j / 24 + rot
            x, y = CX + math.cos(a) * R, CY + math.sin(a) * R
            if (j + c) % 3 == 0:
                glow(img, x, y, 4, (90, 70, 20), 0.8)
                px(img, x, y, (255, 235, 160))
            else:
                px(img, x, y, (130, 70, 60))
        img = over(img, TL)
        c2 = int(t / T * 40) % 4
        for i, (x, y) in enumerate(strings):
            if (i + c2) % 4 == 0:
                glow(img, x, y + 1, 4, (90, 70, 20), 0.8)
                px(img, x, y + 1, (255, 235, 160))
            else:
                px(img, x, y + 1, pal[i % len(pal)], 0.55)
        for i, (x, y) in enumerate(poles):
            tip = 2 + 1.5 * math.sin(TAU * (3 * t / T + i / 3))
            for j in range(7):
                k = j / 7
                for yy in range(int(y + k * tip), int(y + 4 - k * (4 - tip)) + 1):
                    px(img, x + 1 + j, yy, (250, 210, 80))
        img = over(img, FG)
        for p in conf:
            x, y, u = path(p, t, T)
            col = pal[int(p['r'] * len(pal)) % len(pal)]
            px(img, x, y, col)
            if int(TAU * 3 * u + p['off'] * 10) % 2:
                px(img, x + 1, y, col)
        return finish(img)
    return frame

def rim_light(rgb, a, sx, sy, reach, near, far):
    """Contra-luz: linha de 1 px nos telhados e na borda voltada para o sol (sx, sy)."""
    m = a[..., 0] > 0.5
    empty = ~m
    above = np.ones_like(m)
    above[1:] = empty[:-1]
    left = np.zeros_like(m)
    left[:, 1:] = empty[:, :-1]
    right = np.zeros_like(m)
    right[:, :-1] = empty[:, 1:]
    side = np.where(XX > sx, left, right)
    edge = m & (above | side)
    dist = np.sqrt((XX - sx) ** 2 + ((YY - sy) * 1.3) ** 2)
    k = np.clip(1 - dist / reach, 0, 1) ** 1.2
    k = np.ceil(k * 4) / 4 * edge
    col = lerp(F(far), F(near), k[..., None])
    out = rgb.copy()
    out[edge] = lerp(rgb, col, np.clip(k * 1.6, 0, 1)[..., None])[edge]
    return out

def cloud_band(img, y0, P, thick, seed, t, T, near_x, alpha=0.9):
    """Faixa fina de nuvens em pixel art: topo escuro, base iluminada pelo sol. Período P (px) fecha o loop."""
    r = np.random.default_rng(seed)
    harm = [(n, r.uniform(0.6, 1.2) / n ** 0.6, r.uniform(0, TAU)) for n in (1, 2, 3, 5, 9)]
    xs = (np.arange(W) + P * t / T) % P
    prof = sum(a * np.sin(TAU * n * xs / P + ph) for n, a, ph in harm)
    th = np.clip(np.round((prof - 0.15) * thick), 0, thick + 1).astype(int)
    top, bot = y0 - th, y0 + (th > 0)
    on = (th > 0)[None]
    mask = on & (YY >= top[None]) & (YY <= bot[None])
    sun = np.clip(1 - np.abs(np.arange(W) - near_x) / 180, 0, 1)[None, :, None]
    body = np.broadcast_to(F('#7a4428'), (H, W, 3))
    lit = lerp(F('#e88a40'), F('#ffd27a'), sun)
    col = np.where((YY == bot[None])[..., None], lit, body)
    col = np.where((YY == top[None])[..., None], F('#45281a'), col)
    img[mask] = lerp(img, col, alpha)[mask]

def gear(d, cx, cy, r, teeth, ang, fill, hub):
    pts = []
    for i in range(teeth * 2):
        a = ang + TAU * i / (teeth * 2)
        rr = r + 2 if i % 2 == 0 else r
        pts.append((cx + math.cos(a) * rr, cy + math.sin(a) * rr))
    d.polygon(pts, fill=fill)
    d.ellipse([cx - 2, cy - 2, cx + 2, cy + 2], fill=hub)

def tram(d, x, base):
    """Bonde andando para a direita; x = traseira."""
    body, roof, win = C('#3e2416'), C('#24140a'), C('#ffc070')
    d.rectangle([x, base - 14, x + 52, base - 3], fill=body)
    d.rectangle([x + 2, base - 16, x + 50, base - 14], fill=roof)
    d.polygon([(x + 52, base - 14), (x + 57, base - 10), (x + 57, base - 3), (x + 52, base - 3)], fill=body)
    for wx in range(int(x) + 4, int(x) + 48, 8):
        d.rectangle([wx, base - 12, wx + 4, base - 9], fill=win)
    d.line([(x, base - 6), (x + 56, base - 6)], fill=C('#8a5a30'))
    d.line([(x + 20, base - 16), (x + 26, base - 24)], fill=roof)
    d.line([(x + 26, base - 24), (x + 32, base - 24)], fill=roof)
    for wx in (x + 8, x + 18, x + 36, x + 46):
        d.ellipse([wx - 2, base - 4, wx + 2, base], fill=C('#140a04'))

@scene('cidade')
def cidade(T):
    rng = np.random.default_rng(99)
    SUN = (100, 160)
    base = gradient([(0, '#1a120c'), (90, '#5a3420'), (170, '#d08a40')])
    glow(base, 100, 160, 80, (80, 50, 20), 0.9)
    sun, d = layer()
    d.ellipse([84, 144, 116, 176], fill=C('#ffd890'))
    base = over(base, arr(sun))
    sk, d = layer()
    x = 0
    while x < 400:
        w, h = int(rng.integers(10, 26)), int(rng.integers(14, 44))
        d.rectangle([x, 190 - h, x + w, 200], fill=C('#4a3020'))
        if rng.random() < 0.3:
            d.line([(x + w // 2, 190 - h), (x + w // 2, 190 - h - int(rng.integers(4, 10)))], fill=C('#4a3020'))
        x += w + int(rng.integers(0, 4))
    mid, d = layer()
    M = C('#2c1a10')
    # torre do relógio
    d.rectangle([188, 52, 212, 206], fill=M)
    d.polygon([(184, 52), (200, 22), (216, 52)], fill=M)
    d.line([(200, 22), (200, 12)], fill=M)
    d.rectangle([184, 80, 216, 84], fill=M)
    d.ellipse([190, 52, 210, 72], fill=C('#e8d0a0'))
    d.ellipse([190, 52, 210, 72], outline=C('#6a4020'))
    for i in range(12):
        a = TAU * i / 12
        d.point((200 + math.sin(a) * 8, 62 - math.cos(a) * 8), fill=C('#6a4020'))
    # fábricas: dentes do telhado em serra variando, com trechos planos; janelas com variação
    tops, wins = [], []
    for x0, x1, by, h, tw, seed in [(0, 90, 206, 40, 14, 1), (96, 176, 206, 30, 11, 2),
                                    (226, 320, 206, 36, 16, 3), (326, 400, 206, 46, 10, 4)]:
        rr = np.random.default_rng(seed)
        d.rectangle([x0, by - h, x1, by], fill=M)
        for sx in range(x0, x1, tw):
            if rr.random() < 0.18:
                continue
            th = int(rr.choice([7, 10, 10, 12]))
            d.polygon([(sx, by - h), (sx + tw, by - h), (sx + tw, by - h - th)], fill=M)
        for wx in range(x0 + 4, x1 - 4, 8):
            for wy in (by - h + 8, by - h + 18):
                state = rr.random()
                kind = 'off' if state < 0.22 else ('steady' if state < 0.7 else 'flicker')
                wins.append((wx, wy, rng.random(), int(rng.integers(1, 4)), kind))
    for cxm, by, ch, cw in [(20, 166, 70, 4), (60, 166, 44, 3), (130, 176, 64, 4), (262, 170, 58, 5),
                            (300, 170, 32, 3), (362, 160, 84, 4)]:
        d.rectangle([cxm - cw, by - ch, cxm + cw, by], fill=M)
        d.rectangle([cxm - cw - 1, by - ch, cxm + cw + 1, by - ch + 3], fill=M)
        tops.append((cxm, by - ch))
    # caixa d'água
    for lx in (338, 344, 350):
        d.line([(lx, 160), (lx, 140)], fill=M)
    d.line([(338, 150), (350, 144)], fill=M)
    d.rectangle([335, 128, 353, 140], fill=M)
    d.polygon([(334, 128), (344, 120), (354, 128)], fill=M)
    # antenas
    for ax, ah in ((240, 26), (288, 18)):
        d.line([(ax, 170), (ax, 170 - ah)], fill=M)
        d.line([(ax - 4, 174 - ah), (ax + 4, 174 - ah)], fill=M)
        d.line([(ax - 2, 179 - ah), (ax + 2, 179 - ah)], fill=M)
    # passarela metálica da chaminé até a torre
    d.line([(134, 140), (188, 140)], fill=M)
    d.line([(134, 135), (188, 135)], fill=M)
    for k, xx in enumerate(range(134, 188, 6)):
        d.line([(xx, 135), (xx, 140)], fill=M)
        d.line([(xx, 140 if k % 2 else 135), (xx + 6, 135 if k % 2 else 140)], fill=M)
    # cano entre as chaminés da direita
    d.line([(267, 146), (285, 146), (285, 152), (297, 152)], fill=M, width=2)
    fg, d = layer()
    d.rectangle([0, 212, 400, 224], fill=C('#1a0e08'))
    d.line([(0, 214), (400, 214)], fill=C('#6a4a34'))
    d.line([(0, 219), (400, 219)], fill=C('#6a4a34'))
    lamps = []
    for x in (40, 160, 280, 380):
        d.line([(x, 212), (x, 180)], fill=C('#1a0e08'), width=2)
        d.rectangle([x - 3, 175, x + 3, 181], fill=C('#1a0e08'))
        d.rectangle([x - 1, 177, x + 1, 179], fill=C('#ffd080'))
        lamps.append((x, 178))
    SK_rgb, SK_a = arr(sk)
    SK = (rim_light(SK_rgb, SK_a, *SUN, 120, '#e8904a', '#6a4028'), SK_a)
    MID_rgb, MID_a = arr(mid)
    MID = (rim_light(MID_rgb, MID_a, *SUN, 230, '#ffd27a', '#7a3a18'), MID_a)
    FG = arr(fg)
    puffs = [(cxm, ty, j / 6, i) for i, (cxm, ty) in enumerate(tops) for j in range(6)]
    ships = [(0, 40, 1.0, 1), (200, 64, 0.7, 1), (300, 28, 0.5, -1)]
    TICK = T // 60
    t_in, t_out = int(T * 0.25), int(T * 0.80)

    def frame(t):
        img = base.copy()
        cloud_band(img, 98, 200, 3, 11, t, T, SUN[0])
        cloud_band(img, 118, 400 / 1.5, 4, 12, t, T, SUN[0])
        cloud_band(img, 136, 200, 3, 13, t, T, SUN[0], alpha=0.8)
        img = over(img, SK)
        lay, d = layer()
        navs, bellies = [], []
        for i, (x0, y, s, dirn) in enumerate(ships):
            x = slide(x0, t, T, dirn, m=60)
            yy = y + 2 * math.sin(TAU * (2 * t / T + i / 3))
            airship(d, x, yy, s, dirn)
            rx, ry = 22 * s, 8 * s
            d.chord([x - rx, yy - ry, x + rx, yy + ry], 35, 145, fill=C('#c8883e'))
            d.chord([x - rx * 0.8, yy + ry * 0.2, x + rx * 0.8, yy + ry], 50, 130, fill=C('#e8b060'))
            navs.append((x - dirn * rx * 0.32, yy + ry + 3.5 * s, (t + 11 * i) % 40 < 6))
            bellies.append((x, yy + ry, rx, s))
        img = over(img, arr(lay))
        for x, y, rx, s in bellies:
            glow(img, x, y, rx * 0.9, (90, 60, 20), 0.5)
        for nx, ny, on in navs:
            if on:
                px(img, nx, ny, (255, 60, 40))
                glow(img, nx, ny, 4, (120, 30, 10), 0.8)
            else:
                px(img, nx, ny, (120, 40, 24))
        for cxm, ty, off, i in puffs:
            u = (t / T * 2 + off + i * 0.13) % 1.0
            x = cxm + 26 * u + 3 * math.sin(TAU * (u * 2 + i / 5))
            y = ty - 4 - 50 * u
            rx, ry = 3 + 9 * u, 2 + 6 * u
            dens = 0.95 * (1 - u) ** 0.6
            blob(img, x, y, rx, ry, (96, 72, 60), dens)
            blob(img, x, y + ry * 0.5, rx * 0.8, ry * 0.45, (214, 120, 56), dens * 0.6 * (1 - u))
        for i, (cxm, ty) in enumerate(tops):
            blob(img, cxm + 1, ty - 3, 5, 3, (104, 78, 64), 0.85)
            blob(img, cxm + 1, ty - 1, 4, 1.5, (226, 132, 60), 0.55)
        img = over(img, MID)
        for x, y, ph, k, kind in wins:
            if kind == 'off':
                rect(img, x, y, 3, 2, (70, 40, 22))
                continue
            lit = kind == 'steady' or math.sin(TAU * (k * t / T + ph)) > -0.6
            rect(img, x, y, 3, 2, (255, 176, 80) if lit else (90, 50, 26))
        lay, d = layer()
        gear(d, 200, 106, 6, 8, TAU * t / T / 4, C('#5a3820'), C('#2c1a10'))
        gear(d, 206, 118, 3, 6, -TAU * t / T / 2, C('#4e3018'), C('#2c1a10'))
        step = t // TICK
        kick = 0.35 if t % TICK == 0 else 0.0
        a = TAU * (step + kick) / 60
        d.line([(200, 62), (200 + math.sin(a) * 8, 62 - math.cos(a) * 8)], fill=C('#2a1408'))
        ha = TAU * 0.3 + (TAU / 90 if step % 15 == 0 and t % TICK < 3 else 0)
        d.line([(200, 62), (200 + math.sin(ha) * 5, 62 - math.cos(ha) * 5)], fill=C('#2a1408'))
        img = over(img, arr(lay))
        glow(img, 200, 62, 15, (70, 44, 14), 0.22 + 0.1 * math.sin(TAU * 4 * t / T))
        img = over(img, FG)
        for x, y in lamps:
            blob(img, x, 216, 10, 2.5, (170, 110, 45), 0.7)
            rect(img, x - 3, 216, 7, 1, (200, 140, 70), 0.6)
        if t_in <= t < t_out:
            tx = -70 + (W + 140) * (t - t_in) / (t_out - t_in)
            lay, d = layer()
            tram(d, tx, 219)
            img = over(img, arr(lay))
            hx = tx + 57
            px(img, hx, 211, (255, 240, 190))
            glow(img, hx + 2, 211, 6, (140, 110, 50), 0.9)
            for j, (dx, rr) in enumerate(((10, 8), (22, 10), (36, 12))):
                blob(img, hx + dx, 213, rr, 3, (190, 140, 70), 0.28 - 0.06 * j)
        for i, (x, y) in enumerate(lamps):
            glow(img, x, y, 16, (90, 60, 20), 0.7 + 0.15 * math.sin(TAU * (3 * t / T + i / 4)))
        return finish(img)
    return frame

@scene('dojo')
def dojo(T):
    rng = np.random.default_rng(111)
    base = gradient([(0, '#0c0820'), (100, '#2a1840'), (180, '#6a3e62')])
    glow(base, 95, 50, 60, (50, 36, 50), 0.9)
    sphere(base, 95, 50, 20, '#fff0e0', '#9a7a90')
    stars = make_stars(rng, 80, 130, avoid=[(95, 50, 28)])
    mt, d = layer()
    for i, (x, w, h) in enumerate([(-20, 160, 90), (110, 190, 120), (260, 170, 96), (340, 140, 70)]):
        mountain(d, x, 198, w, h, C('#2e2450'), C('#c8c0e0'), 170 + i)
    rg, d = layer()
    ridge(d, 204, 2, 14, 12, C('#1e1634'), 112)
    mid, d = layer()
    ridge(d, 224, 4, 10, 14, C('#120c22'), 113)
    wins = pagoda(d, 305, 212, C('#140e26'), C('#0a0618'))
    torii(d, 140, 214, 40, C('#c03030'), C('#5a1010'))
    for i, (x, h) in enumerate([(40, 70), (210, 50), (382, 64)]):
        cherry(d, x, 216, h, C('#1a0e1e'), C('#e080a8'), C('#ffb0cc'), 180 + i)
    lamps = [lantern(d, x, 216, C('#2a2238'), C('#ffcf80')) for x in (100, 246)]
    MT, RG, MID = arr(mt), arr(rg), arr(mid)
    wins = [(x, y, rng.random(), int(rng.integers(1, 4))) for x, y in wins]
    cl = [(20, 56, 44, 6, 1, (70, 50, 90), 0.6), (220, 30, 40, 6, 1, (60, 44, 84), 0.5)]
    petals = make_particles(rng, 50, (-10, -2), (226, 236), k=(1, 2), amp=(4, 12), drift=(40, 120), wob=(1, 3))

    def frame(t):
        img = base.copy()
        draw_stars(img, stars, t, T, (255, 230, 240))
        clouds(img, cl, t, T)
        img = over(img, MT)
        fog(img, t, T, 170, 204, 0.5, 150, (120, 90, 130), seed=1)
        img = over(img, RG)
        img = over(img, MID)
        for x, y, ph, k in wins:
            a = 0.75 + 0.25 * math.sin(TAU * (k * t / T + ph))
            glow(img, x, y, 6, (80, 50, 10), a * 0.6)
            rect(img, x - 1, y - 1, 3, 3, (255, 176, 96), a)
        for i, (x, y) in enumerate(lamps):
            glow(img, x, y, 14, (90, 60, 20), 0.7 + 0.2 * math.sin(TAU * (2 * t / T + i / 2)))
        fog(img, t, T, 200, 224, 0.4, 100, (90, 60, 100), seed=3, k=-1)
        for p in petals:
            x, y, u = path(p, t, T)
            col = (255, 182, 204) if p['r'] > 0.4 else (236, 136, 170)
            px(img, x, y, col)
            if int(TAU * 2 * u + p['off'] * 10) % 2:
                px(img, x + 1, y, col)
        return finish(img)
    return frame

def main(argv):
    pv = '--preview' in argv
    args = [a for a in argv if a != '--preview']
    if len(args) < 2:
        print(__doc__)
        return 1
    ffmpeg, out = args[0], args[1]
    slugs = args[2:] or list(SCENES)
    os.makedirs(out, exist_ok=True)
    for s in slugs:
        fn, T = SCENES[s]
        frame = fn(T)
        t0 = time.time()
        if pv:
            render(frame, T, None, ffmpeg, preview=os.path.join(out, s), shots=(0, T // 3))
            print(f'{s}: preview ok', flush=True)
        else:
            rc = render(frame, T, os.path.join(out, f'{s}.mp4'), ffmpeg)
            print(f'{s}: rc={rc} {time.time() - t0:.1f}s', flush=True)
    return 0

if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
