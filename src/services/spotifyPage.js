import { RS_CLEAN_FONT_FACE, RS_CLEAN_FAMILY } from './overlayFont.js';
import { config } from '../config/env.js';

export const SPOTIFY_HTML = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<title>Spotify</title>
<style>
${RS_CLEAN_FONT_FACE}
  html, body { margin: 0; background: transparent; overflow: hidden; }
  body {
    font-family: ${RS_CLEAN_FAMILY}; font-weight: 700; color: #fff;
    text-shadow: -2px 0 #000, 2px 0 #000, 0 -2px #000, 0 2px #000, -2px -2px #000, 2px 2px #000, -2px 2px #000, 2px -2px #000;
  }
  #card {
    display: flex; align-items: center; gap: 16px; margin: 8px; padding: 12px;
    background: rgba(0, 0, 0, 0.6);
    opacity: 0; transform: translateY(12px); transition: opacity .5s, transform .5s;
  }
  #card.show { opacity: 1; transform: none; }
  #card.paused { opacity: .55; }
  #cover { width: 112px; height: 112px; flex: none; object-fit: cover; background: #120e22; box-shadow: 0 0 0 2px #000; }
  #info { flex: 1; min-width: 0; }
  .label { font-size: 15px; color: #ffd84a; letter-spacing: 2px; }
  .line { overflow: hidden; white-space: nowrap; }
  .line span { display: inline-block; padding-right: 48px; }
  .line.scroll span { animation: marquee var(--dur, 10s) linear infinite; }
  @keyframes marquee { 0%, 15% { transform: translateX(0); } 100% { transform: translateX(var(--shift)); } }
  #title { font-size: 30px; line-height: 38px; }
  #artist { font-size: 21px; line-height: 28px; color: #c9cbe8; }
  #bar { height: 6px; margin-top: 8px; background: rgba(255, 255, 255, .2); box-shadow: 0 0 0 2px #000; }
  #fill { height: 100%; width: 0; background: #ffd84a; }
</style>
</head>
<body>
<div id="card">
  <img id="cover" alt="">
  <div id="info">
    <div class="label" id="label">TOCANDO AGORA</div>
    <div class="line" id="playlistname"><span></span></div>
    <div class="line" id="title"><span></span></div>
    <div class="line" id="artist"><span></span></div>
    <div id="bar"><div id="fill"></div></div>
  </div>
</div>
<script>
  const card = document.getElementById('card');
  const cover = document.getElementById('cover');
  const label = document.getElementById('label');
  const fill = document.getElementById('fill');
  const bar = document.getElementById('bar');
  let state = null;
  let syncedAt = 0;
  let lastKey = '';

  function setLine(el, text) {
    const span = el.firstElementChild;
    if (span.textContent === text) return;
    span.textContent = text;
    el.classList.remove('scroll');
    requestAnimationFrame(() => {
      const overflow = span.offsetWidth - el.clientWidth;
      if (overflow > 48) {
        el.style.setProperty('--shift', -overflow + 'px');
        el.style.setProperty('--dur', Math.max(6, overflow / 40) + 's');
        el.classList.add('scroll');
      }
    });
  }

  function render() {
    const notice = state && state.status === 'login'
      ? ['SPOTIFY SEM LOGIN', 'Abra no navegador deste PC:', location.host + '/__bridge/spotify/login']
      : state && state.status === 'limited'
        ? ['SPOTIFY EM PAUSA', 'Limite de consultas do Spotify',
          'Volta às ' + new Date(state.until).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })]
        : null;
    if (notice) {
      card.classList.add('show');
      card.classList.remove('paused');
      lastKey = '';
      label.textContent = notice[0];
      setLine(document.getElementById('title'), notice[1]);
      setLine(document.getElementById('artist'), notice[2]);
      cover.removeAttribute('src');
      bar.style.visibility = 'hidden';
      return;
    }
    bar.style.visibility = '';
    const visible = state && (state.status === 'playing' || state.status === 'paused') && state.title;
    card.classList.toggle('show', !!visible);
    card.classList.toggle('paused', !!visible && state.status === 'paused');
    if (!visible) return;
    const key = state.title + '|' + state.artist + '|' + state.cover;
    if (key !== lastKey) {
      lastKey = key;
      setLine(document.getElementById('title'), state.title);
      setLine(document.getElementById('artist'), state.artist || state.album || '');
      setLine(document.getElementById('playlistname'), state.playlist || '');
      if (state.cover) cover.src = state.cover; else cover.removeAttribute('src');
    }
    label.textContent = state.status === 'paused' ? 'PAUSADO' : 'TOCANDO AGORA';
  }

  function tick() {
    if (state && state.durationMs > 0) {
      const elapsed = state.status === 'playing' ? Date.now() - syncedAt : 0;
      const pos = Math.min(state.durationMs, state.progressMs + (state.ageMs || 0) + elapsed);
      fill.style.width = (pos / state.durationMs * 100) + '%';
    }
    requestAnimationFrame(tick);
  }

  async function poll() {
    try {
      const res = await fetch('/__bridge/spotify.json', { cache: 'no-store' });
      if (res.ok) {
        state = await res.json();
        syncedAt = Date.now();
        render();
      }
    } catch {}
    setTimeout(poll, ${config.tuning.poll.spotify});
  }

  poll();
  requestAnimationFrame(tick);
</script>
</body>
</html>`;
