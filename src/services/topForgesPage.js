import { RS_CLEAN_FONT_FACE, RS_CLEAN_FAMILY } from './overlayFont.js';
import { config } from '../config/env.js';

const makeTopPage = ({ title, json, column, empty }) => `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<title>${title}</title>
<style>
${RS_CLEAN_FONT_FACE}
  html, body { margin: 0; background: transparent; overflow: hidden; }
  body {
    font-family: ${RS_CLEAN_FAMILY}; font-weight: 700; color: #fff;
    text-shadow: -2px 0 #000, 2px 0 #000, 0 -2px #000, 0 2px #000, -2px -2px #000, 2px 2px #000, -2px 2px #000, 2px -2px #000;
  }
  .panel {
    box-sizing: border-box; width: 100vw; height: 100vh; padding: 14px 18px 12px;
    display: flex; flex-direction: column;
    background: rgba(0, 0, 0, 0.6);
  }
  .title { position: relative; display: flex; justify-content: center; align-items: baseline; gap: 14px; margin-bottom: 8px; }
  .title h1 { margin: 0; font-size: 32px; color: #ffd84a; letter-spacing: 1px; }
  .title span { font-size: 20px; color: #cfc6ff; }
  .dots { position: absolute; right: 0; top: 50%; transform: translateY(-50%); display: flex; gap: 6px; }
  .dot { width: 10px; height: 10px; background: #3a2f5e; box-shadow: 0 0 0 2px #000; transition: background .3s; }
  .dot.on { background: #ffd84a; }
  .head, .row { display: grid; grid-template-columns: 46px 1fr 70px 1.3fr; align-items: center; column-gap: 10px; padding: 0 8px; }
  .head { font-size: 16px; color: #9d92d6; padding-bottom: 6px; border-bottom: 2px solid #ffd84a; }
  .rows { position: relative; flex: 1; display: flex; flex-direction: column; margin-top: 4px; }
  .row { flex: 1 1 0; min-height: 0; font-size: 22px; line-height: 1.1; white-space: nowrap; transition: transform .4s cubic-bezier(.2,.8,.2,1), opacity .4s; transition-delay: calc(var(--i) * 40ms); }
  .rows.leave .row { transform: translateX(-60px); opacity: 0; }
  .rows.enter .row { transform: translateX(60px); opacity: 0; transition: none; }
  .row:nth-child(even) { background: rgba(255,255,255,.05); }
  .row.new { animation: pop .7s ease-out; }
  @keyframes pop { from { background: rgba(255, 216, 74, .35); } }
  .rank { color: #cfc6ff; }
  .name, .best { overflow: hidden; text-overflow: ellipsis; }
  .count { text-align: center; color: #ffd84a; }
  .best { font-size: 19px; }
  .msg { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; font-size: 24px; color: #cfc6ff; }
  .msg[hidden] { display: none; }
</style>
</head>
<body>
<div class="panel">
  <div class="title"><h1 id="heading">${title.toUpperCase()}</h1><span id="total"></span><div class="dots" id="dots"></div></div>
  <div class="head"><span>#</span><span>NICK</span><span style="text-align:center">${column}</span><span>MELHOR ITEM</span></div>
  <div class="rows" id="rows"><div class="msg" id="msg">${empty}</div></div>
</div>
<script>
  const ROWS = 5;
  const POLL_MS = ${config.tuning.poll.topForges};
  const PAGE_MS = 15000;
  const COLORS = {
    comum: '#c9c5d8', incomum: '#6be08a', raro: '#58a8ff', epico: '#c77dff', lendario: '#ffb62e',
    evento: '#ff7a1a', imortal: '#ff2d3d', arcano: '#eb34b1', celestial: '#8fd3ff',
  };
  const tierColor = (r) => COLORS[String(r || '').normalize('NFD').replace(/[^a-zA-Z]/g, '').toLowerCase()] || '#fff';
  const rowsEl = document.getElementById('rows');
  const msgEl = document.getElementById('msg');
  const totalEl = document.getElementById('total');
  const dotsEl = document.getElementById('dots');
  const headingEl = document.getElementById('heading');
  const TITLE = '${title.toUpperCase()}';
  const RAID_TITLE = 'DROPS DE RAID';
  const EMPTY_PAGE = { key: 'main', title: TITLE, total: 0, players: [], start: 0 };
  // Cada página é um pedaço de uma seção: a lista principal e, se houver, a lista de raid.
  let pages = [];
  let page = 0;
  const last = new Map();

  function buildPages(data) {
    const sections = [{ key: 'main', title: TITLE, total: data.total, players: Array.isArray(data.players) ? data.players : [] }];
    if (data.raid && Array.isArray(data.raid.players) && data.raid.players.length) {
      sections.push({ key: 'raid', title: RAID_TITLE, total: data.raid.total, players: data.raid.players });
    }
    const out = [];
    for (const s of sections) {
      if (!s.players.length && sections.length > 1) continue;
      const n = Math.max(1, Math.ceil(s.players.length / ROWS));
      for (let i = 0; i < n; i += 1) out.push({ ...s, start: i * ROWS });
    }
    return out;
  }

  const rows = [];
  for (let i = 0; i < ROWS; i += 1) {
    const row = document.createElement('div');
    row.className = 'row';
    row.style.setProperty('--i', i);
    row.innerHTML = '<span class="rank"></span><span class="name"></span><span class="count"></span><span class="best"></span>';
    rowsEl.appendChild(row);
    rows.push(row);
  }

  const pageCount = () => Math.max(1, pages.length);

  function renderDots() {
    const count = pageCount();
    if (count < 2) { dotsEl.innerHTML = ''; return; }
    if (dotsEl.children.length !== count) {
      dotsEl.innerHTML = '';
      for (let i = 0; i < count; i += 1) dotsEl.appendChild(Object.assign(document.createElement('div'), { className: 'dot' }));
    }
    [...dotsEl.children].forEach((d, i) => d.classList.toggle('on', i === page));
  }

  function fill(flash) {
    const cur = pages[page] || EMPTY_PAGE;
    headingEl.textContent = cur.title;
    totalEl.textContent = cur.total ? cur.total + ' na live' : '';
    msgEl.hidden = cur.players.length > 0;
    rows.forEach((row, i) => {
      const [rank, name, count, best] = row.children;
      const idx = cur.start + i;
      const p = cur.players[idx];
      row.classList.remove('new');
      if (!p) {
        rank.textContent = name.textContent = count.textContent = best.textContent = '';
        return;
      }
      if (flash && flash.has(cur.key + ':' + String(p.player).toLowerCase())) { void row.offsetWidth; row.classList.add('new'); }
      rank.textContent = (idx + 1) + 'º';
      name.textContent = p.player;
      count.textContent = p.count;
      best.textContent = p.best ? p.best.item : '';
      best.style.color = tierColor(p.best && p.best.rarity);
    });
    renderDots();
  }

  function render(data) {
    pages = buildPages(data);
    const flash = new Set();
    for (const s of pages) {
      if (s.start !== 0) continue;
      for (const p of s.players) {
        const key = s.key + ':' + String(p.player).toLowerCase();
        if (last.has(key) && last.get(key) < p.count) flash.add(key);
        last.set(key, p.count);
      }
    }
    if (page >= pageCount()) page = 0;
    fill(flash);
  }

  function nextPage() {
    if (pageCount() < 2) { page = 0; return; }
    rowsEl.classList.add('leave');
    setTimeout(() => {
      page = (page + 1) % pageCount();
      rowsEl.classList.remove('leave');
      rowsEl.classList.add('enter');
      fill();
      void rowsEl.offsetWidth;
      rowsEl.classList.remove('enter');
    }, 450);
  }
  setInterval(nextPage, PAGE_MS);

  async function poll() {
    try {
      const response = await fetch('${json}', { cache: 'no-store' });
      render(await response.json());
    } catch {
    } finally {
      setTimeout(poll, POLL_MS);
    }
  }
  poll();
</script>
</body>
</html>
`;

export const TOP_FORGES_HTML = makeTopPage({
  title: 'Top Forjas', json: 'top-forjas.json', column: 'FORJAS', empty: 'Nenhuma forja ainda nesta live.',
});

export const TOP_DROPS_HTML = makeTopPage({
  title: 'Top Drops', json: 'top-drops.json', column: 'DROPS', empty: 'Nenhum drop ainda nesta live.',
});
