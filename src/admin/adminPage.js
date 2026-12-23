// Página única do admin. Todo texto vindo do servidor entra via textContent/value.
export const ADMIN_HTML = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>OBS JSON Bridge · Admin</title>
<style>
  :root {
    --bg: #0f1115; --card: #171a21; --line: #262b36; --text: #e6e8ee; --muted: #8b93a7;
    --accent: #6d8cff; --ok: #3fb950; --warn: #d29922; --err: #f85149; --changed: #2a3557;
  }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--text); font: 14px/1.45 system-ui, "Segoe UI", sans-serif; }
  header { position: sticky; top: 0; z-index: 5; background: rgba(15,17,21,.94); backdrop-filter: blur(6px);
    border-bottom: 1px solid var(--line); padding: 12px 24px; display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
  h1 { font-size: 16px; margin: 0 8px 0 0; font-weight: 600; }
  .pill { display: inline-flex; align-items: center; gap: 6px; padding: 3px 10px; border-radius: 999px;
    background: var(--card); border: 1px solid var(--line); color: var(--muted); font-size: 12px; }
  .pill::before { content: ""; width: 8px; height: 8px; border-radius: 50%; background: var(--muted); }
  .pill.running::before { background: var(--ok); }
  .pill.starting::before, .pill.stopping::before { background: var(--warn); }
  .pill.stopped::before, .pill.crashed::before { background: var(--err); }
  .spacer { flex: 1; }
  input[type=search] { width: 240px; }
  input, textarea { background: #0c0e12; color: var(--text); border: 1px solid var(--line); border-radius: 6px;
    padding: 7px 9px; font: 13px ui-monospace, Consolas, monospace; width: 100%; }
  input:focus, textarea:focus { outline: none; border-color: var(--accent); }
  button { background: var(--card); color: var(--text); border: 1px solid var(--line); border-radius: 6px;
    padding: 7px 14px; font: inherit; cursor: pointer; }
  button:hover:not(:disabled) { border-color: var(--accent); }
  button.primary { background: var(--accent); border-color: var(--accent); color: #fff; font-weight: 600; }
  button:disabled { opacity: .5; cursor: default; }
  main { max-width: 1600px; margin: 0 auto; padding: 20px 24px 60px; display: grid; grid-template-columns: minmax(280px, 2fr) minmax(0, 3fr); gap: 16px; align-items: start; }
  .col { display: grid; gap: 16px; min-width: 0; }
  /* Coluna da esquerda: chat em cima, logs embaixo, presa no topo ao rolar os menus. */
  #side { position: sticky; top: 72px; display: flex; flex-direction: column; gap: 16px; height: calc(100vh - 110px); min-height: 560px; min-width: 0; }
  #chat { flex: 1; display: flex; flex-direction: column; min-height: 300px; }
  #logCard { flex: none; }
  #chat h2 { margin-bottom: 8px; }
  #chatList { flex: 1; overflow-y: auto; background: #0a0b0e; border: 1px solid var(--line); border-radius: 8px; padding: 8px 10px; font-size: 13px; }
  #chatList .empty { color: var(--muted); }
  #chatList { display: flex; flex-direction: column; gap: 4px; padding: 6px; }
  .cm { background: #1f1f23; border: 1px solid #2c8b84; border-radius: 6px; padding: 5px 8px; line-height: 1.6; overflow-wrap: anywhere; color: #efeff1; }
  .cm.ret { background: #3b1a1a; }
  .cm.first { background: #1d2a3d; }
  .cm .t { color: #adadb8; font-size: 12px; margin-right: 4px; }
  .cm .mod { display: inline-flex; vertical-align: middle; margin-right: 3px; }
  .cm .mb { background: none; border: 0; padding: 1px; margin: 0 1px; color: #efeff1; cursor: pointer; border-radius: 3px; display: inline-flex; }
  .cm .mb:hover { background: #3a3a3d; }
  .cm .mb:disabled { opacity: .35; cursor: default; }
  .cm .mb svg { width: 16px; height: 16px; display: block; }
  .cm .bd { display: inline-block; background: #dedee3; color: #18181b; font-size: 10px; font-weight: 700; text-transform: uppercase; border-radius: 3px; padding: 0 4px; margin-right: 4px; vertical-align: 1px; line-height: 15px; }
  .cm .bot { display: inline-flex; vertical-align: middle; margin-right: 3px; color: #00c853; }
  .cm .bot svg { width: 16px; height: 16px; }
  .cm .n { font-weight: 700; }
  .cm .me { font-style: italic; }
  .cm.gone .x { color: #adadb8; font-style: italic; }
  .cm.gone { opacity: .6; }
  .cm .note { color: #adadb8; font-size: 11px; margin-left: 6px; }
  .cm.notice { border-left: 4px solid #e91916; background: #2a1d1d; }
  .cm .nt { font-weight: 700; }
  .cm .nt .rw { margin-left: 10px; }
  .cm .sys { margin-bottom: 2px; }
  .cm .em { height: 24px; vertical-align: middle; margin: -4px 1px; }
  #chatForm { display: grid; gap: 6px; margin-top: 10px; }
  #chatForm .row { display: flex; gap: 6px; }
  #chatForm select { background: #0c0e12; color: var(--text); border: 1px solid var(--line); border-radius: 6px; padding: 6px 8px; font: inherit; }
  #chatText { flex: 1; min-width: 0; }
  .card { background: var(--card); border: 1px solid var(--line); border-radius: 10px; padding: 16px 18px; }
  .card h2 { margin: 0 0 4px; font-size: 15px; }
  .help { color: var(--muted); font-size: 12.5px; white-space: pre-line; margin: 0 0 12px; }
  .field { display: grid; grid-template-columns: 280px 1fr; gap: 6px 14px; align-items: center; padding: 6px 8px; border-radius: 6px; }
  .field.changed { background: var(--changed); }
  .field label { font: 12.5px ui-monospace, Consolas, monospace; word-break: break-all; }
  .field .note { grid-column: 2; color: var(--warn); font-size: 12px; }
  .row { display: flex; gap: 6px; }
  .row button { padding: 4px 10px; font-size: 12px; white-space: nowrap; }
  #msg { font-size: 13px; }
  #msg.err { color: var(--err); } #msg.ok { color: var(--ok); }
  #logs { background: #0a0b0e; border: 1px solid var(--line); border-radius: 8px; padding: 10px; height: 220px;
    overflow: auto; font: 12px/1.4 ui-monospace, Consolas, monospace; white-space: pre-wrap; margin: 0; color: #c9d1d9; }
  .hidden { display: none !important; }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .chip { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border: 1px solid var(--line);
    border-radius: 999px; background: #0c0e12; cursor: pointer; font-weight: 600; font-size: 12.5px; user-select: none; }
  .chip input { width: auto; margin: 0; accent-color: currentColor; }
  .chip.off { opacity: .45; }
  .chip.off span { text-decoration: line-through; }
  .chips-actions { display: flex; gap: 6px; margin-top: 6px; }
  .chips-actions button { padding: 3px 10px; font-size: 12px; }
  input[type=color].swatch { width: 38px; min-width: 38px; height: 33px; padding: 2px; cursor: pointer; }
  #raids.pending { border-color: var(--warn); }
  #raids.pending h2 { color: var(--warn); }
  #raids .empty { color: var(--muted); font-size: 13px; }
  .raid { display: grid; gap: 4px; padding: 10px 0; border-top: 1px solid var(--line); }
  .raid:first-of-type { border-top: 0; }
  .raid a { color: var(--accent); font-weight: 600; }
  .raid .acc { font-size: 12.5px; }
  .raid .acc b { font-family: ui-monospace, Consolas, monospace; }
  .raid .why { color: var(--muted); font-size: 12px; }
  .raid .row { margin-top: 4px; }
  #history .empty { color: var(--muted); font-size: 13px; }
  .hist .status { font-size: 12px; font-weight: 600; margin-left: 6px; }
  .hist .status.concluida { color: var(--ok); }
  .hist .status.incompleta { color: var(--err); }
  #historyList { max-height: 65vh; overflow-y: auto; padding-right: 4px; }
  .hist > summary { cursor: pointer; list-style: none; }
  .hist > summary::-webkit-details-marker { display: none; }
  .hist > summary::before { content: '▸ '; color: var(--muted); }
  .hist[open] > summary::before { content: '▾ '; }
  .hist .resumo { color: var(--muted); font-size: 12px; margin-left: 6px; }
  .hist-tools { display: flex; gap: 8px; margin: 0 0 6px; }
  .hist .status.lendo { color: var(--warn); }
  .hist .status.sem-acesso { color: var(--err); }
  .hist .msgs { margin: 4px 0; padding-left: 18px; }
  .hist .msgs .fail { color: var(--err); }
  .hist ul { margin: 2px 0 0; padding-left: 18px; font-size: 12.5px; }
  @media (max-width: 1000px) { main { grid-template-columns: 1fr; } #side { position: static; height: auto; } #chat { height: 520px; flex: none; } }
  @media (max-width: 760px) { .field { grid-template-columns: 1fr; } .field .note { grid-column: 1; } }
</style>
</head>
<body>
<header>
  <h1>OBS JSON Bridge · Admin</h1>
  <span id="status" class="pill">...</span>
  <span id="msg"></span>
  <span class="spacer"></span>
  <input id="filter" type="search" placeholder="Filtrar variáveis...">
  <button id="jogar" title="Todas as contas mandam a mensagem automática ($jogar) agora no canal do $jogar automático">Mandar $jogar</button>
  <button id="restart">Reiniciar bridge</button>
  <button id="save" class="primary" disabled>Salvar e aplicar</button>
</header>
<main>
  <div id="side">
    <section id="chat" class="card">
      <h2>Chat da Twitch</h2>
      <div id="chatList"><div class="empty">Sem mensagens ainda.</div></div>
      <form id="chatForm" autocomplete="off">
        <select id="chatAccount" aria-label="Conta que envia">
          <option value="correabrunoo">correabrunoo</option>
          <option value="botchedaro">botchedaro</option>
        </select>
        <div class="row">
          <input id="chatText" maxlength="500" placeholder="Mensagem..." aria-label="Mensagem">
          <button id="chatSend" class="primary" type="submit">Enviar</button>
        </div>
      </form>
    </section>
    <section id="logCard" class="card">
      <h2>Logs da bridge</h2>
      <pre id="logs"></pre>
    </section>
  </div>
  <div class="col">
  <section id="raids" class="card">
    <h2>Raids pendentes</h2>
    <p class="help">Estas contas não conseguiram mandar o comando da raid. Se o chat da live é só para seguidores, siga o canal com cada conta listada e clique em Reenviar.</p>
    <div id="raidList"></div>
  </section>
  <section id="history" class="card">
    <h2>Raids de outros canais</h2>
    <p class="help">Comando de raid enviado em outras lives e os itens que as nossas contas droparam no fim da raid. Sem o fim da raid no tempo limite, ela fica como incompleta e a leitura do chat para.</p>
    <div class="hist-tools"><button type="button" id="histOpenAll">Expandir todas</button><button type="button" id="histCloseAll">Recolher todas</button></div>
    <div id="historyList"></div>
  </section>
  <div id="groups"></div>
  </div>
</main>
<script>
const $ = (sel) => document.querySelector(sel);
const fields = new Map(); // key -> { input, original, wrap }
let saving = false;

const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  for (const child of children) if (child != null) node.append(child);
  return node;
};

function setMsg(text, kind = '') { const m = $('#msg'); m.textContent = text; m.className = kind; }

function refreshDirty() {
  let dirty = 0;
  for (const f of fields.values()) {
    const changed = f.input.value !== f.original;
    f.wrap.classList.toggle('changed', changed);
    if (changed) dirty++;
  }
  $('#save').disabled = saving || dirty === 0;
  $('#save').textContent = dirty ? 'Salvar e aplicar (' + dirty + ')' : 'Salvar e aplicar';
  return dirty;
}

const normRarity = (v) => String(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

// Seletor de raridades: um chip por raridade, com o nome na cor dela.
// Valor salvo: lista separada por vírgula; vazio = padrão; "nenhuma" = nenhuma marcada.
function rarityEditor(def, value) {
  const { options, none } = def.widget;
  const valid = new Set(options.map((o) => o.value));
  const defaults = String(def.example || '').split(',').map(normRarity).filter((r) => valid.has(r));
  const raw = value.trim();
  const picked = raw === '' ? defaults : raw.split(',').map(normRarity);
  const box = el('div', { className: 'chips' });
  const checks = options.map((opt) => {
    const cb = el('input', { type: 'checkbox', checked: picked.includes(opt.value) });
    const chip = el('label', { className: 'chip', title: opt.value }, cb, el('span', { textContent: opt.label }));
    chip.style.color = opt.color;
    chip.style.borderColor = opt.color + '66';
    const paint = () => chip.classList.toggle('off', !cb.checked);
    cb.addEventListener('change', () => { paint(); refreshDirty(); });
    paint();
    box.append(chip);
    return { cb, value: opt.value, paint };
  });
  const setAll = (fn) => { for (const c of checks) { c.cb.checked = fn(c.value); c.paint(); } refreshDirty(); };
  const btn = (text, fn) => { const b = el('button', { type: 'button', textContent: text }); b.addEventListener('click', fn); return b; };
  const actions = el('div', { className: 'chips-actions' },
    btn('todas', () => setAll(() => true)),
    btn('nenhuma', () => setAll(() => false)),
    btn('padrão', () => setAll((v) => defaults.includes(v))));
  const proxy = {
    get value() {
      const sel = checks.filter((c) => c.cb.checked).map((c) => c.value);
      if (!sel.length) return none;
      const joined = sel.join(',');
      return joined === defaults.join(',') ? '' : joined;
    },
  };
  return { node: el('div', {}, box, actions), proxy };
}

const HEX6 = /^#[0-9a-f]{6}$/i;
const toHex6 = (v) => {
  const t = String(v || '').trim();
  if (/^#[0-9a-f]{3}$/i.test(t)) return '#' + t.slice(1).split('').map((c) => c + c).join('');
  return HEX6.test(t) ? t : '';
};

function render({ groups, values }) {
  const root = $('#groups');
  root.replaceChildren();
  fields.clear();
  for (const group of groups) {
    const card = el('section', { className: 'card' }, el('h2', { textContent: group.title }));
    if (group.help) card.append(el('p', { className: 'help', textContent: group.help }));
    for (const def of group.keys) {
      const value = values[def.key] ?? '';
      if (def.widget?.type === 'rarities') {
        const { node, proxy } = rarityEditor(def, value);
        const wrap = el('div', { className: 'field' }, el('label', { textContent: def.key }), node);
        wrap.dataset.search = (def.key + ' ' + group.title + ' raridade').toLowerCase();
        card.append(wrap);
        fields.set(def.key, { input: proxy, original: proxy.value, wrap });
        continue;
      }
      const input = el('input', { type: def.secret ? 'password' : 'text', value, placeholder: def.example || '',
        autocomplete: 'off', spellcheck: false, id: 'f_' + def.key });
      input.addEventListener('input', refreshDirty);
      const row = el('div', { className: 'row' }, input);
      if (def.widget?.type === 'color') {
        const picker = el('input', { type: 'color', className: 'swatch', title: 'Escolher cor' });
        const sync = () => { picker.value = (toHex6(input.value) || toHex6(def.example) || '#000000').toLowerCase(); };
        picker.addEventListener('input', () => { input.value = picker.value; refreshDirty(); });
        input.addEventListener('input', sync);
        sync();
        row.prepend(picker);
      }
      if (def.secret) {
        const toggle = el('button', { type: 'button', textContent: 'mostrar' });
        toggle.addEventListener('click', () => {
          const show = input.type === 'password';
          input.type = show ? 'text' : 'password';
          toggle.textContent = show ? 'ocultar' : 'mostrar';
        });
        row.append(toggle);
      }
      const wrap = el('div', { className: 'field' }, el('label', { htmlFor: input.id, textContent: def.key }), row);
      if (def.supervisor) wrap.append(el('div', { className: 'note', textContent: 'Só vale depois de reiniciar o npm start (porta do próprio admin).' }));
      wrap.dataset.search = (def.key + ' ' + group.title).toLowerCase();
      card.append(wrap);
      fields.set(def.key, { input, original: value, wrap });
    }
    root.append(card);
  }
  applyFilter();
  refreshDirty();
}

function applyFilter() {
  const q = $('#filter').value.trim().toLowerCase();
  for (const card of $('#groups').children) {
    let visible = 0;
    for (const wrap of card.querySelectorAll('.field')) {
      const hit = !q || wrap.dataset.search.includes(q);
      wrap.classList.toggle('hidden', !hit);
      if (hit) visible++;
    }
    card.classList.toggle('hidden', visible === 0);
  }
}

async function api(path, body) {
  const res = await fetch(path, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) { location.reload(); throw new Error('Sessão expirada.'); }
  if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
  return data;
}

async function load() {
  try { render(await api('/api/config')); }
  catch (e) { setMsg('Falha ao carregar: ' + e.message, 'err'); }
}

$('#filter').addEventListener('input', applyFilter);
$('#histOpenAll').addEventListener('click', () => setAllHistory(true));
$('#histCloseAll').addEventListener('click', () => setAllHistory(false));

$('#save').addEventListener('click', async () => {
  const updates = {};
  for (const [key, f] of fields) if (f.input.value !== f.original) updates[key] = f.input.value;
  saving = true; refreshDirty(); setMsg('Salvando...');
  try {
    const r = await api('/api/config', { updates });
    for (const [key, value] of Object.entries(updates)) fields.get(key).original = value;
    setMsg(r.changed.length ? 'Salvo (' + r.changed.length + ') — bridge reiniciando.' + (r.needsFullRestart ? ' ADMIN_PORT só muda reiniciando o npm start.' : '') : 'Nada mudou.', 'ok');
  } catch (e) { setMsg('Erro ao salvar: ' + e.message, 'err'); }
  saving = false; refreshDirty();
});

$('#jogar').addEventListener('click', async () => {
  const btn = $('#jogar');
  const texto = fields.get('TWITCH_AUTO_MENSAGEM')?.original || '$jogar';
  // No modo offstream o $jogar vai para o OFFSTREAM_CANAL (se preenchido); a resposta diz o canal usado.
  const canal = fields.get('TWITCH_CANAL')?.original;
  if (!confirm('Mandar "' + texto + '" agora por todas as contas no canal do $jogar automático' + (canal ? ' (#' + canal + ')' : '') + '?')) return;
  btn.disabled = true;
  setMsg('Mandando "' + texto + '"...');
  try {
    const r = await api('/api/jogar', {});
    const ok = r.results.filter((x) => !x.error).map((x) => x.login);
    const bad = r.results.filter((x) => x.error).map((x) => (x.login || 'conta ' + (x.index + 1)) + ': ' + x.error);
    const parts = [];
    if (ok.length) parts.push('"' + r.message + '" enviado em #' + r.channel + ' por ' + ok.join(', ') + '.');
    if (bad.length) parts.push('Falhou — ' + bad.join(' | '));
    setMsg(parts.join(' ') || 'Nenhuma conta configurada.', bad.length ? 'err' : 'ok');
  } catch (e) { setMsg('Erro ao mandar $jogar: ' + e.message, 'err'); }
  btn.disabled = false;
});

$('#restart').addEventListener('click', async () => {
  try { await api('/api/restart', {}); setMsg('Bridge reiniciando...', 'ok'); }
  catch (e) { setMsg('Erro: ' + e.message, 'err'); }
});

window.addEventListener('beforeunload', (e) => { if (refreshDirty()) e.preventDefault(); });

const STATUS_TEXT = { running: 'Bridge rodando', starting: 'Iniciando...', stopping: 'Parando...', stopped: 'Bridge parada', crashed: 'Bridge caiu' };
let raidsShown = '';
let raidBusy = false;

async function raidAct(action, id, btns) {
  if (raidBusy) return;
  raidBusy = true;
  for (const b of btns) b.disabled = true;
  setMsg(action === 'retry' ? 'Reenviando a mensagem da raid...' : 'Descartando...');
  try {
    const r = await api('/api/raids', { action, id });
    if (action === 'retry') {
      const ok = r.results.filter((x) => !x.error).map((x) => x.login);
      const bad = r.results.filter((x) => x.error).map((x) => (x.login || 'conta ' + (x.index + 1)) + ': ' + x.error);
      setMsg(bad.length ? 'Ainda falhou — ' + bad.join(' | ') : 'Enviado por ' + ok.join(', ') + '.', bad.length ? 'err' : 'ok');
    } else setMsg('Raid descartada.', 'ok');
    raidsShown = '';
  } catch (e) { setMsg('Erro: ' + e.message, 'err'); }
  raidBusy = false;
  for (const b of btns) b.disabled = false;
}

function renderRaids(list) {
  const key = JSON.stringify(list || []);
  if (key === raidsShown) return;
  raidsShown = key;
  const box = $('#raidList');
  box.replaceChildren();
  const pending = Boolean(list && list.length);
  $('#raids').classList.toggle('pending', pending);
  if (!pending) box.append(el('p', { className: 'empty', textContent: 'Nenhuma raid pendente.' }));
  for (const raid of list || []) {
    const link = el('a', { href: 'https://twitch.tv/' + encodeURIComponent(raid.channel), target: '_blank', rel: 'noopener noreferrer', textContent: '#' + raid.channel });
    const head = el('div', {}, link, ' — raid ' + raid.code + ' · ' + new Date(raid.createdAt).toLocaleString());
    const accs = raid.accounts.map((a) => el('div', { className: 'acc' },
      a.followersOnly ? 'Siga o canal com ' : 'Falhou com ',
      el('b', { textContent: a.login || ('conta ' + (a.index + 1)) }),
      el('span', { className: 'why', textContent: ' (' + a.error + ')' })));
    const retry = el('button', { className: 'primary', textContent: 'Reenviar' });
    const dismiss = el('button', { textContent: 'Descartar' });
    const btns = [retry, dismiss];
    retry.addEventListener('click', () => raidAct('retry', raid.id, btns));
    dismiss.addEventListener('click', () => raidAct('dismiss', raid.id, btns));
    box.append(el('div', { className: 'raid' }, head, ...accs,
      el('div', { className: 'why', textContent: 'Mensagem: ' + raid.text }),
      el('div', { className: 'row' }, retry, dismiss)));
  }
}

let historyShown = '';
// Raid aberta/fechada pelo usuário (canal:código -> true/false); sem escolha, só as que estão lendo abrem.
const histOpen = new Map();
let histLast = [];
const HIST_STATUS = { lendo: 'lendo o chat...', concluida: 'concluída', incompleta: 'incompleta', 'sem-acesso': 'sem acesso ao chat' };

function setAllHistory(open) {
  for (const raid of histLast) histOpen.set(raid.channel + ':' + raid.code, open);
  for (const d of document.querySelectorAll('#historyList details')) d.open = open;
}

function renderHistory(list) {
  const key = JSON.stringify(list || []);
  if (key === historyShown) return;
  historyShown = key;
  histLast = list || [];
  const box = $('#historyList');
  box.replaceChildren();
  if (!list || !list.length) box.append(el('p', { className: 'empty', textContent: 'Nenhuma raid de outro canal ainda.' }));
  for (const raid of list || []) {
    const link = el('a', { href: 'https://twitch.tv/' + encodeURIComponent(raid.channel), target: '_blank', rel: 'noopener noreferrer', textContent: raid.channel });
    const id = raid.channel + ':' + raid.code;
    const nMsgs = (raid.messages || []).length;
    const nFail = (raid.messages || []).filter((m) => m.error).length;
    const nDrops = (raid.drops || []).length;
    const resumo = [nMsgs + ' msg' + (nMsgs === 1 ? '' : 's') + (nFail ? ' (' + nFail + ' falha' + (nFail === 1 ? '' : 's') + ')' : ''),
      nDrops + ' drop' + (nDrops === 1 ? '' : 's')].join(' · ');
    const head = el('summary', {}, link, ': $raid ' + raid.code,
      el('span', { className: 'status ' + raid.status, textContent: HIST_STATUS[raid.status] || raid.status }),
      el('span', { className: 'why', textContent: ' · ' + new Date(raid.startedAt).toLocaleString() }),
      el('span', { className: 'resumo', textContent: '· ' + resumo }));
    const drops = raid.drops && raid.drops.length
      ? el('ul', {}, ...raid.drops.map((d) => el('li', { textContent: d.player + ' dropou ' + d.item + ' (' + d.rarity + ')' })))
      : el('div', { className: 'why', textContent: raid.status === 'sem-acesso' ? 'Nenhuma conta conseguiu falar no chat; o "$raid" não foi enviado (veja Raids pendentes).'
        : raid.status === 'lendo' && raid.sentAt === null ? 'Capturada; o "$raid" sai depois da saudação e da espera...'
        : raid.status === 'lendo' && !raid.totalDrops ? 'Aguardando o fim da raid...'
        : raid.totalDrops ? 'Nossas contas não droparam nada (' + raid.totalDrops + ' item(ns) na raid).' : 'Nenhum item registrado.' });
    const hhmmss = (iso) => new Date(iso).toLocaleTimeString();
    const msgs = (raid.messages || []).length
      ? el('ul', { className: 'msgs' }, ...raid.messages.map((m) => el('li', m.error ? { className: 'fail' } : {},
        el('span', { className: 'why', textContent: hhmmss(m.at) + ' ' }),
        m.login + (m.error ? ' falhou ao enviar "' + m.text + '" (' + m.error + ')' : ' enviou "' + m.text + '"'))))
      : null;
    const item = el('details', { className: 'raid hist', open: histOpen.has(id) ? histOpen.get(id) : raid.status === 'lendo' },
      ...[head, msgs, drops].filter(Boolean));
    item.addEventListener('toggle', () => histOpen.set(id, item.open));
    box.append(item);
  }
}

let chatShown = '';
const CHAT_ICONS = {
  ban: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2"><circle cx="10" cy="10" r="7"/><path d="M5 5l10 10"/></svg>',
  timeout: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2"><circle cx="10" cy="10" r="7"/><path d="M10 6v4l3 2"/></svg>',
  delete: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 6h12M8 6V4h4v2M6 6l1 10h6l1-10"/></svg>',
  bot: '<svg viewBox="0 0 20 20" fill="currentColor"><rect x="3" y="6" width="14" height="10" rx="3"/><rect x="9" y="2" width="2" height="4"/><circle cx="7.5" cy="11" r="1.5" fill="#1f1f23"/><circle cx="12.5" cy="11" r="1.5" fill="#1f1f23"/></svg>',
};
const CHAT_MOD_TITLES = { ban: 'Banir', timeout: 'Suspender por 60 s', delete: 'Excluir mensagem' };
const CHAT_BADGES = { broadcaster: 'Streamer', moderator: 'Moderador', vip: 'VIP', subscriber: 'Inscrito', founder: 'Fundador', staff: 'Staff', partner: 'Verificado', turbo: 'Turbo', prime: 'Prime' };
const CHAT_COLORS = ['#FF0000', '#5B7FFF', '#00B300', '#D2383F', '#FF7F50', '#9ACD32', '#FF4500', '#2E8B57', '#DAA520', '#D2691E', '#5F9EA0', '#1E90FF', '#FF69B4', '#8A2BE2', '#00FF7F'];
function chatColor(m) {
  if (m.color) return m.color;
  let h = 0;
  for (const c of String(m.nick || '')) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return CHAT_COLORS[h % CHAT_COLORS.length];
}
function chatGoneNote(removed) {
  if (!removed) return '';
  if (removed === 'ban') return '(banido)';
  if (removed === 'delete') return '';
  if (removed === 'clear') return '(chat limpo)';
  return '(suspenso por ' + (removed.split(':')[1] || '?') + 's)';
}
async function chatModerate(action, m, btn) {
  const who = m.name || m.nick;
  if (action === 'ban' && !confirm('Banir ' + who + ' do canal?')) return;
  btn.disabled = true;
  try {
    const r = await api('/api/chat/mod', { account: $('#chatAccount').value, action, id: m.id });
    const done = { ban: who + ' banido', timeout: who + ' suspenso por 60 s', delete: 'Mensagem de ' + who + ' excluída' };
    setMsg(done[action] + ' (por ' + r.login + ').', 'ok');
  } catch (e) { setMsg('Moderação: ' + e.message, 'err'); btn.disabled = false; }
}
function chatTextNodes(m) {
  const chars = Array.from(String(m.text || ''));
  const out = [];
  let pos = 0;
  for (const em of m.emotes || []) {
    if (em.s < pos || em.e >= chars.length || (!em.url && !em.id)) continue;
    if (em.s > pos) out.push(chars.slice(pos, em.s).join(''));
    const code = chars.slice(em.s, em.e + 1).join('');
    const src = em.url ? String(em.url) : 'https://static-cdn.jtvnw.net/emoticons/v2/' + encodeURIComponent(em.id) + '/default/dark/1.0';
    out.push(el('img', { className: 'em', alt: code, title: code, src, loading: 'lazy' }));
    pos = em.e + 1;
  }
  if (pos < chars.length) out.push(chars.slice(pos).join(''));
  return out;
}
function renderChat(list) {
  list = Array.isArray(list) ? list : [];
  const key = JSON.stringify(list);
  if (key === chatShown) return;
  chatShown = key;
  const box = $('#chatList');
  const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
  box.textContent = '';
  if (!list.length) { box.append(el('div', { className: 'empty', textContent: 'Sem mensagens ainda.' })); return; }
  for (const m of list) {
    const row = el('div', { className: 'cm' + (m.notice ? ' notice' : m.returning ? ' ret' : m.first ? ' first' : '') + (m.removed ? ' gone' : '') });
    if (m.notice) {
      const title = el('div', { className: 'nt', textContent: m.notice.title });
      if (m.notice.reward) title.append(el('span', { className: 'rw', textContent: '+' + m.notice.reward + ' pontos' }));
      row.append(title);
      if (m.notice.system) row.append(el('div', { className: 'sys', textContent: m.notice.system }));
      if (!m.text) { box.append(row); continue; }
    }
    row.append(el('span', { className: 't', textContent: new Date(m.at).toLocaleTimeString().slice(0, 5) }));
    const mod = el('span', { className: 'mod' });
    for (const action of ['ban', 'timeout', 'delete']) {
      const b = el('button', { type: 'button', className: 'mb', title: CHAT_MOD_TITLES[action] });
      b.innerHTML = CHAT_ICONS[action];
      b.disabled = !m.id || Boolean(m.removed);
      b.addEventListener('click', () => chatModerate(action, m, b));
      mod.append(b);
    }
    row.append(mod);
    if (m.returning) row.append(el('span', { className: 'bd', textContent: 'Espectadores retornados ao chat' }));
    if (m.first) row.append(el('span', { className: 'bd', textContent: 'Primeira mensagem' }));
    for (const b of m.badges || []) {
      if (b === 'bot') { const ic = el('span', { className: 'bot', title: 'Bot' }); ic.innerHTML = CHAT_ICONS.bot; row.append(ic); }
      else if (CHAT_BADGES[b]) row.append(el('span', { className: 'bd', textContent: CHAT_BADGES[b] }));
    }
    const color = chatColor(m);
    const name = el('span', { className: 'n', textContent: m.name || m.nick || '?' });
    name.style.color = color;
    row.append(name);
    if (m.removed === 'delete') row.append(': ', el('span', { className: 'x', textContent: '<mensagem excluída>' }));
    else {
      const text = el('span', { className: 'x' + (m.me ? ' me' : '') }, ...chatTextNodes(m));
      if (m.me && !m.removed) text.style.color = color;
      row.append(m.me ? ' ' : ': ', text);
    }
    const note = chatGoneNote(m.removed);
    if (note) row.append(el('span', { className: 'note', textContent: note }));
    box.append(row);
  }
  if (atBottom) box.scrollTop = box.scrollHeight;
}

$('#chatAccount').value = localStorage.getItem('chatAccount') || 'correabrunoo';
$('#chatAccount').addEventListener('change', () => localStorage.setItem('chatAccount', $('#chatAccount').value));
$('#chatForm').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const input = $('#chatText');
  const text = input.value.trim();
  if (!text) return;
  const btn = $('#chatSend');
  btn.disabled = true;
  try {
    const r = await api('/api/chat', { account: $('#chatAccount').value, text });
    input.value = '';
    setMsg('Mensagem enviada por ' + r.login + '.', 'ok');
    const box = $('#chatList'); box.scrollTop = box.scrollHeight;
  } catch (e) { setMsg('Chat: ' + e.message, 'err'); }
  finally { btn.disabled = false; input.focus(); }
});

let chatVer = '';
async function poll() {
  try {
    const s = await api('/api/status?chat=' + chatVer);
    const pill = $('#status');
    pill.className = 'pill ' + s.state;
    pill.textContent = (STATUS_TEXT[s.state] || s.state) + (s.state === 'running' && s.since ? ' desde ' + new Date(s.since).toLocaleTimeString() : '');
    const logs = $('#logs');
    const atBottom = logs.scrollHeight - logs.scrollTop - logs.clientHeight < 30;
    logs.textContent = s.logs.join('\\n');
    if (atBottom) logs.scrollTop = logs.scrollHeight;
    renderRaids(s.raids);
    renderHistory(s.raidHistory);
    if (Array.isArray(s.chat)) { renderChat(s.chat); chatVer = String(s.chatVersion || ''); }
  } catch { $('#status').className = 'pill stopped'; $('#status').textContent = 'Admin offline'; }
  setTimeout(poll, 2000);
}

load();
poll();
</script>
</body>
</html>
`;

// Tela de senha para quem abre o admin de outro aparelho da rede (ADMIN_REDE).
export const LOGIN_HTML = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>OBS JSON Bridge · Entrar</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #0f1115; color: #e6e8ee;
    font: 15px/1.45 system-ui, "Segoe UI", sans-serif; padding: 16px; }
  form { width: 100%; max-width: 340px; background: #171a21; border: 1px solid #262b36; border-radius: 10px; padding: 22px; }
  h1 { font-size: 17px; margin: 0 0 4px; }
  p { margin: 0 0 16px; color: #8b93a7; font-size: 13px; }
  input { width: 100%; background: #0c0e12; color: #e6e8ee; border: 1px solid #262b36; border-radius: 6px;
    padding: 11px; font: inherit; margin-bottom: 12px; }
  input:focus { outline: none; border-color: #6d8cff; }
  button { width: 100%; background: #6d8cff; color: #fff; border: 0; border-radius: 6px; padding: 11px; font: inherit;
    font-weight: 600; cursor: pointer; }
  button:disabled { opacity: .6; }
  #erro { color: #f85149; font-size: 13px; min-height: 18px; margin: 10px 0 0; }
</style>
</head>
<body>
<form id="f">
  <h1>OBS JSON Bridge</h1>
  <p>Digite a senha do admin (ADMIN_SENHA).</p>
  <input id="senha" type="password" autocomplete="current-password" placeholder="Senha" autofocus required>
  <button id="btn" type="submit">Entrar</button>
  <div id="erro" role="alert"></div>
</form>
<script>
  const form = document.getElementById('f');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('btn');
    const erro = document.getElementById('erro');
    btn.disabled = true; erro.textContent = '';
    try {
      const res = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ senha: document.getElementById('senha').value }) });
      const data = await res.json().catch(() => ({}));
      if (res.ok) { location.reload(); return; }
      erro.textContent = data.error || ('Erro ' + res.status);
    } catch (err) { erro.textContent = 'Sem conexão com o PC.'; }
    btn.disabled = false;
  });
</script>
</body>
</html>
`;
