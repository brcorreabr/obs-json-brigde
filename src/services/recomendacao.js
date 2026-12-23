// Recomendação de sets de um jogador do RiftStream: análise (critério por classe, CRITERIOS), Markdown e publicação no
// Telegraph com o endereço recomendacao--<player>-<classe>. Usado pelo comando !recomendacao do chat e
// pela ferramenta tools/calcularSets.js. Não depende do .env (a URL da API pode ser passada).
//
// Premissas (o jogo aplica bônus de set no servidor; o bundle só tem o texto):
// - Comparação de set: cada peça nova entra no nível da peça atual do espaço, com atributos estimados pelas
//   peças iguais vistas nos perfis (porNivel do banco, npm run itens:baixar); as gemas continuam as do jogador.
// - Bônus de set em % multiplicam o total do perfil (ataque, vida, defesa, vel.).
// - Bônus de Crítico soma pontos; acima de 60% cada ponto vira +3% de dano crítico.
// - EDPS = ataque × (vel ÷ base) × [1 + chance × (golpe crítico − 1)], golpe = 1,75 + critDmg.
// - EHP  = vida × (100 + defesa × 4) / 100.
// - Gemas (tabela do bundle, doc "gemas" do banco): ataque é fixo e soma ao ataque base (antes do % de set);
//   crítico soma pontos; vida, defesa e velocidade em % multiplicam o total. Valor no meio do sorteio (±15%).
//   Engastes livres recebem gema nova; gemas já engastadas podem ser trocadas (paga removeCost + a gema nova).
//   VEL, vida% e defesa% das gemas somam num total único por atributo (VEL junto com a VEL dos itens).
// Regra de progressão: sem nenhuma peça de set arcano equipada, a sugestão é uma trilha
// imortal (provisório) → arcano (transição) → celestial (meta).
import Datastore from '@seald-io/nedb';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { publicarMarkdown, tabelasParaImagens } from './telegraph.js';
import { RARITIES } from '../config/rarities.js';

const API_PADRAO = 'https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com';
const DB_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'data', 'itens-riftstream.db');
const ASPD_BASE = { archer: 5.06, warrior: 4.6, cleric: 4.6 };
const CRIT_CAP = 60;
const SLOTS = { weapon: 'Arma', helmet: 'Elmo', armor: 'Armadura' };
// Tipo de item na tabela de gemas do jogo (cada gema dá um atributo diferente em cada tipo).
const ORDEM_SLOT = ['weapon', 'helmet', 'armor', 'ring'];
// Meta de nível de item para sets arcanos/celestiais (informada pelo streamer).
const META_NIVEL = { min: 350, max: 400 };
const SLOTS_GEMA = { weapon: ['Arma', 'arma'], helmet: ['Elmo', 'elmoArmadura'], armor: ['Armadura', 'elmoArmadura'], ring: ['Anel', 'anel'] };
export const TIER_GEMA_REF = 4; // Perfeita: referência das sugestões de gema (trocas e caminho)
const TIERS_GEMA_SUGESTAO = [4, 5, 6]; // Perfeita, Suprema e Prismática: uma tabela de sugestão cada
const NIVEL_MIN_ENGASTE = 20;
// Gemas saem com valor sorteado (±15% da média). Na troca de uma gema engastada (valor real) por outra,
// a nova entra pelo pior sorteio: só sugerimos trocas que compensam mesmo com azar (evita o vai-e-volta).
export const PIOR_SORTEIO = 0.85;
export const MELHOR_SORTEIO = 1.15; // só para mostrar a faixa do sorteio na ficha
// Ganho mínimo no critério da classe (CRITERIOS) para sugerir troca de gema e de set.
const GANHO_MINIMO = 0.005;
// Critério de cada classe (confirmado no código de combate do jogo):
// - dano: ataque × velocidade (até o teto vira mais golpes; acima, dano extra) × crítico; defesa: dano × 100/(100 + def×4);
// - cura do clérigo: (2,4×ataque + 1,5×nível + 6) × vel ÷ teto, sem crítico.
// Arqueiro fica longe e vive de dano; guerreiro bate e segura a linha; clérigo cura e precisa sobreviver.
// `colunas` = colunas de variação nas tabelas; dProd é sempre a do critério (a que ordena as sugestões).
export const CRITERIOS = {
  archer: { rotulo: 'EDPS', valor: (r) => r.edps, colunas: [['EDPS', 'dProd'], ['EHP', 'dEhp']], dano: false,
    texto: 'Para arqueiro, a ficha prioriza o **EDPS** (dano): ele ataca de longe e quase não apanha. O EHP aparece só como informação.' },
  warrior: { rotulo: 'EDPS × EHP', valor: (r) => r.edps * r.ehp, colunas: [['EDPS', 'dEdps'], ['EHP', 'dEhp'], ['EDPS × EHP', 'dProd']], dano: true,
    texto: 'Para guerreiro, a ficha prioriza **EDPS × EHP**: ele fica na linha de frente, precisa bater e aguentar.' },
  cleric: { rotulo: 'Cura × EHP', valor: (r) => r.cura * r.ehp, colunas: [['Cura', 'dCura'], ['EHP', 'dEhp'], ['Cura × EHP', 'dProd']], dano: false,
    texto: 'Para clérigo, a ficha prioriza **Cura × EHP**. Cada cura vale 2,4 × ataque + 1,5 × nível + 6, e mais velocidade cura mais rápido; ' +
      '**crítico e dano crítico não aumentam a cura**. O EHP entra porque clérigo caído não cura ninguém.' },
};

export const CLASSES = {
  archer: { nome: 'Arqueiro', slug: 'arqueiro' },
  warrior: { nome: 'Guerreiro', slug: 'guerreiro' },
  cleric: { nome: 'Clérigo', slug: 'clerigo' },
};
export const TIER_ROTULO = { comum: 'comum', lendario: 'lendário', imortal: 'imortal', arcano: 'arcano', celestial: 'celestial' };
export const ETAPAS = [
  // top: quantas combinações mostrar na etapa (Infinity = todas).
  { tier: 'imortal', titulo: 'Imortal (provisório: montar agora)', top: 5 },
  { tier: 'arcano', titulo: 'Arcano (transição para o celestial)', top: 5 },
  { tier: 'celestial', titulo: 'Celestial (meta)', top: Infinity },
];

export class PerfilNaoEncontrado extends Error {}

async function carregarBanco(tentativa = 1) {
  const db = new Datastore({ filename: DB_PATH });
  try {
    await db.loadDatabaseAsync();
  } catch (erro) {
    // O npm run itens:baixar regrava o arquivo (rename de .db~): espera um pouco e tenta de novo.
    if (tentativa >= 3) throw erro;
    await new Promise((r) => setTimeout(r, 1000 * tentativa));
    return carregarBanco(tentativa + 1);
  }
  const sets = await db.findAsync({ tipo: 'set' });
  if (!sets.length) throw new Error('Banco de itens vazio. Rode antes: npm run itens:baixar');
  const gemas = await db.findOneAsync({ _id: 'gemas' }); // null em bancos antigos: sem sugestão de gema
  const aneis = await db.findAsync({ tipo: 'anel' }); // vazio em bancos antigos: sem comparação de anéis
  const pecasBanco = await db.findAsync({ tipo: 'item' }); // porNivel: atributos por nível vistos nos perfis
  return { sets, gemas, aneis, pecasBanco };
}

/** Atributos que `n` gemas `gema` no tier `tier` dão num item de nível `nivel` (valor médio do sorteio). */
export function efeitoGema(tabela, gema, tipoItem, tier, nivel, n = 1, gemPower = 1) {
  const e = { atk: 0, crit: 0, hpPct: 0, defPct: 0, spdPct: 0 };
  const stats = [gema.atributo[tipoItem]];
  if (tier >= 5) stats.push(gema.atributo2[tipoItem]); // Suprema e Prismática dão o 2º atributo
  for (const st of stats) {
    if (st === 'hp' || st === 'def') e[`${st}Pct`] += tabela.percentualPorTier[tier - 1] * gemPower * n;
    else {
      const v = tabela.multiplicadorFixo[st] * tabela.fatorFixoPorTier[tier - 1] * (1 + nivel / 60) * gemPower * n;
      if (st === 'atk') e.atk += v; else if (st === 'crit') e.crit += v; else e.spdPct += v;
    }
  }
  return e;
}

/** Efeito de uma gema já engastada (valores do perfil: fixos somam; pct vem ×10). */
export function efeitoGemaEngastada(gm) {
  const e = { atk: 0, crit: 0, hpPct: 0, defPct: 0, spdPct: 0 };
  for (const [st, v, pctFlag] of [[gm.stat, gm.value, gm.pct], [gm.stat2, gm.value2, gm.pct2]]) {
    if (!st || !v) continue;
    if (pctFlag) { if (st === 'hp' || st === 'def') e[`${st}Pct`] += v / 10; continue; }
    if (st === 'atk') e.atk += v; else if (st === 'crit') e.crit += v; else if (st === 'spd') e.spdPct += v;
  }
  return e;
}

const somarEfeito = (a, b, sinal = 1) => {
  const r = { ...a };
  for (const k of Object.keys(b)) r[k] = (r[k] || 0) + sinal * b[k];
  return r;
};

const custoGema = (tabela, tier, nivel) =>
  tabela.custoPorTier ? Math.round((10 + nivel * 3) * tabela.custoPorTier[tier - 1] * tabela.custoMultiplicador) : null;

/** Texto curto do efeito, ex.: "+58 ataque, +5% vida". */
export function descreverEfeito(e) {
  const f = (v, d = 0) => v.toFixed(d).replace('.', ',');
  return [
    e.atk && `+${f(e.atk)} ataque`,
    e.crit && `+${f(e.crit, 1)}% crítico`,
    e.spdPct && `+${f(e.spdPct, 1)}% VEL`,
    e.hpPct && `+${f(e.hpPct, 1)}% vida`,
    e.defPct && `+${f(e.defPct, 1)}% defesa`,
  ].filter(Boolean).join(', ');
}

async function buscarPerfil(login, apiUrl) {
  const res = await fetch(`${apiUrl}/api/profile/${encodeURIComponent(login)}`, { signal: AbortSignal.timeout(10000) });
  if (res.status === 404) throw new PerfilNaoEncontrado(`"${login}" não tem perfil no RiftStream`);
  if (!res.ok) throw new Error(`Perfil ${login}: HTTP ${res.status}`);
  return res.json();
}

/** Analisa as combinações de set de `login`. `todos` desliga a regra da trilha. */
export async function analisarJogador(login, { apiUrl = API_PADRAO, todos = false } = {}) {
  const [{ sets, gemas: tabelaGemas, aneis: aneisBanco, pecasBanco }, perfil] = await Promise.all([carregarBanco(), buscarPerfil(String(login).toLowerCase(), apiUrl)]);
  const cls = perfil.cls;
  if (!ASPD_BASE[cls]) throw new Error(`Classe desconhecida: ${cls}`);
  const porId = new Map(sets.map((s) => [s.set, s]));

  // Bônus ativo para uma contagem {set: peças}.
  function bonusDe(contagem) {
    const b = { ataque: 0, vida: 0, defesa: 0, critico: 0, velocidade: 0 };
    const nomes = [];
    for (const [id, n] of Object.entries(contagem)) {
      const s = porId.get(id);
      if (!s || n < 2) continue;
      const tier = n >= 3 ? s.bonus3 : s.bonus2;
      for (const k of Object.keys(b)) b[k] += tier[k] || 0;
      nomes.push(`${s.nome} ${n}/3`);
    }
    return { b, nomes };
  }

  // Contagem atual pelas peças equipadas (anel e cosmético não fazem parte de set).
  const pecasSet = (perfil.equipped || []).filter((i) => SLOTS[i.slot]);
  const atual = {};
  for (const i of pecasSet) if (i.set) atual[i.set] = (atual[i.set] || 0) + 1;
  const bonusAtual = bonusDe(atual);
  // Peças de um set que o banco não conhece: o bônus delas fica de fora e a análise sai distorcida.
  const setsDesconhecidos = [...new Set(pecasSet.filter((i) => i.set && !porId.has(i.set)).map((i) => i.set))];

  // Quem já tem peça arcana ou celestial não volta para a trilha que começa no imortal.
  const temArcano = pecasSet.some((i) => ['arcano', 'celestial'].includes(porId.get(i.set)?.tier));
  const trilha = !temArcano && !todos;
  const setsClasse = sets.filter((s) => s.classe === cls);
  const setsSugeridos = trilha ? setsClasse.filter((s) => ETAPAS.some((e) => e.tier === s.tier)) : setsClasse;

  // Status "base" = perfil sem o bônus de set ativo.
  const st = perfil.stats;
  const base = {
    atk: st.atk / (1 + bonusAtual.b.ataque / 100),
    hp: st.maxHp / (1 + bonusAtual.b.vida / 100),
    def: st.def / (1 + bonusAtual.b.defesa / 100),
    aspd: st.aspd / (1 + bonusAtual.b.velocidade / 100),
    // crítico mostrado já vem limitado a 60; o excedente já está em critDmg.
    crit: st.crit - bonusAtual.b.critico,
    critDmg: st.critDmg,
  };

  // VEL dos itens (com gemas já engastadas) é uma soma única: aspd = base × (1+agi·2%) × (1 + VEL/100) × (1 + set%).
  // (conferido com correabrunoo: agilidade 126 bate exato.) Gema de VEL entra nessa soma, não multiplica sozinha.
  // Vida% e defesa% das gemas também somam num total único (o perfil já tem esse total aplicado).
  let velItens = 0, hpGemas = 0, defGemas = 0, critItens = 0;
  for (const i of perfil.equipped || []) {
    velItens += i.spd || 0;
    critItens += i.crit || 0;
    for (const gm of i.gems || []) {
      const e = efeitoGemaEngastada(gm);
      velItens += e.spdPct; hpGemas += e.hpPct; defGemas += e.defPct; critItens += e.crit;
    }
  }
  // Crítico no teto: o perfil mostra 60 e o excedente já virou dano crítico. Estimamos o crítico bruto
  // (itens + gemas + set, um piso) para saber quanto dano crítico some se uma gema de crítico sair.
  if (st.crit >= CRIT_CAP) {
    const bruto = Math.max(CRIT_CAP, critItens + bonusAtual.b.critico);
    base.crit = bruto - bonusAtual.b.critico;
    base.critDmg = st.critDmg - (bruto - CRIT_CAP) * 0.03;
  }

  // g = efeito de gemas novas (efeitoGema), somado por cima do que o perfil já tem.
  function avaliar(b, g = null) {
    // g.hp / g.def = vida/defesa planas a mais (up de nível); entram antes do % das gemas e do set.
    const atk = (base.atk + (g?.atk || 0)) * (1 + b.ataque / 100);
    const hp = (base.hp + (g?.hp || 0) * (1 + hpGemas / 100)) * (1 + b.vida / 100) * ((100 + hpGemas + (g?.hpPct || 0)) / (100 + hpGemas));
    const def = (base.def + (g?.def || 0) * (1 + defGemas / 100)) * (1 + b.defesa / 100) * ((100 + defGemas + (g?.defPct || 0)) / (100 + defGemas));
    const aspd = base.aspd * (1 + b.velocidade / 100) * ((100 + velItens + (g?.spdPct || 0)) / (100 + velItens));
    const critBruto = base.crit + b.critico + (g?.crit || 0);
    const crit = Math.min(CRIT_CAP, critBruto);
    const critDmg = base.critDmg + Math.max(0, critBruto - CRIT_CAP) * 0.03;
    const golpe = 1.75 + critDmg;
    const edps = atk * (aspd / ASPD_BASE[cls]) * (1 + (crit / 100) * (golpe - 1));
    const ehp = (hp * (100 + def * 4)) / 100;
    // Cura por segundo do clérigo (proporcional): sem crítico; velocidade conta igual ao dano.
    const cura = (2.4 * atk + 1.5 * (perfil.level || 1) + 6) * (aspd / ASPD_BASE[cls]);
    return { atk, hp, def, aspd, crit, critDmg, edps, ehp, cura };
  }

  const ref = avaliar(bonusAtual.b);
  const criterio = CRITERIOS[cls] ?? CRITERIOS.warrior;
  // Variação no critério da classe (o campo dProd das sugestões).
  const dAlvo = (r) => criterio.valor(r) / criterio.valor(ref) - 1;

  // Peças novas: atributos (ataque, vida, defesa, crítico, VEL) estimados pelas peças iguais vistas nos perfis
  // (porNivel do banco), no mesmo nível da peça que o jogador usa naquele espaço. Sem amostra da peça, usa a
  // mediana das peças do mesmo espaço e tier da classe. As gemas continuam as do jogador.
  const SLOT_PT = { arma: 'weapon', elmo: 'helmet', armadura: 'armor' };
  const pecaPorKind = new Map((pecasBanco || []).map((p) => [p.kind, p]));
  const mediana = (xs) => { const o = [...xs].sort((x, y) => x - y); const m = o.length >> 1; return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2; };
  function escalaDaPeca(kind, slotPt, tier) {
    const doc = pecaPorKind.get(kind);
    if (doc?.porNivel) return doc.porNivel;
    const parecidas = (pecasBanco || []).filter((p) => p.porNivel && p.classe === cls && p.slot === slotPt && p.tier === tier);
    if (!parecidas.length) return null;
    return Object.fromEntries(['atk', 'hp', 'def', 'crit', 'spd'].map((k) => [k, mediana(parecidas.map((p) => p.porNivel[k]))]));
  }
  const atualPorSlot = Object.fromEntries(Object.keys(SLOTS).map((slot) => [slot, pecasSet.find((i) => i.slot === slot) || null]));
  const niveis = pecasSet.map((i) => i.itemLevel).filter((n) => n > 0);
  const nivelPadrao = niveis.length ? Math.max(...niveis) : perfil.level || 1;
  const ATRIBUTOS_PECA = ['atk', 'hp', 'def', 'crit', 'spd'];
  /** Diferença de atributos ao trocar a peça do espaço `slot` pela peça `kind` (null = sem dados). */
  function deltaDaPeca(slot, kind, slotPt, tier) {
    const atualItem = atualPorSlot[slot];
    if (atualItem?.kind === kind) return { atk: 0, hp: 0, def: 0, crit: 0, spd: 0 }; // já é essa peça
    const esc = escalaDaPeca(kind, slotPt, tier);
    if (!esc) return null;
    const n = atualItem?.itemLevel || nivelPadrao;
    const nova = { atk: esc.atk * n, hp: esc.hp * n, def: esc.def * n, crit: esc.crit * (n + 38), spd: esc.spd };
    return Object.fromEntries(ATRIBUTOS_PECA.map((k) => [k, nova[k] - (atualItem?.[k] || 0)]));
  }

  // Candidatos: 3/3 e 2/3 de cada set. No 2/3, o espaço livre fica com a peça atual do jogador, no espaço
  // que render mais; o bônus sai da contagem real das 3 peças (a peça livre pode fechar 2/3 de outro set).
  const linhas = [];
  const setsSemAtributos = [];
  for (const s of setsSugeridos) {
    const pecasDoSet = (s.pecas || []).map((p) => ({ ...p, slotPerfil: SLOT_PT[p.slot] })).filter((p) => p.slotPerfil);
    const deltas = Object.fromEntries(pecasDoSet.map((p) => [p.slotPerfil, deltaDaPeca(p.slotPerfil, p.kind, p.slot, s.tier)]));
    if (pecasDoSet.length < 3 || Object.values(deltas).some((d) => !d)) { setsSemAtributos.push(s.nome); continue; }
    const t = TIER_ROTULO[s.tier] ?? s.tier;
    const opcoes = [{ pecas: 3, livre: null }, ...pecasDoSet.map((p) => ({ pecas: 2, livre: p.slotPerfil }))];
    const avaliadas = opcoes.map(({ pecas, livre }) => {
      if (livre && atualPorSlot[livre]?.set === s.set) return null; // a peça livre já é do set: seria o 3/3
      const contagem = { [s.set]: pecas };
      if (livre && atualPorSlot[livre]?.set) contagem[atualPorSlot[livre].set] = (contagem[atualPorSlot[livre].set] || 0) + 1;
      const g = { atk: 0, hp: 0, def: 0, crit: 0, spdPct: 0 };
      let trocas = 0;
      for (const p of pecasDoSet) {
        if (p.slotPerfil === livre) continue;
        const d = deltas[p.slotPerfil];
        g.atk += d.atk; g.hp += d.hp; g.def += d.def; g.crit += d.crit; g.spdPct += d.spd;
        if (atualPorSlot[p.slotPerfil]?.kind !== p.kind) trocas++;
      }
      const r = avaliar(bonusDe(contagem).b, g);
      return {
        rotulo: `${s.nome} [${t}] ${pecas}/3${livre ? ` + ${SLOTS[livre].toLowerCase()} atual` : ''}`,
        nome: s.nome, pecas, livre, contagem, set: s, ...r,
        dEdps: r.edps / ref.edps - 1, dCura: r.cura / ref.cura - 1,
        dEhp: r.ehp / ref.ehp - 1,
        dProd: dAlvo(r),
        trocas,
      };
    }).filter(Boolean);
    const tres = avaliadas.find((x) => x.pecas === 3);
    const dois = avaliadas.filter((x) => x.pecas === 2).sort((x, y) => y.dProd - x.dProd)[0];
    if (tres) linhas.push(tres);
    if (dois) linhas.push(dois);
  }

  const pecas = Object.keys(SLOTS).map((slot) => {
    const item = pecasSet.find((i) => i.slot === slot);
    const s = item?.set ? porId.get(item.set) : null;
    return { slot, item, set: s, setId: item?.set || null };
  });

  // Gemas: para cada item com engastes livres, a melhor gema (todos os livres com ela) em cada tier sugerido.
  function sugerirGemas(tier) {
    const gemas = [];
    const gemPower = perfil.gemPower ?? 1;
    for (const item of perfil.equipped || []) {
      const tipo = SLOTS_GEMA[item.slot];
      const livres = (item.sockets || 0) - (item.gems?.length || 0);
      if (!tipo || livres <= 0 || (item.itemLevel || 0) < NIVEL_MIN_ENGASTE) continue;
      const opcoes = tabelaGemas.gemas.map((gema) => {
        const efeito = efeitoGema(tabelaGemas, gema, tipo[1], tier, item.itemLevel, livres, gemPower);
        const r = avaliar(bonusAtual.b, efeito);
        // Faixa do sorteio: as mesmas gemas no pior e no melhor valor possível.
        const efeitoPior = efeitoGema(tabelaGemas, gema, tipo[1], tier, item.itemLevel, livres, gemPower * PIOR_SORTEIO);
        const efeitoMelhor = efeitoGema(tabelaGemas, gema, tipo[1], tier, item.itemLevel, livres, gemPower * MELHOR_SORTEIO);
        const rPior = avaliar(bonusAtual.b, efeitoPior);
        const rMelhor = avaliar(bonusAtual.b, efeitoMelhor);
        const prod = (x) => dAlvo(x);
        return {
          gema, efeito, efeitoPior, efeitoMelhor,
          dEdps: r.edps / ref.edps - 1, dCura: r.cura / ref.cura - 1,
          dEhp: r.ehp / ref.ehp - 1,
          dProd: prod(r),
          faixaProd: [prod(rPior), prod(rMelhor)],
          faixaEdps: [rPior.edps / ref.edps - 1, rMelhor.edps / ref.edps - 1],
        };
      });
      const custo = custoGema(tabelaGemas, tier, item.itemLevel);
      gemas.push({
        slot: item.slot,
        nome: tipo[0],
        nivel: item.itemLevel,
        livres,
        custoTotal: custo == null ? null : custo * livres,
        equilibrio: [...opcoes].sort((x, y) => y.dProd - x.dProd)[0],
        dano: [...opcoes].sort((x, y) => y.dEdps - x.dEdps)[0],
        opcoes,
      });
    }
    const ordemSlot = ['weapon', 'helmet', 'armor', 'ring'];
    gemas.sort((x, y) => ordemSlot.indexOf(x.slot) - ordemSlot.indexOf(y.slot));
    return gemas;
  }
  const gemasPorTier = tabelaGemas
    ? TIERS_GEMA_SUGESTAO.filter((t) => t <= tabelaGemas.tiers.length)
      .map((t) => ({ tierGema: { numero: t, nome: tabelaGemas.tiers[t - 1] }, gemas: sugerirGemas(t) }))
    : [];
  const gemas = gemasPorTier.find((x) => x.tierGema.numero === TIER_GEMA_REF)?.gemas ?? [];
  // Trocas: em cada item, troca gulosa de uma gema engastada por outra do mesmo tier, enquanto ganhar
  // pelo menos 0,5% no critério da classe. Custo = removeCost da gema que sai + preço da gema nova.
  const trocasGema = [];
  let trocaAnel = null; // melhor troca isolada no anel, mesmo abaixo de 0,5% (para o parágrafo de gemas do anel)
  let efeitoTodas = null;
  let efeitoTodasMelhor = null;
  if (tabelaGemas) {
    const gemPower = perfil.gemPower ?? 1;
    const varia = (g) => { const r = avaliar(bonusAtual.b, g); return { r, dProd: dAlvo(r) }; };
    for (const item of perfil.equipped || []) {
      const tipo = SLOTS_GEMA[item.slot];
      if (!tipo || !item.gems?.length) continue;
      const engastadas = item.gems.map((gm) => ({ gm, efeito: efeitoGemaEngastada(gm), tipo: gm.type, tier: gm.tier || TIER_GEMA_REF }));
      let g = { atk: 0, crit: 0, hpPct: 0, defPct: 0, spdPct: 0 };
      let atualProd = 0;
      let gMelhor = g; // as mesmas trocas, com as gemas novas no melhor sorteio
      let atualProdMelhor = 0;
      const passos = [];
      const trocadas = new Set();
      for (;;) {
        let melhor = null;
        engastadas.forEach((e, idx) => {
          if (trocadas.has(idx)) return;
          for (const gema of tabelaGemas.gemas) {
            if (gema.tipo === e.tipo) continue;
            const nova = efeitoGema(tabelaGemas, gema, tipo[1], e.tier, item.itemLevel, 1, gemPower * PIOR_SORTEIO);
            const cand = somarEfeito(somarEfeito(g, e.efeito, -1), nova);
            const { dProd } = varia(cand);
            if (!melhor || dProd > melhor.dProd) melhor = { idx, gema, nova, cand, dProd };
          }
        });
        if (item.slot === 'ring' && !passos.length && melhor) {
          const e = engastadas[melhor.idx];
          trocaAnel = { sai: e.gm.name || e.tipo, entra: `${melhor.gema.nome} (${tabelaGemas.tiers[e.tier - 1]})`, efeito: melhor.nova, ganho: melhor.dProd,
            gemas: engastadas.length, nomes: [...new Set(engastadas.map((x) => x.gm.name || x.tipo))] };
        }
        if (!melhor || melhor.dProd - atualProd < GANHO_MINIMO) break;
        const e = engastadas[melhor.idx];
        const custoNova = custoGema(tabelaGemas, e.tier, item.itemLevel) || 0;
        const novaMelhor = efeitoGema(tabelaGemas, melhor.gema, tipo[1], e.tier, item.itemLevel, 1, gemPower * MELHOR_SORTEIO);
        const candMelhor = somarEfeito(somarEfeito(gMelhor, e.efeito, -1), novaMelhor);
        const prodMelhor = varia(candMelhor).dProd;
        passos.push({
          sai: e.gm.name || e.tipo,
          entra: `${melhor.gema.nome} (${tabelaGemas.tiers[e.tier - 1]})`,
          efeito: melhor.nova,
          efeitoMelhor: novaMelhor,
          ganho: melhor.dProd - atualProd,
          ganhoMelhor: prodMelhor - atualProdMelhor,
          custo: (e.gm.removeCost || 0) + custoNova,
        });
        trocadas.add(melhor.idx);
        g = melhor.cand;
        atualProd = melhor.dProd;
        gMelhor = candMelhor;
        atualProdMelhor = prodMelhor;
      }
      if (!passos.length) continue;
      const { r } = varia(g);
      trocasGema.push({
        slot: item.slot, nome: tipo[0], nivel: item.itemLevel, passos, efeito: g,
        dEdps: r.edps / ref.edps - 1, dCura: r.cura / ref.cura - 1, dEhp: r.ehp / ref.ehp - 1, dProd: atualProd, dProdMelhor: atualProdMelhor,
        custoTotal: passos.reduce((t, p) => t + p.custo, 0),
      });
      efeitoTodas = efeitoTodas ? somarEfeito(efeitoTodas, g) : g;
      efeitoTodasMelhor = efeitoTodasMelhor ? somarEfeito(efeitoTodasMelhor, gMelhor) : gMelhor;
    }
    const ordemSlot = ['weapon', 'helmet', 'armor', 'ring'];
    trocasGema.sort((x, y) => ordemSlot.indexOf(x.slot) - ordemSlot.indexOf(y.slot));
  }
  let trocasTotal = null;
  if (efeitoTodas) {
    const r = avaliar(bonusAtual.b, efeitoTodas);
    const rMelhor = avaliar(bonusAtual.b, efeitoTodasMelhor);
    trocasTotal = {
      dEdps: r.edps / ref.edps - 1, dCura: r.cura / ref.cura - 1, dEhp: r.ehp / ref.ehp - 1,
      dProd: dAlvo(r),
      dProdMelhor: dAlvo(rMelhor),
      custo: trocasGema.reduce((t, x) => t + x.custoTotal, 0),
      passos: trocasGema.reduce((t, x) => t + x.passos.length, 0),
      critBruto: base.crit + bonusAtual.b.critico, critDepois: base.crit + bonusAtual.b.critico + efeitoTodas.crit,
    };
  }

  // Up de nível (estimativa): em perfis públicos, itens do mesmo nome e raridade em níveis diferentes
  // mostram atk/def/vida ≈ proporcionais ao nível (erro mediano ~1%), crítico ≈ proporcional a (nível + 38)
  // e velocidade constante. Os valores do item não incluem as gemas. O ganho ignora o multiplicador de
  // atributos (força etc.), então tende a ser um pouco conservador.
  const ups = [];
  const naMeta = []; // itens arcanos/celestiais que já chegaram ao nível META_NIVEL.max
  for (const item of perfil.equipped || []) {
    const tipo = SLOTS_GEMA[item.slot];
    const n = item.itemLevel || 0;
    if (tipo && (item.rarity ?? 0) >= 7 && n >= META_NIVEL.max) naMeta.push({ nome: tipo[0], item, nivel: n });
    if (!tipo || (item.rarity ?? 0) < 7 || n <= 0 || n >= META_NIVEL.max) continue;
    const alvos = {};
    for (const alvo of [META_NIVEL.min, META_NIVEL.max]) {
      if (n >= alvo) { alvos[alvo] = null; continue; }
      const k = alvo / n - 1;
      const g = {
        atk: (item.atk || 0) * k, def: (item.def || 0) * k, hp: (item.hp || 0) * k,
        crit: (item.crit || 0) * ((alvo + 38) / (n + 38) - 1), hpPct: 0, defPct: 0, spdPct: 0,
      };
      const r = avaliar(bonusAtual.b, g);
      alvos[alvo] = {
        g, dEdps: r.edps / ref.edps - 1, dCura: r.cura / ref.cura - 1, dEhp: r.ehp / ref.ehp - 1,
        dProd: dAlvo(r),
      };
    }
    ups.push({ slot: item.slot, nome: tipo[0], item, nivel: n, raridade: item.rarity, alvos });
  }
  const chaveUp = (u) => (u.alvos[META_NIVEL.max]?.dProd || 0) / Math.max(1, META_NIVEL.max - u.nivel);
  ups.sort((x, y) => chaveUp(y) - chaveUp(x));

  const tierGema = tabelaGemas ? { numero: TIER_GEMA_REF, nome: tabelaGemas.tiers[TIER_GEMA_REF - 1] } : null;

  // Anel: fora de qualquer set. Quanto ele (com as gemas dele) pesa hoje = avaliar sem os atributos dele.
  let anel = null;
  const itemAnel = (perfil.equipped || []).find((i) => i.slot === 'ring');
  if (itemAnel) {
    const gemasAnel = (itemAnel.gems || []).reduce((t, gm) => somarEfeito(t, efeitoGemaEngastada(gm)),
      { atk: 0, crit: 0, hpPct: 0, defPct: 0, spdPct: 0 });
    const sem = avaliar(bonusAtual.b, {
      atk: -((itemAnel.atk || 0) + gemasAnel.atk), hp: -(itemAnel.hp || 0), def: -(itemAnel.def || 0),
      crit: -((itemAnel.crit || 0) + gemasAnel.crit), spdPct: -((itemAnel.spd || 0) + gemasAnel.spdPct),
      hpPct: -gemasAnel.hpPct, defPct: -gemasAnel.defPct,
    });
    anel = { item: itemAnel, gemas: gemasAnel, dEdps: ref.edps / sem.edps - 1, dEhp: ref.ehp / sem.ehp - 1 };
    const delta = (g) => {
      const r = avaliar(bonusAtual.b, { hpPct: 0, defPct: 0, ...g });
      return { dEdps: r.edps / ref.edps - 1, dCura: r.cura / ref.cura - 1, dEhp: r.ehp / ref.ehp - 1, dProd: dAlvo(r) };
    };
    const n = itemAnel.itemLevel || 0;
    // +1 nível no anel (mesmo modelo do up de nível): ataque/vida/defesa ∝ nível, crítico ∝ nível + 38.
    if (n > 0) {
      const k = 1 / n;
      const g = { atk: (itemAnel.atk || 0) * k, hp: (itemAnel.hp || 0) * k, def: (itemAnel.def || 0) * k,
        crit: (itemAnel.crit || 0) * (1 / (n + 38)) };
      anel.mais1 = { nivel: n + 1, g, ...delta(g) };
    }
    // Outros anéis arcanos/celestiais no mesmo nível do seu, com as mesmas gemas (atributos estimados dos perfis).
    anel.comparacao = n > 0 ? aneisBanco
      .filter((a) => a.porNivel && (a.raridadeIndice ?? 0) >= 7)
      .map((a) => {
        const est = { atk: a.porNivel.atk * n, hp: a.porNivel.hp * n, def: a.porNivel.def * n, crit: a.porNivel.crit * (n + 38), spd: a.porNivel.spd };
        // O mesmo anel pode existir em outra raridade (ex.: Supernova lendário × celestial): aí é outra opção.
        const proprio = a.nome === itemAnel.name && (a.raridadeIndice ?? itemAnel.rarity) === itemAnel.rarity;
        const d = proprio ? { dEdps: 0, dEhp: 0, dCura: 0, dProd: 0 } : delta({
          atk: est.atk - (itemAnel.atk || 0), hp: est.hp - (itemAnel.hp || 0), def: est.def - (itemAnel.def || 0),
          crit: est.crit - (itemAnel.crit || 0), spdPct: est.spd - (itemAnel.spd || 0),
        });
        return { nome: a.nome, raridade: a.raridade, efeito: a.efeito, raid: a.raid, est, proprio, ...d };
      }) : [];
    if (n > 0 && anel.comparacao.length && !anel.comparacao.some((o) => o.proprio)) {
      const mesmo = aneisBanco.find((a) => a.nome === itemAnel.name);
      anel.comparacao.push({ nome: itemAnel.name, raridade: (RARITIES[itemAnel.rarity]?.label ?? '').toLowerCase(),
        efeito: mesmo?.efeito ?? '', raid: mesmo?.raid, proprio: true, dEdps: 0, dEhp: 0, dCura: 0, dProd: 0 });
    }
    anel.comparacao.sort((x, y) => y.dProd - x.dProd);
  }

  return { perfil, cls, classe: CLASSES[cls], ref, bonusAtual, pecas, trilha, linhas, gemas, tierGema, gemasPorTier, trocasGema, trocasTotal, trocaAnel, ups, naMeta, anel, setsDesconhecidos, setsSemAtributos, criterio };
}

const pct = (x) => {
  const v = x * 100;
  if (Math.abs(v) < 0.05) return '0,0%';
  return `${v > 0 ? '+' : ''}${v.toFixed(1).replace('.', ',')}%`;
};
const n0 = (x) => Math.round(x).toLocaleString('pt-BR');
const faixa = (a, b) => `${pct(a)} a ${pct(b)}`;
/** Efeito de gemas do pior ao melhor sorteio, ex.: "+50 a +68 ataque, +4,3 a +5,8% vida". */
function descreverFaixa(min, max) {
  const f = (v, d = 0) => v.toFixed(d).replace('.', ',');
  const par = (k, d, sufixo) => (min[k] || max[k]) ? `+${f(min[k], d)} a +${f(max[k], d)}${sufixo}` : null;
  return [par('atk', 0, ' ataque'), par('crit', 1, '% crítico'), par('spdPct', 1, '% VEL'), par('hpPct', 1, '% vida'), par('defPct', 1, '% defesa')]
    .filter(Boolean).join(', ');
}
const ordenar = (lista, chave) => [...lista].sort((a, b) => b[chave] - a[chave]);
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

const pctCampo = (l, k) => pct(l[k] ?? 0);
const cabecalho = (crit) => crit.colunas.map(([t]) => t).join(' | ');
const celulas = (crit, l) => crit.colunas.map(([, k]) => pctCampo(l, k)).join(' | ');
const tracos = (n) => Array(n).fill('---').join('|');
/** Colunas de apoio (sem a do critério); no arqueiro, que só tem EDPS e EHP, sobra o EHP. */
const colunasApoio = (crit) => crit.colunas.filter(([, k]) => k !== 'dProd');

function tabela(lista, comTier, crit = CRITERIOS.warrior) {
  const livre = (l) => (l.livre ? ` + ${SLOTS[l.livre].toLowerCase()} atual` : '');
  const rot = (l) => (!l.set ? l.nome : comTier ? `${l.nome} [${TIER_ROTULO[l.set.tier] ?? l.set.tier}] ${l.pecas}/3${livre(l)}` : `${l.nome} ${l.pecas}/3${livre(l)}`);
  const comPos = lista.some((l) => l.pos);
  const nome = (l) => (l.atual ? `**${l.sintetico ? l.nome : `${rot(l)} (o seu)`}**` : rot(l));
  return [
    `| ${comPos ? '# | ' : ''}Combinação | Peças a trocar | ${cabecalho(crit)} |`,
    `|${comPos ? '---|' : ''}---|---|${tracos(crit.colunas.length)}|`,
    ...lista.map((l) => `| ${comPos ? `${l.pos}º | ` : ''}${nome(l)} | ${l.trocas} | ${celulas(crit, l)} |`),
  ].join('\n');
}

/**
 * Top `n` ordenado por `chave`, com a posição de cada linha. O set atual do jogador (a combinação sem peça
 * a trocar) é marcado; se ficar fora do top, entra no fim com a posição dele. Sem essa combinação
 * (equipamento misto), entra uma linha "Seu equipamento atual" com variação zero, na posição em que cairia.
 */
function topComAtual(linhas, chave, n = 5) {
  let ordenada = ordenar(linhas, chave);
  let idx = ordenada.findIndex((l) => l.trocas === 0);
  if (idx < 0) {
    const sintetico = { nome: 'Seu equipamento atual', sintetico: true, trocas: 0, dEdps: 0, dEhp: 0, dCura: 0, dProd: 0 };
    idx = ordenada.filter((l) => l[chave] > 0).length;
    ordenada = [...ordenada.slice(0, idx), sintetico, ...ordenada.slice(idx)];
  }
  const marcar = (l, i) => ({ ...l, pos: i + 1, atual: i === idx });
  const top = ordenada.slice(0, n).map(marcar);
  if (idx >= n) top.push(marcar(ordenada[idx], idx));
  return top;
}

/** Junta trocas iguais: "3× Topázio Supremo → Esmeralda (Suprema)". */
export function agruparPassos(passos) {
  const cont = new Map();
  for (const p of passos) { const k = `${p.sai} → ${p.entra}`; cont.set(k, (cont.get(k) || 0) + 1); }
  return [...cont].map(([k, n]) => (n > 1 ? `${n}× ${k}` : k)).join('; ');
}

const nomeCombo = (l) => (l.set ? `${l.nome} ${l.pecas}/3${l.livre ? ` + ${SLOTS[l.livre].toLowerCase()} atual` : ''}` : l.nome);

/** Tabela "Outros anéis no mesmo nível" (sai antes das gemas). */
function textoOutrosAneis(anel, crit = CRITERIOS.warrior) {
  if (!anel) {
    return ['## Anel', '', 'Nenhum anel equipado. O anel não faz parte de set e soma ataque, vida, defesa, crítico e VEL, ' +
      'então equipar um (de preferência com engastes) é ganho direto, antes de qualquer troca de set.', ''];
  }
  const i = anel.item;
  const linhas = [];
  const outros = anel.comparacao || [];
  if (outros.length > 1) {
    linhas.push('## Outros anéis no mesmo nível',
      '',
      `Os anéis arcanos e celestiais do jogo, todos no nível ${i.itemLevel} e com as mesmas gemas do seu. ` +
        'A passiva de cada anel não entra na conta.',
      '',
      `| Anel | Raridade | ${cabecalho(crit)} |`,
      `|---|---|${tracos(crit.colunas.length)}|`,
      ...outros.map((o) => `| ${o.proprio ? `**${o.nome} (o seu)**` : o.nome} | ${o.raridade} | ` +
        (o.proprio ? `${crit.colunas.map(() => '—').join(' | ')} |` : `${celulas(crit, o)} |`)),
      '');
  }
  return linhas;
}

/** Monta o Markdown da recomendação (formato de docs/sets-anphiea.md). */
export function montarMarkdown(a, { data = new Date() } = {}) {
  const { perfil, classe, ref, bonusAtual, pecas, trilha, linhas, anel } = a;
  const crit = a.criterio ?? CRITERIOS[a.cls] ?? CRITERIOS.warrior;
  const C = crit.rotulo;
  const porSlot = new Map(pecas.map((p) => [p.slot, p]));
  const equipamento = (perfil.equipped || []).filter((i) => SLOTS_GEMA[i.slot])
    .sort((x, y) => ORDEM_SLOT.indexOf(x.slot) - ORDEM_SLOT.indexOf(y.slot))
    .map((i) => {
      const p = porSlot.get(i.slot);
      const set = p?.item === i && p.set ? `${p.set.nome} (${TIER_ROTULO[p.set.tier] ?? p.set.tier})` : i.set || '—';
      return { slot: SLOTS_GEMA[i.slot][0], nome: i.name || '—', raridade: RARITIES[i.rarity]?.label ?? String(i.rarity ?? '—'),
        nivel: i.itemLevel ?? '—', gemas: i.sockets ? `${i.gems?.length || 0}/${i.sockets}` : '—', set };
    });
  const socketsTotal = (perfil.equipped || []).reduce((t, i) => t + (SLOTS_GEMA[i.slot] ? i.sockets || 0 : 0), 0);
  const livresTotal = (perfil.equipped || []).reduce((t, i) => t + (SLOTS_GEMA[i.slot] ? Math.max(0, (i.sockets || 0) - (i.gems?.length || 0)) : 0), 0);
  const hoje = data.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  const out = [
    `# Recomendações — ${perfil.login} (${classe.nome}, nível ${perfil.level})`,
    '',
    `Análise feita em ${hoje} com o perfil público do RiftStream.`,
    '',
    '## Equipamento atual',
    '',
    ...(livresTotal ? [`### Engastes livres: ${livresTotal} de ${socketsTotal}.`, ''] : socketsTotal ? [`### Todos os ${socketsTotal} engastes estão ocupados.`, ''] : []),
    '| Slot | Item | Raridade | Nível | Gemas | Set |',
    '|---|---|---|---|---|---|',
    ...equipamento.map((e) => `| ${e.slot} | ${e.nome} | ${e.raridade} | ${e.nivel} | ${e.gemas} | ${e.set} |`),
    '',
    '## Situação atual do set equipado',
    '',
    `- **Bônus de set ativo:** ${bonusAtual.nomes.join(' + ') || 'nenhum (não há 2 peças do mesmo set)'}`,
    `- **Status:** ataque ${n0(ref.atk)}, vida ${n0(ref.hp)}, defesa ${n0(ref.def)}, velocidade ${ref.aspd.toFixed(2).replace('.', ',')}, ` +
      `crítico ${Math.round(ref.crit)}%, dano crítico ${(175 + ref.critDmg * 100).toFixed(0)}%`,
    `- **EDPS (dano efetivo):** ${n0(ref.edps)}`,
    `- **EHP (vida efetiva):** ${n0(ref.ehp)}`,
    ...(a.cls === 'cleric' ? [`- **Cura (cada cura simples):** ${n0(2.4 * ref.atk + 1.5 * (perfil.level || 1) + 6)}`] : []),
    '',
    '**EDPS** é o dano por segundo efetivo: junta ataque, velocidade, crítico e dano crítico num número só. **EHP** é a vida efetiva: a vida multiplicada pela redução de dano que a defesa dá, ou seja, quanto dano você aguenta antes de cair.',
    '',
    crit.texto,
    '',
  ];
  if (a.setsDesconhecidos?.length) {
    out.push(`**Atenção:** o set ${a.setsDesconhecidos.join(', ')} ainda não está na base da ficha, então o bônus dele ficou de fora e as comparações abaixo não são confiáveis. ` +
      'Peça para atualizar a base de itens e gere a ficha de novo.', '');
  }
  out.push('Nas comparações de set, cada peça nova entra no mesmo nível da sua peça atual daquele espaço, com todos os atributos dela ' +
    '(ataque, vida, defesa, crítico e velocidade) estimados pelas mesmas peças vistas nos perfis de outros jogadores, mais o bônus de set. ' +
    'As gemas continuam as suas. No 2/3, o espaço livre fica com a sua peça atual, no espaço que rende mais.', '');
  if (a.setsSemAtributos?.length) {
    out.push(`Sem dados de atributos das peças, ficaram de fora: ${a.setsSemAtributos.join(', ')}.`, '');
  }

  const caminho = [];
  if (trilha) {
    out.push('A sugestão segue uma trilha até o celestial: **imortal** (peças provisórias, para montar agora) → **arcano** (transição) → **celestial** (meta).', '');
    out.push(`Os números abaixo mostram a variação contra o personagem atual, ordenados por ${C}.`, '');
    const porTier = {};
    ETAPAS.forEach((e, idx) => {
      const lista = ordenar(linhas.filter((l) => l.set?.tier === e.tier), 'dProd');
      porTier[e.tier] = lista;
      if (!lista.length) return;
      const top = Math.min(e.top, lista.length);
      out.push(`## Etapa ${idx + 1} — ${e.titulo}${top < lista.length ? ` — top ${top}` : ''}`, '', tabela(lista.slice(0, top), false, crit), '');
    });

    const imortais = porTier.imortal ?? [];
    if (imortais.length) {
      const melhor = imortais[0];
      const positivos = imortais.filter((l) => l.dProd > 0);
      const barata = [...positivos].sort((x, y) => x.trocas - y.trocas || y.dProd - x.dProd)[0];
      if (barata && barata !== melhor && barata.trocas < melhor.trocas) {
        caminho.push(`**Agora:** ${nomeCombo(barata)} — só ${plural(barata.trocas, 'peça', 'peças')} a trocar, ${C} ${pct(barata.dProd)}. ` +
          `Indo além, ${nomeCombo(melhor)} (${plural(melhor.trocas, 'peça', 'peças')}) chega a ${pct(melhor.dProd)}.`);
      } else {
        caminho.push(`**Agora:** ${nomeCombo(melhor)} (${plural(melhor.trocas, 'peça', 'peças')} a trocar), ${C} ${pct(melhor.dProd)}.`);
      }
    }
    const arcanos = porTier.arcano ?? [];
    if (arcanos.length) {
      const equilibrio = arcanos[0];
      const dano = ordenar(arcanos, 'dEdps')[0];
      caminho.push(crit.dano && dano !== equilibrio
        ? `**Transição:** um arcano. ${nomeCombo(dano)} se o foco for dano (EDPS ${pct(dano.dEdps)}), ${nomeCombo(equilibrio)} se for equilíbrio (${C} ${pct(equilibrio.dProd)}).`
        : `**Transição:** ${nomeCombo(equilibrio)}, com ${C} ${pct(equilibrio.dProd)}.`);
    }
    const celestiais = porTier.celestial ?? [];
    if (celestiais.length) caminho.push(`**Meta:** ${nomeCombo(celestiais[0])}, com ${C} ${pct(celestiais[0].dProd)}.`);
  } else {
    const porProd = ordenar(linhas, 'dProd');
    if (crit.dano) out.push('## Top 5 Sets por dano (EDPS)', '', tabela(topComAtual(linhas, 'dEdps'), true, crit), '');
    out.push(`## Top 5 Sets por ${C}`, '', tabela(topComAtual(linhas, 'dProd'), true, crit), '');
    const melhor = porProd[0];
    if (melhor.dProd >= GANHO_MINIMO) {
      caminho.push(`**Melhor troca:** ${nomeCombo(melhor)} [${TIER_ROTULO[melhor.set?.tier] ?? ''}] (${plural(melhor.trocas, 'peça', 'peças')} a trocar), ${C} ${pct(melhor.dProd)}.`);
    } else {
      caminho.push(melhor.dProd > 0
        ? `**Set:** mantenha o atual. A melhor troca (${nomeCombo(melhor)}) rende só ${pct(melhor.dProd)} em ${C}, abaixo do mínimo de 0,5%.`
        : '**Set:** o set atual já é a melhor combinação entre as peças avaliadas.');
    }
    const celestial = porProd.find((l) => l.set?.tier === 'celestial');
    if (celestial && celestial !== melhor) caminho.push(`**Meta:** ${nomeCombo(celestial)} [celestial], com ${C} ${pct(celestial.dProd)}.`);
  }

  out.push(...textoOutrosAneis(anel, crit));

  const { gemas = [], tierGema } = a;
  const gemasPorTier = a.gemasPorTier ?? (gemas.length ? [{ tierGema, gemas }] : []);
  for (const { tierGema: tg, gemas: gs } of gemasPorTier) {
    if (!gs.length) continue;
    out.push(`## Gemas sugeridas (${tg.nome})`, '',
      `Os engastes livres de cada item preenchidos com a mesma gema ${tg.nome}. A variação é contra o personagem atual e vale para cada item sozinho. ` +
        'Cada gema sai com um valor sorteado entre 85% e 115% da média: a coluna "média" é o resultado esperado e "pior a melhor" mostra até onde o sorteio leva.', '',
      `| Item | Engastes livres | Melhor gema (${C}) | ${C} (média) | ${C} (pior a melhor) |${crit.dano ? ' Melhor p/ dano | EDPS (média) |' : ''} Custo (ouro) |`,
      `|---|---|---|---|---|${crit.dano ? '---|---|' : ''}---|`,
      ...gs.map((g) => `| ${g.nome} (nv. ${g.nivel}) | ${g.livres} | ${g.equilibrio.gema.nome} | ${pct(g.equilibrio.dProd)} | ${faixa(...g.equilibrio.faixaProd)} | ` +
        `${crit.dano ? `${g.dano.gema.nome} | ${pct(g.dano.dEdps)} | ` : ''}${g.custoTotal == null ? '—' : n0(g.custoTotal)} |`),
      '');
    out.push('Atributos que as gemas dão, do pior ao melhor sorteio:', '',
      ...gs.map((g) => `- **${g.nome}:** ${g.livres}× ${g.equilibrio.gema.nome} dá ${descreverFaixa(g.equilibrio.efeitoPior, g.equilibrio.efeitoMelhor)}` +
      (crit.dano && g.dano.gema !== g.equilibrio.gema ? `; ${g.livres}× ${g.dano.gema.nome} dá ${descreverFaixa(g.dano.efeitoPior, g.dano.efeitoMelhor)}.` : '.')), '');
    if (tg.numero === TIER_GEMA_REF) {
      out.push('A partir da gema Suprema, cada gema também dá um segundo atributo. Item com gema não pode ser fundido nem destruído; tirar uma gema custa ouro.', '');
      const top = [...gs].sort((x, y) => y.equilibrio.dProd - x.equilibrio.dProd)[0];
      caminho.push(`**Gemas:** comece ${top.slot === 'weapon' || top.slot === 'armor' ? 'pela' : 'pelo'} ${top.nome.toLowerCase()} com ${top.livres}× ${top.equilibrio.gema.nome} ${tg.nome} (${C} ${pct(top.equilibrio.dProd)}).`);
    }
  }

  const { trocasGema = [], trocasTotal, trocaAnel } = a;
  // Gemas do anel: quando nenhuma troca nele passa de 0,5%, explica qual seria a melhor e quanto perderia/ganharia.
  // Só quando o anel não tem troca recomendada na tabela (senão a frase contradiz a tabela).
  const linhaAnel = trocaAnel && !trocasGema.some((t) => t.slot === 'ring') ? [`- **Anel:** ${trocaAnel.ganho < 0
      ? `as ${plural(trocaAnel.gemas, 'gema', 'gemas')} engastadas (${trocaAnel.nomes.join(', ')}) já são a melhor escolha para ele. A melhor troca seria ${trocaAnel.sai} → ${trocaAnel.entra}, que no pior sorteio daria ${descreverEfeito(trocaAnel.efeito)} e ${C} ${pct(trocaAnel.ganho)}, então mantenha as gemas do anel.`
      : `a melhor troca é ${trocaAnel.sai} → ${trocaAnel.entra} (${descreverEfeito(trocaAnel.efeito)} no pior sorteio), mas rende só ${pct(trocaAnel.ganho)} em ${C}, abaixo do mínimo de 0,5%.`}`, ''] : [];
  if (!trocasGema.length && linhaAnel.length) out.push('## Troca de gemas engastadas', '', ...linhaAnel);
  if (trocasGema.length) {
    const nomeCurto = (x) => x.toLowerCase();
    const apoio = colunasApoio(crit);
    out.push('## Troca de gemas engastadas', '',
      `Gemas que valem a pena trocar por outra do mesmo tier, item por item. A troca custa o ouro para tirar a gema antiga mais o preço da nova. Só entram trocas que ganham pelo menos 0,5% em ${C}.`, '',
      'Cada gema sai com um valor sorteado entre 85% e 115% da média. A gema que você tem conta pelo valor real dela; a nova é avaliada nos dois extremos. ' +
        'Só entra troca que compensa **mesmo no pior sorteio**, então o primeiro número é o ganho garantido e o segundo é o ganho se a gema nova sair no máximo. ' +
        'Assim uma troca feita não aparece invertida na ficha seguinte.', '',
      `| Item | Trocas | ${apoio.map(([t]) => `${t} (pior)`).join(' | ')} | ${C} (pior a melhor) | Custo (ouro) |`,
      `|---|---|${tracos(apoio.length)}|---|---|`,
      ...trocasGema.map((t) => `| ${t.nome} (nv. ${t.nivel}) | ${t.passos.length} | ${apoio.map(([, k]) => pctCampo(t, k)).join(' | ')} | ${faixa(t.dProd, t.dProdMelhor)} | ${n0(t.custoTotal)} |`),
      ...(trocasTotal && trocasGema.length > 1
        ? [`| **Todas juntas** | ${trocasTotal.passos} | ${apoio.map(([, k]) => pctCampo(trocasTotal, k)).join(' | ')} | ${faixa(trocasTotal.dProd, trocasTotal.dProdMelhor)} | ${n0(trocasTotal.custo)} |`] : []),
      '');
    // Detalhe de cada troca, em ordem dentro do item (o ganho de cada uma conta as anteriores).
    out.push('Detalhe das trocas, na ordem sugerida dentro de cada item:', '',
      `| Item | Sai | Entra | Efeito da nova (pior a melhor) | ${C} (pior a melhor) | Custo (ouro) |`,
      '|---|---|---|---|---|---|',
      ...trocasGema.flatMap((t) => t.passos.map((p) =>
        `| ${t.nome} | ${p.sai} | ${p.entra} | ${descreverFaixa(p.efeito, p.efeitoMelhor)} | ${faixa(p.ganho, p.ganhoMelhor)} | ${n0(p.custo)} |`)),
      '', ...linhaAnel);
    if (trocasTotal && trocasTotal.critBruto > CRIT_CAP && a.cls !== 'cleric') {
      out.push(`O crítico passa do teto de ${CRIT_CAP}% (estimativa: ${Math.round(trocasTotal.critBruto)} pontos hoje, ${Math.round(trocasTotal.critDepois)} depois das trocas).`, '');
      // Valor de +1 ponto acima do teto: +0,03 de critDmg × chance 60%, relativo ao multiplicador de crítico atual.
      const golpe = 1.75 + a.ref.critDmg;
      const porPonto = (CRIT_CAP / 100) * 0.03 / (1 + (CRIT_CAP / 100) * (golpe - 1));
      out.push(`Acima do teto, cada ponto de crítico vira +3% de dano crítico. Como seu golpe crítico já está em ${n0(Math.round(golpe * 100))}%, cada ponto a mais rende ~${(porPonto * 100).toFixed(2).replace(".", ",")}% de EDPS. ` +
        'As trocas acima já levam isso em conta: o "+% crítico" delas vale como dano crítico extra, e boa parte do ganho vem do segundo atributo da gema.', '');
    }
    const top = [...trocasGema].sort((x, y) => y.dProd - x.dProd)[0];
    caminho.push(`**Troca de gemas:** comece ${top.slot === 'weapon' || top.slot === 'armor' ? 'pela' : 'pelo'} ${nomeCurto(top.nome)}: ${agruparPassos(top.passos)} (${C} ${faixa(top.dProd, top.dProdMelhor)}, conforme o sorteio; ${n0(top.custoTotal)} de ouro).`);
  }

  // Up de nível: meta dos sets arcanos/celestiais é nível ~${META_NIVEL.min}–${META_NIVEL.max}.
  // Ganho estimado em analisarJogador (atributos do item ≈ proporcionais ao nível); ups vem ordenado
  // pelo ganho no critério da classe por nível subido até ${META_NIVEL.max}.
  const ups = a.ups || [];
  if (!ups.length && a.naMeta?.length) {
    out.push('## Up de nível dos itens', '', `Todos os itens arcanos e celestiais já estão na meta (nível ${META_NIVEL.max} ou mais): ${a.naMeta.map((m) => `${m.nome.toLowerCase()} (${m.nivel})`).join(', ')}.`, '');
  }
  if (ups.length) {
    const apoioUp = crit.colunas.length > 2 ? colunasApoio(crit) : crit.colunas;
    const cel = (x) => (x ? apoioUp.map(([, k]) => pctCampo(x, k)).join(' / ') : '— (já passou)');
    const nomesUp = apoioUp.map(([t]) => t).join(' / ');
    const mais = (v) => `+${n0(Math.round(v))}`;
    const atr = (x) => (x ? `${mais(x.g.atk)} / ${mais(x.g.def)} / ${mais(x.g.hp)} / ${mais(x.g.crit)}` : '— (já passou)');
    out.push('## Up de nível dos itens', '',
      `A sugestão para itens de set arcano e celestial é chegar perto do nível ${META_NIVEL.min}–${META_NIVEL.max}. A tabela mostra o ganho estimado em ${nomesUp.replace(' / ', ' e ')} de aprimorar cada item a ${META_NIVEL.min} e a ${META_NIVEL.max}, em relação ao seu status de hoje.`, '',
      '**Dica: use a alquimia para upar mais rápido.** Com a alquimia no nível máximo (nv7), recicle os itens de nível baixo, que dão pouco XP ao aprimorar, e use os fragmentos para criar itens de nível mais alto (250–330). Usados no aprimoramento, eles dão bem mais XP ao item.', '',
      `| Item | Nível | → ${META_NIVEL.min} (${nomesUp}) | → ${META_NIVEL.max} (${nomesUp}) |${crit.colunas.length > 2 ? ` ${C} → ${META_NIVEL.max} |` : ''}`,
      `|---|---|---|---|${crit.colunas.length > 2 ? '---|' : ''}`,
      ...ups.map((u) => `| ${u.nome}: ${u.item.name || '—'} (${RARITIES[u.raridade]?.label ?? ''}) | ${u.nivel} | ${cel(u.alvos[META_NIVEL.min])} | ${cel(u.alvos[META_NIVEL.max])} |` +
        (crit.colunas.length > 2 ? ` ${pct(u.alvos[META_NIVEL.max].dProd)} |` : '')),
      '',
      '### Atributos do item ao subir',
      '',
      'Quanto o próprio item ganha de ataque, defesa, vida e crítico (a velocidade não muda com o nível).',
      '',
      '| Item | Nível | → ' + META_NIVEL.min + ' (Ataque / Defesa / Vida / Crítico) | → ' + META_NIVEL.max + ' (Ataque / Defesa / Vida / Crítico) |',
      '|---|---|---|---|',
      ...ups.map((u) => `| ${u.nome}: ${u.item.name || '—'} | ${u.nivel} | ${atr(u.alvos[META_NIVEL.min])} | ${atr(u.alvos[META_NIVEL.max])} |`),
      '',
      '**Estimativa, não é o valor exato do servidor.**', '',
      'Ataque, defesa e vida crescem quase em proporção ao nível (erro típico de ~1%); o crítico varia mais.', '');
    if (a.naMeta?.length) out.push(`Já na meta (nível ${META_NIVEL.max} ou mais), fora da tabela: ${a.naMeta.map((m) => `${m.nome.toLowerCase()} (${m.nivel})`).join(', ')}.`, '');
    const primeiro = ups[0];
    const art = (u) => (u.slot === 'weapon' || u.slot === 'armor' ? 'a' : 'o');
    const ate = (u) => (u.nivel < META_NIVEL.min ? META_NIVEL.min : META_NIVEL.max);
    const g = primeiro.alvos[ate(primeiro)];
    caminho.push('**Alquimia:** com a alquimia no nível máximo, recicle os itens de nível baixo e crie itens de nível alto para usar no aprimoramento, porque eles dão mais XP.');
    caminho.push(`**Up de nível:** comece ${art(primeiro) === 'a' ? 'pela' : 'pelo'} ${primeiro.nome.toLowerCase()} (${primeiro.nivel} → ${ate(primeiro)}: ${C} ${pct(g.dProd)}), que rende mais por nível${ups.length > 1 ? `; depois ${ups.slice(1).map((u) => `${u.nome.toLowerCase()} (${u.nivel})`).join(', ')}` : ''}, todos rumo a ${META_NIVEL.max}.`);
  }

  if (caminho.length) out.push('## Caminho sugerido', '', ...caminho.map((c, i) => `${i + 1}. ${c}`), '');
  return out.join('\n');
}

/** Chave/endereço da página: recomendacao--<player>-<classe> (classe sem acento). */
export const nomePagina = (login, cls) => `recomendacao--${String(login).toLowerCase()}-${CLASSES[cls]?.slug ?? cls}`;

/**
 * Analisa, monta e publica a recomendação de `login`. Se a página do jogador já existe, é atualizada
 * (mesmo link). Devolve { url, criada, login, tempos: { analise, imagens, publicacao, total } } em ms.
 */
export async function gerarRecomendacao(login, { apiUrl = API_PADRAO } = {}) {
  const t0 = performance.now();
  const analise = await analisarJogador(login, { apiUrl });
  const md = montarMarkdown(analise);
  const t1 = performance.now();
  const nome = nomePagina(analise.perfil.login || login, analise.cls);
  // Tabelas viram imagens; se falhar (desenho/hospedagem), publica com as tabelas em lista de texto.
  let imagens = [];
  try {
    imagens = await tabelasParaImagens(md);
  } catch (erro) {
    console.warn(`[Recomendação] Tabelas como imagem falharam, publicando em texto: ${erro.message}`);
  }
  const tImg = performance.now();
  const pagina = await publicarMarkdown({ chave: nome, md, tituloCaminho: nome, imagens });
  const t2 = performance.now();
  return {
    url: pagina.url,
    criada: pagina.criada,
    chamadas: pagina.chamadas,
    login: analise.perfil.login || login,
    // Nome como o player escreve (com maiúsculas), para a resposta no chat.
    nome: analise.perfil.displayName || analise.perfil.login || login,
    setsDesconhecidos: analise.setsDesconhecidos,
    md,
    tempos: { analise: Math.round(t1 - t0), imagens: Math.round(tImg - t1), publicacao: Math.round(t2 - tImg), total: Math.round(t2 - t0), detalheImagens: imagens?.tempos },
  };
}
