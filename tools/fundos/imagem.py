"""Gera um vídeo de fundo em pixel art a partir de uma imagem.

Uso:
  python imagem.py <ffmpeg> <imagem> <saida.mp4> [opções]
  python imagem.py <ffmpeg> <imagem> <pasta> --preview

Opções:
  --cores N          tamanho da paleta (padrão 32)
  --neblina Y0,Y1    faixa da neblina, em fração da altura (padrão 0.60,0.80)
  --luz #RRGGBB      cor dos vaga-lumes e esporos (padrão #c8f070)
  --vagalumes N      quantidade de vaga-lumes (padrão 18)
  --sem-estrelas     não faz as estrelas da imagem piscarem
  --andar N          a câmera anda para a direita, N pixels de arte por quadro.
                     Um trecho espelhado da imagem é emendado nas duas pontas por um
                     corte de menor diferença, pixel a pixel, para o loop não ter corte.

A imagem é cortada para a proporção 400x224, reduzida com média por bloco e
mapeada numa paleta curta sem pontilhado, o que limpa artefatos de JPEG e de
redimensionamento. O vídeo sai em 1200x672. Parado, o loop dura 16 s; andando,
dura o tempo de percorrer o cenário emendado (cerca de 18 s a 1 px por quadro).
"""
import math
import os
import sys

import numpy as np
from PIL import Image

from common import W, H, TAU, hexc, fog, glow, px, make_particles, wander, path, render, finish

STILL_T = 480

def pixelate(src, colors):
    im = Image.open(src).convert('RGB')
    sw, sh = im.size
    if sw * H > sh * W:
        cw = round(sh * W / H)
        im = im.crop(((sw - cw) // 2, 0, (sw - cw) // 2 + cw, sh))
    else:
        ch = round(sw * H / W)
        im = im.crop((0, (sh - ch) // 2, sw, (sh - ch) // 2 + ch))
    small = im.resize((W, H), Image.BOX)
    pal = small.quantize(colors, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    return np.asarray(pal.convert('RGB')).astype(np.float32)

def find_stars(img, ymax):
    lum = img.mean(-1)
    stars = []
    for y in range(1, int(ymax)):
        for x in range(1, img.shape[1] - 1):
            ring = lum[y - 1:y + 2, x - 1:x + 2]
            if lum[y, x] - np.median(ring) > 18 and lum[y, x] >= ring.max():
                stars.append((x, y))
    return stars

def min_cut(a, b):
    err = ((a - b) ** 2).sum(-1)
    h, w = err.shape
    cost = err.copy()
    for y in range(1, h):
        prev = cost[y - 1]
        best = np.minimum(prev, np.minimum(np.r_[np.inf, prev[:-1]], np.r_[prev[1:], np.inf]))
        cost[y] += best
    cut = np.empty(h, int)
    cut[-1] = int(np.argmin(cost[-1]))
    for y in range(h - 2, -1, -1):
        x = cut[y + 1]
        lo, hi = max(0, x - 1), min(w, x + 2)
        cut[y] = lo + int(np.argmin(cost[y, lo:hi]))
    return np.arange(w)[None, :] < cut[:, None]

def join(a, b, o):
    keep_a = min_cut(a[:, -o:], b[:, :o])
    mid = np.where(keep_a[..., None], a[:, -o:], b[:, :o])
    return np.concatenate([a[:, :-o], mid, b[:, o:]], axis=1)

def make_world(base, o=40):
    flip = base[:, ::-1]
    strip = join(base, flip[:, W // 4:W - W // 6], o)
    keep_end = min_cut(strip[:, -o:], strip[:, :o])
    head = np.where(keep_end[..., None], strip[:, -o:], strip[:, :o])
    return np.concatenate([head, strip[:, o:-o]], axis=1)

def build(base, opts):
    rng = np.random.default_rng(7)
    speed = opts['andar']
    world = make_world(base) if speed else base
    ww = world.shape[1]
    if speed and ww % speed:
        world = world[:, :ww - ww % speed]
        ww = world.shape[1]
    T = ww // speed if speed else STILL_T
    light = hexc(opts['luz'])
    dim = tuple(light * 0.4)
    fy0, fy1 = (f * H for f in opts['neblina'])
    fogc = tuple(np.percentile(base[int(fy0):int(fy1)].reshape(-1, 3), 85, axis=0) * 1.15)
    lowc = tuple(np.percentile(base[int(fy1):].reshape(-1, 3), 70, axis=0) * 1.4)
    stars = [] if opts['sem_estrelas'] else [
        (x, y, rng.random(), int(rng.integers(1, 4)), world[y, x].copy(),
         world[y - 1:y + 2, x - 1:x + 2].reshape(-1, 3).min(0))
        for x, y in find_stars(world, H * 0.45)]
    flies = make_particles(rng, opts['vagalumes'], (fy0 - 30, fy1 + 10), (0, 1), k=(1, 2, 3), wob=(1, 3))
    spores = make_particles(rng, 40, (fy1 + 20, H + 4), (fy0 - 60, fy0 - 20), k=(1, 2), amp=(2, 6), drift=(-15, 15))
    if speed:
        fog_k = (-max(1, round(ww / 160)), -max(1, round(ww / 100)))
        fog_p = (ww / -fog_k[0], ww / -fog_k[1])
    else:
        fog_k, fog_p = (1, -1), (160, 110)

    def frame(t):
        off = speed * t
        img = world.copy()
        for x, y, ph, k, on, dark in stars:
            a = 0.5 + 0.5 * math.sin(TAU * (k * t / T + ph))
            img[y, x] = dark + (on - dark) * (0.25 + 0.75 * a)
        if speed:
            img = img[:, (np.arange(W) + off) % ww]
        fog(img, t, T, fy0 - 8, fy1, 0.45, fog_p[0], fogc, seed=1, k=fog_k[0])
        for p in spores:
            x, y, u = path(p, t, T)
            px(img, (x - off) % W, y, light, math.sin(math.pi * u) * (0.35 + 0.4 * p['r']))
        for p in flies:
            x, y = wander(p, t, T, 22, 10)
            x = (x - off) % W
            a = max(0.0, math.sin(TAU * (p['k'] * t / T + p['off'])))
            if a > 0.05:
                glow(img, x, y, 9, dim, a)
                px(img, x, y, light, a)
        fog(img, t, T, fy1 + 4, H + 16, 0.35, fog_p[1], lowc, seed=4, k=fog_k[1])
        return finish(img)
    return frame, T

def parse(argv):
    opts = dict(cores=32, neblina=(0.60, 0.80), luz='#c8f070', vagalumes=18, sem_estrelas=False,
                preview=False, andar=0)
    pos, i = [], 0
    while i < len(argv):
        a = argv[i]
        if a == '--preview':
            opts['preview'] = True
        elif a == '--sem-estrelas':
            opts['sem_estrelas'] = True
        elif a in ('--cores', '--vagalumes', '--andar'):
            opts[a[2:]] = int(argv[i + 1])
            i += 1
        elif a == '--neblina':
            opts['neblina'] = tuple(float(v) for v in argv[i + 1].split(','))
            i += 1
        elif a == '--luz':
            opts['luz'] = argv[i + 1]
            i += 1
        else:
            pos.append(a)
        i += 1
    return pos, opts

def main(argv):
    pos, opts = parse(argv)
    if len(pos) != 3:
        print(__doc__)
        return 1
    if opts['andar'] < 0:
        print('--andar precisa ser positivo')
        return 1
    ffmpeg, src, out = pos
    frame, T = build(pixelate(src, opts['cores']), opts)
    if opts['preview']:
        os.makedirs(out, exist_ok=True)
        name = os.path.join(out, os.path.splitext(os.path.basename(src))[0])
        return render(frame, T, None, ffmpeg, preview=name, shots=(0, T // 4, T // 2, T - 1))
    rc = render(frame, T, out, ffmpeg)
    print(f'{out}: rc={rc}', flush=True)
    return rc

if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
