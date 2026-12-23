// Teste: lê o movimento do overlay do Rift (fonte-rift no OBS) e manda para o obs/circo3d.html.
// Uso: node tools/movimento/servidor.mjs   →   abra http://127.0.0.1:8795/
// Não mexe em nenhuma cena nem fonte do OBS: só pede capturas pequenas da fonte-rift.
import 'dotenv/config';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import OBSWebSocket from 'obs-websocket-js';

const PORT = Number(process.env.MOVIMENTO_PORTA) || 8795;
const SOURCE = process.env.OBS_FONTE_RIFT?.trim() || 'fonte-rift';
const HTML = new URL('../../obs/circo3d.html', import.meta.url);
const W = 384, H = 96;            // a fonte-rift é 1920x480 (4:1)
const SAMPLE_MS = 100;            // análise ~10x por segundo
const FRAME_MS = 250;             // imagem para a página de teste ~4x por segundo
const BINS = 32;

const obs = new OBSWebSocket();
let connected = false;
const clients = new Set();
let prev = null, prevBright = null;
let last = null;
let layout = { y: 612 / 1080, h: 480 / 1080 };

function broadcast(event, data) {
  const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) res.write(msg);
}

/** BMP 24/32 bits do OBS → luminância e RGB por pixel (linha 0 = topo). */
function decodeBmp(b64) {
  const buf = Buffer.from(b64.slice(b64.indexOf(',') + 1), 'base64');
  const off = buf.readUInt32LE(10), w = buf.readInt32LE(18), hRaw = buf.readInt32LE(22), bpp = buf.readUInt16LE(28);
  const h = Math.abs(hRaw), bytes = bpp / 8, stride = Math.ceil((w * bytes) / 4) * 4;
  const lum = new Uint8Array(w * h), rgb = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    const row = off + (hRaw > 0 ? h - 1 - y : y) * stride;
    for (let x = 0; x < w; x++) {
      const p = row + x * bytes, i = y * w + x;
      const bl = buf[p], g = buf[p + 1], r = buf[p + 2];
      rgb[i * 3] = r; rgb[i * 3 + 1] = g; rgb[i * 3 + 2] = bl;
      lum[i] = (r * 77 + g * 150 + bl * 29) >> 8;
    }
  }
  return { w, h, lum, rgb };
}

function analyze({ w, h, lum, rgb }) {
  const total = w * h;
  const bins = new Array(BINS).fill(0);
  let moved = 0, mx = 0, my = 0, lit = 0, lx = 0;
  let bright = 0, newBright = 0, bx = 0, by = 0;
  let cr = 0, cg = 0, cb = 0, colored = 0;
  const brightMask = new Uint8Array(total);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x, l = lum[i];
      if (l > 30) { lit++; lx += x; }
      const moving = prev && Math.abs(l - prev[i]) > 24;
      if (moving) { moved++; mx += x; my += y; bins[Math.floor((x / w) * BINS)]++; }
      if (l > 225) {
        bright++; brightMask[i] = 1;
        if (prevBright && !prevBright[i]) { newBright++; bx += x; by += y; }
      }
      const r = rgb[i * 3], g = rgb[i * 3 + 1], b = rgb[i * 3 + 2];
      const max = Math.max(r, g, b), min = Math.min(r, g, b);
      // cor só do que se mexe (o chão e o cenário parados não contam)
      if (moving && max > 90 && max - min > 70) { colored++; cr += r; cg += g; cb += b; }
    }
  }
  prev = lum; prevBright = brightMask;
  const peak = Math.max(1, ...bins);
  const hex = (v) => Math.round(v).toString(16).padStart(2, '0');
  return {
    t: Date.now(),
    // 0..1 calibrado na live: em combate 5–13% da faixa muda a cada quadro; abaixo de 3% é calmaria.
    energy: Math.max(0, Math.min(1, (moved / total - 0.03) / 0.11)),
    cx: moved ? mx / moved / w : 0.5,
    cy: moved ? my / moved / h : 0.5,
    crowdX: lit ? lx / lit / w : 0.5,
    // clarão: muitos pixels quase brancos que não estavam claros no quadro anterior
    // (calibrado: só os ~10% de quadros com mais brilho novo, >1,2% da faixa, viram clarão)
    flash: newBright > total * 0.012 ? { x: bx / newBright / w, y: by / newBright / h, size: Math.min(1, (newBright / total - 0.012) / 0.02) } : null,
    color: colored ? `#${hex(cr / colored)}${hex(cg / colored)}${hex(cb / colored)}` : null,
    colorAmt: Math.min(1, colored / (total * 0.03)),
    bins: bins.map((v) => +(v / peak).toFixed(2)),
    bright: +(bright / total).toFixed(4),
    movedFrac: +(moved / total).toFixed(4),
    newBrightFrac: +(newBright / total).toFixed(4),
  };
}

async function connect() {
  try {
    await obs.connect(process.env.OBS_WS_URL, process.env.OBS_WS_PASSWORD);
    connected = true;
    console.log(`[Movimento] Conectado ao OBS; lendo "${SOURCE}".`);
    try {
      const { currentProgramSceneName: scene } = await obs.call('GetCurrentProgramScene');
      const { baseHeight } = await obs.call('GetVideoSettings');
      const { sceneItems } = await obs.call('GetSceneItemList', { sceneName: scene });
      const it = sceneItems.find((s) => s.sourceName === SOURCE);
      if (it) layout = { y: it.sceneItemTransform.positionY / baseHeight, h: it.sceneItemTransform.height / baseHeight };
    } catch { }
  } catch (error) {
    console.warn(`[Movimento] OBS indisponível (${error.message}); tentando em 5 s.`);
    setTimeout(connect, 5000);
  }
}
obs.on('ConnectionClosed', () => { if (connected) { connected = false; setTimeout(connect, 5000); } });

let busy = false;
setInterval(async () => {
  if (!connected || busy) return;
  busy = true;
  try {
    const { imageData } = await obs.call('GetSourceScreenshot', { sourceName: SOURCE, imageFormat: 'bmp', imageWidth: W, imageHeight: H });
    last = analyze(decodeBmp(imageData));
    broadcast('motion', last);
  } catch (error) {
    if (!/not connected/i.test(error.message)) console.warn(`[Movimento] Falha na captura: ${error.message}`);
  } finally { busy = false; }
}, SAMPLE_MS);

setInterval(async () => {
  if (!connected || !clients.size) return;
  try {
    const { imageData } = await obs.call('GetSourceScreenshot', { sourceName: SOURCE, imageFormat: 'png', imageWidth: 960, imageHeight: 240 });
    broadcast('frame', { img: imageData, layout });
  } catch { }
}, FRAME_MS);

const TEST_PAGE = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Teste: movimento do Rift no circo</title>
<style>
body{margin:0;background:#111;color:#ddd;font:13px system-ui,sans-serif}
#stage{position:relative;width:min(100vw,calc((100vh - 170px)*16/9));aspect-ratio:16/9;margin:0 auto;background:#000;overflow:hidden}
#stage iframe{position:absolute;inset:0;width:100%;height:100%;border:0}
#rift{position:absolute;left:0;width:100%;pointer-events:none;mix-blend-mode:screen}
#panel{display:flex;gap:18px;align-items:center;padding:8px 14px;flex-wrap:wrap}
#bins{display:flex;align-items:flex-end;gap:1px;height:46px;width:260px;background:#000;padding:2px}
#bins i{flex:1;background:#ffb347}
.k{color:#888}.v{font:600 14px monospace;color:#fff}
#sw{display:inline-block;width:18px;height:18px;border-radius:3px;vertical-align:middle;border:1px solid #555}
#fl{color:#ffe08a;font-weight:700;min-width:70px}
label{cursor:pointer}
</style></head><body>
<div id="stage"><iframe id="circo" src="/circo3d.html?motion=/events"></iframe><img id="rift" alt=""></div>
<div id="panel">
 <div><div class="k">movimento por coluna</div><div id="bins"></div></div>
 <div><span class="k">energia</span><br><span class="v" id="en">-</span></div>
 <div><span class="k">centro da ação</span><br><span class="v" id="cx">-</span></div>
 <div><span class="k">cor dos efeitos</span><br><span id="sw"></span> <span class="v" id="co">-</span></div>
 <div><span class="k">clarão</span><br><span id="fl">-</span></div>
 <div><label><input type="checkbox" id="show" checked> mostrar o Rift por cima</label></div>
</div>
<script>
const bins=document.getElementById('bins');for(let i=0;i<${BINS};i++)bins.appendChild(document.createElement('i'));
const es=new EventSource('/events');let flT=0;
es.addEventListener('motion',e=>{const m=JSON.parse(e.data);
 [...bins.children].forEach((b,i)=>b.style.height=(m.bins[i]*100)+'%');
 en.textContent=Math.round(m.energy*100)+'%';cx.textContent=Math.round(m.cx*100)+'%';
 co.textContent=m.color?m.color+' ('+Math.round(m.colorAmt*100)+'%)':'-';sw.style.background=m.color||'transparent';
 if(m.flash){flT=Date.now();fl.textContent='💥 '+Math.round(m.flash.size*100)+'%';}else if(Date.now()-flT>600)fl.textContent='-';});
es.addEventListener('frame',e=>{const f=JSON.parse(e.data);rift.src=f.img;rift.style.top=(f.layout.y*100)+'%';rift.style.height=(f.layout.h*100)+'%';});
show.onchange=()=>rift.style.display=show.checked?'':'none';
</script></body></html>`;

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'Access-Control-Allow-Origin': '*' });
    res.write(': ok\n\n');
    clients.add(res);
    if (last) res.write(`event: motion\ndata: ${JSON.stringify(last)}\n\n`);
    req.on('close', () => clients.delete(res));
    return;
  }
  if (url.pathname === '/circo3d.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(await readFile(HTML));
    return;
  }
  if (url.pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(TEST_PAGE);
    return;
  }
  res.writeHead(404).end();
}).listen(PORT, '127.0.0.1', () => console.log(`[Movimento] Teste em http://127.0.0.1:${PORT}/`));

connect();
