// Lê o chat e as perguntas direto da memória da página do Zoom: funciona com o painel fechado ou escondido.
// Roda no contexto da própria página e só responde quando captura.js pergunta. Não acessa a rede nem a extensão.
(() => {
  'use strict';

  // ===== AJUSTE AQUI SE O ZOOM MUDAR =====
  // Conferido no Zoom real em 28/12/2026. Reunião: newChat.meetingChat, um item por mensagem.
  // Webinar: chat.meetingChat, um item por pessoa com várias chatMsgs. Perguntas: QAMeeting ou QA.
  const conversas = (e) => [e.newChat?.meetingChat, e.chat?.meetingChat].filter(Array.isArray);
  const perguntas = (e) => [e.QAMeeting?.questionList, e.QAMeeting?.qaList, e.QA?.questionList, e.QA?.qaList].filter(Array.isArray);
  const PARA_TODOS = 0; // receiverId das públicas; nas privadas é o número da pessoa
  const dentro = (e) => e.meeting?.isMeetingEnded !== true && (e.meeting?.meetingJoinStatus === 'joined' || e.meeting?.confReady === true);
  // =======================================

  const VALIDADE = 12 * 60 * 60 * 1000; // histórico de reuniões anteriores fica de fora
  const MAX_FIBRAS = 20_000;

  let loja = null;
  let procurarEm = 0;
  let informados = new Map(); // id -> texto já informado

  const ehLoja = (o) => typeof o?.getState === 'function' && typeof o.subscribe === 'function' && conversas(o.getState() ?? {}).length > 0;

  function acharLoja() {
    const vistos = new Set();
    for (const el of document.querySelectorAll('*')) {
      const chave = Object.keys(el).find((k) => k.startsWith('__reactContainer$') || k.startsWith('__reactFiber$'));
      if (!chave) continue;
      const pilha = [el[chave]];
      while (pilha.length && vistos.size < MAX_FIBRAS) {
        const f = pilha.pop();
        if (!f || vistos.has(f)) continue;
        vistos.add(f);
        for (const s of [f.memoizedProps?.store, f.memoizedProps?.value?.store]) if (ehLoja(s)) return s;
        pilha.push(f.sibling, f.child, f.return);
      }
    }
    return null;
  }

  const texto = (v) => (typeof v === 'string' ? v : '');

  function ler() {
    // Procura de novo de tempos em tempos: ao reentrar, o Zoom pode criar outra memória.
    if (Date.now() >= procurarEm) {
      loja = acharLoja() ?? loja;
      procurarEm = Date.now() + (loja ? 15_000 : 400);
    }
    const estado = loja?.getState();
    if (!estado || !conversas(estado).length) return { viva: false };

    const itens = [];
    const privadas = [];
    const novo = (id, t) => {
      if (!id || informados.get(id) === t) return false;
      informados.set(id, t);
      return true;
    };
    for (const lista of conversas(estado)) {
      for (const c of lista) {
        for (const m of Array.isArray(c?.chatMsgs) ? c.chatMsgs : [c?.content]) {
          const t = texto(m?.text).trim();
          const id = texto(m?.msgId || c?.msgId);
          if (!t || Number(m.t ?? c.t) < Date.now() - VALIDADE || !novo(id, t)) continue;
          // O texto da privada não sai daqui: só o id, para a leitura da tela também ignorar.
          if (c.receiverId !== PARA_TODOS || c.isShowPrivately === true) privadas.push(id);
          else itens.push({ id, nome: texto(c.chatSender?.displayName) || texto(c.sender), destino: texto(c.receiver), texto: t, origem: 'chat' });
        }
      }
    }
    for (const lista of perguntas(estado)) {
      for (const q of lista) {
        const t = texto(q?.text).trim();
        if (!t || q.isDismissed === true || !novo(texto(q.id), t)) continue;
        itens.push({ id: q.id, nome: q.anony === true ? 'Anônimo' : texto(q.name), destino: '', texto: t, origem: 'pergunta' });
      }
    }
    return { viva: true, dentro: dentro(estado), itens, privadas };
  }

  document.addEventListener('getmeetingchat:ler', (e) => {
    if (e.detail === 'tudo') informados = new Map();
    let r;
    try {
      r = ler();
    } catch {
      r = { viva: false }; // o Zoom mudou: captura.js segue pela tela
    }
    document.dispatchEvent(new CustomEvent('getmeetingchat:dados', { detail: JSON.stringify(r) }));
  });
})();
