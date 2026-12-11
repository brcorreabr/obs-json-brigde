import { RS_CLEAN_FONT_FACE, RS_CLEAN_FAMILY } from './overlayFont.js';

const TEXT_OUTLINE = '-2px 0 #000, 2px 0 #000, 0 -2px #000, 0 2px #000, -2px -2px #000, 2px 2px #000, -2px 2px #000, 2px -2px #000';

const FRAME_CSS = [
  'html, body, body * { background: transparent !important; background-color: transparent !important; border-color: transparent !important; box-shadow: none !important; clip-path: none !important; }',
  'html, body { margin: 0 !important; overflow: hidden !important; }',
  'body * { visibility: hidden !important; }',
  'canvas[width="224"] { visibility: visible !important; position: fixed !important; top: 72px !important; left: 18px !important; right: auto !important; bottom: auto !important; margin: 0 !important; width: 448px !important; height: 448px !important; z-index: 2147483646 !important; }',
].join('\n');

export const CHARACTER_HTML = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<title>Personagem</title>
<style>
${RS_CLEAN_FONT_FACE}
  html, body { margin: 0; width: 100vw; height: 100vh; overflow: hidden; }
  body {
    background: rgba(0, 0, 0, 0.6);
    font-family: ${RS_CLEAN_FAMILY}; font-weight: 700; color: #fff;
  }
  iframe { position: fixed; inset: 0; width: 100%; height: 100%; border: 0; background: transparent; opacity: 0; transition: opacity 500ms ease; pointer-events: none; }
  iframe.on { opacity: 1; }
  .frame { position: fixed; inset: 0; box-shadow: inset 0 0 0 4px #3a2f5e, inset 0 0 0 6px #120e22; pointer-events: none; z-index: 3; }
  .txt { position: fixed; left: 18px; right: 18px; text-align: center; white-space: pre; text-shadow: ${TEXT_OUTLINE}; z-index: 2; }
  #name { top: 8px; left: 18px; right: auto; width: 448px; overflow: visible; font-size: 40px; line-height: 56px; }
  #sub { top: 526px; right: auto; text-align: left; font-size: 32px; line-height: 50px; color: #ffd84a; }
  #stats { top: 580px; right: auto; text-align: left; font-size: 29px; line-height: 40px; }
  #forge { position: fixed; top: 532px; left: 432px; width: 306px; padding-left: 12px; border-left: 4px solid var(--tier, #ffd84a); text-shadow: ${TEXT_OUTLINE}; z-index: 2; visibility: hidden; }
  #forge.has { visibility: visible; }
  #forge div { white-space: nowrap; overflow: hidden; }
  #forgeLabel { font-size: 20px; line-height: 28px; color: #9d92d6; letter-spacing: 1px; }
  #forgeItem { font-size: 28px; line-height: 36px; color: var(--tier, #ffd84a); }
  #forgeRarity { font-size: 22px; line-height: 30px; color: var(--tier, #ffd84a); }
  #forgeInputs { font-size: 20px; line-height: 28px; color: #c9c2e8; }
  #items { position: fixed; top: 72px; left: 462px; width: 288px; height: 448px; display: flex; flex-direction: column; justify-content: space-between; z-index: 2; }
  .eqslot { display: flex; align-items: center; gap: 8px; visibility: hidden; }
  .eqslot.has { visibility: visible; }
  .eqslot canvas { flex: none; box-sizing: border-box; width: 80px; height: 80px; image-rendering: pixelated; border: 3px solid #3a2f5e; border-radius: 6px; background: rgba(0, 0, 0, 0.5); }
  .eqslot div { min-width: 0; text-shadow: ${TEXT_OUTLINE}; }
  .eqslot div { flex: 1; }
  .eqslot b { display: block; white-space: nowrap; overflow: visible; width: 100%; transform-origin: left center; font-weight: 700; font-size: 24px; line-height: 30px; }
  .eqslot span { display: block; font-size: 18px; line-height: 22px; color: #c9c2e8; }
</style>
</head>
<body>
<iframe id="f0" title="personagem"></iframe>
<iframe id="f1" title="personagem"></iframe>
<div class="txt" id="name"></div>
<div class="txt" id="sub"></div>
<div class="txt" id="stats"></div>
<div id="items"></div>
<div id="forge"><div id="forgeLabel">ÚLTIMA FORJA</div><div id="forgeItem"></div><div id="forgeRarity"></div><div id="forgeInputs"></div></div>
<div class="frame"></div>
<script>
  const FRAME_CSS = ${JSON.stringify(FRAME_CSS)};
  const POLL_MS = 1000;
  const READY_TIMEOUT_MS = 8000;
  const frames = [document.getElementById('f0'), document.getElementById('f1')];
  let front = 0;
  let shownLogin = null;
  let loadingLogin = null;

  const SLOTS = 5;
  const itemsBox = document.getElementById('items');
  const slots = Array.from({ length: SLOTS }, () => {
    const el = document.createElement('div');
    el.className = 'eqslot';
    const canvas = document.createElement('canvas');
    canvas.width = 32;
    canvas.height = 32;
    const text = document.createElement('div');
    const name = document.createElement('b');
    const label = document.createElement('span');
    text.append(name, label);
    el.append(canvas, text);
    itemsBox.appendChild(el);
    return { el, canvas, name, label };
  });

  function fitName(el) {
    let size = 24;
    el.style.transform = '';
    el.style.fontSize = size + 'px';
    while (el.scrollWidth > el.clientWidth && size > 13) {
      size -= 0.5;
      el.style.fontSize = size + 'px';
    }
    if (el.scrollWidth > el.clientWidth) {
      el.style.transform = 'scaleX(' + (el.clientWidth / el.scrollWidth).toFixed(3) + ')';
    }
  }
  document.fonts?.addEventListener?.('loadingdone', () => slots.forEach((s) => fitName(s.name)));

  function copyItems(frame) {
    let rows = [];
    try { rows = [...(frame.contentDocument?.querySelectorAll('.eq-row') ?? [])]; } catch {}
    slots.forEach((slot, i) => {
      const row = rows[i];
      const icon = row?.querySelector('canvas');
      if (!icon) { slot.el.classList.remove('has'); return; }
      const color = row.querySelector('b')?.style.color || '#ece8ff';
      const level = (row.querySelector('.muted')?.textContent.match(/nv\\s*(\\d+)/) ?? [])[1];
      const ctx = slot.canvas.getContext('2d');
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, 32, 32);
      try { ctx.drawImage(icon, 0, 0, 32, 32); } catch {}
      slot.canvas.style.borderColor = color;
      slot.label.textContent = level ? 'nv ' + level : '';
      slot.name.textContent = row.querySelector('b')?.textContent.trim() ?? '';
      slot.name.style.color = "#ffd84a";
      fitName(slot.name);
      slot.el.classList.add('has');
    });
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function setText(data) {
    const name = document.getElementById('name');
    name.textContent = data.name ?? '';
    name.style.color = data.color ?? '#fff';
    let size = 40;
    name.style.fontSize = size + 'px';
    while (name.scrollWidth > name.clientWidth && size > 22) name.style.fontSize = (--size) + 'px';
    document.getElementById('sub').textContent = data.sub ?? '';
    document.getElementById('stats').textContent = (data.lines ?? []).join('\\n');
    setForge(data.forge);
  }

  const TIER_COLORS = {
    comum: '#c9cbe8', incomum: '#5ee07a', raro: '#5b8cff', epico: '#b45cff', lendario: '#ffb52e',
    evento: '#ff6a1a', imortal: '#ff3348', arcano: '#ff3399', celestial: '#a8dcff',
  };

  function setForge(forge) {
    const box = document.getElementById('forge');
    box.classList.toggle('has', Boolean(forge && forge.item));
    if (!forge || !forge.item) return;
    const key = String(forge.rarity || '').normalize('NFD').replace(/[^a-zA-Z]/g, '').toLowerCase();
    box.style.setProperty('--tier', TIER_COLORS[key] || '#ffd84a');
    const item = document.getElementById('forgeItem');
    item.textContent = forge.item;
    document.getElementById('forgeRarity').textContent = forge.rarity || '';
    document.getElementById('forgeInputs').textContent = forge.inputs ? (forge.count ? forge.count + ' ' : '') + forge.inputs : '';
    let size = 28;
    item.style.fontSize = size + 'px';
    while (item.scrollWidth > item.clientWidth && size > 16) item.style.fontSize = (--size) + 'px';
  }

  function injectCss(frame) {
    const doc = frame.contentDocument;
    if (!doc || !doc.head || doc.getElementById('bridge-css')) return;
    const style = doc.createElement('style');
    style.id = 'bridge-css';
    style.textContent = FRAME_CSS;
    doc.head.appendChild(style);
  }

  function heroDrawn(frame) {
    const canvas = frame.contentDocument?.querySelector('canvas[width="224"]');
    if (!canvas) return false;
    try {
      const ctx = canvas.getContext('2d');
      if (!ctx) return true;
      const px = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      for (let i = 3; i < px.length; i += 16) if (px[i] > 0) return true;
      return false;
    } catch {
      return true;
    }
  }

  async function loadInto(frame, login) {
    frame.src = '/perfil/twitch/' + encodeURIComponent(login);
    const start = Date.now();
    while (Date.now() - start < READY_TIMEOUT_MS) {
      await sleep(150);
      if (loadingLogin !== login) return false;
      try { injectCss(frame); } catch {}
      if (heroDrawn(frame)) {
        await sleep(250);
        return true;
      }
    }
    return true;
  }

  async function showPlayer(data) {
    const login = data.login;
    loadingLogin = login;
    const back = 1 - front;
    if (!(await loadInto(frames[back], login))) return;
    frames[back].classList.add('on');
    frames[front].classList.remove('on');
    setText(data);
    copyItems(frames[back]);
    setTimeout(() => { if (shownLogin === login) copyItems(frames[front]); }, 1500);
    const old = frames[front];
    front = back;
    shownLogin = login;
    loadingLogin = null;
    setTimeout(() => { if (!old.classList.contains('on')) old.src = 'about:blank'; }, 700);
  }

  async function poll() {
    try {
      const res = await fetch('/__bridge/personagem.json', { cache: 'no-store' });
      const data = await res.json();
      if (data && data.login) {
        if (data.login === shownLogin) setText(data);
        else if (data.login !== loadingLogin) showPlayer(data);
      }
    } catch {
    } finally {
      setTimeout(poll, POLL_MS);
    }
  }

  poll();
</script>
</body>
</html>`;
