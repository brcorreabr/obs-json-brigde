// Respostas automáticas do chat: só respondem quando a mensagem tem jeito de pergunta
// (ver QUESTION em services/chatFaq.js) E cita um dos assuntos abaixo.
// A ordem importa: vale o primeiro assunto que casar, então os mais específicos vêm antes.
// `match` é testado no texto em minúsculas e sem acento; `answer` pode usar os dados de `ctx`.
// Textos baseados na wiki do riftstream.com.br; mantenha abaixo de ~400 caracteres (limite da Twitch: 500).

const SITE = 'https://riftstream.com.br/character';

export const FAQ_TOPICS = [
  {
    id: 'duelo',
    match: ({ duelCommand }) => new RegExp(`${duelCommand.replace(/^!/, '!?')}\\b|\\bduel`),
    answer: ({ duelCommand: c, duelPerUser }) =>
      `${c} coloca dois heróis do RiftStream para lutar no overlay: "${c}" sorteia um rival para você, "${c} nick" é você contra esse jogador e "${c} nick1 nick2" coloca os dois frente a frente. Precisa ter personagem no live? Não. Cada pessoa pode ter até ${duelPerUser} duelos na fila.`,
  },
  {
    id: 'recomendacao',
    match: () => /!?recomendac|\bficha\b/,
    answer: () =>
      'o comando !ficha (ou !recomendacao) gera uma página com a análise do seu personagem e sugestões de equipamento. Use "!ficha nick" ou "!recomendacao nick" para ver a de outra pessoa. É exclusivo para subs, VIPs e mods do canal.',
  },
  {
    id: 'comandos',
    match: () => /\bcomandos?\b|\$ajuda\b/,
    answer: ({ duelCommand }) =>
      `Comandos do jogo: $jogar, $guerreiro/$arqueiro/$clerigo, $up, $eu, $status, $atual, $record, $canal, $sair e $jump ($ajuda lista todos). Do canal: ${duelCommand}, !recomendacao e !ficha.`,
  },
  {
    id: 'raid',
    match: () => /\braids?\b/,
    answer: () =>
      'Quem tem um item de raid (como o Casulo de Vexxaris) usa ele e abre o lobby na live: aparece um código na tela e todo mundo entra digitando $raid CÓDIGO no chat. Cada live só pode fazer uma raid a cada 6 horas.',
  },
  {
    id: 'up',
    match: () => /\$up\b|atribut|\bupar\b/,
    answer: () =>
      'o comando $up for|vit|def|agi|sorte [quantidade] gasta ouro para melhorar Força, Vida, Defesa, Agilidade ou Sorte. Ex.: $up for 5.',
  },
  {
    id: 'info',
    match: () => /\$(eu|me|status)\b/,
    answer: () => 'o comando $eu (ou $me) mostra classe, nível, se está vivo, FC, ouro e XP do seu herói; $status mostra nível, ouro e XP.',
  },
  {
    id: 'zona',
    match: () => /\$(atual|record|canal)\b|\brecorde\b/,
    answer: () =>
      'o comando$atual mostra a zona e a onda da live agora, $record mostra o recorde da live e $canal manda o link da página do canal com o ranking só dessa live.',
  },
  {
    id: 'sair',
    match: () => /\$sair\b|\bcomo (eu )?saio\b|\bsair do jogo\b/,
    answer: () => 'o comando $sair tira o seu herói da batalha. Para voltar é só mandar $jogar de novo.',
  },
  {
    id: 'pulo',
    match: () => /\$(jump|pular)\b/,
    answer: () => 'o comando $jump (ou $pular) com um número de 1 a 10 faz o seu herói pular mais alto. É só brincadeira, não muda nada no jogo.',
  },
  {
    id: 'batalha',
    match: () => /batalha (de|entre) lives?/,
    answer: () =>
      'De vez em quando o jogo junta duas lives com FC e número de jogadores parecidos contra a mesma horda, numa onda extra. Quem derrotar mais inimigos, com mais sobreviventes e mais rápido, ganha 1 ponto de batalha.',
  },
  {
    id: 'evento',
    match: () => /\beventos?\b|meteoro|purgatorio|natal sombrio|noite das aboboras/,
    answer: () =>
      'Eventos são ondas especiais com monstros temáticos e itens exclusivos: Noite das Abóboras, Natal Sombrio, Meteoro de Ouro (quebrem a pedra para ganhar 3x o ouro), Purgatório (inimigos de todo o jogo) e Batalha entre lives.',
  },
  {
    id: 'forja',
    match: () => /\bforj|\bfundi[cr]|\bfundo\b/,
    answer: () =>
      'Na mochila do site, 3 itens iguais (mesmo tipo e raridade) viram 1 da raridade seguinte (4 para Épico ou Lendário), pagando ouro. Fundir Épicos em Lendário é arriscado: uma roleta decide e, se der vermelho, perde tudo. Não funde equipados, favoritos nem itens com gemas.',
  },
  {
    id: 'fc',
    match: () => /\bfc\b|forca de combate/,
    answer: () =>
      'FC é a Força de Combate: um número que resume ataque, velocidade, crítico, vida e defesa, já com os bônus de itens e conjuntos. É o que ordena o ranking.',
  },
  {
    id: 'chefe',
    match: () => /\bchefes?\b|\bboss/,
    answer: () => 'O chefe aparece na 10ª onda de cada zona e sempre dropa um item. Vencendo ele, o grupo avança para a próxima zona.',
  },
  {
    id: 'morte',
    match: () => /\bmorr|\bmort[oa]s?\b|reviv|ressusc/,
    answer: () => 'Quando todos os heróis morrem, o grupo recomeça da zona 1, onda 1, e o recorde da live é anunciado nessa hora.',
  },
  {
    id: 'classes',
    match: () => /\bclasses?\b|guerreiro|arqueiro|clerigo/,
    answer: () =>
      'São 3 classes: guerreiro, arqueiro e clérigo (que cura o grupo). $guerreiro, $arqueiro ou $clerigo trocam de personagem e criam um novo se precisar; ouro, atributos e gemas são de cada personagem, e o baú é da conta.',
  },
  {
    id: 'drop',
    match: () => /\bdrop|\bite(m|ns)\b|\bloot\b|\bequip/,
    answer: () =>
      `Cada onda vencida dá chance de item, maior com mais abates e com Sorte; chefes sempre dropam. Os itens ficam na mochila do seu personagem: ${SITE}`,
  },
  {
    id: 'jogar',
    match: () => /\$jogar\b|\b(como|da|tem como|posso|consigo|quero)( eu)?( faco| faz)?( pra| para)? (jogar|joga|jogo|entrar|entra|entro|participar|participa|participo)\b/,
    answer: () =>
      `Digite $jogar no chat para entrar (ou $jogar guerreiro, arqueiro ou clerigo para escolher a classe). Seu herói luta sozinho no overlay contra ondas de monstros; itens e atributos ficam em ${SITE}`,
  },
  {
    id: 'riftstream',
    match: () => /riftstream|\boverlay\b|\bbonec|\bherois?\b|\bpersonage/,
    answer: () =>
      `É o RiftStream: cada pessoa do chat tem um herói que luta sozinho no overlay contra ondas de monstros. Digite $jogar para entrar; itens e atributos ficam em ${SITE}`,
  },
];
