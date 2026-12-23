import { RS_CLEAN_FONT_FACE, RS_CLEAN_FAMILY } from './overlayFont.js';
import { config } from '../config/env.js';

// Painel da zona (/__bridge/zona): zona-onda, nome da zona, ondas da zona (a 10ª é o
// chefe) e heróis vivos. Durante um evento especial (ou raid) mostra o evento no lugar.
export const ZONE_INFO_HTML = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<title>Zona</title>
<style>
${RS_CLEAN_FONT_FACE}
  html, body { margin: 0; background: transparent; overflow: hidden; }
  body {
    font-family: ${RS_CLEAN_FAMILY}; font-weight: 700; color: #fff;
    text-shadow: -2px 0 #000, 2px 0 #000, 0 -2px #000, 0 2px #000, -2px -2px #000, 2px 2px #000, -2px 2px #000, 2px -2px #000;
  }
  #box {
    margin: 8px; padding: 14px 20px 16px; background: rgba(12, 10, 24, 0.72);
    border: 2px solid rgba(255, 255, 255, 0.12); border-radius: 10px;
    transition: opacity .4s; --accent: #ffd84a;
  }
  #box.hidden { opacity: 0; }
  #box.event { border-color: var(--accent); box-shadow: 0 0 18px -4px var(--accent); }
  .title { font-size: 40px; line-height: 46px; letter-spacing: 1px; white-space: nowrap; }
  .title b { color: var(--accent); }
  #box.event .title { color: var(--accent); }
  .sub { font-size: 22px; line-height: 28px; color: #c9cbe8; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  #waves { display: flex; gap: 8px; margin-top: 12px; }
  #waves i { flex: 1; height: 22px; background: #3c3550; border: 2px solid #000; }
  #waves i.done { background: #ffd54a; }
  #waves i.now { animation: blink .66s steps(1) infinite; }
  #waves i.boss { background: #5a2f3a; }
  #waves i.boss.done { background: #ff6a5a; }
  #waves i.boss.now { animation-name: blinkBoss; }
  @keyframes blink { 0% { background: #8fd0ff; } 50% { background: #fff; } }
  @keyframes blinkBoss { 0% { background: #ff8a7a; } 50% { background: #fff; } }
  #alive { margin-top: 10px; font-size: 26px; text-align: center; color: #8fe3a0; letter-spacing: 1px; }
  #alive.none { color: #6c6684; }
  .pop { animation: pop .5s ease-out; }
  @keyframes pop { from { transform: scale(1.12); } to { transform: scale(1); } }
</style>
</head>
<body>
<div id="box" class="hidden">
  <div class="title" id="title"></div>
  <div class="sub" id="sub"></div>
  <div id="waves"></div>
  <div id="alive"></div>
</div>
<script>
  const WAVES = 10;
  const $ = (id) => document.getElementById(id);
  let lastTitle = '';

  function render(data) {
    const box = $('box');
    if (data.status !== 'live' || (!data.zone && !data.event)) {
      box.classList.add('hidden');
      return;
    }
    box.classList.remove('hidden');
    const ev = data.event;
    box.classList.toggle('event', Boolean(ev));
    box.style.setProperty('--accent', ev ? ev.color : '#ffd84a');

    let titleText;
    if (ev) {
      titleText = ev.text;
      $('title').textContent = ev.text;
      $('sub').textContent = ev.sub || '';
    } else {
      titleText = 'ZONA ' + data.zone + '-' + (data.wave || 1);
      $('title').replaceChildren('ZONA ', Object.assign(document.createElement('b'), { textContent: data.zone + '-' + (data.wave || 1) }));
      $('sub').textContent = data.zoneName || '';
    }
    $('sub').style.display = $('sub').textContent ? '' : 'none';
    if (titleText !== lastTitle) {
      $('title').classList.remove('pop');
      void $('title').offsetWidth;
      $('title').classList.add('pop');
      lastTitle = titleText;
    }

    const waves = $('waves');
    waves.style.display = ev ? 'none' : '';
    if (!ev) {
      const wave = data.wave || 1;
      const cells = [];
      for (let i = 1; i <= WAVES; i++) {
        const cell = document.createElement('i');
        if (i === WAVES) cell.classList.add('boss');
        if (i < wave || (i === wave && data.cleared)) cell.classList.add('done');
        else if (i === wave) cell.classList.add('now');
        cells.push(cell);
      }
      waves.replaceChildren(...cells);
    }

    const alive = $('alive');
    if (Number.isFinite(data.alive)) {
      alive.style.display = '';
      alive.textContent = 'HERÓIS VIVOS: ' + data.alive;
      alive.classList.toggle('none', data.alive === 0);
    } else {
      alive.style.display = 'none';
    }
  }

  async function poll() {
    try {
      const res = await fetch('/__bridge/zona.json', { cache: 'no-store' });
      render(await res.json());
    } catch {}
    setTimeout(poll, ${config.tuning.poll.zoneInfo});
  }
  poll();
</script>
</body>
</html>
`;
