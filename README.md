# OBS JSON Bridge

Serviço em Node.js que lê o estado do overlay RiftStream (ou de qualquer API JSON)
e controla o OBS Studio pelo obs-websocket v5: fonte do overlay, personagem do
top 10, tabela do top 10, alertas de forja e drop, rankings da live, duelos e o
vídeo de fundo de cada zona e dos eventos.

Ao conectar no OBS, a bridge **cria ou corrige sozinha** a cena e as fontes
configuradas no `.env`, incluindo as cenas que agrupam as fontes (veja
[Cenas de fontes](#cenas-de-fontes)).

## Requisitos

- Windows 10/11 (também roda em Linux/macOS)
- Node.js **26.15.0** (fixado em `.nvmrc` e em `engines` no `package.json`)
- OBS Studio **28 ou superior** (já vem com o servidor obs-websocket v5)

## Instalação do zero

### 1. Instalar o Node.js 26.15.0

Recomendado: o [nvm-windows](https://github.com/coreybutler/nvm-windows/releases),
que troca a versão do Node por projeto. Rode o `nvm-setup.exe`, abra um **novo**
terminal e execute:

```powershell
nvm install 26.15.0
```

```powershell
nvm use 26.15.0
```

```powershell
node --version
```

O último comando deve mostrar `v26.15.0`. Sem o nvm, instale o Node 26.15.0 pelo
instalador oficial em <https://nodejs.org>.

### 2. Clonar o repositório e baixar as dependências

Instale o [Git](https://git-scm.com/download/win) se ainda não tiver. Depois,
abra o terminal na pasta onde quer guardar o projeto (ex.: `D:\projetos`) e
clone o repositório:

```powershell
git clone https://github.com/brcorreabr/obs-json-brigde.git
```

Entre na pasta criada:

```powershell
cd obs-json-brigde
```

E instale as dependências:

```powershell
npm install
```

A pasta `media/`, com os vídeos de fundo das zonas, já vem no repositório. Sem
o Git, dá para baixar o ZIP em **Code > Download ZIP** na página do
[repositório](https://github.com/brcorreabr/obs-json-brigde), extrair e rodar o
`npm install` dentro da pasta extraída.

Para atualizar depois, rode `git pull` dentro da pasta do projeto.

### 3. Ativar o WebSocket no OBS

1. Abra o OBS Studio.
2. Vá em **Ferramentas > Configurações do Servidor WebSocket**.
3. Marque **Ativar servidor WebSocket** e confira a porta (padrão `4455`).
4. Marque **Ativar autenticação** e clique em **Mostrar informações de conexão**
   para copiar a senha.
5. Clique em **Aplicar** e **OK**.

### 4. Criar o `.env`

```powershell
copy .env.example .env
```

Abra o `.env` e preencha pelo menos:

| Variável | O que colocar |
| --- | --- |
| `OBS_WS_URL` | `ws://127.0.0.1:4455` (ou o IP do PC do OBS) |
| `OBS_WS_PASSWORD` | a senha copiada no passo 3 |
| `JSON_SOURCE_URL` | o link do overlay RiftStream (`https://riftstream.com.br/overlay/<canal>?key=<key>`) ou outra API JSON |
| `RIFTSTREAM_PROXY_PORT` | `8787` (liga o proxy local, usado pelas páginas da bridge) |
| `OBS_SCENE_NAME` | cena onde as fontes vão ficar (é criada se não existir) |

Depois preencha os nomes das fontes que quiser usar (`OBS_FONTE_*`, tabela
abaixo). Cada opção está explicada no `.env.example`. Fonte sem nome no `.env`
não é criada.

O `.env` guarda a senha do OBS, a key do RiftStream e tokens da Twitch: não o
versione nem compartilhe (ele já está no `.gitignore`).

### 5. Rodar

Com o OBS aberto:

```powershell
npm start
```

Na primeira execução, o log mostra a cena e cada fonte sendo criadas. Para
encerrar, aperte `Ctrl+C`. Se o OBS estiver fechado, a bridge tenta reconectar a
cada 5 s.

### Página admin

O `npm start` também abre uma página para editar todas as variáveis do `.env`
sem mexer no terminal: <http://127.0.0.1:8790> (porta em `ADMIN_PORT`).

- **Salvar e aplicar** grava o `.env` (a versão anterior fica em `.env.bak`) e
  reinicia só a bridge, em 1 a 2 s. A página continua no ar e o OBS recarrega
  as fontes ao reconectar.
- Campo vazio comenta a variável no `.env` (volta ao valor padrão).
- Senhas e tokens aparecem ocultos; o botão **mostrar** revela.
- `RAID_RARIDADES` vira um seletor com cada raridade na sua cor (botões
  **todas**, **nenhuma** e **padrão**); as cores `COR_*` têm um seletor de cor.
- Ajustes finos (duelo, forja, live, fade, intervalos de atualização dos
  overlays) ficam no fim do `.env.example`, comentados com o valor padrão.
- Os logs da bridge aparecem no fim da página. Se ela cair logo ao iniciar
  (configuração inválida), fica parada até você corrigir e salvar de novo.
- Por padrão a página só aceita acesso da própria máquina (127.0.0.1).
- Para abrir do celular: `ADMIN_REDE=on` e `ADMIN_SENHA` (8+ caracteres) no `.env`,
  reinicie e libere a porta no firewall do Windows (rede marcada como "Privada"):
  `New-NetFirewallRule -DisplayName "OBS Bridge Admin" -Direction Inbound -Protocol TCP -LocalPort 8790 -Action Allow -Profile Private -RemoteAddress LocalSubnet`
  (PowerShell como administrador). No celular, abra `http://IP-DO-PC:8790` e digite a senha;
  o login dura 30 dias. Do próprio PC continua sem senha.
- Mudar `ADMIN_PORT`, `ADMIN_REDE` ou `ADMIN_SENHA` só vale depois de reiniciar o `npm start`.

Para rodar só a bridge, sem a página admin: `npm run bridge`.

## O que é criado no OBS

A cada conexão (inclusive depois de reabrir o OBS), a bridge:

1. Cria a cena `OBS_SCENE_NAME` se ela não existir, sem trocar a cena em exibição.
2. Cria cada fonte configurada que não existir. Se a fonte já existir, corrige o
   link e o tamanho, recarrega a página e a põe na cena se ela estiver só em outra.
3. Não mexe em fontes com o mesmo nome mas de outro tipo: só registra um erro no
   log.

| Variável | Fonte | Tipo / tamanho |
| --- | --- | --- |
| `OBS_FONTE_RIFT` | overlay RiftStream | navegador 1920x480 |
| `OBS_FONTE_PERSONAGEM` | personagem do top 10 | navegador 768x720 |
| `OBS_FONTE_TOP10` | tabela do top 10 | navegador 560x440 |
| `OBS_FONTE_FORJA` / `OBS_FONTE_DROP` | alertas de forja e drop | navegador 800x200 |
| `OBS_FONTE_TOP_FORJAS` / `OBS_FONTE_TOP_DROPS` | rankings da live | navegador 560x360 |
| `OBS_FONTE_FORJAS_LIVE` | totais de forja da live | navegador 480x360 |
| `OBS_FONTE_ZONA_INFO` | painel da zona (zona-onda, ondas, heróis vivos; mostra o evento especial ou a raid quando houver) | navegador 560x230 |
| `OBS_FONTE_DUELO` | duelos do chat | navegador 520x250 |
| `OBS_FONTE_SPOTIFY` | música tocando no Spotify, com capa | navegador 600x160 |
| `OBS_ZONA_PREFIXO` | um vídeo de fundo por zona | mídia |

As páginas de navegador (exceto `OBS_FONTE_RIFT` e `OBS_FONTE_PERSONAGEM`) são
servidas pelo proxy local e exigem `RIFTSTREAM_PROXY_PORT`. Posição e escala
ficam por sua conta: depois que a fonte existe, a bridge não mexe nelas.

### Spotify

A fonte do Spotify mostra capa, nome da música, artista e o progresso. Some
quando nada está tocando e fica apagada quando a música está pausada.

1. Entre em <https://developer.spotify.com/dashboard> e crie um app.
2. Em **Redirect URIs**, cadastre exatamente
   `http://127.0.0.1:<RIFTSTREAM_PROXY_PORT>/__bridge/spotify/callback`
   (o Spotify só aceita `127.0.0.1`, não `localhost`).
3. Em **APIs used**, marque **Web API** e salve.
4. Copie o **Client ID** para `SPOTIFY_CLIENT_ID` no `.env` e defina
   `OBS_FONTE_SPOTIFY=fonte-spotify`. O Client Secret não é usado.
5. Inicie a bridge e abra, no navegador do mesmo PC,
   `http://127.0.0.1:<RIFTSTREAM_PROXY_PORT>/__bridge/spotify/login`. Autorize
   e feche a aba.

O login fica salvo em `data/spotify-token.json`; só é preciso repetir o passo 5
se você revogar o acesso ou apagar esse arquivo. Apps em modo de
desenvolvimento só funcionam para contas cadastradas em **User Management** no
painel do app (a sua já entra como dona).

### Cenas de fontes

O obs-websocket não cria grupos, então a bridge usa **cenas aninhadas**, que
fazem o mesmo papel: cria as cenas abaixo e coloca cada uma como fonte na cena
principal. Para mover, redimensionar ou esconder o conjunto todo, mexa no item da
cena aninhada dentro da cena principal; para ajustar uma fonte sozinha, abra a
cena aninhada.

| Cena (variável)                    | Fontes dentro                                |
|------------------------------------|----------------------------------------------|
| `fontes-forja` (`OBS_FORJA_GRUPO`) | alerta de forja, top forjas, forjas da live  |
| `fontes-drop` (`OBS_DROP_GRUPO`)   | alerta de drop, top drops                    |
| `fontes-zonas` (`OBS_ZONA_GRUPO`)  | vídeos das zonas (a cena fica no fundo)      |

- Fontes que já estavam soltas na cena principal (de versões antigas) são movidas
  para a cena aninhada com a mesma posição, tamanho e visibilidade.
- Se você já tem um **grupo** com esse nome criado à mão, a bridge continua
  usando o grupo e não cria a cena.
- Para deixar uma fonte direto na cena principal, use o nome da cena principal
  na variável (ex.: `OBS_DROP_GRUPO=Cena Principal`).

### Posição e tamanho predefinidos

Quando a bridge cria uma fonte ou cena **do zero**, ela já a coloca na posição,
no tamanho, na ordem (quem fica na frente) e com a visibilidade guardados em
`src/config/obs-layout.json`. Fontes que já existem no OBS não são mexidas, então
os seus ajustes manuais continuam valendo.

- O layout foi feito em 1920x1080; se a resolução base do OBS for outra, posições
  e tamanhos são proporcionais.
- Para gerar o arquivo de novo a partir das suas cenas: no OBS, **Coleção de
  cenas > Exportar**, depois

  ```powershell
  npm run layout:importar -- "caminho/do/export.json"
  ```

  Só posição, tamanho, ordem e visibilidade são gravados (nada de URLs ou
  chaves). O export do OBS contém a URL do overlay com a chave: não versione
  esse arquivo.
- `OBS_LAYOUT_ARQUIVO` aponta para outro arquivo; `nenhum` desliga o recurso.

## Rede e segurança

- O proxy escuta só em `127.0.0.1` por padrão: nada fica exposto na rede.
- Pedidos com Host diferente do da bridge recebem 403. Isso bloqueia ataques de
  DNS rebinding vindos de páginas abertas no navegador.
- O repasse para a API do RiftStream (`/__api`) só aceita `GET`/`HEAD` e o `POST`
  de sessão do overlay. Outros métodos recebem 405, e corpos acima de 1 MB
  recebem 413.
- Se o OBS roda em **outro PC**, defina `RIFTSTREAM_PROXY_HOST=0.0.0.0` e liste em
  `RIFTSTREAM_PROXY_ALLOWED_HOSTS` o IP pelo qual o outro PC acessa a bridge (ex.:
  `192.168.0.10`). Isso expõe o proxy a toda a rede local, e a bridge avisa no
  log. As fontes criadas automaticamente continuam apontando para `127.0.0.1`;
  nesse cenário, troque o link delas pelo IP da bridge.
- Erros inesperados (chat, duelos, promessas rejeitadas) vão para o log sem
  derrubar o processo.

## Rodar em segundo plano com PM2

O PM2 mantém a bridge rodando sem terminal aberto e a reinicia se ela cair.

Instalar (uma vez):

```powershell
npm install -g pm2
```

Iniciar (na pasta do projeto):

```powershell
pm2 start src/supervisor.js --name obs-json-bridge --time
```

```powershell
pm2 save
```

Com o PM2 a página admin continua em <http://127.0.0.1:8790>: mudanças
salvas lá não precisam de `pm2 restart`. Se o processo foi registrado antes
com `src/index.js`, rode `pm2 delete obs-json-bridge` e inicie de novo.

O `--time` põe data e hora em cada linha do log. Se o processo já estava
registrado sem ele, rode `pm2 delete obs-json-bridge` e inicie de novo.

| Ação | Comando |
| --- | --- |
| Ver status | `pm2 status` |
| Ver logs ao vivo | `pm2 logs obs-json-bridge` |
| Reiniciar tudo (admin + bridge) | `pm2 restart obs-json-bridge` |
| Parar | `pm2 stop obs-json-bridge` |
| Remover da lista do PM2 | `pm2 delete obs-json-bridge` |
| Encerrar o PM2 por completo | `pm2 kill` |

Depois de reiniciar o Windows, `pm2 resurrect` inicia de novo os processos
gravados pelo `pm2 save`. O `pm2 startup` não funciona no Windows: para iniciar
junto com o sistema, agende `pm2 resurrect` no Agendador de Tarefas ou use o
pacote `pm2-installer`.

Não rode `npm start` e o PM2 ao mesmo tempo: duas bridges disputariam o OBS e
abririam duas sessões no RiftStream, que aceita só uma por key.

## Overlays extras

- **Forjas e drops**: a bridge lê o chat da Twitch sem login e mostra um banner
  quando o bot do jogo anuncia uma forja ou um drop. Cada evento vai para
  `data/forjas-AAAA-MM-DD.jsonl` e `data/drops-AAAA-MM-DD.jsonl` (um arquivo por
  dia, data local). Um `data/forjas-todas.jsonl` antigo é dividido nesses arquivos
  na primeira execução e renomeado para `forjas-todas.jsonl.migrado`.
- **Top Forjas / Top Drops**: `/__bridge/top-forjas` e `/__bridge/top-drops`
  mostram os jogadores com mais forjas e drops na live, a quantidade e o melhor
  item, 5 por página (troca a cada 8 s). A live recomeça depois de 6 h sem forja
  ou drop.
- **Duelos**: o overlay de duelo (`/__bridge/duelo`) mostra a fila ("Próximo: A x
  B (+N na fila)") e, abaixo de cada lutador, vitórias, derrotas e a sequência
  atual (`5V · 2D · SEQ 3`). Cada duelo soma vitória ou derrota no
  `data/players.db` e atualiza a sequência e a melhor sequência.
  `!duelo` sozinho sorteia um adversário (quem está no jogo; se ninguém estiver,
  alguém com perfil salvo), `!duelo <conta>` é você contra ela e
  `!duelo <conta> <conta>` coloca as duas para lutar.
- **Duelo automático**: a cada `DUELO_AUTO_INTERVALO_MIN` minutos (padrão 30)
  a 1ª conta de `TWITCH_AUTO_TOKENS` manda `!duelo <conta> <conta>` com dois
  jogadores sorteados entre quem está no jogo. Pula se houver menos de 2;
  `0` ou `off` desliga.
- **Últimas runs**: `/__bridge/runs` (sugestão: Navegador de 660x330) mostra um
  gráfico de linha com as 15 últimas runs. Cada ponto é a rodada em que a run
  acabou: `12-6` vira 12,6 (rodada + onda/10). Também mostra a média e o recorde.
  O fim da run vem do relatório de wipe que o overlay do RiftStream envia pela
  bridge. Se ele faltar, vale o momento em que a rodada volta para trás. As runs
  ficam em `data/ultimas-runs.json` (até 50) e só são contadas enquanto o
  overlay do OBS passa pela bridge. Quando ainda não há nenhuma run salva, a
  bridge começa com as 10 últimas runs do histórico público do canal no
  RiftStream (`/api/ranking/channel/<canal>`), tentando de novo a cada 5 min
  se a consulta falhar.
- **Top 10**: alterna entre o top de jogadores e o top de duelos (quando já
  houver duelos).
- **Mensagem automática no chat**: com `TWITCH_AUTO_TOKENS` (tokens OAuth com
  escopo `chat:edit`, um por conta, separados por vírgula), a bridge manda
  `TWITCH_AUTO_MENSAGEM` (padrão `$jogar`) no chat de `TWITCH_CANAL` a cada
  `TWITCH_AUTO_INTERVALO_MIN` minutos (padrão 60), uma conta depois da outra com
  `TWITCH_AUTO_ATRASO_S` segundos de intervalo (padrão 5). O último envio fica em
  `data/auto-chat.json`, então reiniciar não repete a mensagem. Com
  `TWITCH_AUTO_REFRESH_TOKENS` (na mesma ordem), um token expirado é renovado
  sozinho no twitchtokengenerator.com e os novos ficam em `data/auto-chat.json`;
  trocar os tokens no `.env` descarta os gravados daquela conta. Sem refresh
  token, um token expirado gera aviso no log e a conta é pulada.
- **Boas-vindas a quem chega**: quando alguém manda a primeira mensagem da vida
  no chat (tag `first-msg` da Twitch), a 1ª conta de `TWITCH_AUTO_TOKENS` manda
  `TWITCH_BOAS_VINDAS` (padrão: o convite para o RiftStream com `$jogar` e o link
  do personagem). Se outra pessoa nova chegar dentro de
  `TWITCH_BOAS_VINDAS_INTERVALO_MIN` minutos (padrão 5), a mensagem não se repete.
  `TWITCH_BOAS_VINDAS=off` desliga.
- **Aviso de personagem que não apareceu**: quando alguém manda `$jogar`, a bridge guarda a
  hora da mensagem e procura a pessoa na lista `now` da API do RiftStream
  (`/api/ranking/channel/<canal>`). Se não estiver lá, tenta de novo `TWITCH_VIVO_TENTATIVAS`
  vezes (padrão 3), a cada `TWITCH_VIVO_TENTATIVA_S` segundos (padrão 3). Se ainda não
  aparecer, espera completar `TWITCH_VIVO_ESPERA_S` segundos desde a mensagem (padrão 15),
  confere uma última vez e a conta de `TWITCH_VIVO_CONTA` responde `TWITCH_VIVO_MENSAGEM`
  (`{nick}` vira o nome). Com o jogo offline ou a API fora do ar, não avisa. Para a mesma
  pessoa, no máximo uma vez a cada `TWITCH_VIVO_INTERVALO_S` segundos (padrão 60). As nossas
  próprias contas (auto-chat, a que avisa e as de `RAID_JOGAR_CONTAS`) são ignoradas.
  `TWITCH_VIVO_MENSAGEM=off` desliga.
- **`!stoplive`**: encerra a transmissão no OBS. Só funciona para a conta de `TWITCH_CANAL`
  (com o selo de streamer); de qualquer outra pessoa, mesmo mod, o comando é ignorado. A conta de
  `RECOMENDACAO_CONTA_RESPOSTA` confirma no chat; se o OBS já não estiver transmitindo, avisa.
- **Respostas a perguntas sobre o jogo**: mensagens com jeito de pergunta ("?", "como", "o que",
  "qual"...) que citam um assunto do jogo ou um comando (!duelo, !recomendacao, $jogar, $up,
  raid, forja, FC, chefe, eventos...) recebem a resposta pronta do assunto, enviada pela conta de
  `FAQ_CHAT_CONTA` (padrão botchedaro). Perguntas sobre outros assuntos são ignoradas. Os
  assuntos e textos ficam em `src/config/chatFaq.js` (vale o primeiro assunto que casar). Para
  não virar spam: uma resposta a cada `FAQ_CHAT_INTERVALO_S` segundos (padrão 15), o mesmo
  assunto só depois de `FAQ_CHAT_ASSUNTO_MIN` minutos (padrão 3) e a mesma pessoa só depois de
  `FAQ_CHAT_PESSOA_MIN` minutos (padrão 1). As nossas contas automáticas são ignoradas.
  `FAQ_CHAT=off` desliga.

## Aviso de raid do Discord no chat

Quando o RiftStream Bot avisa uma raid no Discord ("... chamou a raid na live de
X ... digite $raid 51616 no chat da live"), a bridge manda no chat de
`TWITCH_CANAL`, pela 1ª conta de `TWITCH_AUTO_TOKENS`:

```
Raid do RiftStream iniciada $raid 51616 na live https://www.twitch.tv/x
```

Cada código de raid é anunciado uma vez por execução. O código e o canal ficam no
cartão (embed) da mensagem, que só um bot consegue ler; a notificação do Windows
mostra apenas o texto de cima ("UM CASULO SE ROMPEU!") e não serve. O bot precisa
enxergar o canal `#eventos` do RiftStream de um destes jeitos:

- **Bot no servidor do RiftStream:** peça aos administradores para adicionar o seu
  bot (passos 3 e 4, com o link de convite enviado a eles) com acesso de leitura ao
  `#eventos`. Pule os passos 1 e 2.
- **Seguir o canal:** se os administradores transformarem o `#eventos` em canal de
  anúncios, siga os passos 1 e 2.

1. Crie um servidor seu no Discord (pode ser só você nele).
2. No `#eventos` do RiftStream, clique em **Seguir** e escolha um canal do seu
   servidor. Esse botão só aparece em canais de anúncios.
3. Em <https://discord.com/developers/applications>, crie uma aplicação, abra
   **Bot**, gere o token e ligue **Message Content Intent**.
4. Em **OAuth2 → URL Generator**, marque o escopo `bot` e as permissões
   *View Channels* e *Read Message History*; abra o link e adicione o bot ao seu
   servidor.
5. No Discord, ative **Configurações → Avançado → Modo desenvolvedor**, clique com
   o botão direito no canal que recebe os avisos e use **Copiar ID do canal**.
6. No `.env`:

```env
DISCORD_BOT_TOKEN=token_do_seu_bot
DISCORD_RAID_CANAL_ID=id_do_canal
# opcional; {codigo} e {canal} são trocados pelo código e pela live da raid
DISCORD_RAID_MENSAGEM=Raid do RiftStream iniciada $raid {codigo} na live https://www.twitch.tv/{canal}
```

Reinicie a bridge; o log mostra `[Discord Raid] Conectado como ...`.

### Log das notificações do Discord (Windows)

Sem bot, a bridge lê as notificações do Discord no Windows e grava em
`logs/discord-notificacoes.log` as que vêm dos canais `eventos` e `chat-geral`
(autor, canal e texto). Em dois casos a primeira conta de `TWITCH_AUTO_TOKENS`
também avisa no chat, e o envio fica registrado no log:

- "UM CASULO SE ROMPEU!": texto em `DISCORD_CASULO_AVISO`, no máximo 1 vez por minuto;
- raid com `$raid <código>` e "na live de <canal>": texto em `DISCORD_RAID_MENSAGEM`,
  uma vez por código.

A notificação traz só o texto de
cima da mensagem; o cartão com o `$raid` não aparece nela.

**Entrada automática na raid:** quando chega o casulo, a bridge lê o texto da
janela do Discord pelo UI Automation do Windows (`src/services/discordWindow.ps1`,
só leitura), acha `$raid <código>` e "na live de <canal>" e **todas** as contas de
`TWITCH_AUTO_TOKENS` mandam `$raid <código>` no chat dessa live (uma vez por código;
o aviso do casulo no seu chat continua sem código). Para isso a janela do Discord
precisa estar aberta no canal `eventos` e **não minimizada** (pode ficar atrás de
outras janelas).

Para funcionar: o app do Discord para desktop aberto no PC (pode ficar minimizado
ou na bandeja; o Discord no navegador não serve), notificações do Windows ligadas, sem "Não perturbe", e os canais com
**Configurações de notificação → Todas as mensagens**. A notificação só é gerada
quando a janela do Discord não está em foco.

```env
# opcional; padrão eventos,chat-geral; off desliga
DISCORD_NOTIF_CANAIS=eventos,chat-geral
DISCORD_NOTIF_LOG=logs/discord-notificacoes.log
DISCORD_CASULO_AVISO=UM CASULO SE ROMPEU no Discord da RiftStream! Corre lá pro evento!
# entrada automática na raid (padrões abaixo; DISCORD_RAID_ENTRAR=off desliga)
DISCORD_RAID_ENTRAR=$raid {codigo}
DISCORD_RAID_ENTRAR_CANAL=        # vazio = chat da live que chamou a raid
DISCORD_RAID_LEITURA_S=60
```

## Vídeos de fundo das zonas

A bridge cria uma fonte de mídia `<prefixo>-<zona>` por zona (ruinas, cavernas,
cripta, fornalha, pantano, recife, galaxia, circo, cidade, dojo, biblioteca). Só a
da zona atual fica visível. A zona N do RiftStream usa a N-ª da lista (a 11 é a
biblioteca), em ciclo.

Os vídeos já vêm com o projeto, em `media/<zona>.mp4` (pixel art em 1200x672,
loop de 16 s). O `.env.example` já aponta para eles:

```env
OBS_ZONA_PASTA=/media
# a bridge completa: <pasta do projeto>/media, ex.: D:/projetos/obs-json-brigde/media
```

`/media`, `media` e `./media` dão o mesmo resultado. Um caminho absoluto
(`D:/videos/zonas`, `\\servidor\videos`) é usado como está. Se o projeto mudar
de pasta, nada precisa ser alterado.

O caminho relativo é completado no PC da bridge. Se o OBS roda em outro PC, copie a
pasta `media` para lá e use o caminho absoluto daquele PC.

Ao sobrescrever um vídeo no disco, a bridge recarrega a fonte no OBS sozinha (em até
~5 s); não precisa reiniciar nada. Isso só funciona quando o arquivo está no PC da
bridge.

Para usar outro vídeo numa zona, defina `OBS_ZONA_VIDEO_<ZONA>` (aceita as mesmas
formas; ex.: `OBS_ZONA_VIDEO_DOJO=/media/outro-dojo.mp4` ou `D:/videos/dojo.mp4`).

### Fundos de evento

Durante um evento do RiftStream o fundo da zona é trocado pelo vídeo do evento.
A bridge lê o campo `event` do estado do overlay e, enquanto ele estiver
presente, mostra a fonte do evento no lugar da fonte da zona. Quando o evento
sai do estado, o fundo da zona volta sozinho. A raid tem prioridade sobre o
evento.

| Evento (`event`) | Fonte | Vídeo |
| --- | --- | --- |
| `goldmeteor` (Meteoro de Ouro · "Quebrem a pedra!") | `<prefixo>-meteoro` | `media/meteoro.mp4` |

O vídeo é só o cenário, porque o overlay já desenha o meteoro e os heróis. Ele
segue as mesmas regras das zonas: fica em `OBS_ZONA_PASTA` e pode ser trocado com
`OBS_ZONA_VIDEO_METEORO`. Para incluir outro evento, adicione uma entrada em
`EVENT_ZONES` (`src/config/zones.js`) com o `slug` do vídeo e a chave do evento
em `event`, e coloque `media/<slug>.mp4`.

Para regerar os vídeos (Python com numpy e Pillow, mais o ffmpeg):

```powershell
cd tools\fundos
python zonas.py <caminho-do-ffmpeg> ..\..\media              # todas as zonas
python zonas.py <caminho-do-ffmpeg> ..\..\media dojo circo   # só algumas
python zonas.py <caminho-do-ffmpeg> <pasta> --preview         # só quadros PNG
```

## Estrutura

```
src/
  config/env.js                 variáveis de ambiente e validação
  config/zones.js               lista de zonas e de fundos de evento
  services/jsonService.js       leitura do JSON / overlay
  services/obsService.js        conexão, criação de cena/fontes e comandos do OBS
  services/riftProxy.js         proxy local do overlay e páginas /__bridge/*
  services/twitchChat.js        leitura do chat da Twitch
  services/autoChat.js          mensagem automática no chat
  services/duelService.js       fila e resultado dos duelos
  services/playerStore.js       banco de jogadores (data/players.db)
  services/characterRotator.js  rotação do personagem do top 10
  services/*Page.js             páginas servidas às fontes de navegador
  admin/                        página admin e leitura/escrita do .env
  supervisor.js                 npm start: página admin + roda/reinicia a bridge
  index.js                      ponto de entrada da bridge (npm run bridge)
media/                          vídeos de fundo
data/                           dados gerados em execução (não versionar)
```
