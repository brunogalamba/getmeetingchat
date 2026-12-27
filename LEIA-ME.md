# GetMeetingChat

Captura o chat de uma reunião ou webinar do Zoom, passa cada mensagem por aprovação e mostra a aprovada como GC numa página web, para usar no vMix.

```
Zoom no Chrome -> extensão -> app Next.js -> /painel (aprovação) e /gc (vMix)
```

Estado atual: captura conferida em reunião e webinar reais, como participante. Faltam o teste no vMix e a publicação na Vercel.

## Rodar no computador

Requer Node 24 ou mais novo.

1. Instale: `cd web && npm install`
2. Copie `web/.env.example` para `web/.env.local` e preencha. Gere cada chave com `openssl rand -hex 32`. As quatro precisam ser diferentes.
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
- Deixe o Zoom numa janela separada, visível e com o chat aberto. A extensão mantém o chat rolado até o fim.
- Zoom, painel e vMix podem estar em computadores diferentes. Todos precisam de internet. Nos testes locais, com o vMix em outro computador da mesma rede, preencha `IP_REDE_LOCAL` no `.env.local` com o IP do computador que roda o app e reinicie: o link do GC copiado no painel passa a usar esse IP.
- No painel, copie o link do GC e use num input **Web Browser** do vMix, em 1920 x 1080. O mesmo link serve para todas as reuniões.
- Mensagens privadas não saem do computador: são só contadas na janela da extensão. Se o destino não puder ser identificado, a mensagem chega com aviso e pede um segundo clique.

## Dados e segurança

- Mensagens e nomes ficam no servidor por até 24 horas após a última atividade, ou até você apagar. Para guardar o histórico, use **Baixar JSON** logo após o evento.
- Não divulgue o link do GC. Se ele vazar, troque `CHAVE_GC`, reinicie o app (ou publique de novo) e copie o link novo para o vMix.
- Trocar `CHAVE_CAPTURA` exige atualizar a chave na extensão. Trocar `SENHA_PAINEL` ou `SEGREDO_SESSAO` encerra as sessões abertas.
- Este repositório é público. Nunca publique `.env.local`, JSON de reuniões nem capturas de tela com nomes reais. Depois de clonar, ative a trava de commit: `git config core.hooksPath .githooks`

## Se algo der errado

- **A captura parou depois de uma mudança do Zoom:** o ajuste é no bloco `SEL`, no topo de `extensao/captura.js`. O arquivo `testes/estrutura-zoom.js`, colado no console da reunião, copia a estrutura do chat sem nomes nem mensagens.
- **A internet caiu durante a transmissão:** o GC mantém o que está na tela, e a saída automática continua valendo. Para tirar antes disso, desative o input no vMix. Se a queda for longa, use um título (GT) do próprio vMix, digitando nome e mensagem. As mensagens do chat ficam guardadas na extensão e chegam quando a conexão voltar.

## Testes

```
cd testes
npm install
npx playwright install chromium
npm test
```

Usam um Zoom falso, dados fictícios e portas próprias (3101 a 3103).
