// Calculadora de combinações de set (mochila multiobjetivo simplificada).
// Uso: npm run sets:calcular -- <login> [--top N] [--todos] [--md]
//
// A análise fica em src/services/recomendacao.js (a mesma do comando !recomendacao do chat).
// Regra de progressão: se o jogador não tem nenhuma peça de set arcano equipada, mostra a trilha
// até o celestial em etapas: imortal (provisório), arcano (transição) e celestial (meta).
// --todos desliga a regra e lista tudo junto. --md imprime o Markdown que vai para o Telegraph.
import { analisarJogador, montarMarkdown, descreverEfeito, agruparPassos, ETAPAS, TIER_ROTULO } from '../src/services/recomendacao.js';

const args = process.argv.slice(2);
const topIdx = args.indexOf('--top');
const TODOS = args.includes('--todos');
const TOP = topIdx >= 0 ? Number(args[topIdx + 1]) || 5 : 5;
const login = (args.find((a, i) => !a.startsWith('--') && (topIdx < 0 || i !== topIdx + 1)) || 'correabrunoo').toLowerCase();

let a;
try {
  a = await analisarJogador(login, { todos: TODOS });
} catch (e) {
  console.error(e.message);
  process.exit(1);
}

if (args.includes('--md')) {
  console.log(montarMarkdown(a));
  process.exit(0);
}

const { perfil, cls, ref, bonusAtual, pecas, trilha, linhas } = a;
const pct = (x) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}%`;
const n0 = (x) => Math.round(x).toLocaleString('pt-BR');

console.log(`\n${perfil.login} — ${cls}, nível ${perfil.level}`);
console.log(`Set atual: ${bonusAtual.nomes.join(' + ') || 'nenhum bônus'} ` +
  `(peças: ${pecas.map((p) => `${p.slot}=${p.set?.nome ?? p.setId ?? '—'}`).join(', ')})`);
console.log(`Atual: ataque ${n0(ref.atk)}, vida ${n0(ref.hp)}, defesa ${n0(ref.def)}, vel. ${ref.aspd.toFixed(2)}, ` +
  `crít. ${ref.crit}%, dano crít. ${(175 + ref.critDmg * 100).toFixed(0)}%`);
console.log(`EDPS ${n0(ref.edps)}  |  EHP ${n0(ref.ehp)}`);
if (trilha) {
  console.log('Sem peça de set arcano: trilha imortal (provisório) → arcano (transição) → celestial (meta). Use --todos para ver tudo junto.');
}
console.log('');

function tabela(titulo, chave, lista = linhas, top = TOP) {
  console.log(titulo);
  const ord = [...lista].sort((x, y) => y[chave] - x[chave]).slice(0, top);
  console.table(ord.map((l) => ({
    combinação: l.rotulo,
    'peças a trocar': l.trocas,
    EDPS: pct(l.dEdps),
    EHP: pct(l.dEhp),
    [a.criterio.rotulo]: pct(l.dProd),
  })));
}

if (trilha) {
  ETAPAS.forEach((e, idx) => {
    const lista = linhas.filter((l) => l.set?.tier === e.tier);
    if (!lista.length) return;
    const top = Math.min(e.top, lista.length);
    const rotuloTop = top < lista.length ? `top ${top} ` : '';
    tabela(`Etapa ${idx + 1} — ${TIER_ROTULO[e.tier]}: ${e.titulo}, ${rotuloTop}por ${a.criterio.rotulo} (variação contra o atual):`, 'dProd', lista, top);
  });
} else {
  tabela(`Top ${TOP} por ${a.criterio.rotulo} (variação contra o atual):`, 'dProd');
  tabela(`Top ${TOP} só por EDPS:`, 'dEdps');
}
if (a.gemas.length) {
  console.log(`Gemas ${a.tierGema.nome} nos engastes livres (cada item sozinho, variação contra o atual):`);
  console.table(a.gemas.map((g) => ({
    item: `${g.nome} nv.${g.nivel}`,
    livres: g.livres,
    [`melhor (${a.criterio.rotulo})`]: `${g.equilibrio.gema.nome}: ${descreverEfeito(g.equilibrio.efeito)}`,
    [a.criterio.rotulo]: pct(g.equilibrio.dProd),
    'melhor p/ dano': `${g.dano.gema.nome}: ${descreverEfeito(g.dano.efeito)}`,
    EDPS: pct(g.dano.dEdps),
    ouro: g.custoTotal == null ? '—' : n0(g.custoTotal),
  })));
}
if (a.trocasGema?.length) {
  console.log('Troca de gemas engastadas (mesmo tier):');
  console.table(a.trocasGema.map((t) => ({
    item: `${t.nome} nv.${t.nivel}`,
    trocas: agruparPassos(t.passos),
    EDPS: pct(t.dEdps), EHP: pct(t.dEhp), [a.criterio.rotulo]: pct(t.dProd), ouro: n0(t.custoTotal),
  })));
  if (a.trocasTotal && a.trocasGema.length > 1) console.log(`Todas juntas: ${a.criterio.rotulo} ${pct(a.trocasTotal.dProd)}, ${n0(a.trocasTotal.custo)} de ouro.`);
}
console.log('Premissas: status dos itens fixos; bônus % multiplicam o total; crítico acima de 60% vira +3% dano crít. por ponto; gemas no valor médio do sorteio.');
