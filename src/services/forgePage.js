import { RS_CLEAN_FONT_FACE, RS_CLEAN_FAMILY } from './overlayFont.js';
import { config } from '../config/env.js';

const FACE_HEIGHT = 154;

function buildDrumPage(pageTitle, jsonPath) {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<title>${pageTitle}</title>
<style>
${RS_CLEAN_FONT_FACE}
  html, body { margin: 0; width: 100vw; height: 100vh; background: transparent; overflow: hidden; }
  body {
    display: flex; align-items: center; justify-content: center;
    font-family: ${RS_CLEAN_FAMILY}; font-weight: 700; color: #fff;
    text-shadow: -2px 0 #000, 2px 0 #000, 0 -2px #000, 0 2px #000, -2px -2px #000, 2px 2px #000, -2px 2px #000, 2px -2px #000;
  }
  #stage {
    width: calc(100vw - 16px); height: ${FACE_HEIGHT}px; perspective: 900px;
    opacity: 0; transform: translateY(-40px) scale(.9);
    transition: opacity .35s, transform .45s cubic-bezier(.2,1.4,.4,1);
  }
  #stage.show { opacity: 1; transform: none; }
  #drum {
    position: relative; width: 100%; height: 100%; transform-style: preserve-3d;
    transform: translateZ(-${FACE_HEIGHT / 2}px) rotateX(0deg);
  }
  #drum.rolling { transition: transform .9s cubic-bezier(.45,.05,.3,1.15); }
  .face {
    position: absolute; inset: 0; box-sizing: border-box; height: ${FACE_HEIGHT}px;
    padding: 14px 22px; text-align: center; backface-visibility: hidden;
    background: rgba(0, 0, 0, 0.6);
  }
  .title { font-size: 38px; line-height: 46px; color: var(--tier); letter-spacing: 2px; }
  .face.fresh .title { animation: forgePulse 1s ease-in-out infinite alternate; }
  .line { font-size: 24px; line-height: 32px; margin-top: 4px; white-space: nowrap; overflow: hidden; }
  .line b { color: #ffd84a; }
  .item { font-size: 30px; line-height: 40px; margin-top: 4px; white-space: nowrap; overflow: hidden; color: var(--tier); }
  @keyframes forgePulse { from { transform: scale(1); } to { transform: scale(1.06); } }
</style>
</head>
<body>
<div id="stage">
  <div id="drum">
    <div class="face"><div class="title"></div><div class="line"><b class="player"></b> <span class="action"></span></div><div class="item"></div></div>
    <div class="face"><div class="title"></div><div class="line"><b class="player"></b> <span class="action"></span></div><div class="item"></div></div>
  </div>
</div>
<script>
  const RADIUS = ${FACE_HEIGHT / 2};
  const SHOW_MS = ${config.tuning.forge.showMs};
  const ROTATE_MS = ${config.tuning.forge.rotateMs};
  const MAX_FORGES = ${config.tuning.forge.maxShown};
  const COLORS = {
    comum: '#c9c5d8', incomum: '#6be08a', raro: '#58a8ff', epico: '#c77dff', lendario: '#ffb62e',
    evento: '#ff7a1a', imortal: '#ff2d3d', arcano: '#eb34b1', celestial: '#8fd3ff',
  };
  const stage = document.getElementById('stage');
  const drum = document.getElementById('drum');
  const faces = [...document.querySelectorAll('.face')];

  let list = [];
  let index = 0;
  const queue = [];
  let lastId = null;
  let lastBoot = null;
  let step = 0;
  let timer = null;

  function tierColor(rarity) {
    const key = String(rarity || '').normalize('NFD').replace(/[^a-zA-Z]/g, '').toLowerCase();
    return COLORS[key] || '#ffd84a';
  }

  function fit(el, max) {
    let size = max;
    el.style.fontSize = size + 'px';
    while (el.scrollWidth > el.clientWidth && size > 12) {
      size -= 1;
      el.style.fontSize = size + 'px';
    }
  }

  function fill(face, evt, fresh) {
    face.style.setProperty('--tier', tierColor(evt.rarity));
    face.querySelector('.title').textContent = evt.title;
    face.querySelector('.player').textContent = evt.player;
    face.querySelector('.action').textContent = evt.inputs ? 'fundiu ' + evt.count + ' ' + evt.inputs : 'dropou';
    face.querySelector('.item').textContent = evt.item + ' (' + evt.rarity + ')';
    fit(face.querySelector('.line'), 24);
    fit(face.querySelector('.item'), 30);
    face.classList.toggle('fresh', Boolean(fresh));
  }

  function place(face, n) {
    face.style.transform = 'rotateX(' + (-90 * n) + 'deg) translateZ(' + RADIUS + 'px)';
  }

  function setDrum(animate) {
    drum.classList.toggle('rolling', animate);
    drum.style.transform = 'translateZ(-' + RADIUS + 'px) rotateX(' + (90 * step) + 'deg)';
  }

  function showFirst(evt, fresh) {
    const face = faces[step % 2];
    place(face, step);
    fill(face, evt, fresh);
    setDrum(false);
    stage.classList.add('show');
  }

  function roll(evt, fresh) {
    faces[step % 2].classList.remove('fresh');
    step += 1;
    const face = faces[step % 2];
    place(face, step);
    fill(face, evt, fresh);
    void face.offsetWidth;
    setDrum(true);
  }

  function schedule(ms) {
    clearTimeout(timer);
    timer = setTimeout(tick, ms);
  }

  function tick() {
    const evt = queue.shift();
    if (evt) {
      list = [evt, ...list.filter((e) => e.id !== evt.id)].slice(0, MAX_FORGES);
      index = 0;
      roll(evt, true);
      schedule(SHOW_MS);
      return;
    }
    faces[step % 2].classList.remove('fresh');
    if (list.length > 1) {
      index = (index + 1) % list.length;
      roll(list[index], false);
    }
    schedule(ROTATE_MS);
  }

  function load(events) {
    list = events.slice(-MAX_FORGES).reverse();
    index = 0;
    lastId = events.reduce((max, e) => Math.max(max, e.id), 0);
    queue.length = 0;
  }

  async function poll() {
    try {
      const res = await fetch('${jsonPath}', { cache: 'no-store' });
      const { boot, events } = await res.json();
      if (lastId === null) {
        lastBoot = boot;
        load(events);
        if (list.length) { showFirst(list[0], true); schedule(SHOW_MS); }
      } else if (boot !== lastBoot) {
        lastBoot = boot;
        const hadNone = !list.length;
        load(events);
        if (hadNone && list.length) { showFirst(list[0], false); schedule(ROTATE_MS); }
      } else {
        for (const evt of events) {
          if (evt.id > lastId) { queue.push(evt); lastId = evt.id; }
        }
        if (queue.length && !list.length) {
          const evt = queue.shift();
          list = [evt];
          showFirst(evt, true);
          schedule(SHOW_MS);
        } else if (queue.length && !faces[step % 2].classList.contains('fresh')) {
          schedule(0);
        }
      }
    } catch {}
    setTimeout(poll, ${config.tuning.poll.forge});
  }
  poll();
</script>
</body>
</html>
`;
}

export const FORGE_HTML = buildDrumPage('Forja', '/__bridge/forja.json');
export const DROP_HTML = buildDrumPage('Drops', '/__bridge/drops.json');
