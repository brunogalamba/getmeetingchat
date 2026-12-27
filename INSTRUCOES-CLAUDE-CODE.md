# Projeto: GetMeetingChat

Chat do Zoom com aprovação, exibido como GC no vMix. Hospedado na Vercel.

Instruções para o Claude Code criar este projeto. Responda e escreva a interface em português do Brasil.

## 1. Objetivo

Capturar automaticamente o chat de uma reunião ou webinar do Zoom, passar cada mensagem por aprovação e mostrar a aprovada como GC numa página web, que entra no vMix por um input Web Browser.

- Eu entro no Zoom como participante, em reunião ou webinar. Não conte com permissões de anfitrião.
- Nenhuma mensagem vai ao ar sem um clique meu.
- Não usar app do Zoom Marketplace nem API do Zoom.
- **A aplicação ficará hospedada na Vercel.** Os primeiros testes são locais, com o mesmo código, mudando só as variáveis de ambiente.
- Cada reunião ou webinar tem sua própria fila, separada automaticamente pelo número do Zoom.
- O projeto e a extensão do Chrome se chamam **GetMeetingChat**. Usar esse nome na extensão, no título do painel, na tela de entrada e no LEIA-ME. Onde só couber minúscula (pasta, `package.json`, repositório e projeto na Vercel), usar `getmeetingchat`. O nome nunca aparece na página `/gc`, que vai ao ar.
- Um único operador e um único GC, com o mesmo link em todas as reuniões. Não criar cadastro de usuários.

## 2. Arquitetura

```
Zoom no Chrome -> extensão --POST /api/mensagens--> app Next.js na Vercel <-> Redis (Upstash)
                                                     |            |
                                             /painel (aprovação)  /gc -> input Web do vMix
```

| Parte | Onde roda | Função |
|---|---|---|
| Extensão | Chrome do computador que está no Zoom | Ler o chat e enviar. Não aprova nada. |
| `/painel` | Vercel, protegido por senha | Aprovar. Funciona também no celular. |
| `/gc` | Vercel, protegido por chave no link | Página que o vMix abre. |
| Redis | Upstash, pelo Marketplace da Vercel | Guardar fila e estado. |

A extensão continua necessária: um site na Vercel não consegue ler a página do Zoom.

**Regra essencial:** funções na Vercel não compartilham memória nem disco. Nunca guardar fila ou estado em variável global em produção.

### Estrutura

```
getmeetingchat/
  web/          Next.js (App Router, TypeScript), Root Directory na Vercel
    app/entrar, app/painel, app/gc, app/api/...
    lib/armazenamento.ts, lib/auth.ts
    .env.example
  extensao/     JavaScript puro, Manifest V3, sem build
  testes/
  LEIA-ME.md
```

## 3. Variáveis de ambiente

| Nome | Uso |
|---|---|
| `SENHA_PAINEL` | Entrar no painel |
| `SEGREDO_SESSAO` | Assinar o cookie de sessão |
| `CHAVE_CAPTURA` | A extensão usa para enviar mensagens |
| `CHAVE_GC` | Vai no link do vMix. Só lê o que está no ar |
| URL e token do Redis | Criados pela integração da Upstash. Conferir os nomes reais no projeto |

- Gerar as chaves com pelo menos 32 bytes aleatórios.
- As três chaves são diferentes: vazar o link do GC não pode dar acesso ao painel.
- Manter `.env.local` fora do git e publicar só o `.env.example`, sem valores.
- Em produção, se faltar alguma variável, falhar com mensagem clara, nunca liberar o acesso.

## 4. Armazenamento

Uma interface com duas implementações:

- **Memória**, só em desenvolvimento e quando não houver Redis configurado. Guardar em `globalThis`, para sobreviver ao hot reload.
- **Redis**, com `@upstash/redis`. Obrigatório em produção.

Chaves no Redis, todas com validade de 24 horas, renovada a cada gravação:

| Chave | Conteúdo |
|---|---|
| `gc:reunioes` | Hash: id da sessão -> JSON com número do Zoom, título, início e última atividade |
| `gc:msgs:{sessao}` | Hash: chave da mensagem -> JSON. Um campo por mensagem, para gravações simultâneas não se apagarem |
| `gc:versao:{sessao}` | Contador, incrementado a cada mudança na fila daquela sessão |
| `gc:estado` | O que está no ar, com o id da sessão de origem. É único, seja qual for a reunião |
| `gc:zoom` | Último sinal da extensão |

- Inserir mensagem com `HSETNX`, para não duplicar nem reabrir uma já tratada.
- Limite de 1000 mensagens por sessão, removendo primeiro as exibidas e descartadas.

### Separação por reunião

- A extensão envia o número da reunião junto com cada mensagem. O servidor decide a sessão.
- O mesmo número pode se repetir (reunião recorrente ou sala pessoal). Se houve atividade nesse número nas últimas 6 horas, usar a mesma sessão. Se não, criar outra, com id `{numero}-{AAAAMMDD-HHmm}`. Não separar por data, para não dividir um evento que passe da meia-noite.
- A criação da sessão deve ser atômica: dois lotes simultâneos não podem gerar duas sessões.
- Sem número identificado, usar `sem-numero` e avisar no painel.
- Remover de `gc:reunioes` as sessões cujas mensagens já expiraram.

## 5. API

| Rota | Autorização | Função |
|---|---|---|
| `POST /api/mensagens` | `Authorization: Bearer CHAVE_CAPTURA` | Recebe um lote de até 50 |
| `POST /api/sinal` | `CHAVE_CAPTURA` | Informa se o chat está aberto |
| `POST /api/entrar` | senha | Cria a sessão |
| `GET /api/painel?reuniao=ID&versao=N` | sessão | Estado, sinal do Zoom, lista de reuniões e, só se a versão mudou, a fila da reunião escolhida |
| `PATCH /api/mensagens` | sessão | Editar, guardar, descartar ou recuperar |
| `POST /api/estado` | sessão | Colocar no ar ou tirar |
| `GET /api/exportar?reuniao=ID` | sessão | Baixar o JSON da reunião |
| `DELETE /api/reunioes?reuniao=ID` | sessão | Apagar a reunião e suas mensagens |
| `GET /api/gc` | `CHAVE_GC` | Só o que está no ar |

Regras:

- Validar tipos e tamanhos: nome até 100 caracteres, mensagem até 2000, corpo até 200 KB.
- O horário de chegada e o de saída automática são calculados no servidor. `/api/gc` já devolve `visivel` resolvido, para não depender do relógio de cada computador.
- Comparar senhas e chaves em tempo constante.
- Cookie de sessão assinado, `HttpOnly`, `Secure` em produção, `SameSite=Strict`, validade de 12 horas.
- Limitar tentativas de senha por IP.
- Respostas dinâmicas com `Cache-Control: no-store`.
- Não liberar CORS para sites.
- Não registrar conteúdo de mensagens, senhas ou chaves nos logs.

## 6. Atualização em tempo real

Usar **consultas periódicas (polling)**. O WebSocket nativo da Vercel está em beta e a conexão cai no limite de duração da função. Para um GC, consultas curtas são mais previsíveis.

- `/gc`: a cada 1 s, com 1 comando de Redis por consulta.
- `/painel`: a cada 1,5 s, lendo estado, versão da reunião escolhida e sinal num único `MGET`. A lista de reuniões é lida a cada 10 s. Reduzir para 10 s com a aba oculta.
- Extensão: envia as mensagens assim que chegam e um sinal a cada 10 s.
- Não iniciar uma consulta antes de a anterior terminar. Em caso de erro, aumentar o intervalo aos poucos, até 5 s.

Isso dá cerca de 6.400 requisições por hora com um GC e um painel abertos. Cada janela extra soma. Se trocar os intervalos, refazer a conta contra os limites atuais dos planos.

## 7. Extensão (Manifest V3)

### manifest.json

- `name` e `action.default_title`: **GetMeetingChat**, escrito exatamente assim.
- `permissions`: `storage`.
- `optional_host_permissions`: `https://*/*` e `http://localhost/*`. Pedir acesso só ao endereço que eu configurar.
- Content script `captura.js` em `https://*.zoom.us/*` e `https://*.zoom.com/*`, com `all_frames: true` e `match_about_blank: true`, porque a reunião pode ficar dentro de um iframe.

### Janela da extensão (popup)

- Título: **GetMeetingChat**.
- Campos: endereço do app (`http://localhost:3000` ou o da Vercel) e chave de captura. Botão **Testar conexão**.
- Mostrar: Zoom (capturando, chat fechado ou nenhuma reunião), servidor (conectado ou com erro) e quantas mensagens esperam envio.
- Botão **Abrir painel**.

### fundo.js

- É ele que faz as requisições, não o content script.
- Guardar as mensagens não enviadas em `chrome.storage.local` e reenviar quando a conexão voltar. Só remover após a confirmação do servidor.
- Uma gravação por vez, para não perder mensagens simultâneas.

### captura.js

Estes seletores vieram da análise de um projeto de código aberto que lê o Zoom Web. **Ainda não foram conferidos numa reunião real.** Deixar todos num único bloco no topo:

```js
const SEL = {
  lista: '#chat-list-content, [data-testid="virtuoso-item-list"], .chat-container__chat-list, .chat-container',
  msg: '.new-chat-message__container, .chat-message__container, .chat-item-container',
  grupo: '.chat-item-container',
  texto: '.chat-rtf-box__display, .new-chat-message__text-box, .new-chat-message__text-content, .chat-message__text-content, .new-chat-message__content',
  nome: '.chat-item__sender',
  destino: '.chat-item__receiver',          // suposição, confirmar
  info: '.chat-item__chat-info',            // suposição, confirmar
  pergunta: '.q-a-question',
  perguntaTexto: '.q-a-question__question-content',
  perguntaNome: '.q-a-question__q-owner-name'
};
```

Regras de leitura:

1. Verificar a página a cada 300 ms. Se a lista não for achada, procurar também em shadow DOM, no máximo a cada 3 s.
2. Os seletores podem casar com elementos aninhados: usar só o mais interno.
3. Mensagens seguidas da mesma pessoa vêm sem nome: herdar o autor da anterior e lembrar o autor das já lidas.
4. Só enviar após 500 ms sem mudança em nome, texto e destino, para não atribuir a mensagem à pessoa errada.
5. Chave: id da mensagem no Zoom (`data-id`, id do corpo ou do elemento) mais hash do texto. Sem id, hash de nome mais texto.
6. Extrair só texto: preservar quebras de linha e trocar emoji em imagem pelo `alt`. Nunca enviar HTML.
7. **Mensagem privada não sai do computador.** Se o destino não for "Everyone", "Todos" ou equivalente, não enviar e apenas contar no popup. Se não der para identificar o destino, enviar com o aviso `destinoIncerto`.
8. O Zoom só desenha as mensagens visíveis: manter a lista rolada até o fim.
9. Capturar Perguntas e Respostas do webinar com `origem: 'pergunta'`.
10. Ler o número da reunião no endereço (`/wc/123456789/...`, `/j/123456789` ou `/w/123456789`). Dentro de um iframe, procurar também no endereço da página principal. Conferir os formatos no teste real. Se o número mudar, limpar a memória de autores e mensagens já lidas.
11. Parar o ciclo se a extensão for recarregada (`chrome.runtime.id` indefinido).

## 8. Painel (/painel)

- Usável no computador e no celular.
- No topo: situação do Zoom e da conexão, com o que fazer quando houver problema.
- Bloco "No ar agora", com o botão **Tirar do ar**. Ele reflete o estado do servidor, não uma suposição da tela.
- Seletor de reunião, com número, título editável e horário de início. Abrir na mais recente.
- Se chegar mensagem de outra reunião, avisar e oferecer a troca. Nunca trocar sozinho.
- Trocar de reunião não tira nem muda o que está no ar.
- Abas com contagem: Novas, Guardadas, Exibidas e Descartadas.
- Botões: Colocar no ar, Guardar, Editar e Descartar. Nas descartadas, Recuperar.
- Mensagem com `destinoIncerto`: aviso e segundo clique para exibir. Mensagem sem nome: aviso.
- Em Novas e Guardadas, a mais antiga fica em cima, para os botões não mudarem de lugar sob o mouse.
- A chegada de mensagens não pode apagar uma edição em andamento.
- Configurações: cor da faixa e "sai sozinho após X segundos" (0 = manual).
- Botão para copiar os links do GC.
- Botão **Baixar JSON**, com arquivo `reuniao-{id da sessão}.json` contendo número, título, início e todas as mensagens com nome, texto, origem, horário de chegada, situação e horário em que foi ao ar.
- Botão "Apagar esta reunião", com confirmação e lembrete para baixar o JSON antes.

## 9. Página do GC (/gc)

- `/gc?chave=CHAVE_GC`: fundo verde `#00ff00`.
- `/gc?chave=CHAVE_GC&fundo=transparente`: sem fundo.
- Feita para 1920 x 1080, com medidas em `vw`.
- Faixa colorida com o nome e, abaixo, caixa escura sólida com a mensagem, no terço inferior.
- Sem sombra, transparência ou fade: sobre o verde, isso vira borda esverdeada.
- Entrada e saída por deslizamento. Ao trocar, a atual sai antes de a nova entrar.
- Texto longo: reduzir a letra até a caixa caber em 40% da altura.
- Se a internet cair, manter o que está na tela e nunca mostrar erro no ar. Se havia saída automática, cumprir o tempo mesmo sem conexão.
- Chave inválida: tela vazia no vMix e o motivo só no console.
- `Referrer-Policy: no-referrer` e `noindex`.
- Fonte servida pelo próprio app, para o GC ficar igual em qualquer computador.

## 10. Ordem de trabalho

### Fase 1: local
1. Criar o app com armazenamento em memória. Validar `/painel` e `/gc` em `http://localhost:3000` com mensagens de teste.
2. Criar a extensão apontando para `localhost`.
3. Em `testes/`, montar uma página que imite o chat do Zoom e validar o fluxo com Playwright.
4. **Parar e me pedir para abrir uma reunião real no Chrome.** Me passar um trecho para colar no console que copie só a estrutura do chat (tags, classes, ids e atributos), trocando nomes e mensagens por texto fictício. Ajustar o `SEL`.
5. Repetir em webinar, com Perguntas e Respostas.
6. Testar o GC local no vMix.

### Fase 2: Vercel
7. Ligar o Redis no projeto e rodar os mesmos testes localmente contra ele, com um banco separado do de produção.
8. **Pedir minha confirmação antes de publicar** ou contratar qualquer plano.
9. Publicar com Root Directory `web` e nome de projeto `getmeetingchat`. Se o endereço não estiver livre, me perguntar qual usar. Preferir funções e Redis na região de São Paulo, se disponíveis.
10. Usar no vMix o endereço de **produção**. Os de preview podem exigir login da Vercel.
11. Trocar o endereço e a chave na extensão e refazer o teste completo com o vMix.
12. Ensaiar por pelo menos 1 hora e conferir o consumo na Vercel e na Upstash.

## 11. Critérios de aceite

- [ ] Uma mensagem do Zoom aparece no painel em até 3 segundos, com o autor correto.
- [ ] Depois da aprovação, o GC muda em até 2 segundos.
- [ ] Três mensagens seguidas da mesma pessoa mostram o mesmo nome.
- [ ] Acentos, emojis e `<b>teste</b>` aparecem como texto normal.
- [ ] Mensagem privada não chega ao servidor.
- [ ] Nada vai ao ar sem aprovação.
- [ ] Recarregar o Zoom não duplica mensagens nem cria outra sessão.
- [ ] Duas reuniões diferentes ficam em filas separadas, e o link do GC é o mesmo.
- [ ] A mesma reunião recorrente em outro dia abre uma sessão nova.
- [ ] O JSON baixado traz todas as mensagens da reunião, com acentos corretos.
- [ ] Editar enquanto outras chegam não perde a edição.
- [ ] Com a internet desligada por 1 minuto, as mensagens chegam depois e o GC não mostra erro.
- [ ] Sem senha ou chave, toda rota protegida responde 401.
- [ ] A chave do GC não dá acesso à fila nem ao painel.
- [ ] Um novo deploy não apaga a fila nem o que está no ar.
- [ ] O GC funciona no vMix com fundo verde e com fundo transparente.

## 12. O que o LEIA-ME deve informar

- Entrar no Zoom pelo Chrome, não pelo aplicativo. O anfitrião precisa permitir a entrada pelo navegador.
- Deixar o Zoom numa janela separada, visível e com o chat aberto.
- Zoom, painel e vMix podem estar em computadores diferentes. Todos precisam de internet.
- Mensagens e nomes ficam no servidor por até 24 horas após a última atividade, ou até eu apagar. Para guardar o histórico, usar **Baixar JSON** logo após o evento.
- Não divulgar o link do GC. Como trocar as chaves se ele vazar.
- Se a captura parar após uma mudança do Zoom, o ajuste é no bloco `SEL` de `captura.js`.
- Plano B se a internet cair durante a transmissão.
