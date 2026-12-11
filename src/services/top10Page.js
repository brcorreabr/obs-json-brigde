import { RS_CLEAN_FONT_FACE, RS_CLEAN_FAMILY } from './overlayFont.js';

export const TOP10_HTML = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<title>Top Jogadores</title>
<style>
${RS_CLEAN_FONT_FACE}
  html, body { margin: 0; background: transparent; overflow: hidden; }
  body {
    font-family: ${RS_CLEAN_FAMILY};
    font-weight: 700; color: #fff;
    text-shadow: -2px 0 #000, 2px 0 #000, 0 -2px #000, 0 2px #000, -2px -2px #000, 2px 2px #000, -2px 2px #000, 2px -2px #000;
  }
  .panel {
    box-sizing: border-box; width: 100vw; height: 100vh; padding: 14px 18px 12px;
    display: flex; flex-direction: column;
    background: rgba(0, 0, 0, 0.6);
    box-shadow: inset 0 0 0 4px #3a2f5e, inset 0 0 0 6px #120e22;
  }
  .title { position: relative; display: flex; justify-content: center; align-items: center; margin-bottom: 8px; }
  .title h1 { margin: 0; font-size: 32px; color: #ffd84a; letter-spacing: 1px; text-align: center; }
  .classes { display: flex; justify-content: center; gap: 22px; font-size: 18px; margin: -2px 0 10px; }
  .classes b { font-weight: 700; }
  .dots { position: absolute; right: 0; display: flex; gap: 6px; }
  .dot { width: 10px; height: 10px; background: #3a2f5e; box-shadow: 0 0 0 2px #000; transition: background .3s; }
  .dot.on { background: #ffd84a; }
  .head, .row { display: grid; grid-template-columns: 46px 1fr 74px 84px 92px; align-items: center; column-gap: 8px; padding: 0 8px; }
  .head.duel, .list.duel .row { grid-template-columns: 46px 1fr 64px 64px 64px; }
  .streak { color: #ffd84a; text-align: center; }
  .head[hidden] { display: none; }
  .classes.off { visibility: hidden; }
  .wins { color: #4ade5a; text-align: center; }
  .losses { color: #ff4a4a; text-align: center; }
  .head { font-size: 16px; color: #9d92d6; padding-bottom: 6px; border-bottom: 2px solid #3a2f5e; }
  .rows { position: relative; flex: 1; overflow: hidden; margin-top: 4px; }
  .list { position: absolute; inset: 0; display: flex; flex-direction: column; }
  .row {
    flex: 1; font-size: 23px; white-space: nowrap;
    transition: transform .45s cubic-bezier(.2,.8,.2,1), opacity .45s;
    transition-delay: calc(160ms + var(--i) * 35ms);
  }
  .row:nth-child(even) { background: rgba(255,255,255,.05); }
  .list.enter .row { transform: translateX(70px); opacity: 0; }
  .list.leave .row { transform: translateX(-70px); opacity: 0; transition-delay: calc(var(--i) * 35ms); }
  .rank { color: #cfc6ff; }
  .name { overflow: hidden; text-overflow: ellipsis; }
  .alive { color: #4ade5a; }
  .dead { color: #ff4a4a; }
  .level, .fc, .status { text-align: center; }
  .level { color: #cfc6ff; }
  .fc { color: #ffd84a; }
  .msg { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; font-size: 24px; color: #cfc6ff; z-index: 1; }
  .msg[hidden] { display: none; }
  .forges { margin-top: 8px; padding-top: 8px; border-top: 2px solid #3a2f5e; text-align: center; }
  .forges .total { font-size: 20px; color: #ffd84a; }
  .forges .tiers { display: flex; flex-wrap: wrap; justify-content: center; gap: 4px 16px; font-size: 17px; margin-top: 3px; }
  .forges .tiers:empty { display: none; }
</style>
</head>
<body>
<div class="panel">
  <div class="title"><h1 id="title">TOP JOGADORES</h1><div class="dots" id="dots"></div></div>
  <div class="classes" id="classes"></div>
  <div class="head" id="headPlayers"><span>#</span><span>NICK</span><span style="text-align:center">LEVEL</span><span style="text-align:center">FC</span><span style="text-align:center">STATUS</span></div>
  <div class="head duel" id="headDuel" hidden><span>#</span><span>NICK</span><span style="text-align:center">VIT</span><span style="text-align:center">DER</span><span style="text-align:center">SEQ</span></div>
  <div class="rows" id="rows"><div class="msg" id="msg">Aguardando o overlay...</div></div>
  <div class="forges"><div class="total" id="forgeTotal">ITENS FORJADOS NA LIVE: 0</div><div class="tiers" id="forgeTiers"></div></div>
</div>
<script>
  const PAGE_SIZE = 6;
  const PAGE_MS = 8000;
  const POLL_MS = 2000;
  const CLASS_COLORS = { warrior: '#ff4a4a', archer: '#4ade5a', cleric: '#ffd84a' };

  const rowsEl = document.getElementById('rows');
  const dotsEl = document.getElementById('dots');
  const msgEl = document.getElementById('msg');
  const classesEl = document.getElementById('classes');
  const CLASS_LABELS = [['archer', 'Arqueiros'], ['cleric', 'Clérigos'], ['warrior', 'Guerreiros']];
  const TIER_COLORS = {
    comum: '#c9cbe8', incomum: '#5ee07a', raro: '#5b8cff', epico: '#b45cff', lendario: '#ffb52e',
    evento: '#ff6a1a', imortal: '#ff3348', arcano: '#ff3399', celestial: '#a8dcff',
  };
  const tierColor = (r) => TIER_COLORS[String(r || '').normalize('NFD').replace(/[^a-zA-Z]/g, '').toLowerCase()] || '#fff';
  const forgeTotalEl = document.getElementById('forgeTotal');
  const forgeTiersEl = document.getElementById('forgeTiers');
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

  function renderForges(f) {
    if (!f) return;
    forgeTotalEl.textContent = 'ITENS FORJADOS NA LIVE: ' + (f.total || 0);
    forgeTiersEl.innerHTML = (f.byRarity || []).map((t) =>
      '<span style="color:' + tierColor(t.rarity) + '">' + esc(t.rarity) + ': <b>' + t.count + '</b></span>').join('');
  }

  let players = [];
  let duels = [];
  let view = 'players';
  let status = 'waiting';
  let receivedAt = 0;
  let page = 0;
  let current = null;

  const pageCount = () => Math.max(1, Math.ceil(players.length / PAGE_SIZE));

  function pageItems(p) {
    const start = Math.max(0, Math.min(p * PAGE_SIZE, players.length - PAGE_SIZE));
    return players.slice(start, start + PAGE_SIZE).map((pl, i) => [start + i, pl]);
  }

  function formatTime(seconds) {
    const s = Math.ceil(seconds);
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }

  function makeList() {
    const list = document.createElement('div');
    list.className = view === 'duels' ? 'list duel' : 'list';
    for (let i = 0; i < PAGE_SIZE; i += 1) {
      const row = document.createElement('div');
      row.className = 'row';
      row.style.setProperty('--i', i);
      row.innerHTML = view === 'duels'
        ? '<span class="rank"></span><span class="name"></span><span class="wins"></span><span class="losses"></span><span class="streak"></span>'
        : '<span class="rank"></span><span class="name"></span><span class="level"></span><span class="fc"></span><span class="status"></span>';
      list.appendChild(row);
    }
    return list;
  }

  function fillDuels(list) {
    [...list.children].forEach((row, i) => {
      const [rank, name, winsEl, lossesEl, streakEl] = row.children;
      const d = duels[i];
      if (!d) {
        rank.textContent = name.textContent = winsEl.textContent = lossesEl.textContent = streakEl.textContent = '';
        return;
      }
      rank.textContent = (i + 1) + 'º';
      name.textContent = d.name;
      name.style.color = CLASS_COLORS[d.cls] || '#fff';
      winsEl.textContent = d.wins;
      lossesEl.textContent = d.losses;
      streakEl.textContent = d.streak || 0;
    });
  }

  function fillList(list) {
    if (list.classList.contains('duel')) { fillDuels(list); return; }
    const items = pageItems(page);
    const elapsed = (Date.now() - receivedAt) / 1000;
    [...list.children].forEach((row, i) => {
      const [rank, name, levelEl, fcEl, statusEl] = row.children;
      const item = items[i];
      if (!item) {
        rank.textContent = name.textContent = levelEl.textContent = fcEl.textContent = statusEl.textContent = '';
        return;
      }
      const [pos, pl] = item;
      const left = (pl.reviveIn || 0) - elapsed;
      rank.textContent = (pos + 1) + 'º';
      name.textContent = pl.name;
      name.style.color = CLASS_COLORS[pl.cls] || '#fff';
      levelEl.textContent = pl.level ?? '?';
      fcEl.textContent = pl.fc ?? '?';
      statusEl.textContent = left > 0 ? formatTime(left) : 'VIVO';
      statusEl.className = 'status ' + (left > 0 ? 'dead' : 'alive');
    });
  }

  function renderDots() {
    const count = pageCount() + (duels.length ? 1 : 0);
    const on = view === 'duels' ? count - 1 : page;
    dotsEl.innerHTML = count > 1
      ? Array.from({ length: count }, (_, i) => '<span class="dot' + (i === on ? ' on' : '') + '"></span>').join('')
      : '';
  }

  function renderClasses() {
    classesEl.innerHTML = CLASS_LABELS.map(([cls, label]) => {
      const count = players.filter((pl) => pl.cls === cls).length;
      return '<span style="color:' + CLASS_COLORS[cls] + '">' + label + ': <b>' + count + '</b></span>';
    }).join('');
  }

  function render() {
    renderClasses();
    msgEl.hidden = view === 'duels' || players.length > 0;
    msgEl.textContent = status === 'offline' ? 'Live offline' : 'Aguardando o overlay...';
    if (!current) {
      current = makeList();
      rowsEl.appendChild(current);
    }
    fillList(current);
  }

  function showPage(next, nextView = 'players') {
    page = next;
    view = nextView;
    const isDuels = view === 'duels';
    document.getElementById('title').textContent = isDuels ? 'TOP DUELOS' : 'TOP JOGADORES';
    document.getElementById('headPlayers').hidden = isDuels;
    document.getElementById('headDuel').hidden = !isDuels;
    classesEl.classList.toggle('off', isDuels);
    msgEl.hidden = isDuels || players.length > 0;
    const old = current;
    current = makeList();
    current.classList.add('enter');
    fillList(current);
    rowsEl.appendChild(current);
    void current.offsetWidth;
    current.classList.remove('enter');
    if (old) {
      old.classList.add('leave');
      setTimeout(() => old.remove(), 1000);
    }
    renderDots();
  }

  async function poll() {
    try {
      const response = await fetch('top10.json', { cache: 'no-store' });
      const data = await response.json();
      players = Array.isArray(data.players) ? data.players : [];
      duels = Array.isArray(data.duels) ? data.duels : [];
      status = data.status;
      renderForges(data.forges);
      receivedAt = Date.now();
      if (view === 'duels' ? !duels.length : page >= pageCount()) showPage(0);
      renderDots();
      render();
    } catch {
    } finally {
      setTimeout(poll, POLL_MS);
    }
  }

  setInterval(() => { if (current) fillList(current); }, 250);
  function nextView() {
    if (view === 'duels') showPage(0);
    else if (page + 1 < pageCount()) showPage(page + 1);
    else if (duels.length) showPage(0, 'duels');
    else if (pageCount() > 1) showPage(0);
  }
  setInterval(nextView, PAGE_MS);
  poll();
</script>
</body>
</html>
`;
