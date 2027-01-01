# GetMeetingChat

Leva o chat do Zoom para a transmissão, com aprovação humana antes de ir ao ar.

Uma extensão do Chrome captura o chat de uma reunião ou webinar aberto no navegador. Cada mensagem passa por um painel de aprovação, e a aprovada aparece como GC (a faixa com nome e texto na parte de baixo do vídeo) numa página web, para usar no vMix.

```
Zoom no Chrome -> extensão -> app Next.js -> /painel (aprovação) e /gc (vMix)
```

## O que faz

- **Nada vai ao ar sozinho:** alguém aprova, edita, guarda ou descarta cada mensagem.
- **Mensagens privadas ficam de fora:** não saem do computador que captura.
- **Painel do Moderador:** outra pessoa escolhe as mensagens por um link próprio, que vence e pode ser cancelado.
- **Seis modelos de GC,** com cores de fundo e de fonte, em fundo verde ou transparente.
- **Saída automática** do GC e do teleprompter por tempo, ou só no clique.
- **Queda de internet:** o GC mantém o que está na tela, e a extensão guarda as mensagens para enviar depois.

## Estado atual

A captura foi conferida em reunião e webinar reais, como participante. O caminho completo, do chat ao GC, foi testado com o app publicado na Vercel, inclusive com o moderador no celular e o GC no vMix.

O GetMeetingChat lê a página do Zoom no navegador e não usa a API oficial: uma mudança no site do Zoom pode exigir ajuste. É um projeto independente, sem vínculo com o Zoom ou o vMix. Avise os participantes de que as mensagens do chat podem ir ao ar.

## Tecnologia

Extensão Chrome (Manifest V3) em JavaScript, app em Next.js, React e TypeScript, e Redis (Upstash) em produção.

| Pasta | Conteúdo |
|---|---|
| `extensao/` | Captura do chat |
| `web/` | Painéis, GC e API |
| `testes/` | Testes unitários e de ponta a ponta, com um Zoom falso |

## Rodar no computador

Requer Node 24.

1. Baixe e instale: `git clone https://github.com/brunogalamba/getmeetingchat.git`, depois `cd getmeetingchat/web && npm install`
2. Copie `web/.env.example` para `web/.env.local` e preencha. Gere cada chave com `openssl rand -hex 32`. As quatro precisam ser diferentes. Em produção, a `SENHA_PAINEL` precisa ter pelo menos 16 caracteres.
3. Ligue: `npm run dev`
4. Abra `http://localhost:3000/painel` e entre com a `SENHA_PAINEL`.

Sem Redis configurado, a fila fica na memória: some quando o servidor para. Em produção o Redis é obrigatório.

## Instalar a extensão

1. No Chrome, abra `chrome://extensions` e ligue o **Modo do desenvolvedor**.
2. Clique em **Carregar sem compactação** e escolha a pasta `extensao`.
3. Clique no ícone do GetMeetingChat, preencha o endereço (`http://localhost:3000`) e a `CHAVE_CAPTURA`, e clique em **Testar conexão**. O Chrome pede acesso só a esse endereço.
4. Se a reunião já estava aberta, ou se você recarregou a extensão, recarregue a página do Zoom.

## Durante o evento

- Entre no Zoom **pelo Chrome**, não pelo aplicativo. O anfitrião precisa permitir a entrada pelo navegador.
- Deixe o Zoom numa janela separada e visível. O chat pode ficar fechado ou escondido, inclusive durante o compartilhamento de tela: a extensão lê as mensagens da memória da página. Se um dia essa leitura falhar, ela passa a ler o painel do chat, e o painel de aprovação avisa quando for preciso abri-lo.
- Zoom, painel e vMix podem estar em computadores diferentes. Todos precisam de internet. Nos testes locais, com o vMix em outro computador da mesma rede, preencha `IP_REDE_LOCAL` no `.env.local` com o IP do computador que roda o app e reinicie: o link do GC copiado no painel passa a usar esse IP.
- No painel, copie o link do GC e use num input **Web Browser** do vMix, em 1920 x 1080. O mesmo link serve para todas as reuniões.
- Mensagens privadas não saem do computador: são só contadas na janela da extensão. Se o destino não puder ser identificado, a mensagem chega com aviso e pede um segundo clique.

## Painel do Moderador

Para outra pessoa escolher o que vai ao ar, sem acesso às configurações:

1. No painel, abra **Moderadores**, confira o número da reunião e clique em **Criar link do moderador**. Dá para criar antes do evento.
2. Mande o link em conversa privada. A pessoa abre no computador ou no celular, sem senha.

- O link vale só para aquele número de reunião, por 24 horas ou 7 dias. Quem tiver o link pode corrigir o texto e colocar mensagens no ar.
- **Cancelar acesso** corta o link em segundos.
- O GC é um só: se duas pessoas colocarem mensagens no ar quase juntas, vale a última.

## Pausa automática

Depois de 15 minutos sem captura, sem mudança na fila e sem ninguém usar a tela (clique, toque, rolagem ou tecla), o painel e o moderador mostram **Captura encerrada** e passam a consultar o servidor uma vez por minuto. Voltam sozinhos se a captura recomeçar, ou na hora com **Continuar**. Nada sai do ar por causa da pausa, e o GC não pausa. Se houver mensagem no ar, o botão **Tirar do ar** continua na tela de pausa. Cores ou modelo de GC ainda não salvos se perdem.

## TP (teleprompter)

Tela para quem apresenta ler a mensagem que está no ar: fundo preto, texto centralizado e do maior tamanho que couber, em tela deitada ou em pé. Em **Teleprompter**, clique em **Copiar link do TP** e abra em qualquer navegador. Para usar com vidro de teleprompter, copie o link **espelhado**.

No mesmo grupo, em **Dimensionamento do teleprompter**, escolha **Preencher toda a tela** ou **Área de exibição personalizada**, e ajuste o controle deslizante **Tamanho da área**, de 20 a 100%. Largura e altura encolhem juntas, com a área no centro, e a letra acompanha. Vale ao soltar o controle.

O TP mostra o mesmo que o GC e sai junto com ele. Os modelos e as cores do GC não se aplicam. O link usa a mesma chave do GC: não divulgue. Cada TP aberto consome o mesmo que um GC.

## Organização do painel

O painel agrupa os ajustes por assunto: **Saída automática** (tempo, vale para GC e TP), **GC (vMix/OBS)**, **Teleprompter**, **Moderadores** e **Reunião** (baixar JSON e apagar).

## Aparência do GC

No painel, em **GC (vMix/OBS)**, copie os links do GC e escolha um dos seis modelos (Clássico, Barra lateral, Faixa inteira, Citação, Etiqueta e Central) e as cores de fundo e de fonte do nome e da mensagem. A prévia mostra o resultado antes de salvar. Ao salvar, vale na hora, inclusive para o que já está no ar.

- O painel avisa se faltar contraste ou se alguma cor puder sumir no recorte do fundo verde.
- A escolha fica guardada por 90 dias depois do último uso.

## Atalhos de teclado

Valem nos dois painéis, com o cursor fora dos campos de texto: setas para cima e para baixo escolhem a mensagem; **Enter** mostra a prévia e, de novo, coloca no ar; **Esc** desiste; **G** guarda; **D** descarta; **E** edita.

## Dados e segurança

- Mensagens e nomes ficam no servidor por até 24 horas após a última atividade, ou até você apagar. Apagar a reunião também tira do ar a mensagem dela. Mensagens que a extensão não conseguiu entregar ficam no Chrome por até 24 horas. Para guardar o histórico, use **Baixar JSON** logo após o evento.
- Não divulgue o link do GC. Se ele vazar, troque `CHAVE_GC`, reinicie o app (ou publique de novo) e copie o link novo para o vMix.
- Trocar `CHAVE_CAPTURA` exige atualizar a chave na extensão. Trocar `SENHA_PAINEL` encerra as sessões abertas do painel. Trocar `SEGREDO_SESSAO` encerra as sessões e invalida todos os links de moderador.
- Este repositório é público. Nunca publique `.env.local`, JSON de reuniões nem capturas de tela com nomes reais. Depois de clonar, ative a trava de commit: `git config core.hooksPath .githooks`

## Se algo der errado

- **A captura só funciona com o chat aberto, ou parou, depois de uma mudança do Zoom:** o ajuste da leitura pela memória é no topo de `extensao/memoria.js`, e o da leitura pela tela, no bloco `SEL`, no topo de `extensao/captura.js`. O arquivo `testes/estrutura-zoom.js`, colado no console da reunião, copia a estrutura do chat sem nomes nem mensagens.
- **A internet caiu durante a transmissão:** o GC mantém o que está na tela, e a saída automática continua valendo. Para tirar antes disso, desative o input no vMix. Se a queda for longa, use um título (GT) do próprio vMix, digitando nome e mensagem. As mensagens do chat ficam guardadas na extensão e chegam quando a conexão voltar.

## Testes

```
cd testes
npm install
npx playwright install chromium
npm test
```

Usam um Zoom falso, dados fictícios e portas próprias (3101 a 3103).

Para repetir contra um Redis de teste, crie `web/.env.redis-teste` com `UPSTASH_REDIS_REST_URL` e `UPSTASH_REDIS_REST_TOKEN` de um banco **separado do de produção** e rode `REDIS=1 npm test`. Cada execução usa um prefixo próprio nas chaves, e tudo expira sozinho: as mensagens em até 24 horas, a aparência do GC em até 90 dias.

## Consumo do Redis

Com um GC e um painel abertos, são cerca de 7 mil comandos por hora. O plano gratuito da Upstash tinha 500 mil por mês em dezembro de 2026, ou umas 70 horas de uso. Cada moderador conectado soma cerca de 2.400 por hora. O GC consulta o tempo todo, mesmo sem nada no ar: ele não entra na pausa automática. Feche o input no vMix quando não estiver em evento.

## Licença

Copyright (c) 2026 Bruno Galamba

Software livre sob a [GNU General Public License, versão 3](LICENSE). Você pode usar, estudar, alterar e distribuir. Ao distribuir, com ou sem alterações, mantenha os avisos de autoria, indique o que mudou e forneça o código-fonte sob a mesma licença. O programa vem sem nenhuma garantia.
