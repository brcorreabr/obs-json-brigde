import { RS_CLEAN_FONT_FACE, RS_CLEAN_FAMILY } from './overlayFont.js';
import { config } from '../config/env.js';

export const DUEL_HTML = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<title>Duelo</title>
<style>
${RS_CLEAN_FONT_FACE}
  html, body { margin: 0; background: transparent; overflow: hidden; }
  body {
    width: 520px; height: 250px; position: relative;
    font-family: ${RS_CLEAN_FAMILY}; font-weight: 700; color: #fff;
    text-shadow: -2px 0 #000, 2px 0 #000, 0 -2px #000, 0 2px #000, -2px -2px #000, 2px 2px #000, -2px 2px #000, 2px -2px #000;
  }
  #stage { position: absolute; inset: 0; opacity: 0; transition: opacity .4s; }
  #stage.on { opacity: 1; }
  canvas { position: absolute; left: 0; top: 0; image-rendering: pixelated; }
  #hud { position: absolute; left: 10px; right: 10px; top: 6px; display: grid; grid-template-columns: 1fr 76px 1fr; gap: 6px; }
  .side { min-width: 0; }
  .side.b { text-align: right; }
  .name { font-size: 22px; line-height: 26px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .info { font-size: 14px; color: #c9cbe8; line-height: 16px; }
  .bar { position: relative; height: 12px; margin: 3px 0; background: #120e22; box-shadow: 0 0 0 2px #000; }
  .bar i { position: absolute; top: 0; bottom: 0; width: 100%; }
  .bar .trail { background: #fff; transition: width .5s .25s; }
  .bar .fill { background: linear-gradient(#5ee07a, #2a9a45); transition: width .12s; }
  .bar .fill.warn { background: linear-gradient(#ffd84a, #c99a12); }
  .bar .fill.low { background: linear-gradient(#ff5a5a, #b02020); }
  .side.a .bar i { left: 0; }
  .side.b .bar i { right: 0; }
  .center { text-align: center; }
  .center .title { font-size: 18px; color: #ffd84a; letter-spacing: 1px; line-height: 22px; }
  .center .vs { font-size: 26px; color: #ffd84a; line-height: 28px; }
  .rec { font-size: 13px; line-height: 15px; }
  .rec .w { color: #4ade5a; } .rec .l { color: #ff4a4a; } .rec .s { color: #ffd84a; }
  #by { position: absolute; left: 0; right: 0; top: 82px; text-align: center; font-size: 14px; color: #c9cbe8; }
  #next { position: absolute; left: 0; right: 0; top: 100px; text-align: center; font-size: 12px; color: #9fa3d6; }
  #banner { position: absolute; left: 0; right: 0; bottom: 14px; text-align: center; font-size: 26px; color: #ffd84a; opacity: 0; transform: scale(.6); transition: opacity .3s, transform .35s cubic-bezier(.2, 1.6, .4, 1); }
  #banner.on { opacity: 1; transform: scale(1); }
  #banner small { display: block; font-size: 15px; color: #c9cbe8; }
</style>
</head>
<body>
<div id="stage">
  <canvas id="cv" width="520" height="250"></canvas>
  <div id="hud">
    <div class="side a"><div class="name" id="nameA"></div><div class="bar"><i class="trail" id="trailA"></i><i class="fill" id="hpA"></i></div><div class="info" id="infoA"></div><div class="rec" id="recA"></div></div>
    <div class="center"><div class="title">DUELO</div><div class="vs">X</div></div>
    <div class="side b"><div class="name" id="nameB"></div><div class="bar"><i class="trail" id="trailB"></i><i class="fill" id="hpB"></i></div><div class="info" id="infoB"></div><div class="rec" id="recB"></div></div>
  </div>
  <div id="by"></div>
  <div id="next"></div>
  <div id="banner"></div>
</div>
<iframe id="rift" src="/" style="position:absolute;left:-9999px;top:0;width:400px;height:300px;border:0;visibility:hidden" aria-hidden="true"></iframe>
<script>
  const CLASS_COLORS = ${JSON.stringify(config.tuning.classColors)};
  const FONT = ${JSON.stringify(RS_CLEAN_FAMILY)};
  const S = 4;
  const GROUND = 226;
  const HOME = { a: 150, b: 370 };
  const ATTACK_DUR = { warrior: [.1, .08, .06, .08, .1], cleric: [.12, .1, .07, .09, .1], archer: [.13, .1, .06, .08, .09] };
  const TRAVEL = 0.24;
  const $ = (id) => document.getElementById(id);
  const cv = $('cv'), ctx = cv.getContext('2d');

  let lastId = null;
  let duel = null;
  let t0 = 0;
  let fx = [];
  let shake = -9;

  function abbreviate(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return '?';
    const units = [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']];
    for (const [size, suffix] of units) {
      if (Math.abs(n) >= size) return String(Number((n / size).toFixed(1))) + suffix;
    }
    return String(Math.round(n));
  }
  const dmgText = (n) => (n >= 100000 ? abbreviate(n) : String(n));
  const now = () => (performance.now() - t0) / 1000;

  function riftApi() {
    try {
      const w = $('rift').contentWindow;
      return w && w.__riftSprites ? w : null;
    } catch (e) { return null; }
  }
  function buildSprites(f) {
    const w = riftApi();
    if (!w) return null;
    try {
      const look = f.look && w.__riftLook ? w.__riftLook(f.look) : {};
      return w.__riftSprites(f.cls || 'warrior', look || {});
    } catch (e) { return null; }
  }

  function makeFighter(f, key) {
    const attackDur = ATTACK_DUR[f.cls] || ATTACK_DUR.warrior;
    return {
      key, data: f, cls: f.cls || 'warrior', sprites: buildSprites(f),
      dir: key === 'a' ? 1 : -1, x: HOME[key], attackDur,
      impact: attackDur[0] + attackDur[1],
      attackAt: -9, hurtAt: -9, flashAt: -9, deadAt: null,
    };
  }

  function frameAt(fr, t) {
    const anims = fr.sprites && fr.sprites.anims;
    if (!anims) return null;
    if (fr.deadAt !== null && t >= fr.deadAt) return anims.dead[0];
    const sinceAtk = t - fr.attackAt;
    let acc = 0;
    if (sinceAtk >= 0) {
      for (let i = 0; i < fr.attackDur.length; i++) {
        acc += fr.attackDur[i];
        if (sinceAtk < acc) return anims.attack[i] || anims.attack[0];
      }
    }
    if (t - fr.hurtAt < 0.22) return anims.hurt[0];
    return anims.idle[Math.floor(t * 2) % anims.idle.length];
  }

  function offsetX(fr, t) {
    if (fr.cls !== 'warrior') return 0;
    const reach = (HOME.b - HOME.a) - 76;
    const s = t - fr.attackAt + 0.14;
    if (s < 0 || s > fr.impact + 0.56) return 0;
    const go = Math.min(1, s / 0.14), back = Math.min(1, Math.max(0, (s - fr.impact - 0.36) / 0.2));
    return fr.dir * reach * Math.max(0, go - back);
  }

  function drawFighter(fr, t) {
    const x = fr.x + offsetX(fr, t);
    ctx.fillStyle = 'rgba(0,0,0,.35)';
    ctx.beginPath(); ctx.ellipse(x, GROUND, 26, 5, 0, 0, Math.PI * 2); ctx.fill();
    const frame = frameAt(fr, t);
    if (fr.deadAt !== null && t > fr.deadAt + 1.2) ctx.globalAlpha = Math.max(0.35, 1 - (t - fr.deadAt - 1.2));
    if (frame) {
      const img = t - fr.flashAt < 0.09 && frame.f ? frame.f : frame.n;
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.translate(Math.round(x), GROUND - 30 * S);
      ctx.scale(fr.dir, 1);
      ctx.drawImage(img, -24 * S, 0, 56 * S, 32 * S);
      ctx.restore();
    } else {
      const lunge = t - fr.attackAt < 0.3 ? fr.dir * 10 : 0;
      ctx.fillStyle = t - fr.flashAt < 0.09 ? '#fff' : (CLASS_COLORS[fr.cls] || '#fff');
      if (fr.deadAt !== null && t >= fr.deadAt) ctx.fillRect(x - 30, GROUND - 16, 60, 14);
      else { ctx.fillRect(x - 14 + lunge, GROUND - 70, 28, 52); ctx.fillRect(x - 11 + lunge, GROUND - 96, 22, 22); }
    }
    ctx.globalAlpha = 1;
  }

  function burst(x, y, colors, n, speed) {
    const t = now();
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = speed * (0.4 + Math.random() * 0.8);
      fx.push({ kind: 'spark', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * 0.3, born: t, life: 0.35 + Math.random() * 0.25, color: colors[i % colors.length] });
    }
  }

  function drawFx(t) {
    fx = fx.filter((e) => t - e.born < e.life);
    for (const e of fx) {
      const age = t - e.born, k = age / e.life;
      if (e.kind === 'spark') {
        ctx.fillStyle = e.color;
        ctx.globalAlpha = 1 - k;
        ctx.fillRect(Math.round(e.x + e.vx * age), Math.round(e.y + e.vy * age + 160 * age * age), S, S);
      } else if (e.kind === 'swing') {
        const a0 = -1.15, a1 = 0.7, sweep = a0 + (a1 - a0) * Math.min(1, k * 1.4);
        ctx.strokeStyle = e.color; ctx.lineWidth = 2 * S * (1 - k * 0.6); ctx.globalAlpha = 1 - k;
        ctx.beginPath();
        if (e.dir === 1) ctx.arc(e.x, e.y, 10 * S, a0, sweep);
        else ctx.arc(e.x, e.y, 10 * S, Math.PI - sweep, Math.PI - a0);
        ctx.stroke();
      } else if (e.kind === 'shot') {
        const x = e.x0 + (e.x1 - e.x0) * k, y = e.y0 + (e.y1 - e.y0) * k - Math.sin(k * Math.PI) * (e.holy ? 6 : 10);
        if (e.holy) {
          ctx.fillStyle = 'rgba(255,246,176,.35)'; ctx.beginPath(); ctx.arc(x, y, 4 * S, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#fff6b0'; ctx.fillRect(x - 1.5 * S, y - 1.5 * S, 3 * S, 3 * S);
          ctx.fillStyle = '#ffffff'; ctx.fillRect(x - 0.5 * S, y - 0.5 * S, S, S);
        } else {
          ctx.fillStyle = '#bff0ff'; ctx.fillRect(e.dir === 1 ? x - 6 * S : x, y - S / 2, 6 * S, S);
          ctx.fillStyle = '#ffffff'; ctx.fillRect(e.dir === 1 ? x : x - 2 * S, y - S, 2 * S, 2 * S);
        }
      } else if (e.kind === 'text') {
        const pop = age < 0.1 ? 0.6 + age * 4 : 1;
        ctx.globalAlpha = k > 0.7 ? (1 - k) / 0.3 : 1;
        ctx.font = '700 ' + Math.round(e.size * pop) + 'px ' + FONT;
        ctx.textAlign = 'center'; ctx.lineJoin = 'round';
        ctx.lineWidth = 5; ctx.strokeStyle = '#000';
        ctx.strokeText(e.text, e.x, e.y + e.vy * age);
        ctx.fillStyle = e.color; ctx.fillText(e.text, e.x, e.y + e.vy * age);
      }
      ctx.globalAlpha = 1;
    }
  }

  function schedule(ev) {
    const atk = duel.f[ev.by], tgt = duel.f[ev.by === 'a' ? 'b' : 'a'];
    const ranged = atk.cls !== 'warrior';
    const hitT = ev.t / 1000;
    const releaseT = ranged ? hitT - TRAVEL : hitT;
    return [
      { at: releaseT - atk.impact, run: () => { atk.attackAt = now(); } },
      { at: releaseT, run: () => {
        const hx = atk.x + atk.dir * 12 * S, hy = GROUND - 17 * S;
        if (ranged) {
          const holy = atk.cls === 'cleric';
          burst(hx, hy, holy ? ['#fff6b0', '#ffffff'] : ['#bff0ff', '#ffffff'], 5, 60);
          fx.push({ kind: 'shot', holy, dir: atk.dir, x0: hx, y0: hy, x1: tgt.x - atk.dir * 4 * S, y1: GROUND - 16 * S, born: now(), life: TRAVEL });
        } else {
          fx.push({ kind: 'swing', dir: atk.dir, x: tgt.x - atk.dir * 9 * S, y: GROUND - 15 * S, color: '#ffffff', born: now(), life: 0.16 });
        }
      } },
      { at: hitT, run: () => hit(ev, tgt) },
    ];
  }

  function hit(ev, tgt) {
    const t = now();
    tgt.flashAt = t; tgt.hurtAt = t;
    burst(tgt.x, GROUND - 18 * S, ['#ffffff', '#ff6a5a', '#ffb0a0'], ev.crit ? 12 : 7, ev.crit ? 130 : 90);
    fx.push({
      kind: 'text', text: dmgText(ev.dmg) + (ev.crit ? '!' : ''),
      color: ev.crit ? '#ffd54a' : '#ffffff', size: ev.crit ? 34 : 24,
      x: tgt.x + (Math.random() * 30 - 15), y: GROUND - 32 * S, vy: (ev.crit ? -22 : -16) * S * 0.9,
      born: t, life: ev.crit ? 1.1 : 0.8,
    });
    if (ev.crit) shake = t;
    setHp(tgt.key, ev.hp);
    if (ev.hp <= 0) finish(ev.by, t);
  }

  function setHp(key, frac) {
    const pct = Math.max(0, Math.min(1, frac)) * 100;
    const fill = $(key === 'a' ? 'hpA' : 'hpB');
    fill.style.width = pct + '%';
    fill.className = 'fill' + (pct < 25 ? ' low' : pct < 55 ? ' warn' : '');
    $(key === 'a' ? 'trailA' : 'trailB').style.width = pct + '%';
  }

  function finish(winnerKey, t) {
    duel.f[winnerKey === 'a' ? 'b' : 'a'].deadAt = t + 0.1;
    const id = duel.data.id, winner = duel.f[winnerKey];
    setTimeout(() => {
      if (!duel || duel.data.id !== id) return;
      const banner = $('banner');
      banner.textContent = 'VENCEDOR: ' + winner.data.name;
      const small = document.createElement('small');
      small.textContent = 'Nv ' + abbreviate(winner.data.level) + ' · FC ' + abbreviate(winner.data.fc);
      banner.append(small);
      banner.classList.add('on');
      for (let i = 0; i < 3; i++) setTimeout(() => burst(winner.x, GROUND - 20 * S, ['#ffd84a', '#ffffff', '#ffb52e'], 14, 150), i * 250);
    }, 700);
  }

  function setRecord(id, rec) {
    const el = $(id);
    el.textContent = '';
    if (!rec) return;
    const part = (cls, text) => { const s = document.createElement('span'); s.className = cls; s.textContent = text; return s; };
    el.append(part('w', rec.wins + 'V'), ' · ', part('l', rec.losses + 'D'), ' · ', part('s', 'SEQ ' + rec.streak));
  }

  function start(data) {
    $('banner').classList.remove('on');
    $('nameA').textContent = data.a.name;
    $('nameA').style.color = CLASS_COLORS[data.a.cls] || '#fff';
    $('nameB').textContent = data.b.name;
    $('nameB').style.color = CLASS_COLORS[data.b.cls] || '#fff';
    $('infoA').textContent = 'Nv ' + abbreviate(data.a.level) + ' · FC ' + abbreviate(data.a.fc);
    $('infoB').textContent = 'FC ' + abbreviate(data.b.fc) + ' · Nv ' + abbreviate(data.b.level);
    setRecord('recA', data.a.record);
    setRecord('recB', data.b.record);
    $('by').textContent = data.mode === 'chat' && data.by ? 'pedido por ' + data.by : '';
    const bars = ['hpA', 'hpB', 'trailA', 'trailB'].map($);
    for (const el of bars) el.style.transition = 'none';
    setHp('a', 1); setHp('b', 1);
    void document.body.offsetWidth;
    for (const el of bars) el.style.transition = '';

    fx = []; shake = -9;
    t0 = performance.now();
    duel = { data, f: { a: makeFighter(data.a, 'a'), b: makeFighter(data.b, 'b') }, queue: [] };
    for (const ev of (data.fight && data.fight.events) || []) duel.queue.push(...schedule(ev));
    duel.queue.sort((p, q) => p.at - q.at);
    $('stage').classList.add('on');
  }

  function tick() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    if (duel) {
      const t = now();
      for (const k of ['a', 'b']) if (!duel.f[k].sprites) duel.f[k].sprites = buildSprites(duel.f[k].data);
      while (duel.queue.length && duel.queue[0].at <= t) duel.queue.shift().run();
      if (t - shake < 0.15) ctx.translate(Math.round(Math.random() * 6 - 3), Math.round(Math.random() * 4 - 2));
      const enter = Math.min(1, t / 0.6);
      duel.f.a.x = HOME.a - (1 - enter) * 120;
      duel.f.b.x = HOME.b + (1 - enter) * 120;
      const order = duel.f.a.attackAt > duel.f.b.attackAt ? ['b', 'a'] : ['a', 'b'];
      for (const k of order) drawFighter(duel.f[k], t);
      drawFx(t);
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);

  async function poll() {
    try {
      const res = await fetch('/__bridge/duelo.json', { cache: 'no-store' });
      const data = await res.json();
      if (data && data.a && data.b) {
        if (data.id !== lastId) {
          lastId = data.id;
          start(data);
        }
        const q = data.queue;
        $('next').textContent = q && q.next
          ? 'Próximo: ' + q.next.a + ' x ' + q.next.b + (q.count > 1 ? ' (+' + (q.count - 1) + ' na fila)' : '')
          : q && q.count ? q.count + ' na fila' : '';
      } else {
        $('stage').classList.remove('on');
        duel = null;
      }
    } catch (e) {
    }
    setTimeout(poll, ${config.tuning.poll.duel});
  }
  const fontReady = document.fonts && document.fonts.load ? document.fonts.load('700 24px ' + FONT).catch(() => {}) : Promise.resolve();
  fontReady.then(poll);
</script>
</body>
</html>`;
