import { RS_CLEAN_FONT_FACE, RS_CLEAN_FAMILY } from './overlayFont.js';
import { config } from '../config/env.js';

// Gráfico de linha das últimas runs: cada ponto é onde a run terminou (12-6 = 12.6).
export const RUNS_HTML = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<title>Últimas runs</title>
<style>
${RS_CLEAN_FONT_FACE}
  html, body { margin: 0; background: transparent; overflow: hidden; }
  body {
    font-family: ${RS_CLEAN_FAMILY}; font-weight: 700; color: #fff;
    text-shadow: -2px 0 #000, 2px 0 #000, 0 -2px #000, 0 2px #000, -2px -2px #000, 2px 2px #000, -2px 2px #000, 2px -2px #000;
  }
  #box { margin: 8px; padding: 12px 18px 10px; background: rgba(0, 0, 0, 0.6); }
  .head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
  .title { font-size: 26px; color: #ffd84a; letter-spacing: 1px; }
  #stats { font-size: 18px; color: #c9cbe8; white-space: nowrap; }
  #stats b { color: #fff; }
  svg { display: block; width: 100%; height: auto; margin-top: 6px; overflow: visible; }
  svg text { font-family: ${RS_CLEAN_FAMILY}; font-weight: 700; paint-order: stroke; stroke: #000; stroke-width: 4px; stroke-linejoin: round; }
  .grid { stroke: rgba(255, 255, 255, 0.14); stroke-width: 1; }
  .axis { fill: #c9cbe8; font-size: 16px; }
  .line { fill: none; stroke: #ffd84a; stroke-width: 4; stroke-linejoin: round; stroke-linecap: round; }
  .area { fill: rgba(255, 216, 74, 0.12); }
  .dot { fill: #ffd84a; stroke: #000; stroke-width: 2; }
  .dot.best { fill: #6be08a; }
  .dot.last { fill: #fff; }
  .label { fill: #fff; font-size: 15px; text-anchor: middle; }
  .label.best { fill: #6be08a; }
  .empty { font-size: 20px; color: #c9cbe8; margin-top: 8px; }
</style>
</head>
<body>
<div id="box">
  <div class="head"><div class="title">ÚLTIMAS RUNS</div><div id="stats"></div></div>
  <svg id="chart" viewBox="0 0 640 260" role="img" aria-label="Rodada em que cada run terminou"></svg>
  <div class="empty" id="empty">Nenhuma run registrada ainda.</div>
</div>
<script>
  const NS = 'http://www.w3.org/2000/svg';
  const W = 640, H = 260;
  const PAD = { left: 40, right: 16, top: 26, bottom: 14 };
  const $ = (id) => document.getElementById(id);
  let lastKey = '';

  function node(tag, attrs, text) {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (text !== undefined) n.textContent = text;
    return n;
  }

  // 16,7 vira 16-7; 16,0 vira 15-10 (onda 10 da rodada anterior), igual aos rótulos dos pontos.
  const fmt = (v) => {
    const t = Math.round(v * 10);
    let zone = Math.floor(t / 10);
    let wave = t % 10;
    if (wave === 0) { zone -= 1; wave = 10; }
    return zone + '-' + wave;
  };

  function render(data) {
    const runs = (data && data.runs) || [];
    const key = JSON.stringify(runs);
    if (key === lastKey) return;
    lastKey = key;

    const svg = $('chart');
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    $('empty').style.display = runs.length ? 'none' : 'block';
    svg.style.display = runs.length ? 'block' : 'none';
    if (!runs.length) { $('stats').textContent = ''; return; }

    const values = runs.map((r) => r.value);
    const best = Math.max.apply(null, values);
    const avg = values.reduce((a, b) => a + b, 0) / values.length;
    $('stats').innerHTML = '';
    const parts = [['MÉDIA ', fmt(avg)], ['  RECORDE ', fmt(best)]];
    for (const p of parts) {
      $('stats').appendChild(document.createTextNode(p[0]));
      const b = document.createElement('b');
      b.textContent = p[1];
      $('stats').appendChild(b);
    }

    let min = Math.floor(Math.min.apply(null, values));
    let max = Math.ceil(best);
    if (max === best) max += 1;
    if (max - min < 2) min = Math.max(0, max - 2);
    const step = Math.max(1, Math.ceil((max - min) / 6));

    const plotW = W - PAD.left - PAD.right;
    const plotH = H - PAD.top - PAD.bottom;
    const x = (i) => PAD.left + (runs.length === 1 ? plotW / 2 : (i * plotW) / (runs.length - 1));
    const y = (v) => PAD.top + plotH - ((v - min) / (max - min)) * plotH;

    for (let r = min; r <= max; r += step) {
      svg.appendChild(node('line', { class: 'grid', x1: PAD.left, x2: W - PAD.right, y1: y(r), y2: y(r) }));
      svg.appendChild(node('text', { class: 'axis', x: PAD.left - 8, y: y(r) + 5, 'text-anchor': 'end' }, String(r)));
    }

    const pts = runs.map((r, i) => [x(i), y(r.value)]);
    const path = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
    if (pts.length > 1) {
      const base = (PAD.top + plotH).toFixed(1);
      svg.appendChild(node('path', { class: 'area', d: path + ' L' + pts[pts.length - 1][0].toFixed(1) + ' ' + base + ' L' + pts[0][0].toFixed(1) + ' ' + base + ' Z' }));
      svg.appendChild(node('path', { class: 'line', d: path }));
    }

    const bestIndex = values.lastIndexOf(best);
    runs.forEach((r, i) => {
      const isBest = i === bestIndex;
      const isLast = i === runs.length - 1;
      const cls = 'dot' + (isBest ? ' best' : isLast ? ' last' : '');
      svg.appendChild(node('circle', { class: cls, cx: pts[i][0], cy: pts[i][1], r: isBest || isLast ? 7 : 5 }));
      // Nas pontas, alinha o rótulo para dentro para não cobrir os números do eixo.
      const anchor = runs.length > 1 && i === 0 ? 'start' : runs.length > 1 && isLast ? 'end' : 'middle';
      const lx = pts[i][0] + (anchor === 'start' ? -6 : anchor === 'end' ? 6 : 0);
      svg.appendChild(node('text', { class: 'label' + (isBest ? ' best' : ''), x: lx, y: pts[i][1] - 12, style: 'text-anchor:' + anchor }, r.zone + '-' + r.wave));
    });
  }

  async function poll() {
    try {
      const res = await fetch('runs.json', { cache: 'no-store' });
      if (res.ok) render(await res.json());
    } catch (e) {}
  }

  poll();
  setInterval(poll, ${config.tuning.poll.runs});
</script>
</body>
</html>
`;
