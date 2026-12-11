# OBS JSON Bridge

Serviço em Node.js que lê o estado do overlay RiftStream (ou de qualquer API JSON)
e controla o OBS Studio pelo obs-websocket v5: fonte do overlay, personagem do
top 10, tabela do top 10, alertas de forja e drop, rankings da live, duelos e o
vídeo de fundo de cada zona.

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
| `OBS_FONTE_DUELO` | duelos do chat | navegador 520x250 |
| `OBS_ZONA_PREFIXO` | um vídeo de fundo por zona | mídia |

As páginas de navegador (exceto `OBS_FONTE_RIFT` e `OBS_FONTE_PERSONAGEM`) são
servidas pelo proxy local e exigem `RIFTSTREAM_PROXY_PORT`. Posição e escala
ficam por sua conta: depois que a fonte existe, a bridge não mexe nelas.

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
pm2 start src/index.js --name obs-json-bridge --time
```

```powershell
pm2 save
```

O `--time` põe data e hora em cada linha do log. Se o processo já estava
registrado sem ele, rode `pm2 delete obs-json-bridge` e inicie de novo.

| Ação | Comando |
| --- | --- |
| Ver status | `pm2 status` |
| Ver logs ao vivo | `pm2 logs obs-json-bridge` |
| Reiniciar (depois de mudar o `.env`) | `pm2 restart obs-json-bridge` |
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

## Vídeos de fundo das zonas

A bridge cria uma fonte de mídia `<prefixo>-<zona>` por zona (ruinas, cavernas,
cripta, fornalha, pantano, recife, galaxia, circo, cidade, dojo). Só a da
zona atual fica visível.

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

Para usar outro vídeo numa zona, defina `OBS_ZONA_VIDEO_<ZONA>` (aceita as mesmas
formas; ex.: `OBS_ZONA_VIDEO_DOJO=/media/outro-dojo.mp4` ou `D:/videos/dojo.mp4`).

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
  config/zones.js               lista de zonas
  services/jsonService.js       leitura do JSON / overlay
  services/obsService.js        conexão, criação de cena/fontes e comandos do OBS
  services/riftProxy.js         proxy local do overlay e páginas /__bridge/*
  services/twitchChat.js        leitura do chat da Twitch
  services/autoChat.js          mensagem automática no chat
  services/duelService.js       fila e resultado dos duelos
  services/playerStore.js       banco de jogadores (data/players.db)
  services/characterRotator.js  rotação do personagem do top 10
  services/*Page.js             páginas servidas às fontes de navegador
  index.js                      ponto de entrada
tools/fundos/                   gerador dos vídeos de fundo
media/                          vídeos de fundo
data/                           dados gerados em execução (não versionar)
```
