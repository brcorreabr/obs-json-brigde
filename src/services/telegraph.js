// Publicação de Markdown no Telegraph (https://telegra.ph), usada pelo !recomendacao e pela ferramenta
// tools/publicarTelegraph.js. Não depende do .env: a conta anônima e o caminho de cada página ficam em
// data/telegraph.json (fora do git). Publicar de novo a mesma chave edita a página existente (mesmo link).
import { createCanvas } from '@napi-rs/canvas';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import UPNG from 'upng-js';

const API = 'https://api.telegra.ph';
export const ESTADO_TELEGRAPH = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'data', 'telegraph.json');

// Inline: **negrito** e `código`.
function inline(texto) {
  const nos = [];
  const re = /\*\*(.+?)\*\*|`([^`]+)`/g;
  let ultimo = 0;
  for (const m of texto.matchAll(re)) {
    if (m.index > ultimo) nos.push(texto.slice(ultimo, m.index));
    nos.push(m[1] !== undefined ? { tag: 'b', children: inline(m[1]) } : { tag: 'code', children: [m[2]] });
    ultimo = m.index + m[0].length;
  }
  if (ultimo < texto.length) nos.push(texto.slice(ultimo));
  return nos;
}

const celulas = (linha) => linha.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

/**
 * Converte Markdown simples em nós do Telegraph. O título vem do primeiro "# ".
 * O Telegraph não tem tabela: cada linha vira um item de lista ("**coluna 1:** cabeçalho valor | ..."),
 * ou, com `imagens`, a N-ésima tabela vira a N-ésima imagem (URL pública).
 */
export function mdParaNos(md, { imagens = [] } = {}) {
  const linhas = md.replace(/\r\n/g, '\n').split('\n');
  let titulo = '';
  const nos = [];
  let paragrafo = [];
  let nTabela = 0;
  const fecharParagrafo = () => {
    if (paragrafo.length) nos.push({ tag: 'p', children: inline(paragrafo.join(' ')) });
    paragrafo = [];
  };

  for (let i = 0; i < linhas.length; i++) {
    const l = linhas[i];
    if (!l.trim()) { fecharParagrafo(); continue; }
    let m;
    if ((m = l.match(/^# (.+)/)) && !titulo) { fecharParagrafo(); titulo = m[1].trim(); continue; }
    if ((m = l.match(/^(#{2,6}) (.+)/))) {
      fecharParagrafo();
      nos.push({ tag: m[1].length === 2 ? 'h3' : 'h4', children: inline(m[2].trim()) });
      continue;
    }
    if (/^(-{3,}|\*{3,})$/.test(l.trim())) { fecharParagrafo(); nos.push({ tag: 'hr' }); continue; }
    if (l.trim().startsWith('|')) {
      fecharParagrafo();
      const bloco = [];
      while (i < linhas.length && linhas[i].trim().startsWith('|')) bloco.push(linhas[i++]);
      i--;
      const imagem = imagens[nTabela++];
      if (imagem) {
        nos.push({ tag: 'figure', children: [{ tag: 'img', attrs: { src: imagem } }] });
        continue;
      }
      const [cab, , ...corpo] = bloco.map(celulas);
      nos.push({
        tag: 'ul',
        children: corpo.map((c) => ({
          tag: 'li',
          children: [{ tag: 'b', children: [...inline(c[0]), ': '] }, ...inline(c.slice(1).map((v, k) => `${cab[k + 1]} ${v}`).join(' | '))],
        })),
      });
      continue;
    }
    const lista = l.match(/^(\s*)(-|\*|\d+\.) /);
    if (lista) {
      fecharParagrafo();
      const ordenada = /\d/.test(lista[2]);
      const itens = [];
      while (i < linhas.length && (m = linhas[i].match(/^\s*(?:-|\*|\d+\.) (.+)/))) {
        itens.push({ tag: 'li', children: inline(m[1]) });
        i++;
      }
      i--;
      nos.push({ tag: ordenada ? 'ol' : 'ul', children: itens });
      continue;
    }
    paragrafo.push(l.trim());
  }
  fecharParagrafo();
  return { titulo, nos };
}

// ---------- Tabelas como imagem ----------
// O Telegraph não renderiza tabelas: cada tabela do Markdown vira um PNG desenhado em memória
// (@napi-rs/canvas, sem navegador), reduzido para paleta de 256 cores e hospedado no catbox.moe
// (o upload de imagens do próprio Telegraph está desativado). Se o catbox falhar, usa o ImgBB
// (IMGBB_TOKEN no .env). URLs já enviadas ficam em cache pelo hash do PNG.

const semMd = (s) => s.replace(/\*\*(.+?)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1');

/** Extrai as tabelas do Markdown, na ordem: { cab: [...], linhas: [[...]] }. */
export function extrairTabelas(md) {
  const linhas = md.replace(/\r\n/g, '\n').split('\n');
  const tabelas = [];
  for (let i = 0; i < linhas.length; i++) {
    if (!linhas[i].trim().startsWith('|')) continue;
    const bloco = [];
    while (i < linhas.length && linhas[i].trim().startsWith('|')) bloco.push(linhas[i++]);
    const [cab, ...resto] = bloco.map(celulas);
    tabelas.push({ cab: cab.map(semMd), linhas: resto.filter((c) => !c.every((v) => /^:?-{3,}:?$/.test(v))).map((c) => c.map(semMd)) });
  }
  return tabelas;
}

// Mesmo visual da versão em HTML: cabeçalho escuro, linhas zebradas, números à direita,
// 2ª coluna cinza, última em negrito, +verde / −vermelho a partir da 3ª coluna.
const FONTE = '"Segoe UI", Arial, "DejaVu Sans", sans-serif';
const TAM = 15;
const ALT_LINHA = 20;
const PAD_X = 12;
const MARGEM = 10;

function quebrar(ctx, texto, largura) {
  const palavras = String(texto).split(/\s+/).filter(Boolean);
  if (!palavras.length) return [''];
  const linhas = [];
  let atual = palavras[0];
  for (const p of palavras.slice(1)) {
    if (ctx.measureText(`${atual} ${p}`).width <= largura) atual += ` ${p}`;
    else { linhas.push(atual); atual = p; }
  }
  linhas.push(atual);
  return linhas;
}

/** Larguras das colunas no estilo do table-layout automático: cabe inteiro, senão encolhe quem quebra linha. */
function larguras(ctx, tabela, disponivel) {
  const n = tabela.cab.length;
  const max = Array(n).fill(0);
  const min = Array(n).fill(0);
  const medir = (fonte, v, k) => {
    ctx.font = fonte;
    max[k] = Math.max(max[k], ctx.measureText(v).width + 2 * PAD_X);
    for (const p of String(v).split(/\s+/)) min[k] = Math.max(min[k], ctx.measureText(p).width + 2 * PAD_X);
  };
  tabela.cab.forEach((v, k) => medir(`600 ${TAM}px ${FONTE}`, v, k));
  tabela.linhas.forEach((l) => l.forEach((v, k) => medir(`${k === n - 1 ? 700 : 400} ${TAM}px ${FONTE}`, v, k)));
  const somaMax = max.reduce((a, b) => a + b, 0);
  if (somaMax <= disponivel) return max.map((w) => (w * disponivel) / somaMax);
  const somaMin = min.reduce((a, b) => a + b, 0);
  if (somaMin >= disponivel) return min;
  const f = (disponivel - somaMin) / (somaMax - somaMin);
  return min.map((m, k) => m + (max[k] - m) * f);
}

/** Desenha a tabela e devolve o PNG (escala 2x, paleta de 256 cores). */
export function desenharTabela(tabela, { largura = 760, escala = 2 } = {}) {
  const medida = createCanvas(10, 10).getContext('2d');
  const disponivel = largura - 2 * MARGEM;
  const cols = larguras(medida, tabela, disponivel);
  const ultima = cols.length - 1;
  const fonteCelula = (k, cab) => `${cab ? 600 : k === ultima ? 700 : 400} ${TAM}px ${FONTE}`;
  const montar = (valores, cab) => valores.map((v, k) => {
    medida.font = fonteCelula(k, cab);
    return quebrar(medida, v, cols[k] - 2 * PAD_X);
  });
  const cab = montar(tabela.cab, true);
  const corpo = tabela.linhas.map((l) => montar(l, false));
  const altCab = Math.max(...cab.map((c) => c.length)) * ALT_LINHA + 20;
  const altLinhas = corpo.map((l) => Math.max(...l.map((c) => c.length)) * ALT_LINHA + 18 + 1);
  const altura = MARGEM * 2 + altCab + altLinhas.reduce((a, b) => a + b, 0);

  const canvas = createCanvas(Math.round(largura * escala), Math.round(altura * escala));
  const ctx = canvas.getContext('2d');
  ctx.scale(escala, escala);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, largura, altura);
  ctx.textBaseline = 'middle';
  const xs = cols.map((_, k) => MARGEM + cols.slice(0, k).reduce((a, b) => a + b, 0));
  const escrever = (linhas, k, y, padTopo) => {
    const esquerda = k < 2;
    ctx.textAlign = esquerda ? 'left' : 'right';
    const x = esquerda ? xs[k] + PAD_X : xs[k] + cols[k] - PAD_X;
    linhas.forEach((t, i) => ctx.fillText(t, x, y + padTopo + i * ALT_LINHA + ALT_LINHA / 2));
  };

  let y = MARGEM;
  ctx.fillStyle = '#2b2f3a';
  ctx.fillRect(MARGEM, y, disponivel, altCab);
  cab.forEach((linhas, k) => { ctx.font = fonteCelula(k, true); ctx.fillStyle = '#fff'; escrever(linhas, k, y, 10); });
  y += altCab;
  corpo.forEach((linha, i) => {
    const alt = altLinhas[i];
    if (i % 2 === 0) { ctx.fillStyle = '#f6f7f9'; ctx.fillRect(MARGEM, y, disponivel, alt - 1); }
    ctx.fillStyle = '#e3e3e3';
    ctx.fillRect(MARGEM, y + alt - 1, disponivel, 1);
    linha.forEach((linhas, k) => {
      const v = tabela.linhas[i][k] ?? '';
      ctx.font = fonteCelula(k, false);
      ctx.fillStyle = k === 1 ? '#666' : k >= 2 && /^\+/.test(v) ? '#1f8a4c' : k >= 2 && /^[-−]/.test(v) ? '#c0392b' : '#222';
      escrever(linhas, k, y, 9);
    });
    y += alt;
  });

  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return Buffer.from(UPNG.encode([data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)], width, height, 256));
}

/** Sobe no catbox com até 3 tentativas (o catbox às vezes derruba a conexão: "fetch failed"). */
async function subirCatbox(bytes, nome, tentativas = 3) {
  for (let i = 1; ; i++) {
    try {
      return await subirCatboxUmaVez(bytes, nome, i > 1);
    } catch (erro) {
      const causa = erro.cause?.code || erro.cause?.message;
      if (i >= tentativas) throw new Error(`${erro.message}${causa ? ` (${causa})` : ''}`);
      await new Promise((r) => setTimeout(r, 1000 * i));
    }
  }
}

/**
 * O catbox deduplica pelo conteúdo: se um PNG já foi gravado vazio uma vez, subir os mesmos bytes devolve
 * sempre a mesma URL quebrada. Para a nova tentativa valer, põe um chunk tEXt aleatório antes do IEND
 * (a imagem continua igual, só os bytes mudam).
 */
function pngComNonce(bytes) {
  const iend = bytes.length - 12;
  if (iend < 8 || bytes.toString('latin1', iend + 4, iend + 8) !== 'IEND') return Buffer.concat([bytes, crypto.randomBytes(8)]);
  const dados = Buffer.from(`nonce\0${crypto.randomBytes(8).toString('hex')}`, 'latin1');
  const tipoEDados = Buffer.concat([Buffer.from('tEXt', 'latin1'), dados]);
  const chunk = Buffer.alloc(12 + dados.length);
  chunk.writeUInt32BE(dados.length, 0);
  tipoEDados.copy(chunk, 4);
  chunk.writeUInt32BE(zlib.crc32(tipoEDados), 8 + dados.length);
  return Buffer.concat([bytes.subarray(0, iend), chunk, bytes.subarray(iend)]);
}

async function subirCatboxUmaVez(original, nome, variar = false) {
  const bytes = variar ? pngComNonce(original) : original;
  const form = new FormData();
  form.append('reqtype', 'fileupload');
  form.append('fileToUpload', new Blob([bytes], { type: 'image/png' }), nome);
  const resp = await fetch('https://catbox.moe/user/api.php', { method: 'POST', body: form, signal: AbortSignal.timeout(20000) });
  const texto = (await resp.text()).trim();
  if (!resp.ok || !/^https:\/\//.test(texto)) throw new Error(`catbox: ${resp.status} ${texto.slice(0, 120)}`);
  // O catbox às vezes grava o arquivo vazio (a página mostra imagem quebrada): confere o tamanho e sobe de novo.
  const tamanho = await tamanhoRemoto(texto);
  if (tamanho !== null && tamanho !== bytes.length) throw new Error(`catbox: arquivo salvo com ${tamanho} de ${bytes.length} bytes`);
  return texto;
}

/**
 * Tamanho do arquivo já hospedado; null se não der para saber. O HEAD do catbox sempre diz 0, então pede
 * só o 1º byte (Range) e lê o total do Content-Range; se o servidor ignorar o Range, conta o corpo inteiro.
 */
async function tamanhoRemoto(url) {
  try {
    const resp = await fetch(url, { headers: { Range: 'bytes=0-0' }, signal: AbortSignal.timeout(15000) });
    const total = /\/(\d+)$/.exec(resp.headers.get('content-range') || '');
    if (resp.status === 206 && total) { await resp.body?.cancel(); return Number(total[1]); }
    return resp.ok ? (await resp.arrayBuffer()).byteLength : null;
  } catch {
    return null;
  }
}

/** Reserva quando o catbox falha: ImgBB (precisa de IMGBB_TOKEN no .env). */
async function subirImgbb(bytes, nome) {
  const chave = process.env.IMGBB_TOKEN;
  if (!chave) throw new Error('IMGBB_TOKEN não definido');
  const form = new FormData();
  form.append('key', chave);
  form.append('image', bytes.toString('base64'));
  form.append('name', nome.replace(/\.png$/, ''));
  const resp = await fetch('https://api.imgbb.com/1/upload', { method: 'POST', body: form, signal: AbortSignal.timeout(30000) });
  const json = await resp.json().catch(() => ({}));
  const url = json?.data?.url;
  if (!resp.ok || !url) throw new Error(`imgbb: ${resp.status} ${json?.error?.message || ''}`.trim());
  return url;
}

async function subirImagem(bytes, nome) {
  try {
    return await subirCatbox(bytes, nome);
  } catch (erroCatbox) {
    if (!process.env.IMGBB_TOKEN) throw erroCatbox;
    console.warn(`[Telegraph] catbox falhou (${erroCatbox.message}); usando ImgBB para ${nome}.`);
    return subirImgbb(bytes, nome);
  }
}

// Cache hash do PNG -> URL, guardado em data/telegraph.json (campo "imagens") pela mesma fila das publicações.
const CACHE_MAX = 1000;
let cacheImagens = null;
const carregarCache = () => (cacheImagens ??= new Map(Object.entries(lerEstado().imagens || {})));
function gravarCache() {
  const tarefa = fila.then(() => {
    const estado = lerEstado();
    estado.imagens = Object.fromEntries([...cacheImagens].slice(-CACHE_MAX));
    salvarEstado(estado);
  });
  fila = tarefa.catch(() => {});
  return tarefa;
}

/** Executa `fn` sobre `itens` com no máximo `limite` ao mesmo tempo, mantendo a ordem do resultado. */
async function emParalelo(itens, limite, fn) {
  const saida = new Array(itens.length);
  let proximo = 0;
  await Promise.all(Array.from({ length: Math.min(limite, itens.length) }, async () => {
    while (proximo < itens.length) {
      const i = proximo++;
      saida[i] = await fn(itens[i], i);
    }
  }));
  return saida;
}

/**
 * Desenha cada tabela de `md` como PNG e sobe (catbox, reserva ImgBB), 2 por vez. Devolve as URLs na ordem
 * das tabelas (para passar como `imagens` ao publicarMarkdown) e, em `tempos`, render/upload em ms.
 */
export async function tabelasParaImagens(md, { largura = 760, paralelo = 2 } = {}) {
  const tabelas = extrairTabelas(md);
  if (!tabelas.length) return [];
  const t0 = performance.now();
  const pngs = tabelas.map((t) => desenharTabela(t, { largura }));
  const t1 = performance.now();
  const cache = carregarCache();
  let novos = 0;
  const urls = await emParalelo(pngs, paralelo, async (png, n) => {
    const hash = crypto.createHash('sha256').update(png).digest('hex').slice(0, 32);
    const salva = cache.get(hash);
    if (salva) return salva;
    const url = await subirImagem(png, `tabela${n + 1}.png`);
    cache.delete(hash);
    cache.set(hash, url);
    novos++;
    return url;
  });
  if (novos) await gravarCache().catch(() => {});
  urls.tempos = { render: Math.round(t1 - t0), upload: Math.round(performance.now() - t1), novas: novos, cache: pngs.length - novos };
  return urls;
}

async function chamar(metodo, corpo) {
  const resp = await fetch(`${API}/${metodo}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo),
    signal: AbortSignal.timeout(15000),
  });
  const json = await resp.json();
  if (!json.ok) throw new Error(`Telegraph ${metodo.split('/')[0]}: ${json.error}`);
  return json.result;
}

const lerEstado = () => (fs.existsSync(ESTADO_TELEGRAPH)
  ? JSON.parse(fs.readFileSync(ESTADO_TELEGRAPH, 'utf8'))
  : { paginas: {} });

function salvarEstado(estado) {
  fs.mkdirSync(path.dirname(ESTADO_TELEGRAPH), { recursive: true });
  fs.writeFileSync(ESTADO_TELEGRAPH, JSON.stringify(estado, null, 2));
}

// Publicações em série: evita duas escritas simultâneas de data/telegraph.json.
let fila = Promise.resolve();

/**
 * Publica `md` sob a chave `chave`. Se a chave já tem página, edita a mesma (o link não muda).
 * Na criação, `tituloCaminho` (se dado) define o endereço — o Telegraph monta o caminho a partir do
 * título no createPage (+ "-MM-DD") — e logo depois o título legível do "# " é aplicado com editPage.
 */
export function publicarMarkdown({ chave, md, tituloCaminho = '', imagens = [], autor = '' }) {
  const tarefa = fila.then(async () => {
    const { titulo: tituloMd, nos } = mdParaNos(md, { imagens });
    const titulo = tituloMd || tituloCaminho || chave;
    const estado = lerEstado();
    estado.paginas ??= {};
    let chamadas = 0;
    if (!estado.access_token) {
      const conta = await chamar('createAccount', { short_name: 'riftstream-sets' });
      chamadas++;
      estado.access_token = conta.access_token;
      salvarEstado(estado);
    }
    const comum = { access_token: estado.access_token, title: titulo, author_name: autor, content: nos };
    const existente = estado.paginas[chave];
    let pagina;
    if (existente) {
      pagina = await chamar(`editPage/${existente}`, comum);
      chamadas++;
    } else {
      pagina = await chamar('createPage', { ...comum, title: tituloCaminho || titulo });
      chamadas++;
      if (tituloCaminho && tituloCaminho !== titulo) {
        pagina = await chamar(`editPage/${pagina.path}`, comum);
        chamadas++;
      }
    }
    estado.paginas[chave] = pagina.path;
    salvarEstado(estado);
    return { url: pagina.url || `https://telegra.ph/${pagina.path}`, path: pagina.path, titulo, criada: !existente, chamadas, nos };
  });
  fila = tarefa.catch(() => {});
  return tarefa;
}
