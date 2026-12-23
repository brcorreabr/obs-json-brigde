import math
import subprocess

import numpy as np
from PIL import Image, ImageDraw

W, H = 400, 224
FPS, SCALE = 30, 3
TAU = 2 * math.pi
BAYER = np.array([[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]) / 16.0
BT = np.tile(BAYER, (H // 4 + 1, W // 4 + 1))[:H, :W]
YY, XX = np.mgrid[0:H, 0:W]

def hexc(s):
    s = s.lstrip('#')
    return np.array([int(s[i:i + 2], 16) for i in (0, 2, 4)], dtype=np.float32)

def lerp(a, b, k):
    return a + (b - a) * k

def gradient(stops, levels=16):
    stops = [(y, hexc(c)) for y, c in stops]
    end = stops[-1][0]

    def col(y):
        for (y0, c0), (y1, c1) in zip(stops, stops[1:]):
            if y <= y1:
                return lerp(c0, c1, max(0.0, (y - y0) / (y1 - y0)))
        return stops[-1][1]

    band = np.floor(np.clip(YY / end, 0, 1) * levels + BT - 0.5).clip(0, levels)
    lut = np.array([col(b / levels * end) for b in range(levels + 1)])
    return lut[band.astype(int)].astype(np.float32)

def layer():
    im = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    return im, ImageDraw.Draw(im)

def arr(im):
    a = np.asarray(im).astype(np.float32)
    return a[..., :3], a[..., 3:] / 255.0

def over(img, la):
    rgb, a = la
    return img * (1 - a) + rgb * a

def dq(a, levels=6, bt=BT):
    return np.floor(a * levels + bt) / levels

def fog(img, t, T, ytop, ybot, strength, period, color, seed=0.0, k=1):
    s = period * k * t / T
    n = (np.sin(TAU * (XX - s) / period + seed) * 0.5 + 0.5) * 0.6 + \
        (np.sin(TAU * (XX + s) / (period / 2) + seed * 2) * 0.5 + 0.5) * 0.4
    v = np.clip(1 - np.abs(YY - (ytop + ybot) / 2) / ((ybot - ytop) / 2), 0, 1)
    a = dq(n * v * strength)
    img += (np.asarray(color, np.float32) - img) * a[..., None]

def box(cx, cy, rx, ry):
    x0, x1 = max(0, int(cx - rx)), min(W, int(cx + rx) + 2)
    y0, y1 = max(0, int(cy - ry)), min(H, int(cy + ry) + 2)
    return x0, x1, y0, y1

def glow(img, cx, cy, r, color, strength):
    if strength <= 0:
        return
    x0, x1, y0, y1 = box(cx, cy, r, r)
    if x0 >= x1 or y0 >= y1:
        return
    dx, dy = XX[y0:y1, x0:x1] - cx, YY[y0:y1, x0:x1] - cy
    g = np.clip(1 - np.sqrt(dx * dx + dy * dy) / r, 0, 1) ** 2 * strength
    img[y0:y1, x0:x1] += dq(g, 6, BT[y0:y1, x0:x1])[..., None] * np.asarray(color, np.float32)

def blob(img, cx, cy, rx, ry, color, strength):
    if strength <= 0:
        return
    x0, x1, y0, y1 = box(cx, cy, rx, ry)
    if x0 >= x1 or y0 >= y1:
        return
    dx, dy = (XX[y0:y1, x0:x1] - cx) / rx, (YY[y0:y1, x0:x1] - cy) / ry
    a = dq(np.clip(1 - dx * dx - dy * dy, 0, 1) ** 0.7 * strength, 5, BT[y0:y1, x0:x1])
    sub = img[y0:y1, x0:x1]
    sub += (np.asarray(color, np.float32) - sub) * a[..., None]

def px(img, x, y, c, a=1.0):
    x, y = int(round(x)), int(round(y))
    if 0 <= x < W and 0 <= y < H:
        img[y, x] = lerp(img[y, x], np.asarray(c, np.float32), min(1.0, max(0.0, a)))

def make_particles(rng, n, y0, y1, k=(1,), amp=(2, 8), drift=(-20, 20), wob=(1, 3)):
    return [dict(x0=rng.uniform(0, W), y0=rng.uniform(*y0), y1=rng.uniform(*y1), k=int(rng.choice(k)),
                 off=rng.random(), amp=rng.uniform(*amp), drift=rng.uniform(*drift),
                 wob=int(rng.integers(wob[0], wob[1] + 1)), r=rng.random()) for _ in range(n)]

def path(p, t, T):
    u = (t / T * p['k'] + p['off']) % 1.0
    y = lerp(p['y0'], p['y1'], u)
    x = (p['x0'] + p['drift'] * u + p['amp'] * math.sin(TAU * p['wob'] * u + p['off'] * 7)) % W
    return x, y, u

def wander(p, t, T, ax=10, ay=6):
    ph = TAU * t / T
    return (p['x0'] + ax * math.sin(ph * p['wob'] + p['off'] * 9),
            p['y0'] + ay * math.sin(ph * p['k'] * 2 + p['off'] * 5))

def ridge(d, base, hmin, hmax, step, fill, seed):
    r = np.random.default_rng(seed)
    pts, x = [(-8, H)], -8
    while x <= W + 8:
        pts.append((x, base - r.uniform(hmin, hmax)))
        x += int(r.integers(max(1, step // 2), step + 1))
    pts += [(x, base - r.uniform(hmin, hmax)), (x, H)]
    d.polygon(pts, fill=fill)

def spike(d, x, base, w, h, fill, hi=None, down=False, seed=0):
    r = np.random.default_rng(seed)
    h = int(h)
    for i in range(h):
        k = i / h
        half = max(0.5, (w / 2) * (1 - k) ** 0.9 + (r.random() - 0.5) * 1.2 * (1 - k))
        y = base + i if down else base - i
        d.line([(round(x - half), y), (round(x + half), y)], fill=fill)
        if hi:
            d.point((round(x - half), y), fill=hi)
    return base + h if down else base - h

def tree(d, x, base, h, fill, seed, width=2, depth=4, spread=0.55):
    r = np.random.default_rng(seed)

    def br(x, y, ang, ln, w, dep):
        x2, y2 = x + math.cos(ang) * ln, y - math.sin(ang) * ln
        d.line([(x, y), (x2, y2)], fill=fill, width=w)
        if dep > 0:
            for s in (1, -1):
                br(x2, y2, ang + s * r.uniform(spread * 0.5, spread * 1.3), ln * r.uniform(0.55, 0.75),
                   max(1, w - 1), dep - 1)

    br(x, base, math.pi / 2 + r.uniform(-0.12, 0.12), h * 0.42, width, depth)

def render(frame, T, out, ffmpeg, preview=None, shots=(0,)):
    if preview:
        for t in shots:
            Image.fromarray(frame(t)).save(f'{preview}_{t}.png')
        return 0
    cmd = [ffmpeg, '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}',
           '-r', str(FPS), '-i', '-', '-vf', f'scale={W * SCALE}:{H * SCALE}:flags=neighbor',
           '-c:v', 'libx264', '-preset', 'slow', '-crf', '16', '-pix_fmt', 'yuv420p',
           '-movflags', '+faststart', out]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    for t in range(T):
        proc.stdin.write(frame(t).tobytes())
    proc.stdin.close()
    return proc.wait()

def finish(img):
    return np.clip(img, 0, 255).astype(np.uint8)
