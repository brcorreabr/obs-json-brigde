// Baixa o código do site do RiftStream e grava os conjuntos (sets) e as peças
// de cada classe num banco NeDB em data/itens-riftstream.db.
// Também grava a tabela de gemas (doc _id "gemas"): atributo de cada gema por tipo de item e os
// multiplicadores por tier. A /api/wiki não traz itens nem gemas: eles só existem no bundle do jogo.
// Anéis (docs "anel:<look>"): nome e passiva vêm do bundle; raridade e atributos por nível não estão lá,
// então são lidos dos anéis equipados nos perfis públicos. O mesmo vale para as peças de set (docs "item:<kind>"):
// atributos por nível (porNivel) vêm das peças equipadas nos perfis dos jogadores de data/players.db (só leitura)
// e de quem está jogando nos canais ao vivo do ranking.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import Datastore from '@seald-io/nedb';

const SITE = 'https://riftstream.com.br/';
const DB_FILE = fileURLToPath(new URL('../data/itens-riftstream.db', import.meta.url));

const TIERS = { legend: 'lendario', immortal: 'imortal', arcane: 'arcano', celestial: 'celestial' };
// Ids de set e de peça podem ter dígitos (ex.: dojoarc2, os celestiais novos do Dojo).
const SET_RE = /([a-z][a-z0-9]*):\{name:"([^"]+)",cls:"([a-z]+)",kinds:\[([^\]]*)\],b2:"([^"]*)",b3:"([^"]*)"(?:,(legend|immortal|arcane|celestial):!0)?/g;
const ITEM_RE = /([a-z][a-z0-9]*):\{label:"([^"]+)",effect:"([^"]*)"\}/g;
const BONUS_RE = /\+(\d+)% (Ataque|Vida|Defesa|Crítico|Vel\.)/g;
const STAT = { Ataque: 'ataque', Vida: 'vida', Defesa: 'defesa', 'Crítico': 'critico', 'Vel.': 'velocidade' };
const SLOTS = ['arma', 'elmo', 'armadura'];
const ANEL_RE = /\{look:(\d+),name:"(Anel[^"]*)",effect:"([^"]*)"\}/g;
const API = 'https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com';
const API_PERFIL = `${API}/api/profile/`;
const PLAYERS_FILE = fileURLToPath(new URL('../data/players.db', import.meta.url));
const RARIDADE = ['comum', 'incomum', 'raro', 'epico', 'lendario', 'evento', 'imortal', 'arcano', 'celestial'];
const mediana = (xs) => { const o = [...xs].sort((a, b) => a - b); const m = o.length >> 1; return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2; };

const SLOTS_PERFIL = ['weapon', 'helmet', 'armor'];
const atributos = (i) => ({ raridade: i.rarity, nivel: i.itemLevel, atk: i.atk || 0, hp: i.hp || 0, def: i.def || 0, crit: i.crit || 0, spd: i.spd || 0 });

/** Logins para amostrar: jogadores de data/players.db (só leitura) e quem está jogando nos canais ao vivo do ranking. */
async function loginsParaAmostra() {
  const logins = new Set();
  if (fs.existsSync(PLAYERS_FILE)) {
    for (const linha of fs.readFileSync(PLAYERS_FILE, 'utf8').split('\n')) {
      try { const o = JSON.parse(linha); const l = o.login || o.user || o.name; if (l) logins.add(String(l).toLowerCase()); } catch {}
    }
  }
  try {
    const r = await fetch(`${API}/api/ranking/runs?page=0&size=50&online=true`, { signal: AbortSignal.timeout(15000) });
    const canais = r.ok ? ((await r.json()).items || []).map((c) => c.login).filter(Boolean) : [];
    for (const canal of canais) {
      try {
        const rc = await fetch(`${API}/api/ranking/channel/${encodeURIComponent(canal)}`, { signal: AbortSignal.timeout(8000) });
        if (!rc.ok) continue;
        for (const p of (await rc.json()).now || []) { const l = p.login || p.user || p.name; if (l) logins.add(String(l).toLowerCase()); }
      } catch {}
    }
  } catch {}
  return logins;
}

/**
 * Itens equipados nos perfis públicos: anéis por nome e peças de arma/elmo/armadura por kind.
 * { aneis: { nome: [atributos] }, pecas: { kind: [atributos] } }. Os atributos do perfil não incluem as gemas.
 */
async function amostrasDePerfis() {
  const aneis = {};
  const pecas = {};
  let perfis = 0;
  for (const login of await loginsParaAmostra()) { // um por vez: não sobrecarrega a API do jogo
    try {
      const r = await fetch(API_PERFIL + encodeURIComponent(login), { signal: AbortSignal.timeout(8000) });
      if (!r.ok) continue;
      perfis++;
      for (const i of (await r.json()).equipped || []) {
        if (!(i.itemLevel > 0)) continue;
        if (i.slot === 'ring' && i.name) (aneis[i.name] ??= []).push(atributos(i));
        else if (SLOTS_PERFIL.includes(i.slot) && i.kind) (pecas[i.kind] ??= []).push(atributos(i));
      }
    } catch {}
  }
  return { aneis, pecas, perfis };
}

/** Raridade mais vista nas amostras (empate: a maior). */
function raridadeComum(lista) {
  const n = {};
  for (const x of lista) n[x.raridade] = (n[x.raridade] || 0) + 1;
  return Number(Object.entries(n).sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0]);
}

/**
 * Atributos de um item por nível, pela mediana das amostras: ataque, vida e defesa ≈ proporcionais ao nível,
 * crítico ≈ proporcional a (nível + 38) e velocidade constante (mesmo modelo do up de nível da recomendação).
 */
function escalaPorNivel(amostras) {
  if (!amostras?.length) return null;
  const por = (k) => mediana(amostras.map((x) => x[k] / x.nivel));
  return {
    atk: por('atk'), hp: por('hp'), def: por('def'),
    crit: mediana(amostras.map((x) => x.crit / (x.nivel + 38))),
    spd: mediana(amostras.map((x) => x.spd)),
  };
}

async function baixar(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} em ${url}`);
  return res.text();
}

function parseBonus(texto) {
  const bonus = {};
  for (const [, valor, stat] of texto.matchAll(BONUS_RE)) bonus[STAT[stat]] = Number(valor);
  return bonus;
}

// Converte um literal JS simples do bundle (chaves sem aspas, números como .8) em JSON, sem executar código.
const literal = (txt) => JSON.parse(txt.replace(/([{,])([a-zA-Z_$][\w$]*):/g, '$1"$2":').replace(/([:,[])\.(\d)/g, '$10.$2'));

function parseGemas(bundle) {
  // hK={ruby:{s:[...],s2:[...]},...},uK={atk:1.5,crit:.8,spd:.8},mK=[% vida/def por tier],pK=[fator fixo por tier]
  const tab = bundle.match(/=(\{ruby:\{s:\[.*?\]\}\}),[\w$]+=(\{atk:[\d.]+,crit:[\d.]+,spd:[\d.]+\}),[\w$]+=(\[[\d.,]+\]),[\w$]+=(\[[\d.,]+\])/);
  const nomes = bundle.match(/\{ruby:"[^"#]+",sapphire:"[^"#]+",topaz:"[^"#]+",emerald:"[^"#]+",amethyst:"[^"#]+"\}/); // ignora o mapa de cores (#hex)
  const tiers = bundle.match(/\[("Lasca"(?:,"[^"]+")+)\]/);
  const custo = bundle.match(/=(\[[\d.,]+\]),[\w$]+=\(t,e\)=>Math\.round\(\(10\+t\*3\)\*[\w$]+\[e-1\]\*([\d.]+)\)/);
  if (!tab || !nomes || !tiers) return null;
  const porTipo = literal(tab[1]);
  const nomePorTipo = literal(nomes[0]);
  const ITENS = ['arma', 'elmoArmadura', 'anel'];
  const porItem = (lista) => Object.fromEntries(ITENS.map((k, i) => [k, lista[i]]));
  return {
    _id: 'gemas',
    tipo: 'gemas',
    gemas: Object.entries(porTipo).map(([tipo, g]) => ({
      tipo,
      nome: nomePorTipo[tipo] ?? tipo,
      atributo: porItem(g.s),
      atributo2: porItem(g.s2), // só a partir do tier 5 (Suprema)
    })),
    tiers: JSON.parse(`[${tiers[1]}]`),
    percentualPorTier: literal(tab[3]), // vida/defesa: % do total
    fatorFixoPorTier: literal(tab[4]),
    multiplicadorFixo: literal(tab[2]), // atk, crit (%), spd (%)
    custoPorTier: custo ? literal(custo[1]) : null,
    custoMultiplicador: custo ? Number(custo[2]) : null,
    formula: {
      vidaDefesa: '% = percentualPorTier[tier] × gemPower',
      fixo: 'valor = multiplicadorFixo[stat] × fatorFixoPorTier[tier] × (1 + nívelDoItem/60) × gemPower',
      sorteio: 'o valor real é sorteado entre 85% e 115%',
      custo: 'ouro = (10 + 3 × nívelDoItem) × custoPorTier[tier] × custoMultiplicador',
    },
  };
}

const html = await baixar(SITE);
const bundlePath = html.match(/\/assets\/index-[\w-]+\.js/)?.[0];
if (!bundlePath) throw new Error('Não achei o bundle do jogo na página inicial.');
const bundle = await baixar(new URL(bundlePath, SITE));

const itens = new Map();
for (const [, kind, nome, efeito] of bundle.matchAll(ITEM_RE)) itens.set(kind, { nome, efeito });

const amostras = await amostrasDePerfis();
const escalaDaPeca = (kind) => {
  const lista = amostras.pecas[kind] || [];
  if (!lista.length) return { porNivel: null, raridadeIndice: null, amostras: 0 };
  const rar = raridadeComum(lista);
  return { porNivel: escalaPorNivel(lista.filter((x) => x.raridade === rar)), raridadeIndice: rar, amostras: lista.length };
};

const docs = [];
for (const [, id, nome, classe, kindsRaw, b2, b3, flag] of bundle.matchAll(SET_RE)) {
  const kinds = kindsRaw.replaceAll('"', '').split(',');
  docs.push({
    _id: `set:${id}`,
    tipo: 'set',
    set: id,
    nome,
    classe,
    tier: TIERS[flag] ?? 'comum',
    arcano: flag === 'arcane',
    bonus2: { texto: b2, ...parseBonus(b2) },
    bonus3: { texto: b3, ...parseBonus(b3) },
    pecas: kinds.map((kind, i) => ({ kind, slot: SLOTS[i], ...itens.get(kind) })),
  });
  kinds.forEach((kind, i) => docs.push({
    _id: `item:${kind}`,
    tipo: 'item',
    kind,
    slot: SLOTS[i],
    set: id,
    classe,
    tier: TIERS[flag] ?? 'comum',
    arcano: flag === 'arcane',
    ...itens.get(kind),
    ...escalaDaPeca(kind),
  }));
}
if (!docs.length) throw new Error('Nenhum set encontrado: o formato do bundle mudou.');

const aneisBundle = [...bundle.matchAll(ANEL_RE)];
for (const [, look, nome, efeito] of aneisBundle) {
  const lista = amostras.aneis[nome] || [];
  // O mesmo anel cai em raridades diferentes (ex.: Supernova lendária e celestial): guarda a maior vista.
  const rar = lista.length ? Math.max(...lista.map((x) => x.raridade)) : null;
  docs.push({
    _id: `anel:${look}`,
    tipo: 'anel',
    look: Number(look),
    nome,
    efeito,
    raid: efeito.match(/^Exclusivo da (Raid [^.]+)\./)?.[1] ?? null,
    raridade: rar == null ? null : RARIDADE[rar] ?? String(rar), // maior raridade vista; null = ninguém dos perfis usa
    raridadeIndice: rar,
    porNivel: escalaPorNivel(lista.filter((x) => x.raridade === rar)),
    amostras: lista.length,
  });
}
const gemas = parseGemas(bundle);
if (gemas) docs.push(gemas);
else console.warn('Aviso: tabela de gemas não encontrada no bundle (formato mudou); sets gravados mesmo assim.');

fs.mkdirSync(new URL('../data/', import.meta.url), { recursive: true });
const db = new Datastore({ filename: DB_FILE });
await db.loadDatabaseAsync();
const atualizadoEm = Date.now();
for (const doc of docs) await db.updateAsync({ _id: doc._id }, { ...doc, bundle: bundlePath, atualizadoEm }, { upsert: true });
await db.compactDatafileAsync();

const sets = docs.filter((d) => d.tipo === 'set');
const aneis = docs.filter((d) => d.tipo === 'anel');
const nPecas = docs.filter((d) => d.tipo === 'item').length;
const porClasse = Object.groupBy(sets, (s) => s.classe);
console.log(`Bundle ${bundlePath}: ${sets.length} sets, ${nPecas} peças, ${gemas ? `${gemas.gemas.length} gemas` : 'sem gemas'} -> ${DB_FILE}`);
for (const [classe, lista] of Object.entries(porClasse)) console.log(`  ${classe}: ${lista.length} sets`);
const pecasDocs = docs.filter((d) => d.tipo === 'item');
console.log(`  perfis lidos: ${amostras.perfis}; peças de set com atributos vistos: ${pecasDocs.filter((d) => d.porNivel).length}/${pecasDocs.length}`);
const semDados = pecasDocs.filter((d) => !d.porNivel).map((d) => d.kind);
if (semDados.length) console.log(`    sem amostra: ${semDados.join(', ')}`);
console.log(`  anéis: ${aneis.length} (${aneis.filter((a) => a.porNivel).length} com atributos vistos em perfis)`);
for (const a of aneis) console.log(`    ${a.nome} [${a.raridade ?? '?'}] ${a.amostras} perfil(is)`);
