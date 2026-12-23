import { RS_CLEAN_FONT_FACE, RS_CLEAN_FAMILY } from './overlayFont.js';
import { config } from '../config/env.js';

export const LIVE_TOTALS_HTML = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<title>Forjas da live</title>
<style>
${RS_CLEAN_FONT_FACE}
  html, body { margin: 0; background: transparent; overflow: hidden; }
  body {
    font-family: ${RS_CLEAN_FAMILY}; font-weight: 700; color: #fff;
    text-shadow: -2px 0 #000, 2px 0 #000, 0 -2px #000, 0 2px #000, -2px -2px #000, 2px 2px #000, -2px 2px #000, 2px -2px #000;
  }
  #box {
    margin: 8px; padding: 14px 20px; background: rgba(0, 0, 0, 0.6);
  }
  .head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
  .title { font-size: 28px; color: #ffd84a; letter-spacing: 1px; }
  #total { font-size: 46px; line-height: 50px; }
  #total.bump { animation: bump .6s ease-out; }
  @keyframes bump { from { transform: scale(1.35); color: #ffd84a; } to { transform: scale(1); } }
  #rarities { display: flex; flex-wrap: wrap; gap: 6px 14px; margin-top: 6px; font-size: 20px; }
  #rarities span { color: var(--tier); white-space: nowrap; }
  .label { margin-top: 10px; font-size: 18px; color: #c9cbe8; letter-spacing: 1px; }
  #top div { font-size: 22px; line-height: 30px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  #top b { color: #ffd84a; }
  #best { font-size: 22px; line-height: 30px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--tier); }
  #best b { color: #ffd84a; }
  .empty { font-size: 20px; color: #c9cbe8; margin-top: 8px; }
</style>
</head>
<body>
<div id="box">
  <div class="head"><div class="title">FORJAS NA LIVE</div><div id="total">0</div></div>
  <div id="rarities"></div>
  <div id="details">
    <div class="label">MAIS FORJARAM</div>
    <div id="top"></div>
    <div class="label">MELHOR FORJA</div>
    <div id="best"></div>
  </div>
  <div class="empty" id="empty">Nenhuma forja ainda nesta live.</div>
</div>
<script>
  const COLORS = {
    comum: '#c9c5d8', incomum: '#6be08a', raro: '#58a8ff', epico: '#c77dff', lendario: '#ffb62e',
    evento: '#ff7a1a', imortal: '#ff2d3d', arcano: '#eb34b1', celestial: '#8fd3ff',
  };
  const MEDALS = ['1º', '2º', '3º'];
  const $ = (id) => document.getElementById(id);
  let lastTotal = null;

  function tierColor(rarity) {
    const key = String(rarity || '').normalize('NFD').replace(/[^a-zA-Z]/g, '').toLowerCase();
    return COLORS[key] || '#ffd84a';
  }

  function el(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function render(data) {
    const total = Number(data.total) || 0;
    $('total').textContent = total;
    if (lastTotal !== null && total > lastTotal) {
      $('total').classList.remove('bump');
      void $('total').offsetWidth;
      $('total').classList.add('bump');
    }
    lastTotal = total;
    $('details').style.display = total ? '' : 'none';
    $('empty').style.display = total ? 'none' : '';

    $('rarities').replaceChildren(...(data.byRarity || []).map((r) => {
      const span = el('span', r.count + ' ' + r.rarity);
      span.style.setProperty('--tier', tierColor(r.rarity));
      return span;
    }));

    $('top').replaceChildren(...(data.top || []).map((p, i) => {
      const row = el('div', MEDALS[i] + ' ');
      row.append(el('b', p.player), ' ' + p.count + (p.count === 1 ? ' forja' : ' forjas'));
      return row;
    }));

    const best = data.best;
    $('best').replaceChildren();
    if (best) {
      $('best').style.setProperty('--tier', tierColor(best.rarity));
      $('best').append(el('b', best.player), ' ' + best.item + ' (' + best.rarity + ')');
    }
  }

  async function poll() {
    try {
      const res = await fetch('/__bridge/forjas-live.json', { cache: 'no-store' });
      render(await res.json());
    } catch {}
    setTimeout(poll, ${config.tuning.poll.liveTotals});
  }
  poll();
</script>
</body>
</html>
`;
